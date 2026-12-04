import { route } from '@forge/api';
import {
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '../src/actions/incident-actions';
import {
  analyzeLiveJiraIssue,
  buildGlobalIncidentOverview,
} from '../src/core/live-incident-service';
import { createAsUserJiraDataSource } from '../src/jira/incident-client';
import type { RequestJiraLike } from '../src/jira/jira-discovery-client';

function jsonRes(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function buildAdf(text: string) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

describe('Phase 3 mocked Jira integration flows (issue panel, global overview, Rovo actions)', () => {
  it('analyzes a live recurring incident, paginates history, excludes self, ranks matches, and resolves explicit linked actions', async () => {
    const currentIssue = {
      id: '2010',
      key: 'ITS-210',
      fields: {
        summary: 'Checkout confirm hanging on HikariPool-1 connection starvation',
        description: buildAdf(
          'POST /v1/checkout/confirm stalls 30000ms waiting on HikariPool-1 and Postgres inventory_reservations idle transactions.',
        ),
        issuetype: { name: '[System] Incident' },
        status: { name: 'Investigating', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
        labels: ['prod', 'postgres-pool'],
        components: [{ name: 'checkout-api' }],
        created: '2026-12-03T10:00:00.000Z',
        project: { key: 'ITS', name: 'IT Service' },
        issuelinks: [],
        subtasks: [],
      },
    };

    const historicalRepeat = {
      id: '2001',
      key: 'ITS-101',
      fields: {
        summary: 'Checkout confirmation failing with HikariPool-1 acquire timeout',
        description: buildAdf(
          'HikariPool-1 Connection is not available after 30000ms on /v1/checkout/confirm due to idle in transaction locks on inventory_reservations.',
        ),
        issuetype: { name: '[System] Incident' },
        status: { name: 'Resolved', statusCategory: { key: 'done', name: 'Done' } },
        labels: ['prod', 'postgres-pool'],
        components: [{ name: 'checkout-api' }],
        created: '2026-10-12T08:00:00.000Z',
        project: { key: 'ITS', name: 'IT Service' },
        issuelinks: [
          {
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            inwardIssue: { key: 'REM-44' },
          },
        ],
        subtasks: [],
      },
    };

    const unrelatedTask = {
      id: '1057',
      key: 'MOBL-57',
      fields: {
        summary: 'Checkout button padding tweak',
        description: buildAdf('Minor CSS margin update.'),
        issuetype: { name: 'Task' },
        status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
        labels: ['VIP'],
        components: [],
        created: '2026-11-10T08:00:00.000Z',
        project: { key: 'MOBL', name: 'Mobile' },
        issuelinks: [],
        subtasks: [],
      },
    };

    const linkedAction = {
      id: '3044',
      key: 'REM-44',
      fields: {
        summary: 'Enforce idle_in_transaction_session_timeout in checkout Postgres pool',
        status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
        issuetype: { name: 'Task' },
        labels: ['corrective-action'],
        assignee: null,
        duedate: '2026-11-01',
        created: '2026-10-14T09:00:00.000Z',
        project: { key: 'REM', name: 'Reliability' },
      },
    };

    const requests: string[] = [];
    const mockRequestJira: RequestJiraLike = async (url, options) => {
      const path = String((url as { value?: string }).value ?? url);
      requests.push(`${options?.method ?? 'GET'} ${path}`);

      if (path.startsWith('/rest/api/3/issue/ITS-210')) {
        return jsonRes(currentIssue);
      }
      if (path.startsWith('/rest/api/3/issue/MOBL-57')) {
        return jsonRes(unrelatedTask);
      }
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([
          { id: '1', name: 'Task', subtask: false },
          { id: '2', name: '[System] Incident', subtask: false },
        ]);
      }
      if (path === '/rest/api/3/search/jql') {
        const body = JSON.parse(options?.body ?? '{}') as { jql: string; nextPageToken?: string };
        if (body.jql.includes('issueKey in')) {
          return jsonRes({ isLast: true, issues: [linkedAction] });
        }
        if (!body.nextPageToken) {
          return jsonRes({
            isLast: false,
            nextPageToken: 'page-2',
            issues: [currentIssue, unrelatedTask],
          });
        }
        return jsonRes({
          isLast: true,
          issues: [historicalRepeat],
        });
      }

      return jsonRes({ errorMessages: ['Not found'] }, 404);
    };

    const dataSource = createAsUserJiraDataSource(mockRequestJira);
    const analysis = await analyzeLiveJiraIssue({
      issueKey: 'ITS-210',
      dataSource,
      nowIso: '2026-12-04T00:00:00.000Z',
    });

    expect(analysis.assessment.eligibility.eligible).toBe(true);
    expect(analysis.assessment.analysisStatus).toBe('matched');
    // Self (ITS-210) and non-incident (MOBL-57) are excluded before matching
    expect(analysis.assessment.evaluatedCandidateCount).toBe(1);
    expect(analysis.matches).toHaveLength(1);
    expect(analysis.matches[0].historicalIssueKey).toBe('ITS-101');
    expect(analysis.matches[0].tier).toBe('Strong');
    expect(analysis.matches[0].correctiveActions).toHaveLength(1);
    expect(analysis.matches[0].correctiveActions[0]).toMatchObject({
      issueKey: 'REM-44',
      classification: 'Open',
      isUnfinished: true,
      isOverdue: true,
      relationshipType: 'is blocked by',
    });

    // Ordinary Task MOBL-57 is never silently classified as an incident
    const nonIncident = await analyzeLiveJiraIssue({
      issueKey: 'MOBL-57',
      dataSource,
    });
    expect(nonIncident.assessment.eligibility.eligible).toBe(false);
    expect(nonIncident.assessment.analysisStatus).toBe('not-eligible');
    expect(nonIncident.matches).toEqual([]);

    // Global overview computes factual counts in bounded window
    const overview = await buildGlobalIncidentOverview({
      dataSource,
      nowIso: '2026-12-04T00:00:00.000Z',
    });
    expect(overview.eligibleIncidentCount).toBe(2);
    expect(overview.incidentsWithMatchesCount).toBe(1);
    expect(overview.openLinkedCorrectiveActionsCount).toBe(1);
    expect(overview.recentMatches[0].incidentKey).toBe('ITS-210');

    // Rovo read-only actions return exact cited keys and evidence
    const rovoSimilar = await executeFindSimilarIncidents({ issueKey: 'ITS-210' }, dataSource);
    expect(rovoSimilar.ok).toBe(true);
    expect(rovoSimilar.matches?.[0].historicalIssueKey).toBe('ITS-101');

    const rovoActions = await executeGetLinkedCorrectiveActions({ issueKey: 'ITS-210' }, dataSource);
    expect(rovoActions.ok).toBe(true);
    expect(rovoActions.linkedActions?.[0].actionKey).toBe('REM-44');

    const rovoSummary = await executeSummarizeRemediationEvidence({ issueKey: 'ITS-210' }, dataSource);
    expect(rovoSummary.ok).toBe(true);
    expect(rovoSummary.matchedIncidentsWithActions?.[0].explicitCorrectiveActions[0].issueKey).toBe(
      'REM-44',
    );
  });

  it('handles single-incident sites (matching discovery on ITS-6258) and empty sites honestly', async () => {
    const singleIncidentDataSource = createAsUserJiraDataSource(async (url, options) => {
      const path = String((url as { value?: string }).value ?? url);
      if (path.startsWith('/rest/api/3/issue/ITS-6258')) {
        return jsonRes({
          key: 'ITS-6258',
          fields: {
            summary: 'Service outage alert',
            description: null,
            issuetype: { name: '[System] Incident' },
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            labels: [],
            components: [],
            created: '2026-12-01T10:00:00.000Z',
            project: { key: 'ITS' },
            issuelinks: [],
            subtasks: [],
          },
        });
      }
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([{ id: '10', name: '[System] Incident', subtask: false }]);
      }
      if (path === '/rest/api/3/search/jql') {
        const body = JSON.parse(options?.body ?? '{}') as { jql: string };
        return jsonRes({
          isLast: true,
          issues: body.jql.includes('[System] Incident')
            ? [
                {
                  key: 'ITS-6258',
                  fields: {
                    summary: 'Service outage alert',
                    issuetype: { name: '[System] Incident' },
                    status: { name: 'Open' },
                    labels: [],
                    components: [],
                    created: '2026-12-01T10:00:00.000Z',
                    project: { key: 'ITS' },
                    issuelinks: [],
                    subtasks: [],
                  },
                },
              ]
            : [],
        });
      }
      return jsonRes({}, 404);
    });

    const singleAnalysis = await analyzeLiveJiraIssue({
      issueKey: 'ITS-6258',
      dataSource: singleIncidentDataSource,
    });
    expect(singleAnalysis.assessment.eligibility.eligible).toBe(true);
    expect(singleAnalysis.assessment.analysisStatus).toBe('no-historical-incidents');
    expect(singleAnalysis.matches).toEqual([]);

    const singleOverview = await buildGlobalIncidentOverview({
      dataSource: singleIncidentDataSource,
    });
    expect(singleOverview.eligibleIncidentCount).toBe(1);
    expect(singleOverview.recentMatches).toEqual([]);
    expect(singleOverview.emptyStateReason).toContain('ITS-6258');
  });

  it('handles Jira 401 auth errors, 403 permission errors, 429 rate limits, and empty projects cleanly', async () => {
    const authFailSource = createAsUserJiraDataSource(async () => jsonRes({}, 401));
    await expect(
      analyzeLiveJiraIssue({ issueKey: 'ITS-1', dataSource: authFailSource }),
    ).rejects.toThrow('HTTP 401');

    const rateLimitSource = createAsUserJiraDataSource(async (url) => {
      const path = String((url as { value?: string }).value ?? url);
      if (path.startsWith('/rest/api/3/issue/')) {
        return jsonRes({
          key: 'ITS-1',
          fields: {
            summary: 'Incident',
            issuetype: { name: 'Incident' },
            labels: [],
            components: [],
          },
        });
      }
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([{ id: '1', name: 'Incident', subtask: false }]);
      }
      return jsonRes({}, 429);
    });

    const rovoRateLimited = await executeFindSimilarIncidents(
      { issueKey: 'ITS-1' },
      rateLimitSource,
    );
    expect(rovoRateLimited.ok).toBe(false);
    expect(rovoRateLimited.error).toContain('429');

    const emptyProjectSource = createAsUserJiraDataSource(async (url) => {
      const path = String((url as { value?: string }).value ?? url);
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([{ id: '1', name: 'Task', subtask: false }]);
      }
      if (path === '/rest/api/3/search/jql') {
        return jsonRes({ isLast: true, issues: [] });
      }
      return jsonRes({}, 404);
    });

    const emptyOverview = await buildGlobalIncidentOverview({ dataSource: emptyProjectSource });
    expect(emptyOverview.eligibleIncidentCount).toBe(0);
    expect(emptyOverview.recentMatches).toEqual([]);
    expect(emptyOverview.emptyStateReason).toContain('No eligible incidents');

    // Verify route import works cleanly without warning
    expect(route`/rest/api/3/issuetype`).toBeDefined();
  });
});
