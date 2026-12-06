import {
  GOLDEN_DATASET_FIXTURES,
  TRUE_REPEAT_RELATIONSHIPS,
  extractAdfPlainText,
} from '../src/core/incident-intelligence';
import { buildLiveWorkspaceSnapshot } from '../src/core/live-workspace-service';
import type { JiraCandidateSearchResult, JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';
import {
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '../src/actions/incident-actions';
import {
  SAMPLE_LOAD_STEPS,
  runSampleLoadStep,
  type CreateJiraIssuePayload,
  type ExistingSampleIssueRecord,
  type JiraSampleDataGateway,
} from '../src/core/sample-data-loader';

/**
 * Simulates a live Jira MOBL-like project that:
 * - Has 1 pre-existing real incident before sample load
 * - Lacks "Incident" issue type (uses "Task" + "incident" label fallback)
 * - Lacks pre-configured project components (uses "svc-*" label fallback)
 * - Loads all 25 sample incidents + 7 corrective actions starting at issue #282
 *   (so batch2[6] = TEST-300 is FIXTURE-25 and TEST-301..306 are FIXTURE-13..18, TEST-310 = DEMO-ACT-04).
 */
function createLiveLikeSampleJiraEnvironment() {
  let seq = 281;
  let baseCreatedMs = Date.parse('2026-12-05T10:00:00.000Z');

  interface StoredIssue {
    key: string;
    projectKey: string;
    issueTypeName: string;
    summary: string;
    description: string | null;
    labels: string[];
    components: string[];
    assigneeAccountId: string | null;
    duedate: string | null;
    created: string;
    statusName: string;
    statusCategoryKey: string;
    statusCategoryName: string;
    issuelinks: Array<{ targetKey: string; linkTypeName: string }>;
  }

  const store = new Map<string, StoredIssue>();

  // 1 pre-existing Jira incident unrelated to the 6 sample repeat pairs
  store.set('TEST-174', {
    key: 'TEST-174',
    projectKey: 'TEST',
    issueTypeName: 'Task',
    summary: 'Legacy iOS push registration timeout',
    description: 'APNs device token registration timed out once in legacy environment.',
    labels: ['incident'],
    components: [],
    assigneeAccountId: null,
    duedate: null,
    created: '2026-10-01T08:00:00.000Z',
    statusName: 'Done',
    statusCategoryKey: 'done',
    statusCategoryName: 'Done',
    issuelinks: [],
  });

  const issueTypes = [
    { id: '10002', name: 'Task', subtask: false },
    { id: '10003', name: 'Sub-task', subtask: true },
  ];

  const toRaw = (issue: StoredIssue): RawJiraIssue => ({
    id: issue.key,
    key: issue.key,
    fields: {
      summary: issue.summary,
      description: issue.description,
      status: {
        name: issue.statusName,
        statusCategory: { key: issue.statusCategoryKey, name: issue.statusCategoryName },
      },
      issuetype: { name: issue.issueTypeName },
      labels: issue.labels,
      components: issue.components.map((name) => ({ name })),
      created: issue.created,
      duedate: issue.duedate,
      assignee: issue.assigneeAccountId ? { displayName: 'Owner', accountId: issue.assigneeAccountId } : null,
      project: { key: issue.projectKey, name: 'Test Project' },
      issuelinks: issue.issuelinks.map((l) => ({
        type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
        inwardIssue: { key: l.targetKey },
      })),
      subtasks: [],
    },
  });

  const gateway: JiraSampleDataGateway = {
    async listProjects() {
      return [{ id: '1', key: 'TEST', name: 'Test Project', projectTypeKey: 'software' }];
    },
    async getProjectIssueTypes() {
      return issueTypes;
    },
    async getProjectComponents() {
      return []; // Force svc-* label fallback cleanly like MOBL
    },
    async getIssueLinkTypes() {
      return [
        { id: '1', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        { id: '2', name: 'Relates', inward: 'relates to', outward: 'relates to' },
      ];
    },
    async findSampleIssues(): Promise<ExistingSampleIssueRecord[]> {
      return Array.from(store.values())
        .filter((i) => i.labels.includes('remedytrace-demo'))
        .map((i) => ({
          key: i.key,
          summary: i.summary,
          labels: i.labels,
          issueType: i.issueTypeName,
          statusCategoryKey: i.statusCategoryKey,
          linkedIssueKeys: i.issuelinks.map((l) => l.targetKey),
        }));
    },
    async createIssue(payload: CreateJiraIssuePayload) {
      seq += 1;
      baseCreatedMs += 1000;
      const key = `${payload.fields.project.key}-${seq}`;
      store.set(key, {
        key,
        projectKey: payload.fields.project.key,
        issueTypeName: 'Task',
        summary: payload.fields.summary,
        description: extractAdfPlainText(payload.fields.description),
        labels: payload.fields.labels ?? [],
        components: [],
        assigneeAccountId: payload.fields.assignee?.accountId ?? null,
        duedate: payload.fields.duedate ?? null,
        created: new Date(baseCreatedMs).toISOString(),
        statusName: 'Open',
        statusCategoryKey: 'new',
        statusCategoryName: 'To Do',
        issuelinks: [],
      });
      return { key };
    },
    async createIssuesBulk(payloads) {
      const createdKeys: string[] = [];
      for (const p of payloads) {
        const res = await gateway.createIssue(p);
        createdKeys.push(res.key);
      }
      return { createdKeys, errors: [] };
    },
    async createIssueLink({ inwardIssueKey, outwardIssueKey, linkTypeName }) {
      const target = store.get(outwardIssueKey);
      if (target) {
        target.issuelinks.push({ targetKey: inwardIssueKey, linkTypeName });
      }
    },
    async transitionIssueToDone(issueKey) {
      const target = store.get(issueKey);
      if (!target) return false;
      target.statusName = 'Done';
      target.statusCategoryKey = 'done';
      target.statusCategoryName = 'Done';
      return true;
    },
    async deleteIssue(issueKey) {
      store.delete(issueKey);
    },
  };

  const dataSource: JiraReadDataSource = {
    async getIssue(issueKey) {
      const found = store.get(issueKey.trim().toUpperCase());
      if (!found) throw new Error(`HTTP 404 DOWNSTREAM_NOT_FOUND: ${issueKey}`);
      return toRaw(found);
    },
    async getIssueTypes() {
      return issueTypes;
    },
    async searchIssues(opts): Promise<JiraCandidateSearchResult> {
      const issues = Array.from(store.values())
        .filter((i) => i.labels.includes('incident'))
        .map(toRaw);
      return { issues, pagesFetched: 1, limitReached: false, jql: opts.jql };
    },
    async fetchIssuesByKeys(keys) {
      const map = new Map<string, RawJiraIssue>();
      for (const k of keys) {
        const found = store.get(k);
        if (found) map.set(k, toRaw(found));
      }
      return map;
    },
  };

  return { store, gateway, dataSource };
}

describe('Phase 11 live Jira -> MCP vs Dashboard matching parity across all 25 sample fixtures', () => {
  test('matches all 6 repeat pairs, rejects all 5 decoys and unrelated negative FIXTURE-25 (issue #300), and keeps MCP & dashboard identical', async () => {
    const env = createLiveLikeSampleJiraEnvironment();
    const nowIso = '2026-12-05T12:00:00.000Z';

    for (const step of SAMPLE_LOAD_STEPS) {
      await runSampleLoadStep({
        projectKey: 'TEST',
        step,
        actorAccountId: 'acct-1',
        gateway: env.gateway,
        nowIso,
      });
    }

    const dashboard = await buildLiveWorkspaceSnapshot({
      dataSource: env.dataSource,
      nowIso,
    });

    // 25 sample + 1 pre-existing TEST-174 = 26 eligible incidents
    expect(dashboard.summary.eligibleIncidentCount).toBe(26);
    expect(dashboard.summary.incidentsWithMatchesCount).toBe(6);

    // Map summary -> Jira key
    const jiraKeyByFixtureKey = new Map<string, string>();
    for (const f of GOLDEN_DATASET_FIXTURES) {
      const expectedSummary = `[DEMO] ${f.incident.summary.replace(/^\[FIXTURE\]\s*/i, '')}`;
      const found = Array.from(env.store.values()).find((s) => s.summary === expectedSummary);
      expect(found).toBeDefined();
      jiraKeyByFixtureKey.set(f.incident.key, found!.key);
    }

    // Verify exact batch key ordering reproduces the observed #300 (FIXTURE-25) & #305 (FIXTURE-17) layout
    expect(jiraKeyByFixtureKey.get('FIXTURE-25')).toBe('TEST-300');
    expect(jiraKeyByFixtureKey.get('FIXTURE-17')).toBe('TEST-305');

    // 1. Verify TEST-300 (FIXTURE-25) evaluates all 25 earlier candidates and cleanly yields no-match with populated dates
    const res300 = (await executeFindSimilarIncidents({ issueKey: 'TEST-300' }, env.dataSource)) as {
      ok: boolean;
      analysisStatus: string;
      evaluatedCandidateCount: number;
      actualCreatedAt: string | null;
      simulatedOccurredAt: string | null;
      matches: unknown[];
    };
    expect(res300.ok).toBe(true);
    expect(res300.analysisStatus).toBe('no-match');
    expect(res300.evaluatedCandidateCount).toBe(25);
    expect(res300.actualCreatedAt).not.toBeNull();
    expect(res300.simulatedOccurredAt).not.toBeNull();
    expect(res300.matches).toEqual([]);

    // 2. Verify all 6 true repeat pairs match via MCP action AND match the dashboard identically
    for (const rel of TRUE_REPEAT_RELATIONSHIPS) {
      const laterJiraKey = jiraKeyByFixtureKey.get(rel.laterKey)!;
      const earlierJiraKey = jiraKeyByFixtureKey.get(rel.earlierKey)!;

      const mcpSimilar = (await executeFindSimilarIncidents(
        { issueKey: laterJiraKey },
        env.dataSource,
      )) as {
        ok: boolean;
        analysisStatus: string;
        matches: Array<{ historicalIssueKey: string; similarityScore: number; tier: string }>;
      };
      const mcpSummary = (await executeSummarizeRemediationEvidence(
        { issueKey: laterJiraKey },
        env.dataSource,
      )) as {
        ok: boolean;
        matchedIncidentsWithActions: Array<{
          historicalIssueKey: string;
          explicitCorrectiveActions: Array<{ issueKey: string }>;
        }>;
      };
      const mcpActions = (await executeGetLinkedCorrectiveActions(
        { issueKey: laterJiraKey },
        env.dataSource,
      )) as {
        ok: boolean;
        matchedHistoricalIncidentKeys: string[];
      };

      const dashRecord = dashboard.incidents.find((i) => i.key === laterJiraKey)!;

      expect(mcpSimilar.ok).toBe(true);
      expect(mcpSimilar.analysisStatus).toBe('matched');
      expect(mcpSimilar.matches[0].historicalIssueKey).toBe(earlierJiraKey);

      // Identical match keys, scores, and tiers between MCP and Dashboard
      expect(dashRecord.analysis.matches[0].historicalIssueKey).toBe(earlierJiraKey);
      expect(mcpSimilar.matches[0].similarityScore).toBe(dashRecord.analysis.matches[0].score);
      expect(mcpSimilar.matches[0].tier).toBe(dashRecord.analysis.matches[0].tier);

      expect(mcpSummary.matchedIncidentsWithActions[0].historicalIssueKey).toBe(earlierJiraKey);
      expect(mcpActions.matchedHistoricalIncidentKeys).toEqual(
        dashRecord.analysis.matches.map((m) => m.historicalIssueKey),
      );
    }

    // 3. Verify all 5 decoys and unrelated fixtures never match as false positives via MCP action
    const nonRepeatFixtures = GOLDEN_DATASET_FIXTURES.filter(
      (f) => f.fixtureRole !== 'repeat-later',
    );
    for (const f of nonRepeatFixtures) {
      const jiraKey = jiraKeyByFixtureKey.get(f.incident.key)!;
      const mcpRes = (await executeFindSimilarIncidents(
        { issueKey: jiraKey },
        env.dataSource,
      )) as {
        ok: boolean;
        matches: unknown[];
      };
      expect(mcpRes.ok).toBe(true);
      expect(mcpRes.matches).toHaveLength(0);
    }
  });
});
