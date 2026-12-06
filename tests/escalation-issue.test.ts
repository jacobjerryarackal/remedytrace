import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  executeCreateEscalationIssue,
  prepareEscalationIssueDraft,
  selectSafeEscalationIssueType,
  type JiraEscalationGateway,
} from '../src/core/escalation-issue';
import { REMEDYTRACE_ESCALATION_PROPERTY_KEY } from '../src/core/escalation-signature';
import { analyzeLiveJiraIssue } from '../src/core/live-incident-service';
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

  test('Phase 11.1: discovers MOBL-314 via links/property/JQL fallback, excludes it from corrective actions, rejects decoys/cross-project, and prevents duplicates', async () => {
    const makeMoblDataset = (opts?: {
      omitLinkOnCurrent?: boolean;
      usePropertyOnly?: boolean;
      extraCandidates?: RawJiraIssue[];
      jqlFallbackThrows403?: boolean;
    }): JiraReadDataSource => {
      const escalation314: RawJiraIssue = {
        key: 'MOBL-314',
        fields: {
          summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
          description: [
            '[SIMULATED SAMPLE DATA — GENERATED FROM REMEDYTRACE DEMO FIXTURES, NOT A REAL PRODUCTION INCIDENT]',
            'Current Incident: MOBL-305 — Payments rollout outage (simulated sample fixture)',
            'Matched Earlier Incident: MOBL-286 (Strong match, score 0.6604, occurred 2026-10-01 (simulated))',
            'Unfinished Corrective Action:',
            '- MOBL-310: Guard webhook retries | Status: Open | Owner: Unassigned | Age: 60d open (simulated)',
            '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
          ].join('\n'),
          status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['remedytrace-escalation', 'remedytrace-simulated-sample'],
          created: '2026-12-06T07:14:36.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
          issuelinks: [
            { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'MOBL-305' } },
            { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'MOBL-286' } },
          ],
        },
      };

      const issues = new Map<string, RawJiraIssue>([
        [
          'MOBL-286',
          {
            key: 'MOBL-286',
            fields: {
              summary: '[DEMO] Checkout settlement webhook signature validation failure',
              description: 'Payments canary fails webhook HMAC signature validation during key rotation.',
              status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
              issuetype: { name: 'Task' },
              labels: ['incident', 'remedytrace-demo', 'svc-payments-api'],
              components: [{ name: 'payments-api' }],
              created: '2026-10-01T08:00:00.000Z',
              project: { key: 'MOBL', name: 'Mobile' },
              issuelinks: [
                { type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'MOBL-310' } },
                { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'MOBL-314' } },
                { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'MOBL-399' } },
              ],
              subtasks: [],
            },
          },
        ],
        [
          'MOBL-305',
          {
            key: 'MOBL-305',
            properties: opts?.usePropertyOnly
              ? {
                  [REMEDYTRACE_ESCALATION_PROPERTY_KEY]: {
                    escalationIssueKey: 'MOBL-314',
                    earlierIncidentKey: 'MOBL-286',
                    signature: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
                  },
                }
              : undefined,
            fields: {
              summary: '[DEMO] Payments rollout failing settlement webhook signature checks',
              description: 'New payments rollout fails webhook HMAC signature validation during key rotation.',
              status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
              issuetype: { name: 'Task' },
              labels: ['incident', 'remedytrace-demo', 'svc-payments-api'],
              components: [{ name: 'payments-api' }],
              created: '2026-12-01T08:00:00.000Z',
              project: { key: 'MOBL', name: 'Mobile' },
              issuelinks: opts?.omitLinkOnCurrent
                ? [{ type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'MOBL-399' } }]
                : [
                    { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'MOBL-314' } },
                    { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'MOBL-399' } },
                  ],
              subtasks: [],
            },
          } as RawJiraIssue & { properties?: Record<string, unknown> },
        ],
        [
          'MOBL-310',
          {
            key: 'MOBL-310',
            fields: {
              summary: '[DEMO] Automate dual-key webhook signature rotation guardrail',
              description: 'Prevent signature failures on rotation.',
              status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
              issuetype: { name: 'Task' },
              labels: ['corrective-action', 'remedytrace-demo'],
              assignee: null,
              duedate: null,
              created: '2026-10-02T08:00:00.000Z',
              project: { key: 'MOBL', name: 'Mobile' },
            },
          },
        ],
        [
          'MOBL-300',
          {
            key: 'MOBL-300',
            fields: {
              summary: '[DEMO] GraphQL APQ persisted query cache warmup',
              description: 'Completely unrelated cache warmup latency topic.',
              status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
              issuetype: { name: 'Task' },
              labels: ['incident', 'remedytrace-demo'],
              components: [{ name: 'graphql-gateway' }],
              created: '2026-12-02T08:00:00.000Z',
              project: { key: 'MOBL', name: 'Mobile' },
              issuelinks: [],
              subtasks: [],
            },
          },
        ],
        [
          'MOBL-399',
          {
            key: 'MOBL-399',
            fields: {
              summary: 'Unrelated linked Task without corrective-action label',
              description: 'Just an ordinary linked task.',
              status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
              issuetype: { name: 'Task' },
              labels: [],
              created: '2026-11-15T00:00:00.000Z',
              project: { key: 'MOBL', name: 'Mobile' },
            },
          },
        ],
      ]);

      if (!opts?.extraCandidates) {
        issues.set('MOBL-314', escalation314);
      } else {
        for (const extra of opts.extraCandidates) {
          issues.set(extra.key, extra);
        }
      }

      return {
        async getIssue(key) {
          return issues.get(key)!;
        },
        async getIssueTypes() {
          return [{ id: '10002', name: 'Task', subtask: false }];
        },
        async searchIssues(searchOpts) {
          if (searchOpts.jql.includes('remedytrace-escalation')) {
            if (opts?.jqlFallbackThrows403) {
              throw new Error('searching escalations denied by Jira permissions (HTTP 403).');
            }
            return {
              issues: opts?.extraCandidates
                ? opts.extraCandidates
                : opts?.omitLinkOnCurrent
                  ? [escalation314]
                  : [],
              pagesFetched: 1,
              limitReached: false,
              jql: searchOpts.jql,
            };
          }
          return {
            issues: [issues.get('MOBL-286')!, issues.get('MOBL-305')!, issues.get('MOBL-300')!],
            pagesFetched: 1,
            limitReached: false,
            jql: searchOpts.jql,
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
    };

    // 1. Primary path (after page refresh): discovers MOBL-314 from issue links, excludes from actions, keeps MOBL-310, excludes MOBL-399
    const refreshed = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-305',
      dataSource: makeMoblDataset(),
      nowIso: '2026-12-06T12:00:00.000Z',
    });
    expect(refreshed.existingEscalation).toMatchObject({
      issueKey: 'MOBL-314',
      issueUrl: '/browse/MOBL-314',
      status: 'To Do',
      earlierIncidentKey: 'MOBL-286',
      isSampleDemoIssue: true,
      discoveryBasis: 'issue-link',
    });
    expect(refreshed.existingEscalations?.map((e) => e.issueKey)).toEqual(['MOBL-314']);
    // MOBL-314 and unrelated MOBL-399 are NOT in corrective actions; MOBL-310 IS kept
    expect(refreshed.matches[0].correctiveActions.map((a) => a.issueKey)).toEqual(['MOBL-310']);

    // 2. Fallback path: discovers MOBL-314 via bounded JQL when link was removed from current issue
    const viaJql = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-305',
      dataSource: makeMoblDataset({ omitLinkOnCurrent: true }),
      nowIso: '2026-12-06T12:00:00.000Z',
    });
    expect(viaJql.existingEscalation).toMatchObject({
      issueKey: 'MOBL-314',
      discoveryBasis: 'jql-fallback',
    });

    // 3. Issue-property fast path: discovers MOBL-314 via strongly-consistent Jira issue property
    const viaProp = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-305',
      dataSource: makeMoblDataset({ omitLinkOnCurrent: true, usePropertyOnly: true }),
      nowIso: '2026-12-06T12:00:00.000Z',
    });
    expect(viaProp.existingEscalation).toMatchObject({
      issueKey: 'MOBL-314',
      discoveryBasis: 'issue-property',
    });

    // 4. Rejects cross-project escalation (OTHER-314) and summary-only decoy without valid signature
    const rejectedCandidates = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-305',
      dataSource: makeMoblDataset({
        omitLinkOnCurrent: true,
        extraCandidates: [
          {
            key: 'OTHER-314',
            fields: {
              summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
              description: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
              status: { name: 'Open' },
              issuetype: { name: 'Task' },
              labels: ['remedytrace-escalation'],
              project: { key: 'OTHER' },
            },
          },
          {
            key: 'MOBL-950',
            fields: {
              summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
              description: 'Summary looks similar, but description has NO valid RemedyTrace signature.',
              status: { name: 'Open' },
              issuetype: { name: 'Task' },
              labels: ['remedytrace-escalation'],
              project: { key: 'MOBL' },
            },
          },
        ],
      }),
    });
    expect(rejectedCandidates.existingEscalation).toBeNull();
    expect(rejectedCandidates.existingEscalations).toEqual([]);

    // 5. Never creates second escalation when MOBL-314 already exists
    const createIssueSpy = jest.fn();
    const recordPropSpy = jest.fn();
    const dedupeOutcome = await executeCreateEscalationIssue({
      incidentIssueKey: 'MOBL-305',
      dataSource: makeMoblDataset(),
      escalationGateway: {
        getProjectIssueTypes: jest.fn().mockResolvedValue([{ id: '10002', name: 'Task', subtask: false }]),
        getIssueLinkTypes: jest.fn().mockResolvedValue([{ id: '1', name: 'Relates', inward: 'relates to', outward: 'relates to' }]),
        findExistingEscalation: jest.fn().mockResolvedValue(null),
        createIssue: createIssueSpy,
        createIssueLink: jest.fn(),
        recordEscalationProperty: recordPropSpy,
      },
    });
    expect(dedupeOutcome).toMatchObject({
      ok: true,
      created: false,
      duplicatePrevented: true,
      issueKey: 'MOBL-314',
    });
    expect(createIssueSpy).not.toHaveBeenCalled();

    // 6. No-match MOBL-300 cannot create escalation
    const noMatchBlocked = await executeCreateEscalationIssue({
      incidentIssueKey: 'MOBL-300',
      dataSource: makeMoblDataset(),
      escalationGateway: {
        getProjectIssueTypes: jest.fn(),
        getIssueLinkTypes: jest.fn(),
        findExistingEscalation: jest.fn(),
        createIssue: createIssueSpy,
        createIssueLink: jest.fn(),
      },
    });
    expect(noMatchBlocked).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });
    expect(createIssueSpy).not.toHaveBeenCalled();

    // 7. Summary-only candidate inside Jira JQL findExistingEscalation is NOT trusted
    const mockReqSummaryOnly: RequestJiraLike = async (url) => {
      const pathStr = String((url as { value?: string })?.value ?? url);
      if (pathStr.includes('/search/jql')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            issues: [
              {
                key: 'MOBL-950',
                fields: {
                  summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
                  description: 'No signature present',
                },
              },
            ],
          }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Awaited<ReturnType<RequestJiraLike>>;
    };
    const gw = createAsUserJiraEscalationGateway(mockReqSummaryOnly);
    const foundBySummaryOnly = await gw.findExistingEscalation({
      projectKey: 'MOBL',
      signature: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
      summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
    });
    expect(foundBySummaryOnly).toBeNull();

    // 8. Permission error during fallback JQL records limitation gracefully without crashing
    const fallbackPerm = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-305',
      dataSource: makeMoblDataset({ omitLinkOnCurrent: true, jqlFallbackThrows403: true }),
    });
    expect(fallbackPerm.existingEscalation).toBeNull();
    expect(fallbackPerm.limitations.some((l) => l.includes('403'))).toBe(true);
  });
});
