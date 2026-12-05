import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '../src/actions/incident-actions';
import {
  buildRovoLookupFailure,
  isValidJiraIssueKey,
} from '../src/core/rovo-actions-core';
import {
  appendSampleChronologyMarker,
  formatActionChronologyMarker,
  formatIncidentChronologyMarker,
} from '../src/core/sample-chronology';
import type { JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';

function createLookupMockDataSource(options?: {
  notFoundKey?: string;
  forbiddenKey?: string;
}): JiraReadDataSource {
  const issues = new Map<string, RawJiraIssue>([
    [
      'MOBL-150',
      {
        key: 'MOBL-150',
        fields: {
          summary: '[DEMO] Checkout confirmation failing with HikariPool-1 connection starvation',
          description:
            'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout on inventory_reservations.',
          status: { name: 'Resolved' },
          issuetype: { name: 'Task' },
          labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
          components: [],
          created: '2026-12-05T07:00:00.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
          issuelinks: [
            {
              type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { key: 'MOBL-176' },
            },
          ],
          subtasks: [],
        },
      },
    ],
    [
      'MOBL-174',
      {
        key: 'MOBL-174',
        fields: {
          summary: '[DEMO] Orders timing out in checkout during peak surge',
          description:
            'Customers hit request timeouts finalizing purchases because Postgres sessions wait on inventory_reservations locks and HikariPool-1 runs dry.',
          status: { name: 'Open' },
          issuetype: { name: 'Task' },
          labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
          components: [],
          created: '2026-12-05T07:00:10.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
    [
      'MOBL-176',
      {
        key: 'MOBL-176',
        fields: {
          summary: '[DEMO] Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action', 'remedytrace-demo'],
          assignee: null,
          duedate: '2026-10-01',
          created: '2026-12-05T07:00:15.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
        },
      },
    ],
  ]);

  return {
    async getIssue(issueKey: string) {
      if (options?.notFoundKey === issueKey) {
        const err = new Error('DOWNSTREAM_NOT_FOUND') as Error & {
          status?: number;
          code?: string;
        };
        err.status = 404;
        err.code = 'DOWNSTREAM_NOT_FOUND';
        throw err;
      }
      if (options?.forbiddenKey === issueKey) {
        throw new Error('fetching issue failed (HTTP 403): You do not have permission.');
      }
      const found = issues.get(issueKey);
      if (!found) {
        throw new Error(`fetching issue ${issueKey} not found in Jira (HTTP 404 DOWNSTREAM_NOT_FOUND).`);
      }
      return found;
    },
    async getIssueTypes() {
      return [{ id: '10002', name: 'Task', subtask: false }];
    },
    async searchIssues(opts) {
      return {
        issues: [issues.get('MOBL-150')!, issues.get('MOBL-174')!],
        pagesFetched: 1,
        limitReached: false,
        jql: opts.jql,
      };
    },
    async fetchIssuesByKeys(keys) {
      const map = new Map<string, RawJiraIssue>();
      for (const k of keys) {
        const found = issues.get(k);
        if (found) map.set(k, found);
      }
      return map;
    },
  };
}

describe('Rovo action lookup validation & error handling (Part C)', () => {
  test('validates Jira issue key format cleanly before calling Jira', async () => {
    expect(isValidJiraIssueKey('MOBL-174')).toBe(true);
    expect(isValidJiraIssueKey('SEC_OPS-9')).toBe(true);
    expect(isValidJiraIssueKey('MOBL')).toBe(false);
    expect(isValidJiraIssueKey('invalid key')).toBe(false);
    expect(isValidJiraIssueKey(null)).toBe(false);

    const ds = createLookupMockDataSource();
    const getIssueSpy = jest.spyOn(ds, 'getIssue');

    const badRes = await executeFindSimilarIncidents({ issueKey: 'not-a-key' }, ds);
    expect(badRes).toMatchObject({
      ok: false,
      lookupFailed: true,
      analysisStatus: 'lookup-failed',
      errorType: 'INVALID_ISSUE_KEY',
    });
    expect(getIssueSpy).not.toHaveBeenCalled();

    const emptyRes = await executeGetLinkedCorrectiveActions({}, ds);
    expect(emptyRes).toMatchObject({
      ok: false,
      lookupFailed: true,
      errorType: 'INVALID_ISSUE_KEY',
    });
  });

  test('distinguishes 404 DOWNSTREAM_NOT_FOUND (e.g. MOBL-80) from valid empty/no-match results across all 3 actions', async () => {
    const ds = createLookupMockDataSource({ notFoundKey: 'MOBL-80' });

    for (const executor of [
      executeFindSimilarIncidents,
      executeGetLinkedCorrectiveActions,
      executeSummarizeRemediationEvidence,
    ]) {
      const res = await executor({ issueKey: 'MOBL-80' }, ds);
      expect(res.ok).toBe(false);
      expect(res.lookupFailed).toBe(true);
      expect(res.analysisStatus).toBe('lookup-failed');
      expect((res as { errorType?: string }).errorType).toBe('ISSUE_NOT_FOUND');
      expect((res as { error?: string }).error).toContain('MOBL-80');
      expect((res as { error?: string }).error).toContain('404');
    }
  });

  test('classifies 403 permission failures cleanly', async () => {
    const ds = createLookupMockDataSource({ forbiddenKey: 'MOBL-99' });
    const res = await executeFindSimilarIncidents({ issueKey: 'MOBL-99' }, ds);

    expect(res).toMatchObject({
      ok: false,
      lookupFailed: true,
      errorType: 'PERMISSION_DENIED',
      issueKey: 'MOBL-99',
    });
  });

  test('valid sample issue key MOBL-174 returns real matched historical key MOBL-150 and unfinished action MOBL-176', async () => {
    const ds = createLookupMockDataSource();

    const similar = (await executeFindSimilarIncidents({ issueKey: 'MOBL-174' }, ds)) as {
      ok: boolean;
      lookupFailed: boolean;
      eligibilityBasis: string;
      matches: Array<{ historicalIssueKey: string }>;
    };
    expect(similar.ok).toBe(true);
    expect(similar.lookupFailed).toBe(false);
    expect(similar.eligibilityBasis).toBe('label');
    expect(similar.matches[0].historicalIssueKey).toBe('MOBL-150');

    const actions = (await executeGetLinkedCorrectiveActions({ issueKey: 'MOBL-174' }, ds)) as {
      ok: boolean;
      linkedActions: Array<{ actionKey: string; assignee: string }>;
    };
    expect(actions.ok).toBe(true);
    expect(actions.linkedActions[0].actionKey).toBe('MOBL-176');
    expect(actions.linkedActions[0].assignee).toBe('Unassigned');
  });

  test('buildRovoLookupFailure classifies 429 rate limiting explicitly', () => {
    const failure = buildRovoLookupFailure({
      issueKey: 'MOBL-174',
      error: new Error('Jira API rate limit reached (HTTP 429)'),
      operationDescription: 'lookup',
    });
    expect(failure.errorType).toBe('RATE_LIMITED');
    expect(failure.resultCategory).toBe('lookup-failed');
    expect(failure.lookupFailed).toBe(true);
  });

  test('Phase 9: distinguishes earliest incident (no-earlier-candidates) from later recurring match with simulated chronology metadata', async () => {
    const simulatedEarlier = appendSampleChronologyMarker(
      'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout on inventory_reservations.',
      formatIncidentChronologyMarker('2026-09-12T08:00:00.000Z'),
    );
    const simulatedLater = appendSampleChronologyMarker(
      'Customers hit request timeouts finalizing purchases because Postgres sessions wait on inventory_reservations locks and HikariPool-1 runs dry.',
      formatIncidentChronologyMarker('2026-12-01T09:00:00.000Z'),
    );
    const simulatedActionDesc = appendSampleChronologyMarker(
      'Enforce idle timeout on pool.',
      formatActionChronologyMarker('2026-09-14T10:00:00.000Z', '2026-10-01'),
    );

    const issues = new Map<string, RawJiraIssue>([
      [
        'PROJ-10',
        {
          key: 'PROJ-10',
          fields: {
            summary: '[DEMO] Checkout confirmation failing with HikariPool-1 connection starvation',
            description: simulatedEarlier,
            status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
            issuetype: { name: 'Task' },
            labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
            components: [],
            created: '2026-12-05T07:00:00.000Z',
            project: { key: 'PROJ', name: 'Project' },
            issuelinks: [
              {
                type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
                inwardIssue: { key: 'PROJ-12' },
              },
            ],
            subtasks: [],
          },
        },
      ],
      [
        'PROJ-11',
        {
          key: 'PROJ-11',
          fields: {
            summary: '[DEMO] Orders timing out in checkout during peak surge',
            description: simulatedLater,
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
            components: [],
            created: '2026-12-05T07:00:01.000Z',
            project: { key: 'PROJ', name: 'Project' },
            issuelinks: [],
            subtasks: [],
          },
        },
      ],
      [
        'PROJ-12',
        {
          key: 'PROJ-12',
          fields: {
            summary: '[DEMO] Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
            description: simulatedActionDesc,
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['corrective-action', 'remedytrace-demo'],
            assignee: null,
            duedate: null,
            created: '2026-12-05T07:00:02.000Z',
            project: { key: 'PROJ', name: 'Project' },
          },
        },
      ],
    ]);

    const ds: JiraReadDataSource = {
      async getIssue(key) {
        const found = issues.get(key);
        if (!found) throw new Error(`HTTP 404 DOWNSTREAM_NOT_FOUND: ${key}`);
        return found;
      },
      async getIssueTypes() {
        return [{ id: '1', name: 'Task', subtask: false }];
      },
      async searchIssues(opts) {
        return {
          issues: [issues.get('PROJ-10')!, issues.get('PROJ-11')!],
          pagesFetched: 1,
          limitReached: false,
          jql: opts.jql,
        };
      },
      async fetchIssuesByKeys(keys) {
        const map = new Map<string, RawJiraIssue>();
        for (const k of keys) {
          const found = issues.get(k);
          if (found) map.set(k, found);
        }
        return map;
      },
    };

    // Scenario B: Earliest sample incident returns no-earlier-candidates
    const earliest = (await executeFindSimilarIncidents({ issueKey: 'PROJ-10' }, ds)) as {
      ok: boolean;
      lookupFailed: boolean;
      sourceAction: string;
      resultCategory: string;
      analysisStatus: string;
      evaluatedCandidateCount: number;
      isSimulatedSampleData: boolean;
      matches: unknown[];
    };
    expect(earliest.ok).toBe(true);
    expect(earliest.lookupFailed).toBe(false);
    expect(earliest.sourceAction).toBe('find_similar_incidents');
    expect(earliest.resultCategory).toBe('no-earlier-candidates');
    expect(earliest.analysisStatus).toBe('no-historical-incidents');
    expect(earliest.evaluatedCandidateCount).toBe(0);
    expect(earliest.isSimulatedSampleData).toBe(true);
    expect(earliest.matches).toHaveLength(0);

    // Scenario A: Later sample incident returns verified match + simulated chronology/age fields
    const summaryRes = (await executeSummarizeRemediationEvidence(
      { issueKey: 'PROJ-11' },
      ds,
    )) as {
      ok: boolean;
      sourceAction: string;
      resultCategory: string;
      isSimulatedSampleData: boolean;
      simulatedOccurredAt: string | null;
      actualCreatedAt: string | null;
      matchedIncidentsWithActions: Array<{
        historicalIssueKey: string;
        simulatedOccurredAt: string | null;
        isSimulatedChronology: boolean;
        explicitCorrectiveActions: Array<{
          issueKey: string;
          ageDays: number | null;
          isSimulatedAge: boolean;
          isDueDateSimulated: boolean;
        }>;
      }>;
    };
    expect(summaryRes.ok).toBe(true);
    expect(summaryRes.sourceAction).toBe('summarize_remediation_evidence');
    expect(summaryRes.resultCategory).toBe('verified-match');
    expect(summaryRes.isSimulatedSampleData).toBe(true);
    expect(summaryRes.simulatedOccurredAt).toBe('2026-12-01T09:00:00.000Z');
    expect(summaryRes.actualCreatedAt).toBe('2026-12-05T07:00:01.000Z');
    expect(summaryRes.matchedIncidentsWithActions[0].historicalIssueKey).toBe('PROJ-10');
    expect(summaryRes.matchedIncidentsWithActions[0].isSimulatedChronology).toBe(true);
    expect(summaryRes.matchedIncidentsWithActions[0].explicitCorrectiveActions[0]).toMatchObject({
      issueKey: 'PROJ-12',
      isSimulatedAge: true,
      isDueDateSimulated: true,
    });
    expect(summaryRes.matchedIncidentsWithActions[0].explicitCorrectiveActions[0].ageDays).toBeGreaterThan(
      30,
    );
  });

  test('Phase 9: manifest Rovo prompt contains zero hardcoded issue keys and enforces HTML-free read-only rules', () => {
    const manifestText = fs.readFileSync(path.resolve(__dirname, '../manifest.yml'), 'utf8');
    // Must not contain concrete example keys like ITS-6258 or MOBL-174
    const keyMatches = manifestText.match(/\b[A-Z][A-Z0-9_]+-\d+\b/g) ?? [];
    const allowedPlaceholders = new Set(['PROJECT-123']);
    const concreteKeys = keyMatches.filter((k) => !allowedPlaceholders.has(k));
    expect(concreteKeys).toEqual([]);

    expect(manifestText).toContain('no-earlier-candidates');
    expect(manifestText).toContain('insufficient-evidence');
    expect(manifestText).toContain('Never emit raw HTML tags');
    expect(manifestText).toContain('at most 2 concise sentences');
    expect(manifestText).not.toContain('actionVerb: POST');
  });
});
