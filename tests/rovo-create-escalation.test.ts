import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  executeCreateEscalation,
  executeDraftEscalation,
} from '../src/actions/incident-actions';
import type { JiraEscalationGateway } from '../src/core/escalation-issue';
import type { JiraReadDataSource, RawJiraIssue } from '../src/core/live-incident-service';

function createIncidentDataSource(options?: {
  withExistingEscalation?: boolean;
  failStatus?: 403 | 404;
  nonIncidentKey?: string;
  novelIncidentKey?: string;
}): JiraReadDataSource {
  const issues = new Map<string, RawJiraIssue>([
    [
      'APP-10',
      {
        key: 'APP-10',
        fields: {
          summary: 'Checkout confirmation failing with HikariPool-1 connection starvation',
          description:
            'POST /v1/checkout/confirm stalls for 30000ms throwing HikariPool-1 timeout on inventory_reservations.',
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          issuetype: { name: 'Incident' },
          labels: ['incident', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-10-12T08:00:00.000Z',
          project: { key: 'APP', name: 'App' },
          issuelinks: [
            {
              type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { key: 'APP-12' },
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
          summary: 'Orders timing out in checkout during peak surge',
          description:
            'Customers hit request timeouts finalizing purchases because Postgres sessions wait on inventory_reservations locks and HikariPool-1 runs dry.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Incident' },
          labels: ['incident', 'postgres-pool'],
          components: [{ name: 'checkout-api' }],
          created: '2026-12-01T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
          issuelinks: options?.withExistingEscalation
            ? [
                {
                  type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
                  outwardIssue: { key: 'APP-14' },
                },
              ]
            : [],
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
      'APP-15',
      {
        key: 'APP-15',
        fields: {
          summary: 'Onboarding copy update for marketing landing page',
          description: 'Replace banner illustration and typo in FAQ footer.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Task' },
          labels: ['copy'],
          components: [],
          created: '2026-12-02T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
        },
      },
    ],
    [
      'APP-16',
      {
        key: 'APP-16',
        fields: {
          summary: 'Push notification delivery delayed on Android 16 devices',
          description:
            'FCM token refresh worker experienced isolated queuing latency in APAC push gateway.',
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issuetype: { name: 'Incident' },
          labels: ['incident', 'mobile-push'],
          components: [{ name: 'push-worker' }],
          created: '2026-12-03T09:00:00.000Z',
          project: { key: 'APP', name: 'App' },
        },
      },
    ],
  ]);

  if (options?.withExistingEscalation) {
    issues.set('APP-14', {
      key: 'APP-14',
      fields: {
        summary: 'Escalation: Unfinished APP-10 corrective actions on recurring APP-11',
        description: [
          'Escalation context for recurring incident APP-11 -> APP-10.',
          '[RemedyTrace-Escalation: APP-11 -> APP-10]',
        ].join('\n'),
        status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
        issuetype: { name: 'Task' },
        labels: ['remedytrace-escalation'],
        created: '2026-12-01T10:00:00.000Z',
        project: { key: 'APP', name: 'App' },
        issuelinks: [
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            inwardIssue: { key: 'APP-11' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            inwardIssue: { key: 'APP-10' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            inwardIssue: { key: 'APP-12' },
          },
        ],
      },
    });
  }

  return {
    async getIssue(issueKey: string) {
      if (options?.failStatus === 403) {
        throw new Error('Jira API failed while fetching issue (HTTP 403 Forbidden).');
      }
      if (options?.failStatus === 404) {
        throw new Error(`Jira API failed while fetching issue ${issueKey} (HTTP 404 Not Found).`);
      }
      const key = issueKey.trim().toUpperCase();
      const found = issues.get(key);
      if (!found) {
        throw new Error(`Jira API failed (HTTP 404): Issue ${key} does not exist`);
      }
      return found;
    },
    async getIssueTypes() {
      return [
        { id: '10001', name: 'Incident', subtask: false },
        { id: '10002', name: 'Task', subtask: false },
      ];
    },
    async searchIssues(searchOptions) {
      if (options?.failStatus === 403) {
        throw new Error('Jira API failed searching issues (HTTP 403 Forbidden).');
      }
      const isEscalationQuery = searchOptions.jql.includes('remedytrace-escalation');
      const matched = Array.from(issues.values()).filter((item) => {
        const labels = (item.fields?.labels as string[] | undefined) ?? [];
        const typeName = ((item.fields?.issuetype as { name?: string } | undefined)?.name ?? '').toLowerCase();
        if (isEscalationQuery) {
          return labels.includes('remedytrace-escalation');
        }
        return typeName === 'incident';
      });
      return {
        issues: matched,
        pagesFetched: 1,
        limitReached: false,
        jql: searchOptions.jql,
      };
    },
    async fetchIssuesByKeys(keys: readonly string[]) {
      const map = new Map<string, RawJiraIssue>();
      for (const k of keys) {
        const found = issues.get(k.trim().toUpperCase());
        if (found) map.set(found.key, found);
      }
      return map;
    },
  };
}

function createSpyEscalationGateway(options?: {
  existingKey?: string;
  createError?: string;
}) {
  const createCalls: Array<{ projectKey: string; summary: string }> = [];
  const linkCalls: Array<{ linkTypeName: string; inwardIssueKey: string; outwardIssueKey: string }> = [];

  const gateway: JiraEscalationGateway = {
    async getProjectIssueTypes() {
      return [
        { id: '10002', name: 'Task', subtask: false },
        { id: '10003', name: 'Sub-task', subtask: true },
      ];
    },
    async getIssueLinkTypes() {
      return [{ id: '10000', name: 'Relates', inward: 'relates to', outward: 'relates to' }];
    },
    async findExistingEscalation() {
      if (options?.existingKey) {
        return {
          key: options.existingKey,
          summary: 'Escalation: Unfinished APP-10 corrective actions on recurring APP-11',
        };
      }
      return null;
    },
    async createIssue(input) {
      if (options?.createError) {
        throw new Error(options.createError);
      }
      createCalls.push({ projectKey: input.projectKey, summary: input.summary });
      return { key: 'APP-99' };
    },
    async createIssueLink(link) {
      linkCalls.push(link);
    },
  };

  return { gateway, createCalls, linkCalls };
}

describe('Phase 5 Rovo create_escalation confirmation, safety & permission tests', () => {
  test('rejects missing or malformed issueKey without calling Jira write APIs', async () => {
    const dataSource = createIncidentDataSource();
    const { gateway, createCalls } = createSpyEscalationGateway();

    const missing = await executeCreateEscalation({ confirmed: true }, dataSource, gateway);
    expect(missing.ok).toBe(false);
    expect(missing.writePerformed).toBe(false);
    expect(missing.created).toBe(false);
    expect(missing.errorType).toBe('INVALID_ISSUE_KEY');
    expect(createCalls).toHaveLength(0);

    const malformed = await executeCreateEscalation(
      { issueKey: 'bad key', confirmed: true },
      dataSource,
      gateway,
    );
    expect(malformed.ok).toBe(false);
    expect(malformed.writePerformed).toBe(false);
    expect(malformed.errorType).toBe('INVALID_ISSUE_KEY');
    expect(createCalls).toHaveLength(0);
  });

  test('requires explicit confirmed=true and returns a non-writing preview when omitted or false', async () => {
    const dataSource = createIncidentDataSource();
    const { gateway, createCalls, linkCalls } = createSpyEscalationGateway();

    const omitted = await executeCreateEscalation({ issueKey: 'APP-11' }, dataSource, gateway);
    expect(omitted.ok).toBe(false);
    expect(omitted.confirmationRequired).toBe(true);
    expect(omitted.created).toBe(false);
    expect(omitted.writePerformed).toBe(false);
    expect(omitted.nothingWrittenStatement).toMatch(/Nothing was written/i);
    if ('preview' in omitted && omitted.preview) {
      expect(omitted.preview.incidentIssueKey).toBe('APP-11');
      expect(omitted.preview.earlierIncidentKey).toBe('APP-10');
      expect(omitted.preview.unfinishedActionKeys).toEqual(['APP-12']);
    } else {
      throw new Error('Expected escalation preview when confirmation is omitted');
    }

    const explicitFalse = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: false },
      dataSource,
      gateway,
    );
    expect(explicitFalse.ok).toBe(false);
    expect(explicitFalse.confirmationRequired).toBe(true);
    expect(explicitFalse.writePerformed).toBe(false);

    expect(createCalls).toHaveLength(0);
    expect(linkCalls).toHaveLength(0);
  });

  test('creates Jira escalation issue and links incident, match, and unfinished action ONLY when confirmed=true', async () => {
    const dataSource = createIncidentDataSource();
    const { gateway, createCalls, linkCalls } = createSpyEscalationGateway();

    const result = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: true },
      dataSource,
      gateway,
    );

    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.duplicatePrevented).toBe(false);
    expect(result.writePerformed).toBe(true);
    expect(result.thresholds).toEqual({ possible: 0.36, strong: 0.54 });
    if ('escalationIssueKey' in result) {
      expect(result.escalationIssueKey).toBe('APP-99');
    }
    if ('linkedKeys' in result) {
      expect(result.linkedKeys).toEqual(['APP-11', 'APP-10', 'APP-12']);
    }
    expect(createCalls).toHaveLength(1);
    expect(linkCalls).toHaveLength(3);
  });

  test('prevents duplicate escalation creation when an existing escalation already exists (even when confirmed=true)', async () => {
    const dataSource = createIncidentDataSource({ withExistingEscalation: true });
    const { gateway, createCalls, linkCalls } = createSpyEscalationGateway({
      existingKey: 'APP-14',
    });

    const unconfirmed = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: false },
      dataSource,
      gateway,
    );
    expect(unconfirmed.ok).toBe(true);
    expect(unconfirmed.duplicatePrevented).toBe(true);
    expect(unconfirmed.created).toBe(false);
    expect(unconfirmed.writePerformed).toBe(false);

    const confirmed = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: true },
      dataSource,
      gateway,
    );
    expect(confirmed.ok).toBe(true);
    expect(confirmed.duplicatePrevented).toBe(true);
    expect(confirmed.created).toBe(false);
    expect(confirmed.writePerformed).toBe(false);
    if ('escalationIssueKey' in confirmed) {
      expect(confirmed.escalationIssueKey).toBe('APP-14');
    }
    expect(createCalls).toHaveLength(0);
    expect(linkCalls).toHaveLength(0);
  });

  test('draft_escalation never writes to Jira even when unfinished corrective actions exist', async () => {
    const dataSource = createIncidentDataSource();
    const draft = await executeDraftEscalation({ issueKey: 'APP-11' }, dataSource);

    expect(draft.ok).toBe(true);
    if ('draftCreated' in draft) {
      expect(draft.draftCreated).toBe(true);
      expect(draft.writePerformed).toBe(false);
      expect(draft.nothingWrittenStatement).toMatch(/Nothing was written/i);
    }
  });

  test('surfaces Jira 403 permission failures cleanly during confirmation or creation', async () => {
    const forbiddenRead = createIncidentDataSource({ failStatus: 403 });
    const { gateway } = createSpyEscalationGateway();

    const deniedRead = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: true },
      forbiddenRead,
      gateway,
    );
    expect(deniedRead.ok).toBe(false);
    expect(deniedRead.lookupFailed).toBe(true);
    expect(deniedRead.errorType).toBe('PERMISSION_DENIED');
    expect(deniedRead.writePerformed).toBe(false);

    const writableCheckFail = createSpyEscalationGateway({
      createError: 'Jira API failed creating escalation issue (HTTP 403 Forbidden).',
    });
    const deniedWrite = await executeCreateEscalation(
      { issueKey: 'APP-11', confirmed: true },
      createIncidentDataSource(),
      writableCheckFail.gateway,
    );
    expect(deniedWrite.ok).toBe(false);
    expect(deniedWrite.lookupFailed).toBe(true);
    expect(deniedWrite.errorType).toBe('PERMISSION_DENIED');
    expect(deniedWrite.created).toBe(false);
    expect(deniedWrite.writePerformed).toBe(false);
  });

  test('surfaces missing issue 404 failures and rejects non-incidents and unmatched incidents', async () => {
    const notFoundSource = createIncidentDataSource({ failStatus: 404 });
    const { gateway, createCalls } = createSpyEscalationGateway();

    const missingIssue = await executeCreateEscalation(
      { issueKey: 'APP-999', confirmed: true },
      notFoundSource,
      gateway,
    );
    expect(missingIssue.ok).toBe(false);
    expect(missingIssue.lookupFailed).toBe(true);
    expect(missingIssue.errorType).toBe('ISSUE_NOT_FOUND');
    expect(missingIssue.writePerformed).toBe(false);

    const dataSource = createIncidentDataSource();
    const nonIncident = await executeCreateEscalation(
      { issueKey: 'APP-15', confirmed: true },
      dataSource,
      gateway,
    );
    expect(nonIncident.ok).toBe(false);
    expect(nonIncident.errorType).toBe('GUARD_REJECTED');
    expect(nonIncident.writePerformed).toBe(false);

    const novelIncident = await executeCreateEscalation(
      { issueKey: 'APP-16', confirmed: true },
      dataSource,
      gateway,
    );
    expect(novelIncident.ok).toBe(false);
    expect(novelIncident.errorType).toBe('GUARD_REJECTED');
    expect(novelIncident.writePerformed).toBe(false);
    expect(createCalls).toHaveLength(0);
  });

  test('rovo:skill SKILL.md references all declared Rovo triage and escalation actions', () => {
    const skillPath = path.resolve(__dirname, '../skills/remedytrace-triage-skill/SKILL.md');
    const content = fs.readFileSync(skillPath, 'utf8');
    expect(content).toContain('find_similar_incidents');
    expect(content).toContain('get_linked_corrective_actions');
    expect(content).toContain('summarize_remediation_evidence');
    expect(content).toContain('draft_escalation');
    expect(content).toContain('create_escalation');
    expect(content).toContain('confirmed: true');
  });
});
