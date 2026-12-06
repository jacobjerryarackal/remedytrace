import * as fs from 'node:fs';
import * as path from 'node:path';
import { executeDraftEscalation } from '../src/actions/incident-actions';
import {
  executeAddCorrectiveActionComment,
  type JiraCommentGateway,
} from '../src/core/corrective-action-comment';
import {
  NOTHING_WRITTEN_STATEMENT,
  buildCommentAdfDocument,
} from '../src/core/escalation-draft';
import { createAsUserJiraCommentGateway } from '../src/jira/incident-client';
import type { JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';
import type { RequestJiraLike } from '../src/jira/jira-discovery-client';
import {
  appendSampleChronologyMarker,
  formatActionChronologyMarker,
  formatIncidentChronologyMarker,
} from '../src/core/sample-chronology';

function createPhase10JiraDataSource(): JiraReadDataSource {
  const issues = new Map<string, RawJiraIssue>([
    [
      'MOBL-10',
      {
        key: 'MOBL-10',
        fields: {
          summary: '[DEMO] Checkout confirmation failing with HikariPool-1 connection starvation',
          description: appendSampleChronologyMarker(
            'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout on inventory_reservations.',
            formatIncidentChronologyMarker('2026-09-12T08:00:00.000Z'),
          ),
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          issuetype: { name: 'Task' },
          labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-12-05T07:00:00.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
          issuelinks: [
            {
              type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { key: 'MOBL-12' },
            },
            {
              type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { key: 'MOBL-13' },
            },
          ],
          subtasks: [],
        },
      },
    ],
    [
      'MOBL-11',
      {
        key: 'MOBL-11',
        fields: {
          summary: '[DEMO] Orders timing out in checkout during peak surge',
          description: appendSampleChronologyMarker(
            'Customers hit request timeouts finalizing purchases because Postgres sessions wait on inventory_reservations locks and HikariPool-1 runs dry.',
            formatIncidentChronologyMarker('2026-12-01T09:00:00.000Z'),
          ),
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['incident', 'remedytrace-demo', 'svc-checkout-api', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-12-05T07:00:05.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
    [
      'MOBL-12',
      {
        key: 'MOBL-12',
        fields: {
          summary: '[DEMO] Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
          description: appendSampleChronologyMarker(
            'Timeout guard for checkout pool.',
            formatActionChronologyMarker('2026-09-14T10:00:00.000Z', '2026-10-01'),
          ),
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action', 'remedytrace-demo'],
          assignee: null,
          duedate: null,
          created: '2026-12-05T07:00:08.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
        },
      },
    ],
    [
      'MOBL-13',
      {
        key: 'MOBL-13',
        fields: {
          summary: '[DEMO] Add read replica failover metric dashboard',
          description: 'Already completed dashboard.',
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action', 'remedytrace-demo'],
          assignee: { displayName: 'Alex Kim' },
          duedate: '2026-09-20',
          created: '2026-12-01T07:00:00.000Z',
          project: { key: 'MOBL', name: 'Mobile' },
        },
      },
    ],
    [
      'OTHER-99',
      {
        key: 'OTHER-99',
        fields: {
          summary: 'Unrelated task in another workflow',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['corrective-action'],
          created: '2026-11-01T00:00:00.000Z',
          project: { key: 'OTHER', name: 'Other' },
        },
      },
    ],
  ]);

  return {
    async getIssue(issueKey) {
      const found = issues.get(issueKey.trim().toUpperCase());
      if (!found) throw new Error(`HTTP 404 DOWNSTREAM_NOT_FOUND: ${issueKey}`);
      return found;
    },
    async getIssueTypes() {
      return [{ id: '1', name: 'Task', subtask: false }];
    },
    async searchIssues(opts) {
      return {
        issues: [issues.get('MOBL-10')!, issues.get('MOBL-11')!],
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

describe('Phase 10: draft_escalation Rovo action & confirm-first Jira comment guard', () => {
  test('draft_escalation returns complete suggested title & body for unfinished actions and performs zero Jira writes', async () => {
    const ds = createPhase10JiraDataSource();
    const res = (await executeDraftEscalation({ issueKey: 'MOBL-11' }, ds)) as {
      ok: boolean;
      sourceAction: string;
      draftCreated: boolean;
      writePerformed: boolean;
      nothingWrittenStatement: string;
      title: string;
      body: string;
      isSimulatedSampleData: boolean;
      draft: {
        earlierIncidentKey: string;
        unfinishedActions: Array<{
          actionKey: string;
          status: string;
          assignee: string;
          ageLabel: string;
          isSimulatedAge: boolean;
        }>;
      };
    };

    expect(res.ok).toBe(true);
    expect(res.sourceAction).toBe('draft_escalation');
    expect(res.draftCreated).toBe(true);
    expect(res.writePerformed).toBe(false);
    expect(res.nothingWrittenStatement).toBe(NOTHING_WRITTEN_STATEMENT);
    expect(res.isSimulatedSampleData).toBe(true);

    expect(res.title).toContain('MOBL-11');
    expect(res.title).toContain('MOBL-10');
    expect(res.title).toContain('MOBL-12');

    expect(res.body).toContain('Earlier Incident: MOBL-10');
    expect(res.body).toContain('(simulated)');
    expect(res.body).toContain('Evidence Summary:');
    expect(res.body).toContain('MOBL-12');
    expect(res.body).toContain('Status: Open');
    expect(res.body).toContain('Owner: Unassigned');
    expect(res.body).toContain('d open (simulated)');
    expect(res.body).toContain('Nothing was written or posted to Jira');

    // Completed action MOBL-13 should not appear as an unfinished action
    expect(res.draft.unfinishedActions).toHaveLength(1);
    expect(res.draft.unfinishedActions[0]).toMatchObject({
      actionKey: 'MOBL-12',
      status: 'Open',
      assignee: 'Unassigned',
      isSimulatedAge: true,
    });
  });

  test('draft_escalation returns draftCreated: false cleanly when no earlier match or unfinished action exists', async () => {
    const ds = createPhase10JiraDataSource();
    // Earliest incident MOBL-10 has no earlier candidates -> no draft
    const res = (await executeDraftEscalation({ issueKey: 'MOBL-10' }, ds)) as {
      ok: boolean;
      draftCreated: boolean;
      writePerformed: boolean;
      resultCategory: string;
      nothingWrittenStatement: string;
    };
    expect(res.ok).toBe(true);
    expect(res.draftCreated).toBe(false);
    expect(res.writePerformed).toBe(false);
    expect(res.resultCategory).toBe('no-earlier-candidates');
    expect(res.nothingWrittenStatement).toBe(NOTHING_WRITTEN_STATEMENT);
  });

  test('draft_escalation and Rovo manifest add zero write actions and zero new permission scopes', () => {
    const manifestText = fs.readFileSync(path.resolve(__dirname, '../manifest.yml'), 'utf8');
    const rovoCoreText = fs.readFileSync(
      path.resolve(__dirname, '../src/core/rovo-actions-core.ts'),
      'utf8',
    );
    const rovoActionsText = fs.readFileSync(
      path.resolve(__dirname, '../src/actions/incident-actions.ts'),
      'utf8',
    );

    expect(manifestText).toContain('key: draft_escalation');
    expect(manifestText).toContain('- draft_escalation');
    expect(manifestText).toContain('never claim an escalation draft was posted');
    expect(manifestText).not.toContain('actionVerb: POST');

    // Verify exact permission scopes unchanged
    const scopesSection = manifestText.split('permissions:')[1] ?? '';
    expect(scopesSection).toContain('- read:jira-work');
    expect(scopesSection).toContain('- write:jira-work');
    expect(scopesSection).not.toContain('external');

    // Rovo action layer must never perform Jira comment writes
    expect(rovoCoreText).not.toMatch(/\/comment|addComment|POST/i);
    expect(rovoActionsText).not.toMatch(/addComment|createAsUserJiraCommentGateway/);
  });

  test('server-side guard rejects unrelated keys, current incident key, and completed corrective actions without calling comment gateway', async () => {
    const ds = createPhase10JiraDataSource();
    const listComments = jest.fn();
    const addComment = jest.fn();
    const commentGateway: JiraCommentGateway = { listComments, addComment };

    // 1. Unrelated issue OTHER-99
    const unrelatedRes = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'OTHER-99',
      dataSource: ds,
      commentGateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(unrelatedRes).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });

    // 2. Current incident itself MOBL-11
    const selfRes = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-11',
      dataSource: ds,
      commentGateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(selfRes).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });

    // 3. Completed corrective action MOBL-13
    const completedRes = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-13',
      dataSource: ds,
      commentGateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(completedRes).toMatchObject({ ok: false, errorType: 'GUARD_REJECTED' });

    expect(listComments).not.toHaveBeenCalled();
    expect(addComment).not.toHaveBeenCalled();
  });

  test('posts once for verified unfinished linked action, prevents duplicate identical comments, and reports 403 permission denied cleanly', async () => {
    const ds = createPhase10JiraDataSource();
    const storedComments = new Map<string, Array<{ id: string; body: unknown }>>();
    let allowCommentPost = true;
    let postCallCount = 0;

    const mockRequestJira: RequestJiraLike = async (url, init) => {
      const urlStr = String((url as { value?: string })?.value ?? url);
      const method = init?.method ?? 'GET';
      const issueKeyMatch = /\/rest\/api\/3\/issue\/([^/?]+)\/comment/.exec(urlStr);
      const issueKey = issueKeyMatch ? issueKeyMatch[1] : '';

      if (method === 'GET') {
        const list = storedComments.get(issueKey) ?? [];
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          text: async () => JSON.stringify({ comments: list }),
          json: async () => ({ comments: list }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }

      if (method === 'POST') {
        postCallCount += 1;
        if (!allowCommentPost) {
          return {
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            text: async () => JSON.stringify({ errorMessages: ['Missing ADD_COMMENTS permission.'] }),
            json: async () => ({ errorMessages: ['Missing ADD_COMMENTS permission.'] }),
          } as unknown as Awaited<ReturnType<RequestJiraLike>>;
        }
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { body: unknown };
        const id = `c-${postCallCount}`;
        const list = storedComments.get(issueKey) ?? [];
        list.push({ id, body: parsed.body });
        storedComments.set(issueKey, list);
        return {
          ok: true,
          status: 201,
          statusText: 'Created',
          text: async () => JSON.stringify({ id }),
          json: async () => ({ id }),
        } as unknown as Awaited<ReturnType<RequestJiraLike>>;
      }

      return { ok: false, status: 404, statusText: 'Not Found', text: async () => '', json: async () => ({}) } as unknown as Awaited<ReturnType<RequestJiraLike>>;
    };

    const gateway = createAsUserJiraCommentGateway(mockRequestJira);

    // Permission denied check first (403)
    allowCommentPost = false;
    const denied = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-12',
      dataSource: ds,
      commentGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(denied).toMatchObject({ ok: false, errorType: 'PERMISSION_DENIED' });
    expect((denied as { error: string }).error).toContain('403');
    expect(postCallCount).toBe(1);

    // Allowed post succeeds once
    allowCommentPost = true;
    const firstPost = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-12',
      dataSource: ds,
      commentGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(firstPost).toMatchObject({
      ok: true,
      posted: true,
      duplicatePrevented: false,
      targetActionIssueKey: 'MOBL-12',
    });
    expect(postCallCount).toBe(2);

    // Verify stored ADF document matches buildCommentAdfDocument
    const storedBody = storedComments.get('MOBL-12')![0].body;
    expect(storedBody).toEqual(
      buildCommentAdfDocument((firstPost as { commentText: string }).commentText),
    );

    // Second invocation sees identical existing Jira comment -> skipped with zero POST calls
    const duplicateAttempt = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-12',
      dataSource: ds,
      commentGateway: gateway,
      nowIso: '2026-12-05T12:00:00.000Z',
    });
    expect(duplicateAttempt).toMatchObject({
      ok: true,
      posted: false,
      duplicatePrevented: true,
      targetActionIssueKey: 'MOBL-12',
    });
    expect(postCallCount).toBe(2);

    // Next day (ageDays increments by +1d) still caught by stable incident-pair signature -> zero POST calls
    const nextDayDuplicateAttempt = await executeAddCorrectiveActionComment({
      incidentIssueKey: 'MOBL-11',
      targetActionIssueKey: 'MOBL-12',
      dataSource: ds,
      commentGateway: gateway,
      nowIso: '2026-12-06T12:00:00.000Z',
    });
    expect(nextDayDuplicateAttempt).toMatchObject({
      ok: true,
      posted: false,
      duplicatePrevented: true,
    });
    expect(postCallCount).toBe(2);
    expect((firstPost as { commentText: string }).commentText).toContain(
      'SIMULATED SAMPLE DATA',
    );
  });
});
