import {
  buildIncidentMetadata,
  compareIncidents,
  computeIdfMap,
  DEFAULT_MATCHING_CONFIG,
  extractTextFeatures,
  findSimilarIncidents,
  type Incident,
} from '../src/core/incident-intelligence';

function makeIncident(overrides: Partial<Incident> & { key: string; summary: string }): Incident {
  const base: Omit<Incident, 'metadata'> = {
    key: overrides.key,
    summary: overrides.summary,
    description: overrides.description ?? null,
    issueType: overrides.issueType === undefined ? 'Incident' : overrides.issueType,
    status: overrides.status === undefined ? 'Resolved' : overrides.status,
    labels: overrides.labels ?? [],
    components: overrides.components ?? [],
    created: overrides.created === undefined ? '2026-10-01T10:00:00.000Z' : overrides.created,
    project: overrides.project ?? { key: 'MOBL', name: 'Mobile Platform' },
    linkedIssueKeys: overrides.linkedIssueKeys,
  };

  return {
    ...base,
    metadata: overrides.metadata ?? buildIncidentMetadata(base, 'jira'),
  };
}

describe('incident matcher and explainability engine', () => {
  it('identifies an exact or near-identical historical repeat as Strong with rich evidence', () => {
    const current = makeIncident({
      key: 'INC-201',
      summary: 'Checkout confirm stalling with HikariPool-1 timeout',
      description:
        'POST /v1/checkout/confirm fails after 30000ms throwing HikariPool-1 Connection is not available due to idle in transaction locks on inventory_reservations.',
      components: ['checkout-api'],
      labels: ['incident', 'prod', 'postgres-pool'],
      created: '2026-11-20T12:00:00.000Z',
    });

    const historical = makeIncident({
      key: 'INC-101',
      summary: 'Checkout confirm failing with HikariPool-1 connection starvation',
      description:
        'POST /v1/checkout/confirm throws HikariPool-1 Connection is not available after 30000ms. Postgres shows sessions idle in transaction on inventory_reservations.',
      components: ['checkout-api'],
      labels: ['incident', 'prod', 'postgres-pool'],
      created: '2026-09-12T08:00:00.000Z',
    });

    const response = findSimilarIncidents(current, [historical]);

    expect(response.hasMatch).toBe(true);
    expect(response.noMatchReason).toBeNull();
    expect(response.matches).toHaveLength(1);
    const match = response.matches[0];
    expect(match.historicalIncidentKey).toBe('INC-101');
    expect(match.tier).toBe('Strong');
    expect(match.score).toBeGreaterThanOrEqual(DEFAULT_MATCHING_CONFIG.thresholds.strong);
    expect(match.evidence.signals.length).toBeGreaterThanOrEqual(3);
    expect(match.evidence.contributingFields).toEqual(
      expect.arrayContaining(['components', 'description', 'labels', 'summary']),
    );
    expect(match.explanation.headline).toContain('Strong similarity');
    expect(match.explanation.reasons.length).toBeGreaterThan(0);
  });

  it('rejects lookalike decoys sharing generic keywords or same component with a distinct failure mechanism', () => {
    const current = makeIncident({
      key: 'INC-202',
      summary: 'Orders timing out in checkout during peak surge',
      description:
        'Customers hit request timeouts finalizing purchases because Postgres sessions pile up on inventory_reservations locks and HikariPool-1 runs dry.',
      components: ['checkout-api'],
      labels: ['incident', 'prod', 'sev1', 'postgres-pool'],
    });

    const decoy = makeIncident({
      key: 'INC-102',
      summary: 'Checkout orders failing with timeouts during peak flash traffic',
      description:
        'Production checkout requests returned 503 error responses during flash sale surge due to Stripe 429 Too Many Requests throttling tripping the client circuit breaker.',
      components: ['checkout-api'],
      labels: ['incident', 'prod', 'sev1'],
    });

    const response = findSimilarIncidents(current, [decoy]);
    expect(response.hasMatch).toBe(false);
    expect(response.matches).toHaveLength(0);
    expect(response.noMatchReason).toBeTruthy();

    const corpusIdf = computeIdfMap([
      extractTextFeatures(`${current.summary} ${current.description}`).lexicalTokens,
      extractTextFeatures(`${decoy.summary} ${decoy.description}`).lexicalTokens,
    ]);
    const directComparison = compareIncidents(current, decoy, corpusIdf);
    expect(directComparison.tier).toBe('No strong match');
    expect(directComparison.explanation.limitations.some((l) => l.includes('Distinct detected failure mechanisms'))).toBe(
      true,
    );
  });

  it('excludes completely unrelated incidents and reports an explicit no-match reason', () => {
    const current = makeIncident({
      key: 'INC-203',
      summary: 'Audit archive S3 uploads rejected with KMS AccessDenied',
      description: 'Log shipper lacks kms:GenerateDataKey permission on the archive bucket KMS key.',
      components: ['audit-logger'],
      labels: ['iam-kms'],
    });

    const unrelated = makeIncident({
      key: 'INC-103',
      summary: 'Monthly CSV invoice export corrupting UTF-8 currency symbols',
      description: 'Excel opens garbled Euro symbols because streaming writer omitted UTF-8 BOM header bytes.',
      components: ['billing-exporter'],
      labels: ['encoding-bug'],
    });

    const response = findSimilarIncidents(current, [unrelated]);
    expect(response.hasMatch).toBe(false);
    expect(response.matches).toEqual([]);
    expect(response.noMatchReason).toContain('threshold');
  });

  it('handles missing description, empty components/labels, and empty/generic text safely with clear limitations', () => {
    const sparseCurrent = makeIncident({
      key: 'INC-204',
      summary: 'Service degraded',
      description: null,
      components: [],
      labels: [],
    });

    const genericCandidate = makeIncident({
      key: 'INC-104',
      summary: 'Critical production error issue failure reported',
      description: 'Customers reported production error responses across multiple requests; investigating root cause.',
      components: [],
      labels: ['incident', 'prod', 'sev1'],
    });

    const response = findSimilarIncidents(sparseCurrent, [genericCandidate]);
    expect(response.hasMatch).toBe(false);
    expect(response.matches).toEqual([]);
    expect(response.noMatchReason).toBeTruthy();

    const idf = computeIdfMap([[], []]);
    const detail = compareIncidents(sparseCurrent, genericCandidate, idf);
    expect(detail.tier).toBe('No strong match');
    expect(detail.evidence.missingDataLimitations).toEqual(
      expect.arrayContaining([
        expect.stringContaining('has no description text'),
        expect.stringContaining('has no assigned component'),
        expect.stringContaining('One or both incidents have no labels'),
      ]),
    );
  });

  it('supports svc-* fallback component extraction, strips ignored demo labels, and ignores generic-only label overlap', () => {
    const current = makeIncident({
      key: 'INC-205',
      summary: 'Redis facet-index-v2 cache eviction during catalog reindex',
      description: 'allkeys-lru evictions empty category facets during reindex.',
      components: [],
      labels: ['remedytrace-demo', 'svc-search-indexer', 'incident', 'prod'],
    });

    const candidate = makeIncident({
      key: 'INC-105',
      summary: 'Catalog reindex causes Redis allkeys-lru facet-index-v2 eviction',
      description: 'facet-index-v2 keys evicted under maxmemory pressure.',
      components: ['search-indexer'],
      labels: ['remedytrace-demo', 'incident', 'prod'],
    });

    const response = findSimilarIncidents(current, [candidate]);
    expect(response.hasMatch).toBe(true);
    const match = response.matches[0];
    const componentSignal = match.evidence.signals.find((s) => s.kind === 'component-overlap');
    expect(componentSignal?.matchedItems).toEqual(['search-indexer']);

    // Generic-only labels ("incident", "prod") and ignored marker ("remedytrace-demo") must not emit a label signal.
    const labelSignal = match.evidence.signals.find((s) => s.kind === 'label-overlap');
    expect(labelSignal).toBeUndefined();
  });

  it('distinguishes compatible Incident/Bug types from incompatible Epic issue types', () => {
    const current = makeIncident({
      key: 'INC-206',
      summary: 'CoreDNS ndots:5 NXDOMAIN burst causing 504 timeouts',
      description: 'nf_conntrack table saturation produces upstream 504 gateway timeouts.',
      issueType: 'Incident',
      components: ['edge-proxy'],
    });

    const compatibleBug = makeIncident({
      key: 'BUG-106',
      summary: 'CoreDNS ndots:5 lookup saturation triggers 504 timeouts',
      description: 'nf_conntrack saturation triggers NXDOMAIN and 504 timeouts.',
      issueType: 'Bug',
      components: ['edge-proxy'],
    });

    const incompatibleEpic = makeIncident({
      key: 'EPIC-106',
      summary: 'CoreDNS ndots:5 lookup saturation triggers 504 timeouts',
      description: 'nf_conntrack saturation triggers NXDOMAIN and 504 timeouts.',
      issueType: 'Epic',
      components: ['edge-proxy'],
    });

    const idf = computeIdfMap([
      extractTextFeatures(`${current.summary} ${current.description}`).lexicalTokens,
      extractTextFeatures(`${compatibleBug.summary} ${compatibleBug.description}`).lexicalTokens,
      extractTextFeatures(`${incompatibleEpic.summary} ${incompatibleEpic.description}`).lexicalTokens,
    ]);

    const bugComparison = compareIncidents(current, compatibleBug, idf);
    const epicComparison = compareIncidents(current, incompatibleEpic, idf);

    expect(bugComparison.score).toBeGreaterThan(epicComparison.score);
    expect(epicComparison.explanation.limitations.some((l) => l.includes('Different issue types'))).toBe(true);
  });

  it('awards issue link bonus and enforces deterministic ranking tie-breakers', () => {
    const current = makeIncident({
      key: 'INC-300',
      summary: 'Kafka push-dispatch consumer rebalance loop on max.poll.interval.ms',
      description: 'Malformed webhook-receipt payload blocks consumer group and grows DLQ lag.',
      components: ['notifications'],
      labels: ['kafka-dlq'],
      linkedIssueKeys: ['INC-LINKED'],
    });

    const baseProps = {
      summary: 'Kafka push-dispatch consumer rebalance storm exceeding max.poll.interval.ms',
      description: 'Poison webhook-receipt batch stalls consumer group and grows DLQ lag.',
      components: ['notifications'],
      labels: ['kafka-dlq'],
    };

    const older = makeIncident({
      key: 'INC-010',
      ...baseProps,
      created: '2026-09-01T00:00:00.000Z',
    });

    const newer = makeIncident({
      key: 'INC-020',
      ...baseProps,
      created: '2026-10-15T00:00:00.000Z',
    });

    const sameTimeKeyA = makeIncident({
      key: 'INC-015A',
      ...baseProps,
      created: '2026-10-10T00:00:00.000Z',
    });

    const sameTimeKeyB = makeIncident({
      key: 'INC-015B',
      ...baseProps,
      created: '2026-10-10T00:00:00.000Z',
    });

    const linked = makeIncident({
      key: 'INC-LINKED',
      ...baseProps,
      created: '2026-08-01T00:00:00.000Z',
    });

    const responseA = findSimilarIncidents(current, [older, sameTimeKeyB, newer, sameTimeKeyA, linked]);
    const responseB = findSimilarIncidents(current, [linked, sameTimeKeyA, newer, older, sameTimeKeyB]);

    expect(responseA.matches.map((m) => m.historicalIncidentKey)).toEqual([
      'INC-LINKED',
      'INC-020',
      'INC-015A',
      'INC-015B',
      'INC-010',
    ]);
    expect(responseA).toEqual(responseB);
    expect(responseA.matches[0].evidence.signals.some((s) => s.kind === 'issue-link')).toBe(true);
  });

  it('excludes the current incident itself and preserves exact threshold boundaries', () => {
    const current = makeIncident({
      key: 'INC-400',
      summary: 'Payments capture returns 403 signature_verification_failed',
      description: 'SETTLEMENT_SIGNING_SECRET omitted from payments-gateway deploy.',
      components: ['payments-gateway'],
      labels: ['env-config'],
    });

    const selfLowercase = makeIncident({
      ...current,
      key: 'inc-400',
    });

    const response = findSimilarIncidents(current, [selfLowercase]);
    expect(response.excludedSelf).toBe(true);
    expect(response.evaluatedCandidateCount).toBe(0);
    expect(response.hasMatch).toBe(false);
    expect(response.matches).toEqual([]);
  });

  it('enforces nonComponentContentEvidence guard so component-only similarity never matches', () => {
    const current = makeIncident({
      key: 'INC-500',
      summary: 'Alpha subsystem notice',
      description: null,
      components: ['checkout-api'],
      labels: ['incident', 'prod'],
      issueType: 'Incident',
    });

    const componentOnlyNeighbor = makeIncident({
      key: 'INC-501',
      summary: 'Beta webhook check',
      description: null,
      components: ['checkout-api'],
      labels: ['incident', 'prod'],
      issueType: 'Incident',
    });

    const response = findSimilarIncidents(current, [componentOnlyNeighbor]);
    expect(response.hasMatch).toBe(false);
    expect(response.matches).toEqual([]);
  });

  it('distinguishes Jira components vs svc-* label fallback provenance accurately', () => {
    const svcLabelOnlyCurrent = makeIncident({
      key: 'SAM1-34',
      summary: 'payments-gateway signature verification failed HTTP 403',
      description: 'SETTLEMENT_SIGNING_SECRET missing in deploy env.',
      components: [],
      labels: ['incident', 'svc-payments-gateway'],
      issueType: 'Task',
    });

    const svcLabelOnlyEarlier = makeIncident({
      key: 'SAM1-15',
      summary: 'payments-gateway capture HTTP 403 missing SETTLEMENT_SIGNING_SECRET',
      description: 'Canary rollout omitted SETTLEMENT_SIGNING_SECRET causing HMAC 403.',
      components: [],
      labels: ['incident', 'svc-payments-gateway'],
      issueType: 'Task',
    });

    const svcOnlyMatch = findSimilarIncidents(svcLabelOnlyCurrent, [svcLabelOnlyEarlier]).matches[0];
    expect(svcOnlyMatch.evidence.contributingFields).toContain('labels');
    expect(svcOnlyMatch.evidence.contributingFields).not.toContain('components');
    const svcSignal = svcOnlyMatch.evidence.signals.find((s) => s.kind === 'component-overlap');
    expect(svcSignal?.label).toBe('Shared service label (svc-* fallback)');
    expect(svcSignal?.detail).toContain('svc-payments-gateway');
    expect(svcSignal?.detail).toContain('Jira components field is empty');

    const nativeCompEarlier = makeIncident({
      key: 'REAL-10',
      summary: 'payments-gateway capture HTTP 403 missing SETTLEMENT_SIGNING_SECRET',
      description: 'Canary rollout omitted SETTLEMENT_SIGNING_SECRET causing HMAC 403.',
      components: ['payments-gateway'],
      labels: ['incident'],
      issueType: 'Incident',
    });

    const mixedMatch = findSimilarIncidents(svcLabelOnlyCurrent, [nativeCompEarlier]).matches[0];
    expect(mixedMatch.evidence.contributingFields).toEqual(
      expect.arrayContaining(['components', 'labels']),
    );
    const mixedSignal = mixedMatch.evidence.signals.find((s) => s.kind === 'component-overlap');
    expect(mixedSignal?.label).toBe('Shared service identifier (component & svc-* label)');
  });
});
