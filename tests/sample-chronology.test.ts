import { GOLDEN_DATASET_FIXTURES } from '../src/core/incident-intelligence/dataset';
import { mapJiraIssueToIncident } from '../src/core/incident-intelligence/jira-adapter';
import { resolveLinkedCorrectiveActions } from '../src/core/corrective-actions';
import { analyzeLiveJiraIssue, type JiraReadDataSource, type RawJiraIssue } from '../src/core/live-incident-service';
import { buildLiveWorkspaceSnapshot } from '../src/core/live-workspace-service';
import {
  appendSampleChronologyMarker,
  computeSimulatedDueDate,
  computeSimulatedTimestamp,
  formatActionChronologyMarker,
  formatIncidentChronologyMarker,
  parseSampleChronologyFromDescription,
  parseStrictIsoDate,
  parseStrictIsoTimestamp,
} from '../src/core/sample-chronology';

describe('Phase 9 sample chronology marker & strict validation', () => {
  test('parses strict ISO timestamps with explicit timezone and rejects invalid calendar dates or missing offsets', () => {
    expect(parseStrictIsoTimestamp('2026-10-12T08:15:00Z')).not.toBeNull();
    expect(parseStrictIsoTimestamp('2026-10-12T08:15:00+05:30')).not.toBeNull();
    expect(parseStrictIsoTimestamp('2026-10-12T08:15:00-08:00')).not.toBeNull();

    // Missing timezone offset
    expect(parseStrictIsoTimestamp('2026-10-12T08:15:00')).toBeNull();
    // Calendar overflow (Feb 30 does not exist)
    expect(parseStrictIsoTimestamp('2026-02-30T08:15:00Z')).toBeNull();
    expect(parseStrictIsoTimestamp('2025-02-29T00:00:00Z')).toBeNull();

    expect(parseStrictIsoDate('2026-10-15')).toBe('2026-10-15');
    expect(parseStrictIsoDate('2026-02-30')).toBeNull();
    expect(parseStrictIsoDate('2026-13-01')).toBeNull();
  });

  test('strips valid chronology marker ONLY when remedytrace-demo label is present and ignores real issues / random prose', () => {
    const marker = formatIncidentChronologyMarker('2026-10-12T08:15:00Z');
    const descriptionWithMarker = appendSampleChronologyMarker(
      'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout.',
      marker,
    );

    const demoParsed = parseSampleChronologyFromDescription(descriptionWithMarker, [
      'incident',
      'remedytrace-demo',
    ]);
    expect(demoParsed.hasValidMarker).toBe(true);
    expect(demoParsed.occurredAtIso).toBe('2026-10-12T08:15:00.000Z');
    expect(demoParsed.cleanDescription).toBe(
      'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout.',
    );

    // Real Jira issue without remedytrace-demo label MUST NOT be altered or parsed
    const nonDemoParsed = parseSampleChronologyFromDescription(descriptionWithMarker, [
      'incident',
      'production',
    ]);
    expect(nonDemoParsed.hasValidMarker).toBe(false);
    expect(nonDemoParsed.occurredAtIso).toBeNull();
    expect(nonDemoParsed.cleanDescription).toBe(descriptionWithMarker);

    // Malformed marker text or random brackets must remain untouched
    const malformed =
      'Error details [not-a-marker foo="bar"] [remedytrace-demo-chronology occurredAt="2026-02-30T00:00:00Z"]';
    const malformedParsed = parseSampleChronologyFromDescription(malformed, ['remedytrace-demo']);
    expect(malformedParsed.hasValidMarker).toBe(false);
    expect(malformedParsed.occurredAtIso).toBeNull();
    expect(malformedParsed.cleanDescription).toBe(malformed);
  });

  test('computes relative sample timestamps dynamically inside 365-day window even for future evaluation dates', () => {
    const referenceNow = '2028-06-15T12:00:00.000Z';
    const simulated = computeSimulatedTimestamp(GOLDEN_DATASET_FIXTURES[0].incident.created!, referenceNow);
    const simMs = Date.parse(simulated);
    const refMs = Date.parse(referenceNow);

    expect(Number.isNaN(simMs)).toBe(false);
    expect(simMs).toBeLessThanOrEqual(refMs);
    expect(refMs - simMs).toBeLessThanOrEqual(365 * 24 * 60 * 60 * 1000);

    const due = computeSimulatedDueDate('2026-10-01', referenceNow);
    expect(due).not.toBeNull();
    expect(parseStrictIsoDate(due!)).not.toBeNull();
  });

  test('preserves Jira created timestamp while using simulatedOccurredAt for chronological precedent & corrective-action simulated age', async () => {
    const nowIso = '2026-12-05T12:00:00.000Z';
    const realJiraCreated = '2026-12-05T10:00:00.000Z';
    const earlierSimIso = '2026-10-12T08:15:00.000Z';
    const laterSimIso = '2026-12-02T09:10:00.000Z';

    const issues = new Map<string, RawJiraIssue>([
      [
        'DEMO-1',
        {
          key: 'DEMO-1',
          fields: {
            summary: '[DEMO] Checkout confirmation failing with HikariPool-1 connection starvation',
            description: appendSampleChronologyMarker(
              'POST /v1/checkout/confirm fails with HikariPool-1 - Connection is not available after 30000ms awaiting inventory_reservations.',
              formatIncidentChronologyMarker(earlierSimIso),
            ),
            status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
            issuetype: { name: 'Task' },
            labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
            components: [],
            // Real Jira created is slightly LATER than DEMO-2 intentionally to prove simulated chronology wins
            created: '2026-12-05T10:05:00.000Z',
            project: { key: 'DEMO', name: 'Demo' },
            issuelinks: [
              {
                type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
                inwardIssue: { key: 'DEMO-3' },
              },
            ],
            subtasks: [],
          },
        },
      ],
      [
        'DEMO-2',
        {
          key: 'DEMO-2',
          fields: {
            summary: '[DEMO] Orders timing out in checkout during peak surge',
            description: appendSampleChronologyMarker(
              'Checkout confirmation fails with HikariPool-1 timeouts on inventory_reservations during surge.',
              formatIncidentChronologyMarker(laterSimIso),
            ),
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
            components: [],
            created: realJiraCreated,
            project: { key: 'DEMO', name: 'Demo' },
            issuelinks: [],
            subtasks: [],
          },
        },
      ],
      [
        'DEMO-3',
        {
          key: 'DEMO-3',
          fields: {
            summary: '[DEMO] Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
            description: appendSampleChronologyMarker(
              'Linked remediation for checkout pool starvation.',
              formatActionChronologyMarker('2026-10-13T09:00:00.000Z', '2026-11-01'),
            ),
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['corrective-action', 'remedytrace-demo'],
            assignee: null,
            duedate: null,
            created: '2026-12-05T10:06:00.000Z',
            project: { key: 'DEMO', name: 'Demo' },
          },
        },
      ],
    ]);

    // Real Jira incident WITHOUT remedytrace-demo label retains exact description and created timestamp
    const realMapped = mapJiraIssueToIncident({
      key: 'PROD-1',
      fields: {
        summary: 'Real production outage',
        description: `Real text ${formatIncidentChronologyMarker('2020-01-01T00:00:00Z')}`,
        issuetype: { name: 'Incident' },
        labels: ['production'],
        created: '2026-12-01T00:00:00.000Z',
      },
    });
    expect(realMapped.metadata?.simulatedOccurredAt ?? null).toBeNull();
    expect(realMapped.created).toBe('2026-12-01T00:00:00.000Z');
    expect(realMapped.description).toContain('[remedytrace-demo-chronology');

    const mappedDemo1 = mapJiraIssueToIncident(issues.get('DEMO-1')!);
    expect(mappedDemo1.created).toBe('2026-12-05T10:05:00.000Z');
    expect(mappedDemo1.metadata?.simulatedOccurredAt).toBe(earlierSimIso);
    expect(mappedDemo1.description).not.toContain('[remedytrace-demo-chronology');

    const dataSource: JiraReadDataSource = {
      async getIssue(key) {
        const issue = issues.get(key);
        if (!issue) throw new Error(`Not found ${key}`);
        return issue;
      },
      async getIssueTypes() {
        return [{ id: '1', name: 'Task', subtask: false }];
      },
      async searchIssues(opts) {
        return {
          issues: [issues.get('DEMO-1')!, issues.get('DEMO-2')!],
          pagesFetched: 1,
          limitReached: false,
          jql: opts.jql,
        };
      },
      async fetchIssuesByKeys(keys) {
        const res = new Map<string, RawJiraIssue>();
        for (const k of keys) {
          const found = issues.get(k);
          if (found) res.set(k, found);
        }
        return res;
      },
    };

    // Scenario B logic: Earliest incident DEMO-1 has 0 earlier candidates despite later real Jira created timestamp
    const earliestAnalysis = await analyzeLiveJiraIssue({
      issueKey: 'DEMO-1',
      dataSource,
      nowIso,
    });
    expect(earliestAnalysis.assessment.analysisStatus).toBe('no-historical-incidents');
    expect(earliestAnalysis.assessment.evaluatedCandidateCount).toBe(0);
    expect(earliestAnalysis.matches).toHaveLength(0);

    // Scenario A logic: Later incident DEMO-2 matches DEMO-1 and computes simulated corrective-action age
    const laterAnalysis = await analyzeLiveJiraIssue({
      issueKey: 'DEMO-2',
      dataSource,
      nowIso,
    });
    expect(laterAnalysis.assessment.analysisStatus).toBe('matched');
    expect(laterAnalysis.matches[0].historicalIssueKey).toBe('DEMO-1');
    expect(laterAnalysis.matches[0].simulatedOccurredAt).toBe(earlierSimIso);
    expect(laterAnalysis.matches[0].created).toBe('2026-12-05T10:05:00.000Z');

    const linkedAction = laterAnalysis.matches[0].correctiveActions[0];
    expect(linkedAction.isSimulatedChronology).toBe(true);
    expect(linkedAction.isDueDateSimulated).toBe(true);
    expect(linkedAction.simulatedOpenedAt).toBe('2026-10-13T09:00:00.000Z');
    expect(linkedAction.dueDate).toBe('2026-11-01');
    expect(linkedAction.ageDays).toBe(53);
    expect(linkedAction.isOverdue).toBe(true);

    // Workspace snapshot ordering puts newest effective date (DEMO-2) first
    const snapshot = await buildLiveWorkspaceSnapshot({ dataSource, nowIso });
    expect(snapshot.incidents.map((i) => i.key)).toEqual(['DEMO-2', 'DEMO-1']);
    expect(snapshot.remediationActions[0].ageDays).toBe(53);
    expect(snapshot.remediationActions[0].isSimulatedChronology).toBe(true);

    // Non-demo corrective action retains raw created date & zero simulated flag
    const nonDemoResolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: 'PROD-10',
      relationships: [
        { key: 'PROD-11', relationshipType: 'Blocks', relationshipDirection: 'inward' },
      ],
      issuesByKey: new Map<string, RawJiraIssue>([
        [
          'PROD-11',
          {
            key: 'PROD-11',
            fields: {
              summary: 'Real remediation',
              description: formatActionChronologyMarker('2020-01-01T00:00:00Z', '2020-02-01'),
              status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
              labels: ['corrective-action'],
              created: '2026-12-01T00:00:00.000Z',
              duedate: '2026-12-10',
            },
          },
        ],
      ]),
      nowIso,
    });
    expect(Boolean(nonDemoResolved.actions[0].isSimulatedChronology)).toBe(false);
    expect(Boolean(nonDemoResolved.actions[0].isDueDateSimulated)).toBe(false);
    expect(nonDemoResolved.actions[0].dueDate).toBe('2026-12-10');
  });
});
