import { buildIncidentMetadata } from './jira-adapter';
import type {
  DatasetIncidentFixture,
  EvaluationCase,
  EvaluationRelationship,
  Incident,
} from './types';

export const GOLDEN_DATASET_NAME = 'remedytrace-synthetic-golden-v1';
export const FIXTURE_NOTICE =
  'SYNTHETIC_EVALUATION_FIXTURE_ONLY_NOT_REAL_JIRA_DATA';

interface FixtureSeed {
  key: string;
  summary: string;
  description: string | null;
  issueType: string | null;
  status: string | null;
  labels: string[];
  components: string[];
  created: string | null;
  fixtureRole: DatasetIncidentFixture['fixtureRole'];
  scenarioCategory: string;
  failureMechanism: string;
}

function toFixture(seed: FixtureSeed): DatasetIncidentFixture {
  const incidentBase: Omit<Incident, 'metadata'> = {
    key: seed.key,
    summary: seed.summary,
    description: seed.description,
    issueType: seed.issueType,
    status: seed.status,
    labels: [...seed.labels],
    components: [...seed.components],
    created: seed.created,
    project: { key: 'FIXTURE', name: 'Synthetic Evaluation Fixtures' },
  };

  return {
    incident: {
      ...incidentBase,
      metadata: buildIncidentMetadata(incidentBase, 'evaluation-fixture'),
    },
    fixtureRole: seed.fixtureRole,
    scenarioCategory: seed.scenarioCategory,
    failureMechanism: seed.failureMechanism,
    fixtureNotice: FIXTURE_NOTICE,
  };
}

const RAW_FIXTURE_SEEDS: readonly FixtureSeed[] = [
  // --- 6 Earlier Historical Incidents (True Repeat Origins) ---
  {
    key: 'FIXTURE-01',
    summary: '[FIXTURE] Checkout confirmation failing with HikariPool-1 connection starvation',
    description:
      'POST /v1/checkout/confirm stalls for 30000ms before throwing HikariPool-1 Connection is not available after acquire timeout. pg_stat_activity shows 48 sessions stuck idle in transaction on inventory_reservations during Tuesday peak traffic; rollback and manual session termination restored throughput after 42 minutes.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1', 'postgres-pool'],
    components: ['checkout-api'],
    created: '2026-09-12T08:15:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'database-connection-exhaustion',
    failureMechanism: 'HikariPool-1 idle-in-transaction leak exhausting Postgres connections',
  },
  {
    key: 'FIXTURE-02',
    summary: '[FIXTURE] Auth service rejecting bearer tokens after JWKS signing key rotation',
    description:
      'Edge verification throws kid not found and 401 Unauthorized after scheduled OAuth signing key rotation. TokenVerifier keeps reading stale public-key-cache entries because JWKS fetcher ignores Cache-Control max-age; restarting auth-service pods cleared stale keys across all regional clusters.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1', 'jwks-cache'],
    components: ['auth-service'],
    created: '2026-09-18T14:20:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'authentication-failure',
    failureMechanism: 'Stale JWKS cache after OAuth signing key rotation causing unknown kid',
  },
  {
    key: 'FIXTURE-03',
    summary: '[FIXTURE] Search catalog facets returning empty after Redis allkeys-lru eviction storm',
    description:
      'Bulk catalog reindex fills Redis maxmemory to 100%, triggering allkeys-lru evictions on facet-index-v2 prefix keys. Storefront category filters render empty until cache rebuild finishes and dedicated Redis cluster memory reservation is increased.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev2', 'redis-eviction'],
    components: ['search-indexer'],
    created: '2026-09-25T11:05:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'cache-invalidation',
    failureMechanism: 'Redis maxmemory allkeys-lru evicting facet-index-v2 keys during reindex',
  },
  {
    key: 'FIXTURE-04',
    summary: '[FIXTURE] Notification dispatcher stuck in Kafka consumer group rebalance loop',
    description:
      'Malformed webhook-receipt batch exceeds max.poll.interval.ms on push-dispatch consumers, triggering continuous Kafka partition rebalance storms and growing dead-letter queue lag until poisoned message offset was skipped manually.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1', 'kafka-dlq'],
    components: ['notifications'],
    created: '2026-10-03T16:40:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'queue-processing-failure',
    failureMechanism: 'Kafka consumer max.poll.interval.ms rebalance loop from poison-pill payload',
  },
  {
    key: 'FIXTURE-05',
    summary: '[FIXTURE] Payments capture returning 403 signature_verification_failed after canary deploy',
    description:
      'Canary rollout of payments-gateway v2.14.0 omitted SETTLEMENT_SIGNING_SECRET from deployment environment variables, causing HMAC verification on POST /v2/capture to fail with HTTP 403 until traffic was drained back to stable replica set.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1', 'env-config'],
    components: ['payments-gateway'],
    created: '2026-10-11T09:30:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'deployment-regression',
    failureMechanism: 'Missing SETTLEMENT_SIGNING_SECRET environment variable in deploy manifest',
  },
  {
    key: 'FIXTURE-06',
    summary: '[FIXTURE] Edge proxy 504 timeouts triggered by CoreDNS ndots:5 NXDOMAIN burst',
    description:
      'High webhook egress volume causes ndots:5 DNS search expansion in CoreDNS, saturating nf_conntrack tables and producing intermittent NXDOMAIN and upstream 504 gateway timeouts during morning batch sync.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev2', 'coredns'],
    components: ['edge-proxy'],
    created: '2026-10-19T19:10:00.000Z',
    fixtureRole: 'repeat-earlier',
    scenarioCategory: 'network-timeout',
    failureMechanism: 'CoreDNS ndots:5 DNS lookup storm exhausting nf_conntrack',
  },

  // --- 5 Deliberately Difficult Lookalike Decoys ---
  {
    key: 'FIXTURE-07',
    summary: '[FIXTURE] Checkout orders failing with timeouts during peak flash traffic',
    description:
      'Production checkout requests returned 503 error responses and gateway timeouts during flash sale surge. Investigation traced the failures to upstream Stripe 429 Too Many Requests throttling tripping our payment client breaker.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1'],
    components: ['checkout-api'],
    created: '2026-10-22T12:00:00.000Z',
    fixtureRole: 'lookalike-decoy',
    scenarioCategory: 'rate-limit-decoy',
    failureMechanism: 'Upstream Stripe 429 rate limit opening checkout circuit breaker',
  },
  {
    key: 'FIXTURE-08',
    summary: '[FIXTURE] Auth service rejecting SSO login tokens with 401 unauthorized',
    description:
      'Enterprise login requests return 401 unauthorized errors in production because SAML identity broker assertions failed strict NotBefore clock skew verification across regional nodes.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1'],
    components: ['auth-service'],
    created: '2026-10-26T07:45:00.000Z',
    fixtureRole: 'lookalike-decoy',
    scenarioCategory: 'saml-clock-skew-decoy',
    failureMechanism: 'SAML IdP XML NotBefore clock skew mismatch',
  },
  {
    key: 'FIXTURE-09',
    summary: '[FIXTURE] Payments service degraded latency after cache warmup config update',
    description:
      'Latency spike in production payments service caused by JVM metaspace garbage collection pauses on newly scaled cold pods rather than external cache eviction.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev2'],
    components: ['payments-gateway'],
    created: '2026-10-29T15:30:00.000Z',
    fixtureRole: 'lookalike-decoy',
    scenarioCategory: 'jvm-gc-decoy',
    failureMechanism: 'JVM metaspace GC pause on cold scaled pods',
  },
  {
    key: 'FIXTURE-10',
    summary: '[FIXTURE] Notification queue delivery delayed with TLS certificate error',
    description:
      'Outbound mobile push notifications backed up in delivery queue after APNs vendor TLS certificate expired, throwing ERR_CERT_DATE_INVALID on TLS handshake.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1'],
    components: ['notifications'],
    created: '2026-11-01T10:15:00.000Z',
    fixtureRole: 'lookalike-decoy',
    scenarioCategory: 'tls-expiry-decoy',
    failureMechanism: 'Expired vendor APNs TLS certificate causing ERR_CERT_DATE_INVALID',
  },
  {
    key: 'FIXTURE-11',
    summary: '[FIXTURE] Payments deploy failing with 502 errors and pod CrashLoopBackOff',
    description:
      'Production canary deployment rolled back after Kubernetes readinessProbe targeted port 8081 while application listened on 8080, triggering pod CrashLoopBackOff.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev1'],
    components: ['payments-gateway'],
    created: '2026-11-04T06:50:00.000Z',
    fixtureRole: 'lookalike-decoy',
    scenarioCategory: 'k8s-probe-decoy',
    failureMechanism: 'Misconfigured Kubernetes readinessProbe port 8081 vs 8080',
  },

  // --- Unrelated Baseline Incident (Early Pool) ---
  {
    key: 'FIXTURE-12',
    summary: '[FIXTURE] Monthly CSV invoice export corrupting UTF-8 currency symbols',
    description:
      'Accountants opening monthly billing CSV exports in Excel report garbled Euro symbols because streaming writer omitted UTF-8 BOM header bytes.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev3'],
    components: ['billing-exporter'],
    created: '2026-11-06T13:00:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'encoding-bug',
    failureMechanism: 'Missing UTF-8 BOM in CSV invoice export stream',
  },

  // --- 6 Later Repeat Incidents (Paired to FIXTURE-01 .. FIXTURE-06) ---
  {
    key: 'FIXTURE-13',
    summary: '[FIXTURE] Orders timing out in checkout during peak surge',
    description:
      'Customers hit request timeouts finalizing purchases because Postgres sessions pile up waiting on inventory_reservations locks and HikariPool-1 runs dry.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev1', 'postgres-pool'],
    components: ['checkout-api'],
    created: '2026-11-18T11:20:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'database-connection-exhaustion',
    failureMechanism: 'Repeat HikariPool-1 idle-in-transaction connection starvation',
  },
  {
    key: 'FIXTURE-14',
    summary: '[FIXTURE] Production login rejecting bearer JWTs with 401 errors',
    description:
      'Mobile clients get HTTP 401 failures immediately after security rotated OAuth certificates. TokenVerifier still holds old public-key-cache entries instead of fetching updated JWKS.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev1', 'jwks-cache'],
    components: ['auth-service'],
    created: '2026-11-20T09:10:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'authentication-failure',
    failureMechanism: 'Repeat stale JWKS key cache after OAuth signing key rotation',
  },
  {
    key: 'FIXTURE-15',
    summary: '[FIXTURE] Category pages missing search filters during catalog sync',
    description:
      'Browse pages show blank category counts while nightly product ingestion runs because Redis maxmemory fills up and evicts facet-index-v2 entries.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev2', 'redis-eviction'],
    components: ['search-indexer'],
    created: '2026-11-22T04:30:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'cache-invalidation',
    failureMechanism: 'Repeat Redis allkeys-lru eviction of facet-index-v2 keys',
  },
  {
    key: 'FIXTURE-16',
    summary: '[FIXTURE] Alert emails backed up as Kafka consumers repeatedly rebalance',
    description:
      'A corrupt webhook-receipt payload caused push-dispatch workers to stall past max.poll.interval.ms, keeping partitions rebalancing while DLQ depth climbs.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev1', 'kafka-dlq'],
    components: ['notifications'],
    created: '2026-11-25T17:05:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'queue-processing-failure',
    failureMechanism: 'Repeat Kafka consumer rebalance loop exceeding max.poll.interval.ms',
  },
  {
    key: 'FIXTURE-17',
    summary: '[FIXTURE] New payments rollout failing settlement webhook signature checks',
    description:
      'After shipping a fresh payments-gateway release, capture calls abort with signature_verification_failed HTTP 403 due to missing SETTLEMENT_SIGNING_SECRET in container env.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev1', 'env-config'],
    components: ['payments-gateway'],
    created: '2026-11-28T10:45:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'deployment-regression',
    failureMechanism: 'Repeat missing SETTLEMENT_SIGNING_SECRET in deployment config',
  },
  {
    key: 'FIXTURE-18',
    summary: '[FIXTURE] Morning webhook sync failing with upstream 504 DNS errors',
    description:
      'Bursting webhook calls overwhelm CoreDNS ndots:5 lookups, filling nf_conntrack state tables and causing NXDOMAIN plus intermittent 504 errors.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev2', 'coredns'],
    components: ['edge-proxy'],
    created: '2026-11-30T18:00:00.000Z',
    fixtureRole: 'repeat-later',
    scenarioCategory: 'network-timeout',
    failureMechanism: 'Repeat CoreDNS ndots:5 DNS saturation and nf_conntrack exhaustion',
  },

  // --- Remaining 7 Incidents: Unrelated Scenarios & Insufficient-Evidence Edge Cases ---
  {
    key: 'FIXTURE-19',
    summary: '[FIXTURE] Audit archive S3 uploads rejected with KMS AccessDenied',
    description:
      'Compliance log shipper fails uploading hourly audit parquet files because rotated IAM role lacks kms:GenerateDataKey permission on the archive KMS key.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev2', 'iam-kms'],
    components: ['audit-logger'],
    created: '2026-11-08T14:00:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'iam-permissions',
    failureMechanism: 'Missing kms:GenerateDataKey on audit archive IAM role',
  },
  {
    key: 'FIXTURE-20',
    summary: '[FIXTURE] Nightly Spark backfill executors terminated with OOMKilled 137',
    description:
      'Skewed tenant partition caused Spark shuffle executors in analytics-worker to exceed container memory limit and exit with OOMKilled code 137.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'prod', 'sev3', 'spark-oom'],
    components: ['analytics-worker'],
    created: '2026-11-10T02:15:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'batch-oom',
    failureMechanism: 'Spark partition skew triggering OOMKilled 137',
  },
  {
    key: 'FIXTURE-21',
    summary: '[FIXTURE] Service degraded',
    description: null,
    issueType: 'Incident',
    status: 'Open',
    labels: [],
    components: [],
    created: '2026-12-01T08:00:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'insufficient-evidence',
    failureMechanism: 'Sparse ticket lacking description, component, and labels',
  },
  {
    key: 'FIXTURE-22',
    summary: '[FIXTURE] Critical production error issue failure reported',
    description:
      'Customers reported production error responses and system failure across multiple requests; team is investigating the root cause of the critical production issue.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev1'],
    components: [],
    created: '2026-12-01T12:30:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'generic-vocabulary-only',
    failureMechanism: 'Generic incident boilerplate with no distinctive service or technical terms',
  },
  {
    key: 'FIXTURE-23',
    summary: '[FIXTURE] CI runners blocked by Docker registry pull quota throttling',
    description:
      'Build agents fail pulling base images from external container registry with TOOMANYREQUESTS pull rate limit exceeded.',
    issueType: 'Incident',
    status: 'Resolved',
    labels: ['incident', 'ci', 'sev3'],
    components: ['ci-runner'],
    created: '2026-11-12T15:20:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'ci-registry-quota',
    failureMechanism: 'External Docker Hub pull rate limit exceeded on CI runners',
  },
  {
    key: 'FIXTURE-24',
    summary: '[FIXTURE] Elasticsearch cluster locked read-only at 95% disk watermark',
    description:
      'Document indexing halted with ClusterBlockException index read-only allow-delete because data nodes crossed the 95% flood stage disk watermark.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev2', 'elasticsearch-disk'],
    components: ['search-indexer'],
    created: '2026-12-02T07:10:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'disk-watermark',
    failureMechanism: 'Elasticsearch 95% flood stage disk watermark triggering read-only block',
  },
  {
    key: 'FIXTURE-25',
    summary: '[FIXTURE] Mobile BFF GraphQL PersistedQueryNotFound after iOS release',
    description:
      'iOS app build 4.18 sends APQ SHA-256 query hashes absent from mobile-bff manifest because CDN invalidated persisted-query registry out of order.',
    issueType: 'Incident',
    status: 'Open',
    labels: ['incident', 'prod', 'sev2', 'graphql-apq'],
    components: ['mobile-bff'],
    created: '2026-12-02T16:40:00.000Z',
    fixtureRole: 'unrelated',
    scenarioCategory: 'graphql-apq-mismatch',
    failureMechanism: 'GraphQL Automatic Persisted Query SHA-256 hash mismatch',
  },
];

export const GOLDEN_DATASET_FIXTURES: readonly DatasetIncidentFixture[] =
  RAW_FIXTURE_SEEDS.map(toFixture);

/**
 * Strips evaluation fixture metadata so runtime matching never receives ground-truth labels.
 */
export function toRuntimeIncident(fixture: DatasetIncidentFixture): Incident {
  return {
    key: fixture.incident.key,
    summary: fixture.incident.summary,
    description: fixture.incident.description,
    issueType: fixture.incident.issueType,
    status: fixture.incident.status,
    labels: [...fixture.incident.labels],
    components: [...fixture.incident.components],
    created: fixture.incident.created,
    project: fixture.incident.project ? { ...fixture.incident.project } : null,
  };
}

export const TRUE_REPEAT_RELATIONSHIPS: readonly EvaluationRelationship[] = [
  {
    earlierKey: 'FIXTURE-01',
    laterKey: 'FIXTURE-13',
    scenarioCategory: 'database-connection-exhaustion',
    rationale: 'Both checkout-api incidents stem from HikariPool-1 idle-in-transaction Postgres starvation.',
  },
  {
    earlierKey: 'FIXTURE-02',
    laterKey: 'FIXTURE-14',
    scenarioCategory: 'authentication-failure',
    rationale: 'Both auth-service incidents involve 401 unknown kid caused by stale JWKS cache after key rotation.',
  },
  {
    earlierKey: 'FIXTURE-03',
    laterKey: 'FIXTURE-15',
    scenarioCategory: 'cache-invalidation',
    rationale: 'Both search-indexer incidents involve Redis allkeys-lru eviction dropping facet-index-v2 keys.',
  },
  {
    earlierKey: 'FIXTURE-04',
    laterKey: 'FIXTURE-16',
    scenarioCategory: 'queue-processing-failure',
    rationale: 'Both notifications incidents involve Kafka consumer group rebalance storms on max.poll.interval.ms.',
  },
  {
    earlierKey: 'FIXTURE-05',
    laterKey: 'FIXTURE-17',
    scenarioCategory: 'deployment-regression',
    rationale: 'Both payments-gateway deployments omitted SETTLEMENT_SIGNING_SECRET causing 403 HMAC failures.',
  },
  {
    earlierKey: 'FIXTURE-06',
    laterKey: 'FIXTURE-18',
    scenarioCategory: 'network-timeout',
    rationale: 'Both edge-proxy incidents stem from CoreDNS ndots:5 lookup amplification exhausting nf_conntrack.',
  },
];

const HISTORICAL_POOL_KEYS = [
  'FIXTURE-01',
  'FIXTURE-02',
  'FIXTURE-03',
  'FIXTURE-04',
  'FIXTURE-05',
  'FIXTURE-06',
  'FIXTURE-07',
  'FIXTURE-08',
  'FIXTURE-09',
  'FIXTURE-10',
  'FIXTURE-11',
  'FIXTURE-12',
  'FIXTURE-19',
  'FIXTURE-20',
  'FIXTURE-23',
];

const DECOY_KEYS = ['FIXTURE-07', 'FIXTURE-08', 'FIXTURE-09', 'FIXTURE-10', 'FIXTURE-11'];

export const EVALUATION_CASES: readonly EvaluationCase[] = [
  {
    caseId: 'CASE-01',
    queryIncidentKey: 'FIXTURE-13',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-01'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'Checkout DB pool starvation vs Stripe 429 decoy on same component (FIXTURE-07).',
  },
  {
    caseId: 'CASE-02',
    queryIncidentKey: 'FIXTURE-14',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-02'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'Auth JWKS rotation vs SAML clock skew decoy on same component (FIXTURE-08).',
  },
  {
    caseId: 'CASE-03',
    queryIncidentKey: 'FIXTURE-15',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-03'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'Redis facet cache eviction vs JVM metaspace cache warmup decoy (FIXTURE-09).',
  },
  {
    caseId: 'CASE-04',
    queryIncidentKey: 'FIXTURE-16',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-04'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'Kafka rebalance loop vs APNs TLS expiry queue decoy on same component (FIXTURE-10).',
  },
  {
    caseId: 'CASE-05',
    queryIncidentKey: 'FIXTURE-17',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-05'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'Missing env secret canary deploy vs K8s readinessProbe port decoy on same component (FIXTURE-11).',
  },
  {
    caseId: 'CASE-06',
    queryIncidentKey: 'FIXTURE-18',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: ['FIXTURE-06'],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: false,
    notes: 'CoreDNS ndots:5 conntrack timeout vs generic 503/502 timeout decoys.',
  },
  {
    caseId: 'CASE-07',
    queryIncidentKey: 'FIXTURE-21',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: [],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: true,
    notes: 'Sparse ticket ("Service degraded", missing description/components/labels) must yield no match.',
  },
  {
    caseId: 'CASE-08',
    queryIncidentKey: 'FIXTURE-22',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: [],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: true,
    notes: 'Generic incident vocabulary + generic labels (incident/prod/sev1) must yield no match.',
  },
  {
    caseId: 'CASE-09',
    queryIncidentKey: 'FIXTURE-24',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: [],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: true,
    notes: 'Elasticsearch disk watermark on search-indexer shares component with FIXTURE-03 but has distinct root cause.',
  },
  {
    caseId: 'CASE-10',
    queryIncidentKey: 'FIXTURE-25',
    candidateIncidentKeys: HISTORICAL_POOL_KEYS,
    expectedMatchKeys: [],
    decoyKeys: DECOY_KEYS,
    expectedNoMatch: true,
    notes: 'Unrelated mobile-bff GraphQL persisted query hash mismatch has no historical repeat.',
  },
];
