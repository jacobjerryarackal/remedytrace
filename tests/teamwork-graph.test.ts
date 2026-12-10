import {
  buildAtlassianUserAri,
  buildJiraSpaceAri,
  buildJiraWorkItemAri,
  clampTeamworkGraphPageSize,
  extractCloudIdFromContext,
  isValidTeamworkGraphOperationName,
  probeTeamworkGraphQueries,
  TEAMWORK_GRAPH_MAX_PAGE_SIZE,
  TWG_ATLASSIAN_TEAMS_BY_SPACE_QUERY,
  TWG_ATLASSIAN_USER_ASSIGNED_WORK_ITEMS_QUERY,
  TWG_ATLASSIAN_USER_IN_TEAMS_QUERY,
  TWG_ATLASSIAN_USER_REPORTED_WORK_ITEMS_QUERY,
  TWG_ECHO_QUERY,
  TWG_JIRA_SPACE_WORK_ITEMS_QUERY,
  TWG_OPERATIONS,
  type TeamworkGraphGateway,
  type TeamworkGraphHttpResult,
} from '../src/core/teamwork-graph';
import { createAsUserTeamworkGraphGateway } from '../src/jira/teamwork-graph-client';

describe('Teamwork Graph curated-query probe & isolation', () => {
  test('validates [company]_[operation] naming format and verifies every exported GraphQL query matches its operation name', () => {
    expect(isValidTeamworkGraphOperationName('remedytrace_twgEcho')).toBe(true);
    expect(isValidTeamworkGraphOperationName('RemedyTraceTwgEcho')).toBe(false);
    expect(isValidTeamworkGraphOperationName('ab_validOp')).toBe(false);
    expect(isValidTeamworkGraphOperationName('remedytrace_abc')).toBe(false);
    expect(isValidTeamworkGraphOperationName(`remedytrace_${'a'.repeat(95)}`)).toBe(false);

    const queryPairs = [
      [TWG_OPERATIONS.echo, TWG_ECHO_QUERY],
      [TWG_OPERATIONS.jiraSpaceWorkItems, TWG_JIRA_SPACE_WORK_ITEMS_QUERY],
      [TWG_OPERATIONS.atlassianTeamsBySpace, TWG_ATLASSIAN_TEAMS_BY_SPACE_QUERY],
      [TWG_OPERATIONS.atlassianUserInTeams, TWG_ATLASSIAN_USER_IN_TEAMS_QUERY],
      [
        TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems,
        TWG_ATLASSIAN_USER_ASSIGNED_WORK_ITEMS_QUERY,
      ],
      [
        TWG_OPERATIONS.atlassianUserReportedJiraWorkItems,
        TWG_ATLASSIAN_USER_REPORTED_WORK_ITEMS_QUERY,
      ],
    ] as const;

    for (const [opName, queryText] of queryPairs) {
      expect(isValidTeamworkGraphOperationName(opName)).toBe(true);
      expect(queryText).toContain(`query ${opName}(`);
      expect(queryText).not.toMatch(/\bjiraWorkItem\s*\(/);
      expect(queryText).not.toContain('cypherQuery');
      expect(queryText).not.toContain('customQuery');
    }
  });

  test('constructs ARIs only when valid IDs exist and extracts cloudId from Forge context', () => {
    expect(buildJiraWorkItemAri('cloud-1', '10305')).toBe('ari:cloud:jira:cloud-1:issue/10305');
    expect(buildJiraWorkItemAri(null, '10305')).toBeNull();
    expect(buildJiraWorkItemAri('cloud-1', '')).toBeNull();

    expect(buildJiraSpaceAri('cloud-1', '10000')).toBe('ari:cloud:jira:cloud-1:project/10000');
    expect(buildJiraSpaceAri('cloud-1', null)).toBeNull();

    expect(buildAtlassianUserAri('557058:abc')).toBe('ari:cloud:identity::user/557058:abc');
    expect(buildAtlassianUserAri('ari:cloud:identity::user/557058:abc')).toBe(
      'ari:cloud:identity::user/557058:abc',
    );
    expect(buildAtlassianUserAri(undefined)).toBeNull();

    expect(extractCloudIdFromContext({ cloudId: 'abc-123' })).toBe('abc-123');
    expect(
      extractCloudIdFromContext({
        installContext: 'ari:cloud:jira::site/687cc33d-db4b-4248-87f0-9b91191d3b62',
      }),
    ).toBe('687cc33d-db4b-4248-87f0-9b91191d3b62');
    expect(extractCloudIdFromContext({})).toBeNull();
  });

  test('parses successful curated query responses and clamps first <= 25 (test fixture)', async () => {
    expect(clampTeamworkGraphPageSize(100)).toBe(TEAMWORK_GRAPH_MAX_PAGE_SIZE);
    expect(clampTeamworkGraphPageSize(0)).toBe(1);

    const observedCalls: Array<{ op?: string; vars?: Record<string, unknown> }> = [];
    const mockGateway: TeamworkGraphGateway = {
      async executeQuery(_query, variables, operationName): Promise<TeamworkGraphHttpResult> {
        observedCalls.push({ op: operationName, vars: variables });
        if (operationName === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'remedytrace-MOBL-305' } };
        }
        if (operationName === TWG_OPERATIONS.jiraSpaceWorkItems) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              jiraSpaceWorkItems: {
                edges: [
                  {
                    node: {
                      __typename: 'JiraWorkItem',
                      id: 'ari:cloud:jira:cloud-1:issue/10305',
                      issueId: '10305',
                      key: 'MOBL-305',
                      summary: '[DEMO] Capture HTTP 403',
                      status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
                      issueType: { name: 'Task' },
                    },
                  },
                  {
                    node: {
                      __typename: 'JiraWorkItem',
                      id: 'ari:cloud:jira:cloud-1:issue/10286',
                      issueId: '10286',
                      key: 'MOBL-286',
                      summary: '[DEMO] Earlier 403',
                    },
                  },
                ],
              },
            },
          };
        }
        if (operationName === TWG_OPERATIONS.atlassianTeamsBySpace) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianTeamsBySpace: {
                edges: [
                  {
                    node: {
                      __typename: 'AtlassianTeam',
                      id: 'ari:cloud:identity:team/team-space',
                      displayName: 'Reliability Engineering',
                    },
                  },
                ],
              },
            },
          };
        }
        if (operationName === TWG_OPERATIONS.atlassianUserInTeams) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserInTeams: {
                edges: [
                  {
                    node: {
                      __typename: 'AtlassianTeam',
                      id: 'ari:cloud:identity:team/team-1',
                      displayName: 'Core Payments',
                    },
                  },
                ],
              },
            },
          };
        }
        if (operationName === TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserAssignedJiraWorkItems: {
                edges: [
                  {
                    node: {
                      __typename: 'JiraWorkItem',
                      id: 'ari:cloud:jira:cloud-1:issue/10310',
                      issueId: '10310',
                      key: 'MOBL-310',
                      summary: '[DEMO] Enforce signing config validation',
                    },
                  },
                ],
              },
            },
          };
        }
        return {
          httpStatus: 200,
          ok: true,
          data: {
            atlassianUserReportedJiraWorkItems: {
              edges: [
                {
                  node: {
                    __typename: 'JiraWorkItem',
                    id: 'ari:cloud:jira:cloud-1:issue/10305',
                    issueId: '10305',
                    key: 'MOBL-305',
                    summary: '[DEMO] Capture HTTP 403',
                  },
                },
              ],
            },
          },
        };
      },
    };

    const res = await probeTeamworkGraphQueries({
      gateway: mockGateway,
      cloudId: 'cloud-1',
      issueId: '10305',
      issueKey: 'MOBL-305',
      projectId: '10000',
      userAccountId: 'acct-1',
      first: 99,
    });

    expect(res.overallStatus).toBe('available');
    expect(res.echo.status).toBe('available');
    expect(res.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual(['MOBL-305', 'MOBL-286']);
    expect(res.atlassianTeamsBySpace.items[0].displayName).toBe('Reliability Engineering');
    expect(res.atlassianUserInTeams.items[0].displayName).toBe('Core Payments');
    expect(res.atlassianUserAssignedJiraWorkItems.items[0].key).toBe('MOBL-310');
    expect(res.atlassianUserReportedJiraWorkItems.items[0].key).toBe('MOBL-305');

    for (const call of observedCalls) {
      expect(isValidTeamworkGraphOperationName(call.op ?? '')).toBe(true);
      if (call.vars && 'first' in call.vars) {
        expect(call.vars.first).toBe(25);
      }
    }
  });

  test('reports empty successful HTTP 200 responses cleanly without fabricating nodes', async () => {
    const emptyGateway: TeamworkGraphGateway = {
      async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
        }
        return {
          httpStatus: 200,
          ok: true,
          data: {
            jiraSpaceWorkItems: { edges: [] },
            atlassianTeamsBySpace: { edges: [] },
            atlassianUserInTeams: { edges: [] },
            atlassianUserAssignedJiraWorkItems: { edges: [] },
            atlassianUserReportedJiraWorkItems: { edges: [] },
          },
        };
      },
    };

    const res = await probeTeamworkGraphQueries({
      gateway: emptyGateway,
      cloudId: 'cloud-1',
      issueId: '10305',
      projectId: '10000',
      userAccountId: 'acct-1',
    });

    expect(res.overallStatus).toBe('empty');
    expect(res.echo.status).toBe('available');
    expect(res.jiraSpaceWorkItems.status).toBe('empty');
    expect(res.atlassianTeamsBySpace.status).toBe('empty');
    expect(res.atlassianUserInTeams.status).toBe('empty');
    expect(res.jiraSpaceWorkItems.items).toEqual([]);
  });

  test('distinguishes unsupported fields, permission/scope failures, and gateway validation errors cleanly', async () => {
    const mixedFailGateway: TeamworkGraphGateway = {
      async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return {
            httpStatus: 400,
            ok: false,
            rawError:
              'You must set an operation name of the shape `[company]_[operation]` with company >= 3 chars',
          };
        }
        if (op === TWG_OPERATIONS.jiraSpaceWorkItems) {
          return {
            httpStatus: 200,
            ok: true,
            errors: [{ message: "Validation error (FieldUndefined@[jiraSpaceWorkItems])" }],
          };
        }
        if (op === TWG_OPERATIONS.atlassianTeamsBySpace) {
          return { httpStatus: 403, ok: false, rawError: 'HTTP 403 Forbidden' };
        }
        return {
          httpStatus: 200,
          ok: true,
          errors: [{ message: 'Missing required scope read:graph:user:atlassian' }],
        };
      },
    };

    const res = await probeTeamworkGraphQueries({
      gateway: mixedFailGateway,
      cloudId: 'cloud-1',
      issueId: '10305',
      projectId: '10000',
      userAccountId: 'acct-1',
    });

    expect(res.echo.status).toBe('error');
    expect(res.jiraSpaceWorkItems.status).toBe('unsupported');
    expect(res.atlassianTeamsBySpace.status).toBe('permission-or-scope-unavailable');
    expect(res.atlassianUserInTeams.status).toBe('permission-or-scope-unavailable');
    expect(res.overallStatus).toBe('scope-or-permission-unavailable');
    expect(res.jiraSpaceWorkItems.items).toEqual([]);
  });

  test('createAsUserTeamworkGraphGateway captures GraphQL errors and runtime errors cleanly', async () => {
    const gw = createAsUserTeamworkGraphGateway(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        data: null,
        errors: [{ message: 'Validation error of type FieldUndefined' }],
      }),
      text: async () => '',
    }));

    const out = await gw.executeQuery('query remedytrace_test { test }');
    expect(out.ok).toBe(true);
    expect(out.errors?.[0].message).toContain('FieldUndefined');

    const failGw = createAsUserTeamworkGraphGateway(async () => {
      throw new Error('Network error');
    });
    const errOut = await failGw.executeQuery('query remedytrace_test { test }');
    expect(errOut.ok).toBe(false);
    expect(errOut.rawError).toBe('Network error');
  });
});
