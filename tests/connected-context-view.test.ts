import {
  buildConnectedContextGraphModel,
  formatPaginationCapNote,
  mergeConnectedContextPage,
} from '../src/core/connected-context-view';
import {
  buildConnectedContextResult,
  buildTeamworkGraphQueryDiagnostic,
  fetchConnectedContextPage,
  sanitizeTeamworkGraphDiagnosticMessage,
  TEAMWORK_GRAPH_MAX_PAGE_SIZE,
  TWG_OPERATIONS,
  type ConnectedContextResult,
  type TeamworkGraphGateway,
  type TeamworkGraphHttpResult,
} from '../src/core/teamwork-graph';
import type { WorkspaceIncidentRecord } from '../src/core/workspace-types';

function makeIncidentStub(key: string): WorkspaceIncidentRecord {
  return {
    key,
    issueUrl: `https://example.atlassian.net/browse/${key}`,
    summary: `Incident ${key}`,
    description: null,
    status: 'Open',
    issueType: 'Incident',
    labels: ['incident'],
    components: [],
    created: '2026-11-28T00:00:00.000Z',
    projectKey: 'MOBL',
    missingFields: [],
    isSyntheticDemo: false,
    analysis: {
      assessment: {
        issueKey: key,
        issueUrl: `https://example.atlassian.net/browse/${key}`,
        summary: `Incident ${key}`,
        issueType: 'Incident',
        status: 'Open',
        eligibility: {
          eligible: true,
          matchedBy: 'issue-type',
          reason: 'Eligible incident',
          issueType: 'Incident',
          matchedLabels: ['incident'],
          warnings: [],
        },
        analysisStatus: 'matched',
        algorithmVersion: 'test',
        searchWindowLabel: 'Last 365 days',
        evaluatedCandidateCount: 10,
        candidateLimitReached: false,
        nonCausationNote: 'Deterministic similarity only.',
      },
      matches: [
        {
          historicalIssueKey: 'MOBL-286',
          historicalIssueUrl: 'https://example.atlassian.net/browse/MOBL-286',
          summary: 'Earlier matching incident',
          status: 'Done',
          created: '2026-10-11T00:00:00.000Z',
          score: 0.66,
          tier: 'Strong',
          evidence: {
            signals: [],
            contributingFields: [],
            missingDataLimitations: [],
          },
          explanation: {
            headline: 'Strong match',
            reasons: [],
            limitations: [],
          },
          correctiveActions: [],
          correctiveActionsMessage: '',
          inaccessibleLinkedKeys: [],
        },
      ],
      noMatchExplanation: null,
      limitations: [],
    },
  };
}

describe('Connected Context model, pagination, and state separation', () => {
  test('builds workspace context with space selection, user teams, assigned/reported separation, and empty space-teams safety', async () => {
    const mockGateway: TeamworkGraphGateway = {
      async executeQuery(_query, variables, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'remedytrace-MOBL' } };
        }
        if (op === TWG_OPERATIONS.jiraSpaceWorkItems) {
          expect(variables?.spaceAri).toBe('ari:cloud:jira:cloud-1:project/10000');
          expect(variables?.first).toBe(TEAMWORK_GRAPH_MAX_PAGE_SIZE);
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
                      summary: 'New payments rollout webhook failure',
                      status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
                      issueType: { name: 'Incident' },
                      webUrl: 'https://example.atlassian.net/browse/MOBL-305',
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'space-cursor-1' },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianTeamsBySpace) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianTeamsBySpace: {
                edges: [],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianUserInTeams) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserInTeams: {
                edges: [
                  {
                    node: {
                      __typename: 'AtlassianTeam',
                      id: 'ari:cloud:identity:team/team-pulse',
                      displayName: 'Team Pulse',
                      description: 'Core user membership',
                    },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems) {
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
                      summary: 'Unfinished corrective action',
                      status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
                      issueType: { name: 'Task' },
                    },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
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
                    id: 'ari:cloud:jira:cloud-1:issue/10286',
                    issueId: '10286',
                    key: 'MOBL-286',
                    summary: 'Earlier historical incident',
                    status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
                    issueType: { name: 'Incident' },
                  },
                },
              ],
              pageInfo: { hasNextPage: true, endCursor: 'reported-cursor-1' },
            },
          },
        };
      },
    };

    const result = await buildConnectedContextResult({
      gateway: mockGateway,
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [
        { id: '20000', key: 'OPS', name: 'Ops Space' },
        { id: '10000', key: 'MOBL', name: 'Mobile Dev' },
      ],
      nowIso: '2026-12-09T08:00:00.000Z',
    });

    expect(result.selectedSpace?.key).toBe('MOBL');
    expect(result.pageSizeLimit).toBe(25);
    expect(result.probe.overallStatus).toBe('available');
    expect(result.probe.jiraSpaceWorkItems.pageInfo).toEqual({
      hasNextPage: true,
      endCursor: 'space-cursor-1',
    });

    const model = buildConnectedContextGraphModel(result, [makeIncidentStub('MOBL-305')]);

    // Actual work items rendered and matched against active RemedyTrace incident analysis
    expect(model.workItems.map((w) => w.key)).toEqual(['MOBL-305', 'MOBL-310', 'MOBL-286']);
    const mobl305 = model.workItems.find((w) => w.key === 'MOBL-305');
    expect(mobl305?.matchedIncidentKey).toBe('MOBL-305');
    expect(mobl305?.matchedIncidentTier).toBe('Strong');

    // Assigned vs Reported strictly separated
    expect(model.assignedWorkItems.map((w) => w.key)).toEqual(['MOBL-310']);
    expect(model.reportedWorkItems.map((w) => w.key)).toEqual(['MOBL-286']);

    // User teams present; space teams empty; zero fabricated space -> team edges
    expect(model.userTeams.map((t) => t.displayName)).toEqual(['Team Pulse']);
    expect(model.spaceTeams).toEqual([]);
    expect(model.spaceTeamsUnavailable).toBe(true);
    expect(model.edges.some((e) => e.edgeType === 'SPACE_LINKED_TEAM')).toBe(false);
    expect(model.edges.some((e) => e.edgeType === 'USER_IN_TEAM')).toBe(true);

    // Cap note distinguishes retrieved from total
    expect(formatPaginationCapNote(result.probe.jiraSpaceWorkItems, 25)).toBe(
      '1 retrieved (page cap 25 · more available)',
    );
  });

  test('paginates a single curated connection with after cursor and deduplicates merged nodes', async () => {
    const initialGateway: TeamworkGraphGateway = {
      async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
        }
        if (op === TWG_OPERATIONS.jiraSpaceWorkItems) {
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
                      summary: 'Current incident',
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-page-2' },
              },
            },
          };
        }
        return {
          httpStatus: 200,
          ok: true,
          data: {
            atlassianTeamsBySpace: { edges: [] },
            atlassianUserInTeams: { edges: [] },
            atlassianUserAssignedJiraWorkItems: { edges: [] },
            atlassianUserReportedJiraWorkItems: { edges: [] },
          },
        };
      },
    };

    const initial: ConnectedContextResult = await buildConnectedContextResult({
      gateway: initialGateway,
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [{ id: '10000', key: 'MOBL', name: 'Mobile Dev' }],
      nowIso: '2026-12-09T08:00:00.000Z',
    });

    const seenCursors: unknown[] = [];
    const page2Gateway: TeamworkGraphGateway = {
      async executeQuery(_q, vars): Promise<TeamworkGraphHttpResult> {
        seenCursors.push(vars?.after);
        return {
          httpStatus: 200,
          ok: true,
          data: {
            jiraSpaceWorkItems: {
              edges: [
                // Duplicate node plus new node
                {
                  node: {
                    __typename: 'JiraWorkItem',
                    id: 'ari:cloud:jira:cloud-1:issue/10305',
                    issueId: '10305',
                    key: 'MOBL-305',
                    summary: 'Current incident',
                  },
                },
                {
                  node: {
                    __typename: 'JiraWorkItem',
                    id: 'ari:cloud:jira:cloud-1:issue/10281',
                    issueId: '10281',
                    key: 'MOBL-281',
                    summary: 'Checkout latency incident',
                  },
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        };
      },
    };

    const page = await fetchConnectedContextPage({
      gateway: page2Gateway,
      queryKey: 'jiraSpaceWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: initial.probe.jiraSpaceWorkItems.pageInfo?.endCursor,
      nowIso: '2026-12-09T08:02:00.000Z',
    });

    expect(seenCursors).toEqual(['cursor-page-2']);
    const merged = mergeConnectedContextPage(initial, page);
    expect(merged.generatedAtIso).toBe('2026-12-09T08:02:00.000Z');
    expect(merged.probe.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual([
      'MOBL-305',
      'MOBL-281',
    ]);
    expect(merged.probe.jiraSpaceWorkItems.itemCount).toBe(2);
    expect(merged.probe.jiraSpaceWorkItems.pageInfo?.hasNextPage).toBe(false);
    expect(formatPaginationCapNote(merged.probe.jiraSpaceWorkItems, 25)).toBe(
      '2 retrieved (page complete)',
    );
  });

  test('handles partial query failures independently without discarding valid graph sections', async () => {
    const partialGateway: TeamworkGraphGateway = {
      async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
        }
        if (op === TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems) {
          return { httpStatus: 403, ok: false, rawError: 'HTTP 403 Forbidden' };
        }
        if (op === TWG_OPERATIONS.atlassianUserInTeams) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserInTeams: {
                edges: [
                  {
                    node: {
                      __typename: 'AtlassianTeam',
                      id: 'ari:cloud:identity:team/team-echo',
                      displayName: 'Team Echo',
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
            jiraSpaceWorkItems: { edges: [] },
            atlassianTeamsBySpace: { edges: [] },
            atlassianUserReportedJiraWorkItems: { edges: [] },
          },
        };
      },
    };

    const result = await buildConnectedContextResult({
      gateway: partialGateway,
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [{ id: '10000', key: 'MOBL', name: 'Mobile Dev' }],
    });

    expect(result.probe.overallStatus).toBe('partial');
    expect(result.probe.atlassianUserAssignedJiraWorkItems.status).toBe(
      'permission-or-scope-unavailable',
    );
    expect(result.probe.atlassianUserInTeams.status).toBe('available');
    expect(result.probe.atlassianUserInTeams.items[0].displayName).toBe('Team Echo');
    expect(formatPaginationCapNote(result.probe.atlassianUserAssignedJiraWorkItems, 25)).toBe(
      'Permission or scope unavailable',
    );
  });

  test('preserves page 1 rows and cursor when page 2 fails with permission or generic error, and supports retry recovery', async () => {
    const initialGateway: TeamworkGraphGateway = {
      async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
        }
        if (op === TWG_OPERATIONS.jiraSpaceWorkItems) {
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
                      summary: 'Page 1 incident',
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-recoverable' },
              },
            },
          };
        }
        return {
          httpStatus: 200,
          ok: true,
          data: {
            atlassianTeamsBySpace: { edges: [] },
            atlassianUserInTeams: { edges: [] },
            atlassianUserAssignedJiraWorkItems: { edges: [] },
            atlassianUserReportedJiraWorkItems: { edges: [] },
          },
        };
      },
    };

    const page1 = await buildConnectedContextResult({
      gateway: initialGateway,
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [{ id: '10000', key: 'MOBL', name: 'Mobile Dev' }],
    });

    // 1) Page 2 returns permission-or-scope-unavailable
    const permFailPage = await fetchConnectedContextPage({
      gateway: {
        async executeQuery(): Promise<TeamworkGraphHttpResult> {
          return { httpStatus: 403, ok: false, rawError: 'HTTP 403 Forbidden' };
        },
      },
      queryKey: 'jiraSpaceWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: page1.probe.jiraSpaceWorkItems.pageInfo?.endCursor,
    });

    const afterPermFail = mergeConnectedContextPage(page1, permFailPage);
    expect(afterPermFail.probe.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual(['MOBL-305']);
    expect(afterPermFail.probe.jiraSpaceWorkItems.status).toBe('available');
    expect(afterPermFail.probe.jiraSpaceWorkItems.paginationError).toContain('403');
    expect(afterPermFail.probe.jiraSpaceWorkItems.paginationErrorStatus).toBe(
      'permission-or-scope-unavailable',
    );
    expect(afterPermFail.probe.jiraSpaceWorkItems.pageInfo).toEqual({
      hasNextPage: true,
      endCursor: 'cursor-recoverable',
    });

    // 2) Generic 502 error also preserves page 1 rows and cursor
    const genericFailPage = await fetchConnectedContextPage({
      gateway: {
        async executeQuery(): Promise<TeamworkGraphHttpResult> {
          return { httpStatus: 502, ok: false, rawError: 'HTTP 502 Bad Gateway' };
        },
      },
      queryKey: 'jiraSpaceWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: afterPermFail.probe.jiraSpaceWorkItems.pageInfo?.endCursor,
    });
    const afterGenericFail = mergeConnectedContextPage(afterPermFail, genericFailPage);
    expect(afterGenericFail.probe.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual([
      'MOBL-305',
    ]);
    expect(afterGenericFail.probe.jiraSpaceWorkItems.status).toBe('available');
    expect(afterGenericFail.probe.jiraSpaceWorkItems.paginationErrorStatus).toBe('error');
    expect(afterGenericFail.probe.jiraSpaceWorkItems.pageInfo?.endCursor).toBe(
      'cursor-recoverable',
    );

    // 3) Retry succeeds, clears pagination error, dedupes MOBL-305, appends MOBL-281, completes pageInfo
    const retrySuccessPage = await fetchConnectedContextPage({
      gateway: {
        async executeQuery(): Promise<TeamworkGraphHttpResult> {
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
                      summary: 'Page 1 incident',
                    },
                  },
                  {
                    node: {
                      __typename: 'JiraWorkItem',
                      id: 'ari:cloud:jira:cloud-1:issue/10281',
                      issueId: '10281',
                      key: 'MOBL-281',
                      summary: 'Page 2 incident',
                    },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        },
      },
      queryKey: 'jiraSpaceWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: afterGenericFail.probe.jiraSpaceWorkItems.pageInfo?.endCursor,
    });

    const recovered = mergeConnectedContextPage(afterGenericFail, retrySuccessPage);
    expect(recovered.probe.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual([
      'MOBL-305',
      'MOBL-281',
    ]);
    expect(recovered.probe.jiraSpaceWorkItems.itemCount).toBe(2);
    expect(recovered.probe.jiraSpaceWorkItems.paginationError).toBeNull();
    expect(recovered.probe.jiraSpaceWorkItems.pageInfo?.hasNextPage).toBe(false);
    expect(recovered.probe.jiraSpaceWorkItems.pageInfo?.endCursor).toBeNull();

    // 4) Failed page 1 (0 initial items) is never misclassified as empty
    const emptyBase = await buildConnectedContextResult({
      gateway: {
        async executeQuery(_q, _v, op): Promise<TeamworkGraphHttpResult> {
          if (op === TWG_OPERATIONS.echo) return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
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
      },
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [{ id: '10000', key: 'MOBL', name: 'Mobile Dev' }],
    });
    const failedEmptyRetry = mergeConnectedContextPage(emptyBase, permFailPage);
    expect(failedEmptyRetry.probe.jiraSpaceWorkItems.status).toBe(
      'permission-or-scope-unavailable',
    );
  });

  test('builds safe sanitized structured diagnostics without leaking tokens, emails, or cursors', () => {
    const sanitized = sanitizeTeamworkGraphDiagnosticMessage(
      'Bearer eyJhbGciOi.secret.sig failed for alice@example.com with after=cursorSecret12345',
    );
    expect(sanitized).toBe(
      'Bearer [REDACTED] failed for [EMAIL_REDACTED] with after=[REDACTED]',
    );

    const diag = buildTeamworkGraphQueryDiagnostic({
      entry: {
        queryKey: 'jiraSpaceWorkItems',
        operationName: 'remedytrace_jiraSpaceWorkItems',
        status: 'permission-or-scope-unavailable',
        httpStatus: 403,
        itemCount: 0,
        items: [],
        pageInfo: { hasNextPage: false, endCursor: null },
        graphqlErrors: ['Forbidden for user alice@example.com with token=abcdef12345'],
        note: 'HTTP 403',
      },
      hasAfterCursor: true,
      requestId: 'req-uuid-123',
    });

    expect(diag).toEqual({
      queryKey: 'jiraSpaceWorkItems',
      status: 'permission-or-scope-unavailable',
      httpStatus: 403,
      graphqlErrorCategory: 'permission-or-scope',
      graphqlErrorMessage: 'Forbidden for user [EMAIL_REDACTED] with token=[REDACTED]',
      itemCount: 0,
      hasNextPage: false,
      hasAfterCursor: true,
      requestId: 'req-uuid-123',
    });
  });

  test('keeps Relationship Explorer edge counts consistent with paginated 25 + 8 = 33 space and reported records', async () => {
    const makeWorkItemBatch = (prefix: string, start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const num = start + idx;
        return {
          __typename: 'JiraWorkItem',
          id: `ari:cloud:jira:cloud-1:issue/${prefix}-${num}`,
          issueId: `${prefix}-${num}`,
          key: `MOBL-${num}`,
          summary: `Work item ${num}`,
          status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
          issueType: { name: 'Incident' },
        };
      });

    const makeTeamBatch = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        __typename: 'AtlassianTeam',
        id: `ari:cloud:identity:team/team-${idx + 1}`,
        displayName: `Team ${idx + 1}`,
      }));

    const gateway: TeamworkGraphGateway = {
      async executeQuery(_q, vars, op): Promise<TeamworkGraphHttpResult> {
        if (op === TWG_OPERATIONS.echo) {
          return { httpStatus: 200, ok: true, data: { echo: 'ok' } };
        }
        if (op === TWG_OPERATIONS.jiraSpaceWorkItems) {
          const isPage2 = vars?.after === 'space-after-25';
          return {
            httpStatus: 200,
            ok: true,
            data: {
              jiraSpaceWorkItems: {
                edges: makeWorkItemBatch('sp', isPage2 ? 126 : 101, isPage2 ? 8 : 25).map(
                  (node) => ({ node }),
                ),
                pageInfo: isPage2
                  ? { hasNextPage: false, endCursor: null }
                  : { hasNextPage: true, endCursor: 'space-after-25' },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianTeamsBySpace) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianTeamsBySpace: {
                edges: [],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianUserInTeams) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserInTeams: {
                edges: makeTeamBatch(20).map((node) => ({ node })),
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
        if (op === TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems) {
          return {
            httpStatus: 200,
            ok: true,
            data: {
              atlassianUserAssignedJiraWorkItems: {
                edges: makeWorkItemBatch('as', 201, 6).map((node) => ({ node })),
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
        const isPage2 = vars?.after === 'rep-after-25';
        return {
          httpStatus: 200,
          ok: true,
          data: {
            atlassianUserReportedJiraWorkItems: {
              edges: makeWorkItemBatch('rp', isPage2 ? 326 : 301, isPage2 ? 8 : 25).map(
                (node) => ({ node }),
              ),
              pageInfo: isPage2
                ? { hasNextPage: false, endCursor: null }
                : { hasNextPage: true, endCursor: 'rep-after-25' },
            },
          },
        };
      },
    };

    const page1 = await buildConnectedContextResult({
      gateway,
      cloudId: 'cloud-1',
      userAccountId: 'acct-1',
      availableSpaces: [{ id: '10000', key: 'MOBL', name: 'Mobile Dev' }],
    });

    const model1 = buildConnectedContextGraphModel(page1, []);
    expect(model1.spaceWorkItems).toHaveLength(25);
    expect(model1.reportedWorkItems).toHaveLength(25);
    expect(model1.assignedWorkItems).toHaveLength(6);
    expect(model1.userTeams).toHaveLength(20);
    expect(model1.edges.filter((e) => e.edgeType === 'SPACE_HAS_WORK_ITEM')).toHaveLength(25);
    expect(model1.edges.filter((e) => e.edgeType === 'USER_REPORTED_WORK_ITEM')).toHaveLength(25);
    expect(model1.edges).toHaveLength(76);
    expect(model1.counts.spaceWorkItemsHasMore).toBe(true);
    expect(model1.counts.reportedWorkItemsHasMore).toBe(true);

    // Paginate both reported and space queries (25 + 8 = 33 each)
    const reportedPage2 = await fetchConnectedContextPage({
      gateway,
      queryKey: 'atlassianUserReportedJiraWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: page1.probe.atlassianUserReportedJiraWorkItems.pageInfo?.endCursor,
    });
    const afterReported = mergeConnectedContextPage(page1, reportedPage2);

    const spacePage2 = await fetchConnectedContextPage({
      gateway,
      queryKey: 'jiraSpaceWorkItems',
      cloudId: 'cloud-1',
      projectId: '10000',
      userAccountId: 'acct-1',
      after: afterReported.probe.jiraSpaceWorkItems.pageInfo?.endCursor,
    });
    const afterBoth = mergeConnectedContextPage(afterReported, spacePage2);

    const modelAfter = buildConnectedContextGraphModel(afterBoth, []);
    expect(modelAfter.spaceWorkItems).toHaveLength(33);
    expect(modelAfter.reportedWorkItems).toHaveLength(33);
    expect(modelAfter.counts.spaceWorkItemsRetrieved).toBe(33);
    expect(modelAfter.counts.reportedWorkItemsRetrieved).toBe(33);
    expect(modelAfter.counts.spaceWorkItemsHasMore).toBe(false);
    expect(modelAfter.counts.reportedWorkItemsHasMore).toBe(false);
    expect(modelAfter.edges.filter((e) => e.edgeType === 'SPACE_HAS_WORK_ITEM')).toHaveLength(33);
    expect(modelAfter.edges.filter((e) => e.edgeType === 'USER_REPORTED_WORK_ITEM')).toHaveLength(33);
    expect(modelAfter.edges.filter((e) => e.edgeType === 'USER_ASSIGNED_WORK_ITEM')).toHaveLength(6);
    expect(modelAfter.edges.filter((e) => e.edgeType === 'USER_IN_TEAM')).toHaveLength(20);
    expect(modelAfter.edges.filter((e) => e.edgeType === 'SPACE_LINKED_TEAM')).toHaveLength(0);
    expect(modelAfter.edges).toHaveLength(92);
  });
});
