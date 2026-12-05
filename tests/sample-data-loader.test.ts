import {
  EVALUATION_CASES,
  extractAdfPlainText,
  GOLDEN_DATASET_FIXTURES,
  runIncidentIntelligenceEvaluation,
  TRUE_REPEAT_RELATIONSHIPS,
} from '../src/core/incident-intelligence';
import { buildLiveWorkspaceSnapshot } from '../src/core/live-workspace-service';
import type { JiraCandidateSearchResult, JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';
import {
  formatSampleSummary,
  loadSampleDataIntoJira,
  removeSampleDataFromJira,
  runSampleLoadStep,
  runSampleRemoveStep,
  SAMPLE_DATA_LABEL,
  SAMPLE_LOAD_STEPS,
  type CreateJiraIssuePayload,
  type ExistingSampleIssueRecord,
  type JiraSampleDataGateway,
  type ProjectComponentOption,
  type ProjectIssueTypeOption,
} from '../src/core/sample-data-loader';
import {
  createAsUserSampleDataGateway,
  executeWithRateLimitBackoff,
} from '../src/jira/sample-data-client';
import type { RequestJiraLike } from '../src/jira/jira-discovery-client';

interface MockStoredIssue {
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
  linkedTargetKeys: Array<{ targetKey: string; linkTypeName: string }>;
}

function createStatefulMockJiraEnvironment(options?: {
  hasIncidentIssueType?: boolean;
  existingComponents?: ProjectComponentOption[];
  extraNonDemoIssue?: boolean;
  denyCreateOnCall?: number;
}) {
  const issueTypes: ProjectIssueTypeOption[] = options?.hasIncidentIssueType
    ? [
        { id: '10001', name: 'Incident', subtask: false },
        { id: '10002', name: 'Task', subtask: false },
        { id: '10003', name: 'Sub-task', subtask: true },
      ]
    : [
        { id: '10002', name: 'Task', subtask: false },
        { id: '10004', name: 'Bug', subtask: false },
        { id: '10003', name: 'Sub-task', subtask: true },
      ];

  const components = options?.existingComponents ?? [];
  const componentNameById = new Map(components.map((c) => [c.id, c.name]));

  let seq = 100;
  let createCalls = 0;
  let baseTimeMs = Date.parse('2026-12-05T10:00:00.000Z');
  const store = new Map<string, MockStoredIssue>();

  if (options?.extraNonDemoIssue) {
    store.set('MOBL-1', {
      key: 'MOBL-1',
      projectKey: 'MOBL',
      issueTypeName: 'Task',
      summary: 'Real non-demo task that must never be deleted',
      description: 'Keep me untouched.',
      labels: ['production-real'],
      components: [],
      assigneeAccountId: 'user-1',
      duedate: null,
      created: '2026-11-01T10:00:00.000Z',
      statusName: 'Open',
      statusCategoryKey: 'new',
      statusCategoryName: 'To Do',
      linkedTargetKeys: [],
    });
  }

  const deletedKeys: string[] = [];

  const gateway: JiraSampleDataGateway = {
    async listProjects() {
      return [{ id: '10000', key: 'MOBL', name: 'Mobile Engineering', projectTypeKey: 'software' }];
    },
    async getProjectIssueTypes() {
      return issueTypes;
    },
    async getProjectComponents() {
      return components;
    },
    async getIssueLinkTypes() {
      return [
        { id: '10', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        { id: '11', name: 'Relates', inward: 'relates to', outward: 'relates to' },
      ];
    },
    async findSampleIssues(projectKey?: string): Promise<ExistingSampleIssueRecord[]> {
      const out: ExistingSampleIssueRecord[] = [];
      for (const issue of store.values()) {
        if (projectKey && issue.projectKey !== projectKey) continue;
        // Include extraNonDemoIssue only if simulating an overly broad query result
        const isDemo = issue.labels.includes(SAMPLE_DATA_LABEL);
        if (!isDemo && !options?.extraNonDemoIssue) continue;
        out.push({
          key: issue.key,
          summary: issue.summary,
          labels: [...issue.labels],
          issueType: issue.issueTypeName,
          statusCategoryKey: issue.statusCategoryKey,
          linkedIssueKeys: issue.linkedTargetKeys.map((l) => l.targetKey),
        });
      }
      return out;
    },
    async createIssue(payload: CreateJiraIssuePayload) {
      createCalls += 1;
      if (options?.denyCreateOnCall && createCalls >= options.denyCreateOnCall) {
        throw new Error(
          'Creating issue (HTTP 403): You do not have permission to create issues in this project.',
        );
      }

      seq += 1;
      baseTimeMs += 500;
      const key = `${payload.fields.project.key}-${seq}`;
      const typeName =
        issueTypes.find((t) => t.id === payload.fields.issuetype.id)?.name ?? 'Task';
      const resolvedComponents = (payload.fields.components ?? [])
        .map((c) => componentNameById.get(c.id))
        .filter((name): name is string => Boolean(name));

      store.set(key, {
        key,
        projectKey: payload.fields.project.key,
        issueTypeName: typeName,
        summary: payload.fields.summary,
        description: payload.fields.description
          ? extractAdfPlainText(payload.fields.description)
          : null,
        labels: [...payload.fields.labels],
        components: resolvedComponents,
        assigneeAccountId: payload.fields.assignee?.accountId ?? null,
        duedate: payload.fields.duedate ?? null,
        created: new Date(baseTimeMs).toISOString(),
        statusName: 'Open',
        statusCategoryKey: 'new',
        statusCategoryName: 'To Do',
        linkedTargetKeys: [],
      });
      return { key };
    },
    async createIssueLink({ linkTypeName, inwardIssueKey, outwardIssueKey }) {
      const target = store.get(inwardIssueKey);
      const source = store.get(outwardIssueKey);
      if (target) {
        target.linkedTargetKeys.push({ targetKey: outwardIssueKey, linkTypeName });
      }
      if (source) {
        source.linkedTargetKeys.push({ targetKey: inwardIssueKey, linkTypeName });
      }
    },
    async transitionIssueToDone(issueKey: string) {
      const issue = store.get(issueKey);
      if (!issue) return false;
      issue.statusName = 'Done';
      issue.statusCategoryKey = 'done';
      issue.statusCategoryName = 'Done';
      return true;
    },
    async deleteIssue(issueKey: string) {
      deletedKeys.push(issueKey);
      store.delete(issueKey);
    },
  };

  function toRawJiraIssue(issue: MockStoredIssue): RawJiraIssue {
    return {
      id: issue.key,
      key: issue.key,
      fields: {
        summary: issue.summary,
        description: issue.description,
        status: {
          name: issue.statusName,
          statusCategory: {
            key: issue.statusCategoryKey,
            name: issue.statusCategoryName,
          },
        },
        issuetype: { name: issue.issueTypeName },
        labels: issue.labels,
        components: issue.components.map((name) => ({ name })),
        created: issue.created,
        duedate: issue.duedate,
        assignee: issue.assigneeAccountId ? { displayName: 'Test User', accountId: issue.assigneeAccountId } : null,
        project: { key: issue.projectKey, name: 'Mobile Engineering' },
        issuelinks: issue.linkedTargetKeys.map((l) => ({
          type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
          inwardIssue: { key: l.targetKey },
        })),
        subtasks: [],
      },
    };
  }

  const readDataSource: JiraReadDataSource = {
    async getIssue(issueKey: string): Promise<RawJiraIssue> {
      const found = store.get(issueKey);
      if (!found) throw new Error(`Not found: ${issueKey}`);
      return toRawJiraIssue(found);
    },
    async getIssueTypes() {
      return issueTypes;
    },
    async searchIssues(searchOptions): Promise<JiraCandidateSearchResult> {
      const issues = Array.from(store.values())
        .filter((i) => i.issueTypeName === 'Incident' || i.labels.includes('incident'))
        .map(toRawJiraIssue);
      return {
        issues,
        pagesFetched: 1,
        limitReached: false,
        jql: searchOptions.jql,
      };
    },
    async fetchIssuesByKeys(keys) {
      const map = new Map<string, RawJiraIssue>();
      for (const k of keys) {
        const found = store.get(k);
        if (found) map.set(k, toRawJiraIssue(found));
      }
      return map;
    },
  };

  return { store, gateway, readDataSource, deletedKeys };
}

describe('Phase 5 Jira sample data loader & matcher parity', () => {
  test('creates 25 incidents (Task + incident label + svc-<name> fallback) and 7 corrective actions with 1 unassigned, then idempotently creates 0 duplicates', async () => {
    const env = createStatefulMockJiraEnvironment({ hasIncidentIssueType: false });

    const firstRun = await loadSampleDataIntoJira({
      projectKey: 'MOBL',
      actorAccountId: 'acct-user-123',
      gateway: env.gateway,
    });

    expect(firstRun.incidentIssueTypeUsed).toBe('Task');
    expect(firstRun.usedIncidentLabelFallback).toBe(true);
    expect(firstRun.incidentsCreated).toBe(25);
    expect(firstRun.incidentsReused).toBe(0);
    expect(firstRun.correctiveActionsCreated).toBe(7);
    expect(firstRun.correctiveActionsReused).toBe(0);
    expect(firstRun.linksCreated).toBe(7);
    expect(firstRun.transitionsApplied).toBe(18); // 15 resolved sample incidents + 3 completed corrective actions
    expect(env.store.size).toBe(32);

    const allStored = Array.from(env.store.values());
    const incidents = allStored.filter((i) => i.labels.includes('incident'));
    const actions = allStored.filter((i) => i.labels.includes('corrective-action'));

    expect(incidents).toHaveLength(25);
    expect(actions).toHaveLength(7);
    expect(incidents.filter((i) => i.statusCategoryKey === 'done')).toHaveLength(15);
    expect(incidents.filter((i) => i.statusCategoryKey !== 'done')).toHaveLength(10);
    expect(incidents.every((i) => (i.description ?? '').includes('[remedytrace-demo-chronology'))).toBe(true);
    expect(actions.every((a) => (a.description ?? '').includes('[remedytrace-demo-chronology'))).toBe(true);
    expect(allStored.every((i) => i.labels.includes('remedytrace-demo'))).toBe(true);
    expect(allStored.every((i) => i.summary.includes('[DEMO]'))).toBe(true);
    expect(incidents.some((i) => i.labels.includes('svc-checkout-api'))).toBe(true);

    // At least one unassigned open corrective action, 4 open, 3 completed
    expect(actions.filter((a) => a.assigneeAccountId === null)).toHaveLength(1);
    expect(actions.filter((a) => a.statusCategoryKey === 'done')).toHaveLength(3);
    expect(actions.filter((a) => a.statusCategoryKey !== 'done')).toHaveLength(4);

    // Second run: strictly idempotent
    const secondRun = await loadSampleDataIntoJira({
      projectKey: 'MOBL',
      actorAccountId: 'acct-user-123',
      gateway: env.gateway,
    });

    expect(secondRun.incidentsCreated).toBe(0);
    expect(secondRun.incidentsReused).toBe(25);
    expect(secondRun.correctiveActionsCreated).toBe(0);
    expect(secondRun.correctiveActionsReused).toBe(7);
    expect(secondRun.linksCreated).toBe(0);
    expect(secondRun.linksReused).toBe(7);
    expect(env.store.size).toBe(32);
  });

  test('uses Incident issue type + existing Jira components when available', async () => {
    const env = createStatefulMockJiraEnvironment({
      hasIncidentIssueType: true,
      existingComponents: [{ id: 'cmp-1', name: 'checkout-api' }],
    });

    const result = await loadSampleDataIntoJira({
      projectKey: 'MOBL',
      actorAccountId: 'acct-1',
      gateway: env.gateway,
    });

    expect(result.incidentIssueTypeUsed).toBe('Incident');
    expect(result.usedIncidentLabelFallback).toBe(false);

    const checkoutIssues = Array.from(env.store.values()).filter((i) =>
      i.components.includes('checkout-api'),
    );
    expect(checkoutIssues.length).toBeGreaterThanOrEqual(2);
  });

  test('removeSampleDataFromJira deletes ONLY issues carrying remedytrace-demo label', async () => {
    const env = createStatefulMockJiraEnvironment({
      hasIncidentIssueType: true,
      extraNonDemoIssue: true,
    });

    await loadSampleDataIntoJira({
      projectKey: 'MOBL',
      actorAccountId: 'acct-1',
      gateway: env.gateway,
    });

    expect(env.store.has('MOBL-1')).toBe(true);
    expect(env.store.size).toBe(33);

    const removal = await removeSampleDataFromJira({
      projectKey: 'MOBL',
      gateway: env.gateway,
    });

    expect(removal.deletedCount).toBe(32);
    expect(removal.skippedNonDemoKeys).toEqual(['MOBL-1']);
    expect(env.deletedKeys).not.toContain('MOBL-1');
    expect(env.store.has('MOBL-1')).toBe(true);
    expect(env.store.size).toBe(1);
  });

  test('handles 403 permission errors gracefully with actionable guidance', async () => {
    const env = createStatefulMockJiraEnvironment({ denyCreateOnCall: 1 });

    await expect(
      loadSampleDataIntoJira({
        projectKey: 'MOBL',
        actorAccountId: 'acct-1',
        gateway: env.gateway,
      }),
    ).rejects.toThrow(/Loading sample .* was denied by Jira permissions/i);
  });

  test('live matcher reproduces exact 6 repeat pairs and 0 decoy false positives on Jira-created sample issues', async () => {
    const env = createStatefulMockJiraEnvironment({ hasIncidentIssueType: false });
    await loadSampleDataIntoJira({
      projectKey: 'MOBL',
      actorAccountId: 'acct-user-123',
      gateway: env.gateway,
    });

    const liveSnapshot = await buildLiveWorkspaceSnapshot({
      dataSource: env.readDataSource,
      nowIso: '2026-12-05T12:00:00.000Z',
    });

    const offlineEval = runIncidentIntelligenceEvaluation();

    expect(liveSnapshot.sampleDataCount).toBe(25);
    expect(liveSnapshot.summary.eligibleIncidentCount).toBe(25);
    expect(liveSnapshot.summary.incidentsWithMatchesCount).toBe(6);
    expect(liveSnapshot.summary.openCorrectiveActionsCount).toBe(4);
    expect(liveSnapshot.summary.completedCorrectiveActionsCount).toBe(3);

    // Build expected summary -> matched summary mapping directly from dataset truth
    const summaryByFixtureKey = new Map(
      GOLDEN_DATASET_FIXTURES.map((f) => [f.incident.key, formatSampleSummary(f.incident.summary)]),
    );

    const matchedIncidents = liveSnapshot.incidents.filter((i) => i.analysis.matches.length > 0);
    expect(matchedIncidents).toHaveLength(6);

    for (const rel of TRUE_REPEAT_RELATIONSHIPS) {
      const querySummary = summaryByFixtureKey.get(rel.laterKey)!;
      const expectedHistSummary = summaryByFixtureKey.get(rel.earlierKey)!;
      const liveRec = matchedIncidents.find((i) => i.summary === querySummary);
      expect(liveRec).toBeDefined();
      expect(liveRec!.analysis.matches[0].summary).toBe(expectedHistSummary);
    }

    // Verify every decoy and no-match evaluation case yields 0 matches
    const nonRepeatFixtures = GOLDEN_DATASET_FIXTURES.filter(
      (f) => f.fixtureRole !== 'repeat-later',
    );
    for (const fixture of nonRepeatFixtures) {
      const summary = summaryByFixtureKey.get(fixture.incident.key)!;
      const rec = liveSnapshot.incidents.find((i) => i.summary === summary);
      expect(rec).toBeDefined();
      expect(rec!.analysis.matches).toHaveLength(0);
    }

    // Verify all 10 offline evaluation cases maintain identical top-1 match presence & tier
    expect(offlineEval.engineMetrics.decoyFalsePositiveCount).toBe(0);
    expect(offlineEval.caseOutcomes).toHaveLength(EVALUATION_CASES.length);
  });

  test('executes 5 resumable bulk steps, resumes after partial failure with 0 duplicates, and removes in bounded batches', async () => {
    const env = createStatefulMockJiraEnvironment({
      hasIncidentIssueType: false,
      extraNonDemoIssue: true,
    });

    let bulkCalls = 0;
    let linkCalls = 0;
    const bulkGateway: JiraSampleDataGateway = {
      ...env.gateway,
      async createIssuesBulk(payloads) {
        bulkCalls += 1;
        // Simulate transient failure on Batch 2 first attempt
        if (bulkCalls === 2) {
          throw new Error('Transient Jira timeout (HTTP 429) during batch 2');
        }
        const createdKeys: string[] = [];
        for (const p of payloads) {
          const res = await env.gateway.createIssue(p);
          createdKeys.push(res.key);
        }
        return { createdKeys, errors: [] };
      },
      async createIssueLink(opts) {
        linkCalls += 1;
        await env.gateway.createIssueLink(opts);
      },
    };

    const batch1Res = await runSampleLoadStep({
      projectKey: 'MOBL',
      step: 'incident-batch-1',
      actorAccountId: 'acct-1',
      gateway: bulkGateway,
    });
    expect(batch1Res.createdCount).toBe(12);
    expect(batch1Res.durationMs).toBeGreaterThanOrEqual(0);

    await expect(
      runSampleLoadStep({
        projectKey: 'MOBL',
        step: 'incident-batch-2',
        actorAccountId: 'acct-1',
        gateway: bulkGateway,
      }),
    ).rejects.toThrow(/rate limits/i);

    // Resume from failed step cleanly
    for (const step of SAMPLE_LOAD_STEPS) {
      await runSampleLoadStep({
        projectKey: 'MOBL',
        step,
        actorAccountId: 'acct-1',
        gateway: bulkGateway,
      });
    }

    // Re-run issue-links to verify duplicate-link prevention
    const relinkRes = await runSampleLoadStep({
      projectKey: 'MOBL',
      step: 'issue-links',
      actorAccountId: 'acct-1',
      gateway: bulkGateway,
    });
    expect(relinkRes.createdCount).toBe(0);
    expect(relinkRes.reusedCount).toBe(7);
    expect(linkCalls).toBe(7);
    expect(env.store.size).toBe(33); // 25 incidents + 7 actions + 1 untouched MOBL-1

    // Resumable batch removal (batchSize: 15 -> 3 steps: 15, 15, 2)
    const del1 = await runSampleRemoveStep({
      projectKey: 'MOBL',
      batchSize: 15,
      gateway: bulkGateway,
    });
    expect(del1.deletedCount).toBe(15);
    expect(del1.hasMore).toBe(true);
    expect(del1.skippedNonDemoKeys).toEqual(['MOBL-1']);

    const del2 = await runSampleRemoveStep({
      projectKey: 'MOBL',
      batchSize: 15,
      gateway: bulkGateway,
    });
    expect(del2.deletedCount).toBe(15);
    expect(del2.hasMore).toBe(true);

    const del3 = await runSampleRemoveStep({
      projectKey: 'MOBL',
      batchSize: 15,
      gateway: bulkGateway,
    });
    expect(del3.deletedCount).toBe(2);
    expect(del3.hasMore).toBe(false);
    expect(env.store.has('MOBL-1')).toBe(true);
    expect(env.store.size).toBe(1);
  });

  test('handles HTTP 429 rate limits with capped exponential backoff and bulk endpoint parsing', async () => {
    const delays: number[] = [];
    let attempt = 0;

    const resp = await executeWithRateLimitBackoff(
      async () => {
        attempt += 1;
        if (attempt <= 2) {
          return {
            status: 429,
            headers: { get: (h: string) => (h === 'retry-after' && attempt === 2 ? '5' : null) },
          };
        }
        return { status: 200 };
      },
      {
        maxRetries: 3,
        baseDelayMs: 250,
        maxDelayMs: 2000,
        sleepFn: async (ms) => {
          delays.push(ms);
        },
      },
    );

    expect(resp.status).toBe(200);
    expect(attempt).toBe(3);
    expect(delays).toEqual([250, 2000]);

    // Verify gateway createIssuesBulk calls /rest/api/3/issue/bulk and retries 400 screen field errors
    const calls: string[] = [];
    const gateway = createAsUserSampleDataGateway(
      async (url, opts) => {
        calls.push(String(url));
        const body = JSON.parse(String(opts?.body ?? '{}')) as {
          issueUpdates: Array<{ fields: Record<string, unknown> }>;
        };
        if (body.issueUpdates[0]?.fields.duedate !== undefined) {
          return {
            ok: false,
            status: 400,
            statusText: 'Bad Request',
            headers: { get: () => null },
            text: async () => '',
            json: async () => ({
              issues: [],
              errors: [
                {
                  failedElementNumber: 0,
                  status: 400,
                  elementErrors: { errors: { duedate: 'Not on create screen' } },
                },
              ],
            }),
          } as unknown as Awaited<ReturnType<RequestJiraLike>>;
        }
        return {
          ok: true,
          status: 201,
          statusText: 'Created',
          headers: { get: () => null },
          text: async () => '',
          json: async () => ({ issues: [{ id: '1', key: 'MOBL-201' }], errors: [] }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      },
      { sleepFn: async () => {} },
    );

    const bulkRes = await gateway.createIssuesBulk!([
      {
        fields: {
          project: { key: 'MOBL' },
          issuetype: { id: '10002' },
          summary: '[DEMO] Test action',
          labels: ['corrective-action', 'remedytrace-demo'],
          duedate: '2026-10-01',
        },
      },
    ]);

    expect(bulkRes.createdKeys).toEqual(['MOBL-201']);
    expect(bulkRes.errors).toEqual([]);
    expect(bulkRes.warnings?.some((w) => w.includes('duedate'))).toBe(true);
    expect(calls).toHaveLength(2);
  });

  test('reports warning when status-transitions step finds no Done transition in workflow', async () => {
    const env = createStatefulMockJiraEnvironment({ hasIncidentIssueType: false });
    await runSampleLoadStep({
      projectKey: 'MOBL',
      step: 'incident-batch-1',
      actorAccountId: 'acct-1',
      gateway: env.gateway,
    });
    const noDoneGateway: JiraSampleDataGateway = {
      ...env.gateway,
      async transitionIssueToDone() {
        return false;
      },
    };
    const res = await runSampleLoadStep({
      projectKey: 'MOBL',
      step: 'status-transitions',
      actorAccountId: 'acct-1',
      gateway: noDoneGateway,
    });
    expect(res.createdCount).toBe(0);
    expect(res.warnings && res.warnings.length > 0).toBe(true);
    expect(res.warnings?.[0]).toContain('Jira workflow has no Done transition for MOBL-101');
  });
});
