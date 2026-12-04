import {
  buildDiscoverySearchRequest,
  DISCOVERY_MOBL_JQL,
  extractDiscoveryIssueRecord,
  isExplicitCorrectiveActionRecord,
  isExplicitIncidentRecord,
  parseDiscoverySearchPage,
  parseIssueTypesResponse,
  summarizeJiraDiscovery,
} from '../src/core/jira-discovery';
import { runReadOnlyJiraDiscovery, type RequestJiraLike } from '../src/jira/jira-discovery-client';

function mockJsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

describe('jira read-only data discovery', () => {
  it('parses issue types, bounded search requests, and never classifies ordinary Task/Bug as incident', () => {
    const types = parseIssueTypesResponse([
      { id: '10001', name: 'Task', subtask: false },
      { id: '10002', name: 'Bug', subtask: false },
      { id: '10003', name: 'Sub-task', subtask: true },
    ]);
    expect(types.map((t) => t.name)).toEqual(['Bug', 'Sub-task', 'Task']);

    const req = buildDiscoverySearchRequest({ jql: DISCOVERY_MOBL_JQL });
    expect(req.jql).toBe(DISCOVERY_MOBL_JQL);
    expect(req.fields).toContain('issuelinks');
    expect(req.fields).toContain('subtasks');

    const ordinaryTask = extractDiscoveryIssueRecord({
      key: 'MOBL-57',
      fields: {
        summary: 'Update mobile onboarding UI',
        issuetype: { name: 'Task' },
        status: { name: 'To Do', statusCategory: { name: 'To Do' } },
        labels: ['mobile-ui'],
        components: [],
        project: { key: 'MOBL' },
        issuelinks: [],
        subtasks: [],
      },
    });
    expect(isExplicitIncidentRecord(ordinaryTask)).toBe(false);
    expect(isExplicitCorrectiveActionRecord(ordinaryTask)).toBe(false);

    const labeledIncident = extractDiscoveryIssueRecord({
      key: 'MOBL-99',
      fields: {
        summary: 'Checkout latency spike',
        issuetype: { name: 'Bug' },
        status: { name: 'Open' },
        labels: ['incident', 'svc-checkout-api'],
        components: [],
        issuelinks: [],
        subtasks: [],
      },
    });
    expect(isExplicitIncidentRecord(labeledIncident)).toBe(true);
  });

  it('executes GET /rest/api/3/issuetype, bounded POST /rest/api/3/search/jql, and GET /rest/api/3/issue/{key} with zero PII', async () => {
    const calledUrls: string[] = [];

    const mockRequestJira: RequestJiraLike = async (url, options) => {
      const routeUrl = String((url as { value?: string }).value ?? url);
      calledUrls.push(`${options?.method ?? 'GET'} ${routeUrl}`);

      if (routeUrl === '/rest/api/3/issuetype') {
        return mockJsonResponse([
          { id: '1', name: 'Task', subtask: false },
          { id: '2', name: 'Bug', subtask: false },
          { id: '3', name: 'Sub-task', subtask: true },
        ]);
      }

      if (routeUrl === '/rest/api/3/search/jql') {
        return mockJsonResponse({
          isLast: true,
          issues: [
            {
              id: '10057',
              key: 'MOBL-57',
              fields: {
                summary: 'Sample screen layout update',
                status: { name: 'In Progress', statusCategory: { name: 'In Progress' } },
                issuetype: { name: 'Task' },
                labels: ['ui'],
                components: [{ name: 'mobile-app' }],
                created: '2026-12-01T10:00:00.000Z',
                project: { key: 'MOBL' },
                issuelinks: [],
                subtasks: [],
                description: null,
              },
            },
          ],
        });
      }

      if (routeUrl.startsWith('/rest/api/3/issue/MOBL-57')) {
        return mockJsonResponse({
          id: '10057',
          key: 'MOBL-57',
          fields: {
            summary: 'Sample screen layout update',
            status: { name: 'In Progress' },
            issuetype: { name: 'Task' },
            labels: ['ui'],
            components: [{ name: 'mobile-app' }],
            created: '2026-12-01T10:00:00.000Z',
            assignee: { displayName: 'Private Name', emailAddress: 'private@example.com' },
            duedate: null,
            issuelinks: [],
            subtasks: [],
            description: null,
          },
        });
      }

      return mockJsonResponse({}, 404);
    };

    const report = await runReadOnlyJiraDiscovery(mockRequestJira);
    const serialized = JSON.stringify(report);

    expect(calledUrls[0]).toBe('GET /rest/api/3/issuetype');
    expect(calledUrls.some((u) => u === 'POST /rest/api/3/search/jql')).toBe(true);
    expect(calledUrls.some((u) => u.startsWith('GET /rest/api/3/issue/MOBL-57'))).toBe(true);

    expect(report.availableIssueTypes.map((t) => t.name)).toEqual(['Bug', 'Sub-task', 'Task']);
    expect(report.explicitIncidentKeys).toEqual([]);
    expect(report.explicitCorrectiveActionKeys).toEqual([]);
    expect(report.explicitIncidentActionLinks).toEqual([]);
    expect(report.sampledSingleIssues[0].hasAssignee).toBe(true);
    // Ensure PII from assignee object is never exposed in the discovery report
    expect(serialized).not.toContain('Private Name');
    expect(serialized).not.toContain('private@example.com');
  });

  it('captures explicit incident-to-corrective-action links when present in issue links', () => {
    const page = parseDiscoverySearchPage({
      isLast: true,
      issues: [
        {
          key: 'OPS-1',
          fields: {
            summary: 'Checkout DB exhaustion',
            issuetype: { name: 'Incident' },
            status: { name: 'Resolved' },
            labels: ['svc-checkout-api'],
            components: [],
            project: { key: 'OPS' },
            issuelinks: [
              {
                type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
                outwardIssue: { key: 'OPS-2' },
              },
            ],
            subtasks: [],
          },
        },
        {
          key: 'OPS-2',
          fields: {
            summary: 'Increase Hikari pool guardrails',
            issuetype: { name: 'Task' },
            status: { name: 'To Do' },
            labels: ['corrective-action'],
            components: [],
            project: { key: 'OPS' },
            issuelinks: [],
            subtasks: [],
          },
        },
      ],
    });

    const report = summarizeJiraDiscovery({
      availableIssueTypes: [
        { id: '1', name: 'Incident', subtask: false },
        { id: '2', name: 'Task', subtask: false },
      ],
      moblIssues: [],
      moblLimitReached: false,
      siteRecentIssues: page.issues,
      siteRecentLimitReached: false,
      sampledSingleIssues: [],
    });

    expect(report.explicitIncidentKeys).toEqual(['OPS-1']);
    expect(report.explicitCorrectiveActionKeys).toEqual(['OPS-2']);
    expect(report.explicitIncidentActionLinks).toEqual([
      { incidentKey: 'OPS-1', actionKey: 'OPS-2', relation: 'blocks' },
    ]);
  });
});
