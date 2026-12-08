import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  executeDraftEscalation,
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '../src/actions/incident-actions';
import { buildEscalationIssueSignature } from '../src/core/escalation-signature';
import {
  DEFAULT_MATCHING_CONFIG,
  GOLDEN_DATASET_FIXTURES,
  extractAdfPlainText,
} from '../src/core/incident-intelligence';
import type { JiraCandidateSearchResult, JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';
import { createAsUserJiraDataSource } from '../src/jira/incident-client';
import {
  SAMPLE_LOAD_STEPS,
  runSampleLoadStep,
  type CreateJiraIssuePayload,
  type ExistingSampleIssueRecord,
  type JiraSampleDataGateway,
} from '../src/core/sample-data-loader';

interface StoredSam1Issue {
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
  issuelinks: Array<{
    linkTypeName: string;
    direction: 'inward' | 'outward';
    targetKey: string;
  }>;
}

async function createSam1Environment(options?: {
  withExistingEscalationSam143?: boolean;
  failEscalationLookup?: boolean;
}) {
  // Sequence starts at 10 so sample batch yields SAM1-11..SAM1-42 matching production SAM1 numbering:
  // SAM1-15 = FIXTURE-05, SAM1-29 = FIXTURE-25, SAM1-34 = FIXTURE-17, SAM1-36 = DEMO-ACT-01, SAM1-39 = DEMO-ACT-04.
  let seq = 10;
  let baseCreatedMs = Date.parse('2026-12-05T10:00:00.000Z');
  const store = new Map<string, StoredSam1Issue>();

  const issueTypes = [
    { id: '10002', name: 'Task', subtask: false },
    { id: '10003', name: 'Sub-task', subtask: true },
  ];

  const toRaw = (issue: StoredSam1Issue): RawJiraIssue => ({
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
      assignee: issue.assigneeAccountId
        ? { displayName: 'Owner', accountId: issue.assigneeAccountId }
        : null,
      project: { key: issue.projectKey, name: 'SAM1 Project' },
      issuelinks: issue.issuelinks.map((l) =>
        l.direction === 'inward'
          ? {
              type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
              inwardIssue: { key: l.targetKey },
            }
          : {
              type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
              outwardIssue: { key: l.targetKey },
            },
      ),
      subtasks: [],
    },
  });

  const gateway: JiraSampleDataGateway = {
    async listProjects() {
      return [{ id: '1', key: 'SAM1', name: 'SAM1 Project', projectTypeKey: 'software' }];
    },
    async getProjectIssueTypes() {
      return issueTypes;
    },
    async getProjectComponents() {
      return [];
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
      const outward = store.get(outwardIssueKey);
      const inward = store.get(inwardIssueKey);
      if (outward) {
        outward.issuelinks.push({ linkTypeName, direction: 'inward', targetKey: inwardIssueKey });
      }
      if (inward) {
        inward.issuelinks.push({ linkTypeName, direction: 'outward', targetKey: outwardIssueKey });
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

  const nowIso = '2026-12-05T12:00:00.000Z';
  for (const step of SAMPLE_LOAD_STEPS) {
    await runSampleLoadStep({
      projectKey: 'SAM1',
      step,
      actorAccountId: 'acct-1',
      gateway,
      nowIso,
    });
  }

  if (options?.withExistingEscalationSam143) {
    const signature = buildEscalationIssueSignature('SAM1-34', 'SAM1-15');
    store.set('SAM1-43', {
      key: 'SAM1-43',
      projectKey: 'SAM1',
      issueTypeName: 'Task',
      summary: '[SIMULATED SAMPLE] Escalation: SAM1-34 resembles SAM1-15 with unfinished corrective action',
      description: `Escalation tracking unfinished remediation from SAM1-15.\nCurrent Incident: SAM1-34\nMatched Earlier Incident: SAM1-15\nUnfinished Corrective Actions: SAM1-39\n${signature}`,
      labels: ['remedytrace-escalation', 'remedytrace-simulated-sample'],
      components: [],
      assigneeAccountId: null,
      duedate: null,
      created: '2026-12-06T08:00:00.000Z',
      statusName: 'To Do',
      statusCategoryKey: 'new',
      statusCategoryName: 'To Do',
      issuelinks: [
        { linkTypeName: 'Relates', direction: 'outward', targetKey: 'SAM1-34' },
        { linkTypeName: 'Relates', direction: 'outward', targetKey: 'SAM1-15' },
        { linkTypeName: 'Relates', direction: 'outward', targetKey: 'SAM1-39' },
      ],
    });
    store.get('SAM1-34')!.issuelinks.push({
      linkTypeName: 'Relates',
      direction: 'inward',
      targetKey: 'SAM1-43',
    });
    store.get('SAM1-15')!.issuelinks.push({
      linkTypeName: 'Relates',
      direction: 'inward',
      targetKey: 'SAM1-43',
    });
    store.get('SAM1-39')!.issuelinks.push({
      linkTypeName: 'Relates',
      direction: 'inward',
      targetKey: 'SAM1-43',
    });
  }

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
      if (options?.failEscalationLookup && opts.jql.includes('remedytrace-escalation')) {
        throw new Error('HTTP 503 Jira escalation JQL search unavailable');
      }
      const issues = Array.from(store.values())
        .filter((i) =>
          opts.jql.includes('remedytrace-escalation')
            ? i.labels.includes('remedytrace-escalation')
            : i.labels.includes('incident'),
        )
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

  return { store, dataSource };
}

describe('SAM1 Rovo Agent threshold transparency & existing escalation audit', () => {
  test('verifies fixture key layout in SAM1 (SAM1-15, SAM1-29, SAM1-34, SAM1-36, SAM1-39)', async () => {
    const { store } = await createSam1Environment();
    const fixture17 = GOLDEN_DATASET_FIXTURES.find((f) => f.incident.key === 'FIXTURE-17')!;
    const fixture05 = GOLDEN_DATASET_FIXTURES.find((f) => f.incident.key === 'FIXTURE-05')!;
    const fixture25 = GOLDEN_DATASET_FIXTURES.find((f) => f.incident.key === 'FIXTURE-25')!;

    expect(store.get('SAM1-15')?.summary).toBe(
      `[DEMO] ${fixture05.incident.summary.replace(/^\[FIXTURE\]\s*/i, '')}`,
    );
    expect(store.get('SAM1-29')?.summary).toBe(
      `[DEMO] ${fixture25.incident.summary.replace(/^\[FIXTURE\]\s*/i, '')}`,
    );
    expect(store.get('SAM1-34')?.summary).toBe(
      `[DEMO] ${fixture17.incident.summary.replace(/^\[FIXTURE\]\s*/i, '')}`,
    );
    expect(store.get('SAM1-36')?.labels).toContain('corrective-action');
    expect(store.get('SAM1-39')?.labels).toContain('corrective-action');
  });

  test('SAM1-34 matches SAM1-15 with Strong score 0.6596, detects SAM1-43, and returns authoritative thresholds across all Rovo actions', async () => {
    const { dataSource } = await createSam1Environment({ withExistingEscalationSam143: true });

    const findRes = (await executeFindSimilarIncidents({ issueKey: 'SAM1-34' }, dataSource)) as {
      ok: boolean;
      analysisStatus: string;
      evaluatedCandidateCount: number;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalationLookupError: string | null;
      existingEscalation: {
        issueKey: string;
        summary: string;
        status: string | null;
        earlierIncidentKey: string;
        linkedIncidentKeys: string[];
        linkedCorrectiveActionKeys: string[];
      } | null;
      matches: Array<{
        historicalIssueKey: string;
        tier: string;
        similarityScore: number;
        evidenceReasons: string[];
        contributingFields: string[];
      }>;
      limitations: string[];
    };

    expect(findRes.ok).toBe(true);
    expect(findRes.analysisStatus).toBe('matched');
    expect(findRes.evaluatedCandidateCount).toBe(19);
    expect(findRes.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(findRes.matches[0]).toMatchObject({
      historicalIssueKey: 'SAM1-15',
      tier: 'Strong',
      similarityScore: 0.6596,
    });
    expect(findRes.matches[0].contributingFields).toContain('labels');
    expect(findRes.matches[0].contributingFields).not.toContain('components');
    expect(
      findRes.matches[0].evidenceReasons.some((r) =>
        r.includes('svc-payments-gateway') && r.includes('Jira components field is empty'),
      ),
    ).toBe(true);
    expect(
      findRes.limitations.some((l) =>
        l.includes('Jira components field is empty; using svc-* label fallback'),
      ),
    ).toBe(true);

    expect(findRes.existingEscalationStatus).toBe('found');
    expect(findRes.existingEscalationLookupError).toBeNull();
    expect(findRes.existingEscalation).toMatchObject({
      issueKey: 'SAM1-43',
      status: 'To Do',
      earlierIncidentKey: 'SAM1-15',
      linkedIncidentKeys: ['SAM1-34', 'SAM1-15'],
      linkedCorrectiveActionKeys: ['SAM1-39'],
    });
    expect(findRes.existingEscalation?.summary).toContain('SAM1-34');

    const actionsRes = (await executeGetLinkedCorrectiveActions(
      { issueKey: 'SAM1-34' },
      dataSource,
    )) as {
      ok: boolean;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalation: { issueKey: string } | null;
      linkedActions: Array<{ actionKey: string; isUnfinished: boolean }>;
    };
    expect(actionsRes.ok).toBe(true);
    expect(actionsRes.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(actionsRes.existingEscalationStatus).toBe('found');
    expect(actionsRes.existingEscalation?.issueKey).toBe('SAM1-43');
    expect(actionsRes.linkedActions.some((a) => a.actionKey === 'SAM1-39' && a.isUnfinished)).toBe(
      true,
    );

    const summaryRes = (await executeSummarizeRemediationEvidence(
      { issueKey: 'SAM1-34' },
      dataSource,
    )) as {
      ok: boolean;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalation: {
        issueKey: string;
        linkedIncidentKeys: string[];
        linkedCorrectiveActionKeys: string[];
      } | null;
    };
    expect(summaryRes.ok).toBe(true);
    expect(summaryRes.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(summaryRes.existingEscalationStatus).toBe('found');
    expect(summaryRes.existingEscalation?.issueKey).toBe('SAM1-43');
    expect(summaryRes.existingEscalation?.linkedIncidentKeys).toEqual(['SAM1-34', 'SAM1-15']);
    expect(summaryRes.existingEscalation?.linkedCorrectiveActionKeys).toEqual(['SAM1-39']);
  });

  test('draft_escalation prevents duplicate escalation drafting when SAM1-43 already exists', async () => {
    const { dataSource } = await createSam1Environment({ withExistingEscalationSam143: true });

    const draftBlocked = (await executeDraftEscalation({ issueKey: 'SAM1-34' }, dataSource)) as {
      ok: boolean;
      draftCreated: boolean;
      duplicatePrevented: boolean;
      writePerformed: boolean;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalation: {
        issueKey: string;
        summary: string;
        status: string | null;
        linkedIncidentKeys: string[];
        linkedCorrectiveActionKeys: string[];
      } | null;
      draft: unknown;
      title: string | null;
      body: string | null;
      message: string;
    };

    expect(draftBlocked.ok).toBe(true);
    expect(draftBlocked.draftCreated).toBe(false);
    expect(draftBlocked.duplicatePrevented).toBe(true);
    expect(draftBlocked.writePerformed).toBe(false);
    expect(draftBlocked.draft).toBeNull();
    expect(draftBlocked.title).toBeNull();
    expect(draftBlocked.body).toBeNull();
    expect(draftBlocked.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(draftBlocked.existingEscalationStatus).toBe('found');
    expect(draftBlocked.existingEscalation).toMatchObject({
      issueKey: 'SAM1-43',
      status: 'To Do',
      linkedIncidentKeys: ['SAM1-34', 'SAM1-15'],
      linkedCorrectiveActionKeys: ['SAM1-39'],
    });
    expect(draftBlocked.message).toContain('SAM1-43');
    expect(draftBlocked.message).toContain('duplicate');
  });

  test('distinguishes none-found vs lookup-failed for existing escalation verification', async () => {
    const cleanEnv = await createSam1Environment({ withExistingEscalationSam143: false });
    const cleanRes = (await executeFindSimilarIncidents(
      { issueKey: 'SAM1-34' },
      cleanEnv.dataSource,
    )) as {
      ok: boolean;
      existingEscalationStatus: string;
      existingEscalationLookupError: string | null;
      existingEscalation: unknown;
    };
    expect(cleanRes.ok).toBe(true);
    expect(cleanRes.existingEscalationStatus).toBe('none-found');
    expect(cleanRes.existingEscalationLookupError).toBeNull();
    expect(cleanRes.existingEscalation).toBeNull();

    const failedEnv = await createSam1Environment({
      withExistingEscalationSam143: false,
      failEscalationLookup: true,
    });
    const failedRes = (await executeFindSimilarIncidents(
      { issueKey: 'SAM1-34' },
      failedEnv.dataSource,
    )) as {
      ok: boolean;
      existingEscalationStatus: string;
      existingEscalationLookupError: string | null;
      existingEscalation: unknown;
    };
    expect(failedRes.ok).toBe(true);
    expect(failedRes.existingEscalationStatus).toBe('lookup-failed');
    expect(failedRes.existingEscalationLookupError).toContain('503');
    expect(failedRes.existingEscalation).toBeNull();
  });

  test('SAM1-29 returns no reliable match with authoritative thresholds and none-found escalation status', async () => {
    const { dataSource } = await createSam1Environment({ withExistingEscalationSam143: true });

    const res29 = (await executeFindSimilarIncidents({ issueKey: 'SAM1-29' }, dataSource)) as {
      ok: boolean;
      eligible: boolean;
      analysisStatus: string;
      resultCategory: string;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalation: unknown;
      matches: unknown[];
    };

    expect(res29.ok).toBe(true);
    expect(res29.eligible).toBe(true);
    expect(res29.analysisStatus).toBe('no-match');
    expect(res29.resultCategory).toBe('insufficient-evidence');
    expect(res29.matches).toEqual([]);
    expect(res29.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(res29.existingEscalationStatus).toBe('none-found');
    expect(res29.existingEscalation).toBeNull();
  });

  test('SAM1-36 is excluded before similarity matching as non-incident with authoritative thresholds', async () => {
    const { dataSource } = await createSam1Environment({ withExistingEscalationSam143: true });

    const res36 = (await executeFindSimilarIncidents({ issueKey: 'SAM1-36' }, dataSource)) as {
      ok: boolean;
      eligible: boolean;
      analysisStatus: string;
      resultCategory: string;
      evaluatedCandidateCount: number;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      matches: unknown[];
    };

    expect(res36.ok).toBe(true);
    expect(res36.eligible).toBe(false);
    expect(res36.analysisStatus).toBe('not-eligible');
    expect(res36.resultCategory).toBe('not-incident');
    expect(res36.evaluatedCandidateCount).toBe(0);
    expect(res36.matches).toEqual([]);
    expect(res36.thresholds).toEqual({
      possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
      strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
    });
    expect(res36.existingEscalationStatus).toBe('none-found');
  });

  test('manifest.yml instructs Rovo Agent to report configured thresholds and existing escalations without suggesting duplicates', () => {
    const manifestText = fs.readFileSync(path.resolve(__dirname, '../manifest.yml'), 'utf8');
    expect(manifestText).toContain('thresholds.possible and thresholds.strong');
    expect(manifestText).toContain('existingEscalationStatus');
    expect(manifestText).toContain('do NOT suggest creating or drafting a duplicate escalation');
    expect(manifestText).toContain('lookup-failed');
  });

  test('createAsUserJiraDataSource requests issuelinks, discovers SAM1-43 over Jira REST API, and reports lookup-failed on 503', async () => {
    const { store } = await createSam1Environment({ withExistingEscalationSam143: true });
    const observedBatchFields: string[][] = [];
    let simulateEscalationSearchOutage = false;

    const projectByKey = (key: string) => store.get(key.toUpperCase());
    const pickFields = (issue: StoredSam1Issue, fields?: string[]): RawJiraIssue => {
      const full: Record<string, unknown> = {
        summary: issue.summary,
        description:
          issue.description === null
            ? null
            : {
                type: 'doc',
                version: 1,
                content: [{ type: 'paragraph', content: [{ type: 'text', text: issue.description }] }],
              },
        status: {
          name: issue.statusName,
          statusCategory: { key: issue.statusCategoryKey, name: issue.statusCategoryName },
        },
        issuetype: { name: issue.issueTypeName },
        labels: issue.labels,
        components: issue.components.map((name) => ({ name })),
        created: issue.created,
        duedate: issue.duedate,
        assignee: issue.assigneeAccountId
          ? { displayName: 'Owner', accountId: issue.assigneeAccountId }
          : null,
        project: { key: issue.projectKey, name: 'SAM1 Project' },
        issuelinks: issue.issuelinks.map((l) =>
          l.direction === 'inward'
            ? {
                type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
                inwardIssue: { key: l.targetKey },
              }
            : {
                type: { name: l.linkTypeName, inward: l.linkTypeName, outward: l.linkTypeName },
                outwardIssue: { key: l.targetKey },
              },
        ),
        subtasks: [],
      };
      const filtered: Record<string, unknown> = {};
      for (const f of fields ?? Object.keys(full)) {
        if (f in full) filtered[f] = full[f];
      }
      return { id: issue.key, key: issue.key, fields: filtered } as RawJiraIssue;
    };

    const jsonResponse = (body: unknown, status = 200) => ({
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    const dataSource = createAsUserJiraDataSource(async (url, init) => {
      const pathStr = String((url as { value?: string }).value ?? url);
      if (pathStr === '/rest/api/3/issuetype') {
        return jsonResponse([
          { id: '10002', name: 'Task', subtask: false },
          { id: '10003', name: 'Sub-task', subtask: true },
        ]);
      }
      if (pathStr.startsWith('/rest/api/3/issue/')) {
        const [issuePart, queryPart = ''] = pathStr.replace('/rest/api/3/issue/', '').split('?');
        const issue = projectByKey(issuePart);
        if (!issue) return jsonResponse({ errorMessages: ['Not found'] }, 404);
        const params = new URLSearchParams(queryPart);
        const fields = (params.get('fields') ?? '').split(',').filter(Boolean);
        expect(fields).toContain('issuelinks');
        return jsonResponse(pickFields(issue, fields));
      }
      if (pathStr === '/rest/api/3/search/jql') {
        const body = JSON.parse(init?.body ?? '{}') as { jql: string; fields?: string[] };
        if (body.fields) observedBatchFields.push(body.fields);
        if (simulateEscalationSearchOutage && body.jql.includes('SAM1-43')) {
          return jsonResponse({ errorMessages: ['Service unavailable'] }, 503);
        }
        if (simulateEscalationSearchOutage && body.jql.includes('remedytrace-escalation')) {
          return jsonResponse({ errorMessages: ['Service unavailable'] }, 503);
        }
        if (body.jql.startsWith('issueKey in (')) {
          const keys = Array.from(body.jql.matchAll(/"([A-Z0-9_-]+)"/g)).map((m) => m[1]);
          const issues = keys
            .map((k) => projectByKey(k))
            .filter((x): x is StoredSam1Issue => Boolean(x))
            .map((i) => pickFields(i, body.fields));
          return jsonResponse({ isLast: true, issues });
        }
        const issues = Array.from(store.values())
          .filter((i) =>
            body.jql.includes('remedytrace-escalation')
              ? i.labels.includes('remedytrace-escalation')
              : i.labels.includes('incident'),
          )
          .map((i) => pickFields(i, body.fields));
        return jsonResponse({ isLast: true, issues });
      }
      return jsonResponse({}, 404);
    });

    const draftRes = (await executeDraftEscalation({ issueKey: 'SAM1-34' }, dataSource)) as {
      ok: boolean;
      draftCreated: boolean;
      duplicatePrevented: boolean;
      writePerformed: boolean;
      thresholds: { possible: number; strong: number };
      existingEscalationStatus: string;
      existingEscalation: {
        issueKey: string;
        linkedIncidentKeys: string[];
        linkedCorrectiveActionKeys: string[];
      } | null;
    };

    expect(draftRes.ok).toBe(true);
    expect(draftRes.draftCreated).toBe(false);
    expect(draftRes.duplicatePrevented).toBe(true);
    expect(draftRes.writePerformed).toBe(false);
    expect(draftRes.thresholds).toEqual({ possible: 0.36, strong: 0.54 });
    expect(draftRes.existingEscalationStatus).toBe('found');
    expect(draftRes.existingEscalation?.issueKey).toBe('SAM1-43');
    expect(draftRes.existingEscalation?.linkedIncidentKeys).toEqual(['SAM1-34', 'SAM1-15']);
    expect(draftRes.existingEscalation?.linkedCorrectiveActionKeys).toEqual(['SAM1-39']);
    expect(observedBatchFields.some((f) => f.includes('issuelinks'))).toBe(true);

    // Simulate HTTP 503 on escalation batch & fallback queries with fresh dataSource
    simulateEscalationSearchOutage = true;
    // Remove direct SAM1-15 -> SAM1-43 cache hits by testing via SAM1-43 outage
    const outageSource = createAsUserJiraDataSource(async (url, init) => {
      const pathStr = String((url as { value?: string }).value ?? url);
      if (pathStr === '/rest/api/3/issuetype') {
        return jsonResponse([{ id: '10002', name: 'Task', subtask: false }]);
      }
      if (pathStr.startsWith('/rest/api/3/issue/SAM1-34')) {
        return jsonResponse(pickFields(projectByKey('SAM1-34')!));
      }
      if (pathStr === '/rest/api/3/search/jql') {
        const body = JSON.parse(init?.body ?? '{}') as { jql: string; fields?: string[] };
        if (body.jql.includes('SAM1-43') || body.jql.includes('remedytrace-escalation')) {
          return jsonResponse({ errorMessages: ['Service unavailable'] }, 503);
        }
        if (body.jql.startsWith('issueKey in (')) {
          const keys = Array.from(body.jql.matchAll(/"([A-Z0-9_-]+)"/g)).map((m) => m[1]);
          const issues = keys
            .map((k) => projectByKey(k))
            .filter((x): x is StoredSam1Issue => Boolean(x))
            .map((i) => pickFields(i, body.fields));
          return jsonResponse({ isLast: true, issues });
        }
        const issues = Array.from(store.values())
          .filter((i) => i.labels.includes('incident'))
          .map((i) => pickFields(i, body.fields));
        return jsonResponse({ isLast: true, issues });
      }
      return jsonResponse({}, 404);
    });

    // Drop SAM1-15 -> SAM1-43 link on SAM1-15 in outage test so SAM1-43 isn't pre-cached as a historical action
    store.get('SAM1-15')!.issuelinks = store
      .get('SAM1-15')!
      .issuelinks.filter((l) => l.targetKey !== 'SAM1-43');

    const outageRes = (await executeFindSimilarIncidents({ issueKey: 'SAM1-34' }, outageSource)) as {
      ok: boolean;
      existingEscalationStatus: string;
      existingEscalationLookupError: string | null;
      existingEscalation: unknown;
    };
    expect(outageRes.ok).toBe(true);
    expect(outageRes.existingEscalationStatus).toBe('lookup-failed');
    expect(outageRes.existingEscalationLookupError).toContain('503');
    expect(outageRes.existingEscalation).toBeNull();
  });
});
