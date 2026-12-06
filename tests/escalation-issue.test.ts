import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  executeCreateEscalationIssue,
  prepareEscalationIssueDraft,
  selectSafeEscalationIssueType,
  type JiraEscalationGateway,
} from '../src/core/escalation-issue';
import { createAsUserJiraEscalationGateway } from '../src/jira/incident-client';
import type { JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';
import type { RequestJiraLike } from '../src/jira/jira-discovery-client';

function createEscalationScenarioDataSource(options?: {
  onlyCompletedActions?: boolean;
  ineligibleKey?: string;
  sampleViaLabelOnly?: boolean;
  sampleViaPrefixOnly?: boolean;
}): JiraReadDataSource {
  const issues = new Map<string, RawJiraIssue>([
    [
      'APP-10',
      {
        key: 'APP-10',
        fields: {
          summary: options?.sampleViaPrefixOnly
            ? '[DEMO] Checkout confirmation failing with HikariPool-1 starvation'
            : 'Checkout confirmation failing with HikariPool-1 connection starvation',
          description:
            'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout on inventory_reservations.',
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          issuetype: { name: 'Incident' },
          labels: options?.sampleViaLabelOnly
            ? ['incident', 'remedytrace-demo', 'postgres-pool']
            : ['incident', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-10-12T08:00:00.000Z',
          project: { key: 'APP', name: 'App' },
          issuelinks: [
            {
              type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { key: options?.onlyCompletedActions ? 'APP-13' : 'APP-12' },
            },
          ],
          subtasks: [],
        },
      },
    ],
    [
      'APP-11',
      {
        key: 'APP-11',
        fields: {
          summary: options?.sampleViaPrefixOnly
            ? '[DEMO] Orders timing out in checkout during peak surge'
            : 'Orders timing out in checkout during peak surge',
          description:
            'Customers hit request timeouts finalizing purchases because Postgres sessions wait on inventory_reservations locks and HikariPool-1 runs dry.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Incident' },
          labels: options?.sampleViaLabelOnly
            ? ['incident', 'remedytrace-demo', 'postgres-pool']
            : ['incident', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-12-01T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
    [
      'APP-12',
      {
        key: 'APP-12',
        fields: {
          summary: 'Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
          description: 'Open remediation action.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action'],
          assignee: null,
          duedate: '2026-10-01',
          created: '2026-10-13T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
        },
      },
    ],
    [
      'APP-13',
      {
        key: 'APP-13',
        fields: {
          summary: 'Completed read replica alert threshold update',
          description: 'Done action.',
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action'],
          assignee: { displayName: 'Alex Kim' },
          duedate: '2026-10-15',
          created: '2026-10-13T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
        },
      },
    ],
    [
      'APP-99',
      {
        key: 'APP-99',
        fields: {
          summary: 'Regular product backlog task',
          description: 'Not an incident.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['backlog'],
          components: [],
          created: '2026-12-01T00:00:00.000Z',
          project: { key: 'APP', name: 'App' },
        },
      },
    ],
  ]);

  return {
    async getIssue(key) {
      const found = issues.get(key.trim().toUpperCase());
      if (!found) throw new Error(`HTTP 404 DOWNSTREAM_NOT_FOUND: ${key}`);
      return found;
    },
    async getIssueTypes() {
      return [
        { id: '10001', name: 'Incident', subtask: false },
        { id: '10002', name: 'Task', subtask: false },
      ];
    },
    async searchIssues(opts) {
      return {
        issues: [issues.get('APP-10')!, issues.get('APP-11')!],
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

describe('Phase 11 guarded Jira escalation issue creation', () => {
  test('never selects Incident or Sub-task issue types when resolving escalation type from project configuration', () => {
    const safeType = selectSafeEscalationIssueType([
      { id: '10001', name: 'Incident', subtask: false },
      { id: '10005', name: '[System] Incident', subtask: false },
      { id: '10003', name: 'Sub-task', subtask: true },
      { id: '10004', name: 'Bug', subtask: false },
    ]);
    expect(safeType).toEqual({ id: '10004', name: 'Bug', subtask: false });

    const noSafeType = selectSafeEscalationIssueType([
      { id: '10001', name: 'Incident', subtask: false },
      { id: '10003', name: 'Sub-task', subtask: true },
    ]);
    expect(noSafeType).toBeNull();
  });

  test('rejects ineligible incidents, completed-only actions, and cross-project targets with zero writes', async () => {
    const createIssue = jest.fn();
    const createIssueLink = jest.fn();
    const findExistingEscalation = jest.fn();
    const gateway: JiraEscalationGateway = {
      getProjectIssueTypes: jest.fn().mockResolvedValue([
        { id: '10001', name: 'Incident', subtask: false },
        { id: '10002', name: 'Task', subtask: false },
      ]),
      getIssueLinkTypes: jest.fn().mockResolvedValue([
        { id: '1', name: 'Relates', inward: 'relates to', outward: 'relates to' },
      ]),
      findExistingEscalation,
      createIssue,
      createIssueLink,
    };

    // 1. Ineligible task APP-99
    const ineligible = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-99',
      dataSource: createEscalationScenarioDataSource(),
      escalationGateway: gateway,
    });
    expect(ineligible).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });

    // 2. Completed corrective action only (APP-13)
    const completedOnly = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-11',
      dataSource: createEscalationScenarioDataSource({ onlyCompletedActions: true }),
      escalationGateway: gateway,
    });
    expect(completedOnly).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });

    // 3. Cross-project request rejected
    const crossProject = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-11',
      requestedProjectKey: 'OTHERPROJ',
      dataSource: createEscalationScenarioDataSource(),
      escalationGateway: gateway,
    });
    expect(crossProject).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });
    expect((crossProject as { error: string }).error).toContain('cross-project');

    expect(findExistingEscalation).not.toHaveBeenCalled();
    expect(createIssue).not.toHaveBeenCalled();
    expect(createIssueLink).not.toHaveBeenCalled();
  });

  test('always marks sample data visibly when detected via remedytrace-demo label or [DEMO] prefix', async () => {
    const gw: JiraEscalationGateway = {
      getProjectIssueTypes: jest.fn().mockResolvedValue([
        { id: '10001', name: 'Incident', subtask: false },
        { id: '10002', name: 'Task', subtask: false },
      ]),
      getIssueLinkTypes: jest.fn().mockResolvedValue([
        { id: '1', name: 'Relates', inward: 'relates to', outward: 'relates to' },
      ]),
      findExistingEscalation: jest.fn().mockResolvedValue(null),
      createIssue: jest.fn(),
      createIssueLink: jest.fn(),
    };

    const byLabel = await prepareEscalationIssueDraft({
      incidentIssueKey: 'APP-11',
      dataSource: createEscalationScenarioDataSource({ sampleViaLabelOnly: true }),
      escalationGateway: gw,
    });
    expect(byLabel.ok).toBe(true);
    if (byLabel.ok) {
      expect(byLabel.draft.isSampleDemoIssue).toBe(true);
      expect(byLabel.draft.summary).toContain('[SIMULATED SAMPLE]');
      expect(byLabel.draft.description).toContain('SIMULATED SAMPLE DATA');
    }

    const byPrefix = await prepareEscalationIssueDraft({
      incidentIssueKey: 'APP-11',
      dataSource: createEscalationScenarioDataSource({ sampleViaPrefixOnly: true }),
      escalationGateway: gw,
    });
    expect(byPrefix.ok).toBe(true);
    if (byPrefix.ok) {
      expect(byPrefix.draft.isSampleDemoIssue).toBe(true);
      expect(byPrefix.draft.summary).toContain('[SIMULATED SAMPLE]');
    }
    expect(gw.createIssue).not.toHaveBeenCalled();
  });

  test('creates once using non-Incident type, prevents duplicates, handles 401/403 permissions, and reports failed links honestly', async () => {
    const ds = createEscalationScenarioDataSource({ sampleViaLabelOnly: true });
    let createdIssues: Array<{ key: string; summary: string; descriptionText: string }> = [];
    let createPostCount = 0;
    let mode: 'deny-create-403' | 'deny-link-fail' | 'allow-all' = 'deny-create-403';

    const mockRequestJira: RequestJiraLike = async (url, init) => {
      const urlStr = String((url as { value?: string })?.value ?? url);
      const method = init?.method ?? 'GET';

      if (urlStr.includes('/issue/createmeta/')) {
        return {
          ok: true,
          status: 200,
          text: async () => '',
          json: async () => ({
            issueTypes: [
              { id: '10001', name: 'Incident', subtask: false },
              { id: '10002', name: 'Task', subtask: false },
            ],
          }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }
      if (urlStr.includes('/issueLinkType')) {
        return {
          ok: true,
          status: 200,
          text: async () => '',
          json: async () => ({
            issueLinkTypes: [{ id: '1', name: 'Relates', inward: 'relates to', outward: 'relates to' }],
          }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }
      if (urlStr.includes('/search/jql') && method === 'POST') {
        return {
          ok: true,
          status: 200,
          text: async () => '',
          json: async () => ({
            issues: createdIssues.map((ci) => ({
              key: ci.key,
              fields: {
                summary: ci.summary,
                description: ci.descriptionText,
                labels: ['remedytrace-escalation'],
              },
            })),
          }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }
      if (urlStr.endsWith('/rest/api/3/issue') && method === 'POST') {
        createPostCount += 1;
        if (mode === 'deny-create-403') {
          return {
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            text: async () => JSON.stringify({ errorMessages: ['Missing CREATE_ISSUES permission.'] }),
          } as unknown as Awaited<ReturnType<RequestJiraLike>>;
        }
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          fields: { summary: string; issuetype: { id: string }; description: { content: Array<{ content: Array<{ text: string }> }> } };
        };
        expect(parsed.fields.issuetype.id).toBe('10002'); // Strictly Task, never Incident 10001
        const key = `APP-${200 + createPostCount}`;
        const descText = parsed.fields.description.content.map((p) => p.content[0].text).join('\n');
        createdIssues.push({ key, summary: parsed.fields.summary, descriptionText: descText });
        return {
          ok: true,
          status: 201,
          text: async () => '',
          json: async () => ({ key }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }
      if (urlStr.endsWith('/rest/api/3/issueLink') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { inwardIssue: { key: string } };
        if (mode === 'deny-link-fail' && parsed.inwardIssue.key === 'APP-12') {
          return {
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            text: async () => JSON.stringify({ errorMessages: ['Missing LINK_ISSUES permission.'] }),
          } as unknown as Awaited<ReturnType<RequestJiraLike>>;
        }
        return { ok: true, status: 201, text: async () => '', json: async () => ({}) } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }

      return { ok: false, status: 404, text: async () => '', json: async () => ({}) } as unknown as Awaited<ReturnType<RequestJiraLike>>;
    };

    const gateway = createAsUserJiraEscalationGateway(mockRequestJira);

    // 1. 403 Permission denied
    mode = 'deny-create-403';
    const denied = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-11',
      dataSource: ds,
      escalationGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(denied).toMatchObject({ ok: false, errorType: 'PERMISSION_DENIED' });
    expect((denied as { error: string }).error).toContain('403');
    expect(createdIssues).toHaveLength(0);

    // 2. Partial link failure reported honestly after issue creation succeeds
    mode = 'deny-link-fail';
    const partialLink = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-11',
      dataSource: ds,
      escalationGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(partialLink).toMatchObject({
      ok: true,
      created: true,
      duplicatePrevented: false,
      issueTypeName: 'Task',
      isSampleDemoIssue: true,
    });
    if (partialLink.ok) {
      expect(partialLink.linkedKeys).toEqual(['APP-11', 'APP-10']);
      expect(partialLink.linkFailures).toHaveLength(1);
      expect(partialLink.linkFailures[0].targetKey).toBe('APP-12');
      expect(partialLink.message).toContain('1 link(s) failed');
    }

    // 3. Duplicate submission prevented -> 0 additional create POSTs
    const postCountBeforeDup = createPostCount;
    const duplicate = await executeCreateEscalationIssue({
      incidentIssueKey: 'APP-11',
      dataSource: ds,
      escalationGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(duplicate).toMatchObject({
      ok: true,
      created: false,
      duplicatePrevented: true,
    });
    expect(createPostCount).toBe(postCountBeforeDup);
  });

  test('keeps Rovo and MCP completely read-only (no write paths added to manifest.yml)', () => {
    const manifestText = fs.readFileSync(path.resolve(__dirname, '../manifest.yml'), 'utf8');
    expect(manifestText).not.toContain('createEscalationIssue');
    expect(manifestText).not.toContain('addCorrectiveActionComment');
    expect(manifestText).not.toContain('actionVerb: POST');
  });
});
