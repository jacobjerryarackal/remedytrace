import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { createFoundationStatus } from '../core/health';
import {
  BOUNDED_JQL_QUERY,
  buildJiraSearchRequest,
  JIRA_SEARCH_MAX_PAGES,
  JIRA_SEARCH_MAX_RESULTS,
  parseJiraSearchPage,
  summarizeJiraSearchPages,
  type ParsedJiraSearchPage,
} from '../core/jira-search';
import { buildDemoWorkspaceSnapshot, createDemoReadDataSource } from '../core/demo-workspace';
import { buildLiveWorkspaceSnapshot } from '../core/live-workspace-service';
import {
  analyzeLiveJiraIssue,
  buildGlobalIncidentOverview,
} from '../core/live-incident-service';
import type {
  AddCorrectiveActionCommentPayload,
  AddCorrectiveActionCommentResponse,
  CreateEscalationIssueResponse,
  EscalationIssueActionPayload,
  FoundationStatusResponse,
  GlobalIncidentOverviewResponse,
  IssuePanelContextPayload,
  IssuePanelContextResponse,
  JiraDiscoveryResponse,
  JiraSearchProofResponse,
  LiveIssueAnalysisResponse,
  PrepareEscalationIssueResponse,
} from '../core/types';
import { executeAddCorrectiveActionComment } from '../core/corrective-action-comment';
import {
  executeCreateEscalationIssue,
  prepareEscalationIssueDraft,
} from '../core/escalation-issue';
import {
  buildConnectedContextResult,
  buildTeamworkGraphQueryDiagnostic,
  extractCloudIdFromContext,
  fetchConnectedContextPage,
  probeTeamworkGraphQueries,
  sanitizeTeamworkGraphDiagnosticMessage,
  type ConnectedContextPageResult,
  type ConnectedContextResult,
  type TeamworkGraphPaginatedQueryKey,
  type TeamworkGraphProbeResult,
} from '../core/teamwork-graph';
import { createAsUserTeamworkGraphGateway } from '../jira/teamwork-graph-client';
import type { WorkspaceMode, WorkspaceResponse } from '../core/workspace-types';
import {
  executeDraftEscalation,
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '../actions/incident-actions';
import {
  createAsUserJiraCommentGateway,
  createAsUserJiraDataSource,
  createAsUserJiraEscalationGateway,
  formatJiraHttpError,
} from '../jira/incident-client';
import { runReadOnlyJiraDiscovery } from '../jira/jira-discovery-client';
import { createAsUserSampleDataGateway } from '../jira/sample-data-client';
import {
  formatSampleDataPermissionError,
  loadSampleDataIntoJira,
  removeSampleDataFromJira,
  runSampleLoadStep,
  runSampleRemoveStep,
  type JiraProjectOption,
  type LoadSampleIncidentsResult,
  type RemoveSampleDataResult,
  type RemoveSampleStepResult,
  type SampleLoadStepId,
  type SampleLoadStepResult,
} from '../core/sample-data-loader';

const resolver = new Resolver();

function formatJiraApiError(error: unknown): string {
  if (error && typeof error === 'object') {
    const errObj = error as { name?: unknown; status?: unknown; message?: unknown };
    if (errObj.name === 'NEEDS_AUTHENTICATION_ERR' || errObj.status === 401) {
      return 'Jira authorization is required for read:jira-work before searching issues.';
    }
    if (typeof errObj.message === 'string' && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }
  return 'Unknown error querying Jira issues.';
}

async function readHttpErrorDetail(response: {
  status: number;
  statusText: string;
  text: () => Promise<string>;
}): Promise<string> {
  try {
    const rawText = await response.text();
    if (!rawText) {
      return `Jira search failed with HTTP ${response.status} ${response.statusText}`.trim();
    }
    try {
      const parsed = JSON.parse(rawText) as { errorMessages?: unknown };
      if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
        return `Jira search failed (HTTP ${response.status}): ${String(parsed.errorMessages[0])}`;
      }
    } catch {
      // Fall back to plain response body text when Jira returns non-JSON error output.
    }
    return `Jira search failed (HTTP ${response.status}): ${rawText.slice(0, 200)}`;
  } catch {
    return `Jira search failed with HTTP ${response.status} ${response.statusText}`.trim();
  }
}

resolver.define<Record<string, never>, FoundationStatusResponse>(
  'getFoundationStatus',
  async ({ context }): Promise<FoundationStatusResponse> => {
    try {
      console.info('getFoundationStatus invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
      });
      const data = createFoundationStatus('RemedyTrace');
      return { data };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading foundation status';
      console.error('getFoundationStatus failed:', message);
      return { error: message };
    }
  },
);

resolver.define<IssuePanelContextPayload, IssuePanelContextResponse>(
  'getIssuePanelContext',
  async ({ payload, context }): Promise<IssuePanelContextResponse> => {
    try {
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      console.info('getIssuePanelContext invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
        issueKey: issueKey || 'missing',
      });

      if (!issueKey) {
        return { error: 'Jira issue key is missing from request payload.' };
      }

      return { data: { issueKey } };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading issue panel context';
      console.error('getIssuePanelContext failed:', message);
      return { error: message };
    }
  },
);

resolver.define<Record<string, never>, JiraSearchProofResponse>(
  'searchRecentJiraIssues',
  async ({ context }): Promise<JiraSearchProofResponse> => {
    try {
      const pages: ParsedJiraSearchPage[] = [];
      let nextPageToken: string | undefined;

      for (let pageIndex = 0; pageIndex < JIRA_SEARCH_MAX_PAGES; pageIndex += 1) {
        const requestBody = buildJiraSearchRequest({
          jql: BOUNDED_JQL_QUERY,
          nextPageToken,
          maxResults: JIRA_SEARCH_MAX_RESULTS,
        });

        const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        });

        if (!response.ok) {
          const errorDetail = await readHttpErrorDetail(response);
          console.error('searchRecentJiraIssues HTTP error:', errorDetail);
          return { error: errorDetail };
        }

        const rawJson: unknown = await response.json();
        const parsedPage = parseJiraSearchPage(rawJson);
        pages.push(parsedPage);

        if (parsedPage.isLast || !parsedPage.nextPageToken) {
          break;
        }
        nextPageToken = parsedPage.nextPageToken;
      }

      const data = summarizeJiraSearchPages(pages, BOUNDED_JQL_QUERY);
      console.info('searchRecentJiraIssues invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
        pagesFetched: data.pagesFetched,
        loadedCount: data.loadedCount,
        limitReached: data.limitReached,
      });

      return { data };
    } catch (error) {
      const message = formatJiraApiError(error);
      console.error('searchRecentJiraIssues failed:', message);
      return { error: message };
    }
  },
);

resolver.define<Record<string, never>, JiraDiscoveryResponse>(
  'discoverJiraData',
  async ({ context }): Promise<JiraDiscoveryResponse> => {
    try {
      const data = await runReadOnlyJiraDiscovery();
      console.info(
        'discoverJiraData report',
        JSON.stringify({
          extensionType: context?.extension?.type ?? 'unknown',
          availableIssueTypes: data.availableIssueTypes.map((t) =>
            t.subtask ? `${t.name} (subtask)` : t.name,
          ),
          projectsObserved: data.projectsObserved,
          moblIssueCount: data.moblIssueCount,
          moblLimitReached: data.moblLimitReached,
          siteRecentCount: data.siteRecentCount,
          siteRecentLimitReached: data.siteRecentLimitReached,
          issueTypeCounts: data.issueTypeCounts,
          labelsFound: data.labelsFound,
          componentsFound: data.componentsFound,
          explicitIncidentKeys: data.explicitIncidentKeys,
          explicitIncidentLabelsFound: data.explicitIncidentLabelsFound,
          explicitCorrectiveActionKeys: data.explicitCorrectiveActionKeys,
          issuesWithLinks: data.issuesWithLinks,
          issuesWithSubtasks: data.issuesWithSubtasks,
          explicitIncidentActionLinks: data.explicitIncidentActionLinks,
          sampledSingleIssues: data.sampledSingleIssues,
          moblPreviewKeys: data.moblPreviewKeys,
          missingInformation: data.missingInformation,
        }),
      );
      return { data };
    } catch (error) {
      const message = formatJiraApiError(error);
      console.error('discoverJiraData failed:', message);
      return { error: message };
    }
  },
);

async function runIssueTeamworkGraphProbe(options: {
  issueKey: string;
  dataSource: ReturnType<typeof createAsUserJiraDataSource>;
  context: unknown;
}): Promise<TeamworkGraphProbeResult> {
  const rawCurrent = await options.dataSource.getIssue(options.issueKey);
  const rawFields = (rawCurrent.fields ?? {}) as Record<string, unknown>;
  const projectObj = rawFields.project as { id?: unknown } | undefined;
  const assigneeObj = rawFields.assignee as { accountId?: unknown } | undefined;
  const actorAccountId =
    options.context &&
    typeof (options.context as { accountId?: unknown }).accountId === 'string'
      ? (options.context as { accountId: string }).accountId
      : null;
  const userAccountId =
    typeof assigneeObj?.accountId === 'string' && assigneeObj.accountId.trim()
      ? assigneeObj.accountId.trim()
      : actorAccountId;

  return probeTeamworkGraphQueries({
    gateway: createAsUserTeamworkGraphGateway(),
    cloudId: extractCloudIdFromContext(options.context),
    issueId: typeof rawCurrent.id === 'string' ? rawCurrent.id : null,
    issueKey: rawCurrent.key,
    projectId: typeof projectObj?.id === 'string' ? projectObj.id : null,
    userAccountId,
  });
}

resolver.define<IssuePanelContextPayload, LiveIssueAnalysisResponse>(
  'analyzeIssueIncident',
  async ({ payload, context }): Promise<LiveIssueAnalysisResponse> => {
    try {
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!issueKey) {
        return { error: 'Jira issue key is required to analyze incident history.' };
      }

      const dataSource = createAsUserJiraDataSource();
      const data = await analyzeLiveJiraIssue({ issueKey, dataSource });

      if (extractCloudIdFromContext(context)) {
        try {
          const twgProbe = await runIssueTeamworkGraphProbe({
            issueKey: data.assessment.issueKey,
            dataSource,
            context,
          });
          console.info('teamworkGraphProbe completed', {
            issueKey: data.assessment.issueKey,
            overallStatus: twgProbe.overallStatus,
            echoStatus: twgProbe.echo.status,
            jiraSpaceWorkItemsStatus: twgProbe.jiraSpaceWorkItems.status,
            jiraSpaceWorkItemsCount: twgProbe.jiraSpaceWorkItems.itemCount,
            jiraSpaceWorkItemKeys: twgProbe.jiraSpaceWorkItems.items
              .map((i) => i.key)
              .filter(Boolean)
              .slice(0, 5),
            atlassianTeamsBySpaceStatus: twgProbe.atlassianTeamsBySpace.status,
            atlassianTeamsBySpaceCount: twgProbe.atlassianTeamsBySpace.itemCount,
            atlassianTeamsBySpaceNames: twgProbe.atlassianTeamsBySpace.items
              .map((t) => t.displayName)
              .filter(Boolean)
              .slice(0, 5),
            atlassianUserInTeamsStatus: twgProbe.atlassianUserInTeams.status,
            atlassianUserInTeamsCount: twgProbe.atlassianUserInTeams.itemCount,
            atlassianUserInTeamsNames: twgProbe.atlassianUserInTeams.items
              .map((t) => t.displayName)
              .filter(Boolean)
              .slice(0, 5),
            atlassianUserAssignedWorkItemsStatus:
              twgProbe.atlassianUserAssignedJiraWorkItems.status,
            atlassianUserAssignedWorkItemsCount:
              twgProbe.atlassianUserAssignedJiraWorkItems.itemCount,
            atlassianUserReportedWorkItemsStatus:
              twgProbe.atlassianUserReportedJiraWorkItems.status,
            atlassianUserReportedWorkItemsCount:
              twgProbe.atlassianUserReportedJiraWorkItems.itemCount,
            atlassianUserReportedWorkItemKeys:
              twgProbe.atlassianUserReportedJiraWorkItems.items
                .map((i) => i.key)
                .filter(Boolean)
                .slice(0, 5),
            limitations: twgProbe.limitations,
          });
        } catch (twgError) {
          console.warn('teamworkGraphProbe failed safely without affecting Jira REST:', {
            issueKey: data.assessment.issueKey,
            error: twgError instanceof Error ? twgError.message : 'Unknown TWG probe error',
          });
        }
      }

      console.info('analyzeIssueIncident completed', {
        extensionType: context?.extension?.type ?? 'unknown',
        issueKey: data.assessment.issueKey,
        eligible: data.assessment.eligibility.eligible,
        analysisStatus: data.assessment.analysisStatus,
        evaluatedCandidateCount: data.assessment.evaluatedCandidateCount,
        matchCount: data.matches.length,
      });

      return { data };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('analyzeIssueIncident failed:', message);
      return { error: message };
    }
  },
);

function extractAccountIdFromContext(context: unknown): string | null {
  return context &&
    typeof (context as { accountId?: unknown }).accountId === 'string' &&
    (context as { accountId: string }).accountId.trim().length > 0
    ? (context as { accountId: string }).accountId.trim()
    : null;
}

function extractRequestIdFromContext(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null;
  const rec = context as Record<string, unknown>;
  for (const key of ['requestId', 'invocationId', 'traceId'] as const) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

const VALID_CONNECTED_CONTEXT_PAGINATED_KEYS: ReadonlySet<TeamworkGraphPaginatedQueryKey> = new Set([
  'jiraSpaceWorkItems',
  'atlassianTeamsBySpace',
  'atlassianUserInTeams',
  'atlassianUserAssignedJiraWorkItems',
  'atlassianUserReportedJiraWorkItems',
]);

resolver.define<
  { projectKey?: string; first?: number },
  { data?: ConnectedContextResult; error?: string }
>('getConnectedContext', async ({ payload, context }) => {
  const requestId = extractRequestIdFromContext(context);
  try {
    const requestedProjectKey =
      typeof payload?.projectKey === 'string' && payload.projectKey.trim().length > 0
        ? payload.projectKey.trim()
        : undefined;
    const first = typeof payload?.first === 'number' ? payload.first : undefined;
    const cloudId = extractCloudIdFromContext(context);
    const userAccountId = extractAccountIdFromContext(context);

    const sampleGateway = createAsUserSampleDataGateway();
    const projects = await sampleGateway.listProjects();
    const availableSpaces = projects.map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      projectTypeKey: p.projectTypeKey ?? null,
    }));

    const data = await buildConnectedContextResult({
      gateway: createAsUserTeamworkGraphGateway(),
      cloudId,
      userAccountId,
      availableSpaces,
      requestedProjectKey,
      first,
    });

    const queryDiagnostics = [
      data.probe.jiraSpaceWorkItems,
      data.probe.atlassianTeamsBySpace,
      data.probe.atlassianUserInTeams,
      data.probe.atlassianUserAssignedJiraWorkItems,
      data.probe.atlassianUserReportedJiraWorkItems,
    ].map((entry) =>
      buildTeamworkGraphQueryDiagnostic({
        entry,
        hasAfterCursor: false,
        requestId,
      }),
    );

    console.info('getConnectedContext completed', {
      extensionType: context?.extension?.type ?? 'unknown',
      requestId,
      selectedSpaceKey: data.selectedSpace?.key ?? null,
      overallStatus: data.probe.overallStatus,
      jiraSpaceWorkItemsCount: data.probe.jiraSpaceWorkItems.itemCount,
      atlassianTeamsBySpaceCount: data.probe.atlassianTeamsBySpace.itemCount,
      atlassianUserInTeamsCount: data.probe.atlassianUserInTeams.itemCount,
      atlassianUserAssignedWorkItemsCount:
        data.probe.atlassianUserAssignedJiraWorkItems.itemCount,
      atlassianUserReportedWorkItemsCount:
        data.probe.atlassianUserReportedJiraWorkItems.itemCount,
      queryDiagnostics,
    });

    return { data };
  } catch (error) {
    const message = formatJiraHttpError(error);
    console.error('getConnectedContext failed:', {
      requestId,
      graphqlErrorMessage: sanitizeTeamworkGraphDiagnosticMessage(message),
    });
    return { error: message };
  }
});

resolver.define<
  {
    queryKey?: TeamworkGraphPaginatedQueryKey;
    projectId?: string | null;
    after?: string | null;
    first?: number;
  },
  { data?: ConnectedContextPageResult; error?: string }
>('getConnectedContextPage', async ({ payload, context }) => {
  const requestId = extractRequestIdFromContext(context);
  const after =
    typeof payload?.after === 'string' && payload.after.trim().length > 0
      ? payload.after.trim()
      : null;
  const hasAfterCursor = Boolean(after);
  try {
    const queryKey = payload?.queryKey;
    if (!queryKey || !VALID_CONNECTED_CONTEXT_PAGINATED_KEYS.has(queryKey)) {
      return { error: `Invalid Connected Context paginated query key "${String(queryKey)}".` };
    }
    const projectId =
      typeof payload?.projectId === 'string' && payload.projectId.trim().length > 0
        ? payload.projectId.trim()
        : null;
    const first = typeof payload?.first === 'number' ? payload.first : undefined;

    const data = await fetchConnectedContextPage({
      gateway: createAsUserTeamworkGraphGateway(),
      queryKey,
      cloudId: extractCloudIdFromContext(context),
      projectId,
      userAccountId: extractAccountIdFromContext(context),
      first,
      after,
    });

    const diagnostic = buildTeamworkGraphQueryDiagnostic({
      entry: data.entry,
      hasAfterCursor,
      requestId,
    });

    console.info('getConnectedContextPage completed', diagnostic);

    return { data };
  } catch (error) {
    const message = formatJiraHttpError(error);
    console.error('getConnectedContextPage failed:', {
      queryKey: payload?.queryKey ?? null,
      hasAfterCursor,
      requestId,
      graphqlErrorMessage: sanitizeTeamworkGraphDiagnosticMessage(message),
    });
    return { error: message };
  }
});

resolver.define<IssuePanelContextPayload, { data?: TeamworkGraphProbeResult; error?: string }>(
  'probeTeamworkGraph',
  async ({ payload, context }) => {
    try {
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!issueKey) {
        return { error: 'Jira issue key is required to probe Teamwork Graph.' };
      }
      const dataSource = createAsUserJiraDataSource();
      const data = await runIssueTeamworkGraphProbe({ issueKey, dataSource, context });
      return { data };
    } catch (error) {
      return { error: formatJiraHttpError(error) };
    }
  },
);

resolver.define<Record<string, never>, GlobalIncidentOverviewResponse>(
  'getGlobalIncidentOverview',
  async ({ context }): Promise<GlobalIncidentOverviewResponse> => {
    try {
      const dataSource = createAsUserJiraDataSource();
      const data = await buildGlobalIncidentOverview({ dataSource });

      console.info('getGlobalIncidentOverview completed', {
        extensionType: context?.extension?.type ?? 'unknown',
        eligibleIncidentCount: data.eligibleIncidentCount,
        incidentsWithMatchesCount: data.incidentsWithMatchesCount,
        openLinkedCorrectiveActionsCount: data.openLinkedCorrectiveActionsCount,
        limitReached: data.limitReached,
      });

      return { data };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('getGlobalIncidentOverview failed:', message);
      return { error: message };
    }
  },
);

resolver.define<Record<string, never>, WorkspaceResponse>(
  'getLiveWorkspace',
  async ({ context }): Promise<WorkspaceResponse> => {
    try {
      const dataSource = createAsUserJiraDataSource();
      const data = await buildLiveWorkspaceSnapshot({ dataSource });
      console.info('getLiveWorkspace completed', {
        extensionType: context?.extension?.type ?? 'unknown',
        eligibleIncidentCount: data.summary.eligibleIncidentCount,
        incidentsWithMatchesCount: data.summary.incidentsWithMatchesCount,
        openCorrectiveActionsCount: data.summary.openCorrectiveActionsCount,
      });
      return { data };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('getLiveWorkspace failed:', message);
      return { error: message };
    }
  },
);

resolver.define<Record<string, never>, WorkspaceResponse>(
  'getDemoWorkspace',
  async (): Promise<WorkspaceResponse> => {
    const data = buildDemoWorkspaceSnapshot();
    return { data };
  },
);

resolver.define<
  {
    mode?: WorkspaceMode;
    actionKey?: string;
    issueKey?: string;
  },
  { data?: unknown; error?: string }
>(
  'previewRovoAction',
  async ({ payload }) => {
    try {
      const mode: WorkspaceMode = payload?.mode === 'demo' ? 'demo' : 'live';
      const actionKey = typeof payload?.actionKey === 'string' ? payload.actionKey : '';
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';

      if (actionKey === 'get_foundation_status') {
        const foundation = createFoundationStatus('RemedyTrace');
        return {
          data: {
            ok: true,
            status: foundation.status,
            moduleName: 'remedytrace-global-page',
            runtime: foundation.runtime,
            uiTechnology: 'custom-ui',
          },
        };
      }

      const dataSource =
        mode === 'demo' ? createDemoReadDataSource() : createAsUserJiraDataSource();

      if (actionKey === 'find_similar_incidents') {
        return { data: await executeFindSimilarIncidents({ issueKey }, dataSource) };
      }
      if (actionKey === 'get_linked_corrective_actions') {
        return { data: await executeGetLinkedCorrectiveActions({ issueKey }, dataSource) };
      }
      if (actionKey === 'summarize_remediation_evidence') {
        return { data: await executeSummarizeRemediationEvidence({ issueKey }, dataSource) };
      }
      if (actionKey === 'draft_escalation') {
        return { data: await executeDraftEscalation({ issueKey }, dataSource) };
      }

      return { error: `Unsupported Rovo action key: ${actionKey}` };
    } catch (error) {
      return { error: formatJiraHttpError(error) };
    }
  },
);

resolver.define<
  Record<string, never>,
  {
    data?: {
      projects: JiraProjectOption[];
      existingSampleCount: number;
    };
    error?: string;
  }
>('listSampleProjects', async () => {
  try {
    const gateway = createAsUserSampleDataGateway();
    const projects = await gateway.listProjects();
    let existingSampleCount = 0;
    try {
      const existing = await gateway.findSampleIssues();
      existingSampleCount = existing.length;
    } catch {
      existingSampleCount = 0;
    }
    return { data: { projects, existingSampleCount } };
  } catch (error) {
    return { error: formatSampleDataPermissionError(error, 'Listing Jira projects') };
  }
});

resolver.define<{ projectKey?: string }, { data?: LoadSampleIncidentsResult; error?: string }>(
  'loadSampleIncidents',
  async ({ payload, context }) => {
    const startedMs = Date.now();
    try {
      const projectKey = typeof payload?.projectKey === 'string' ? payload.projectKey : '';
      const accountId =
        context && typeof (context as { accountId?: unknown }).accountId === 'string'
          ? (context as { accountId: string }).accountId
          : null;
      const gateway = createAsUserSampleDataGateway();
      const data = await loadSampleDataIntoJira({
        projectKey,
        actorAccountId: accountId,
        gateway,
      });
      console.info('loadSampleIncidents completed', {
        projectKey: data.projectKey,
        incidentsCreated: data.incidentsCreated,
        incidentsReused: data.incidentsReused,
        correctiveActionsCreated: data.correctiveActionsCreated,
        correctiveActionsReused: data.correctiveActionsReused,
        linksCreated: data.linksCreated,
        linksReused: data.linksReused,
        durationMs: Date.now() - startedMs,
      });
      return { data };
    } catch (error) {
      const message = formatSampleDataPermissionError(error, 'Loading sample incidents');
      console.error('loadSampleIncidents failed:', {
        message,
        durationMs: Date.now() - startedMs,
      });
      return { error: message };
    }
  },
);

resolver.define<{ projectKey?: string }, { data?: RemoveSampleDataResult; error?: string }>(
  'removeSampleData',
  async ({ payload }) => {
    try {
      const projectKey =
        typeof payload?.projectKey === 'string' && payload.projectKey.trim()
          ? payload.projectKey.trim()
          : undefined;
      const gateway = createAsUserSampleDataGateway();
      const data = await removeSampleDataFromJira({
        projectKey,
        gateway,
      });
      console.info('removeSampleData completed', {
        deletedCount: data.deletedCount,
        skippedNonDemoCount: data.skippedNonDemoKeys.length,
      });
      return { data };
    } catch (error) {
      const message = formatSampleDataPermissionError(error, 'Removing sample data');
      console.error('removeSampleData failed:', message);
      return { error: message };
    }
  },
);

resolver.define<
  { projectKey?: string; step?: SampleLoadStepId },
  { data?: SampleLoadStepResult; error?: string }
>('loadSampleStep', async ({ payload, context }) => {
  try {
    const projectKey = typeof payload?.projectKey === 'string' ? payload.projectKey : '';
    const step = payload?.step;
    if (
      step !== 'incident-batch-1' &&
      step !== 'incident-batch-2' &&
      step !== 'corrective-actions' &&
      step !== 'issue-links' &&
      step !== 'status-transitions'
    ) {
      return { error: `Invalid sample-data step "${String(step)}".` };
    }
    const accountId =
      context && typeof (context as { accountId?: unknown }).accountId === 'string'
        ? (context as { accountId: string }).accountId
        : null;
    const gateway = createAsUserSampleDataGateway();
    const data = await runSampleLoadStep({
      projectKey,
      step,
      actorAccountId: accountId,
      gateway,
    });
    console.info('loadSampleStep completed', {
      step: data.step,
      projectKey: data.projectKey,
      createdCount: data.createdCount,
      reusedCount: data.reusedCount,
      durationMs: data.durationMs,
    });
    return { data };
  } catch (error) {
    const message = formatSampleDataPermissionError(error, 'Loading sample step');
    console.error('loadSampleStep failed:', { step: payload?.step, message });
    return { error: message };
  }
});

resolver.define<
  { projectKey?: string; batchSize?: number },
  { data?: RemoveSampleStepResult; error?: string }
>('removeSampleStep', async ({ payload }) => {
  try {
    const projectKey =
      typeof payload?.projectKey === 'string' && payload.projectKey.trim()
        ? payload.projectKey.trim()
        : undefined;
    const batchSize = typeof payload?.batchSize === 'number' ? payload.batchSize : undefined;
    const gateway = createAsUserSampleDataGateway();
    const data = await runSampleRemoveStep({
      projectKey,
      batchSize,
      gateway,
    });
    console.info('removeSampleStep completed', {
      deletedCount: data.deletedCount,
      remainingCount: data.remainingCount,
      hasMore: data.hasMore,
      durationMs: data.durationMs,
    });
    return { data };
  } catch (error) {
    const message = formatSampleDataPermissionError(error, 'Removing sample batch');
    console.error('removeSampleStep failed:', message);
    return { error: message };
  }
});

resolver.define<AddCorrectiveActionCommentPayload, AddCorrectiveActionCommentResponse>(
  'addCorrectiveActionComment',
  async ({ payload }): Promise<AddCorrectiveActionCommentResponse> => {
    try {
      const incidentIssueKey =
        typeof payload?.incidentIssueKey === 'string' ? payload.incidentIssueKey.trim() : '';
      const targetActionIssueKey =
        typeof payload?.targetActionIssueKey === 'string'
          ? payload.targetActionIssueKey.trim()
          : '';

      const outcome = await executeAddCorrectiveActionComment({
        incidentIssueKey,
        targetActionIssueKey,
        dataSource: createAsUserJiraDataSource(),
        commentGateway: createAsUserJiraCommentGateway(),
      });

      if (!outcome.ok) {
        console.warn('addCorrectiveActionComment rejected/failed:', {
          incidentIssueKey,
          targetActionIssueKey,
          errorType: outcome.errorType,
        });
        return { error: outcome.error };
      }

      console.info('addCorrectiveActionComment completed', {
        incidentIssueKey: outcome.incidentIssueKey,
        targetActionIssueKey: outcome.targetActionIssueKey,
        posted: outcome.posted,
        duplicatePrevented: outcome.duplicatePrevented,
      });

      return { data: outcome };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('addCorrectiveActionComment unexpected error:', message);
      return { error: message };
    }
  },
);

resolver.define<EscalationIssueActionPayload, PrepareEscalationIssueResponse>(
  'prepareEscalationIssueDraft',
  async ({ payload }): Promise<PrepareEscalationIssueResponse> => {
    try {
      const incidentIssueKey =
        typeof payload?.incidentIssueKey === 'string' ? payload.incidentIssueKey.trim() : '';
      const requestedProjectKey =
        typeof payload?.requestedProjectKey === 'string'
          ? payload.requestedProjectKey.trim()
          : undefined;

      const result = await prepareEscalationIssueDraft({
        incidentIssueKey,
        requestedProjectKey,
        dataSource: createAsUserJiraDataSource(),
        escalationGateway: createAsUserJiraEscalationGateway(),
      });

      if (!result.ok) {
        return { error: result.error };
      }

      return {
        data: result.draft,
        existingEscalation: result.existingEscalation ?? null,
      };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('prepareEscalationIssueDraft unexpected error:', message);
      return { error: message };
    }
  },
);

resolver.define<EscalationIssueActionPayload, CreateEscalationIssueResponse>(
  'createEscalationIssue',
  async ({ payload }): Promise<CreateEscalationIssueResponse> => {
    try {
      const incidentIssueKey =
        typeof payload?.incidentIssueKey === 'string' ? payload.incidentIssueKey.trim() : '';
      const requestedProjectKey =
        typeof payload?.requestedProjectKey === 'string'
          ? payload.requestedProjectKey.trim()
          : undefined;

      const outcome = await executeCreateEscalationIssue({
        incidentIssueKey,
        requestedProjectKey,
        dataSource: createAsUserJiraDataSource(),
        escalationGateway: createAsUserJiraEscalationGateway(),
      });

      if (!outcome.ok) {
        console.warn('createEscalationIssue rejected/failed:', {
          incidentIssueKey,
          errorType: outcome.errorType,
        });
        return { error: outcome.error };
      }

      console.info('createEscalationIssue completed', {
        incidentIssueKey,
        issueKey: outcome.issueKey,
        created: outcome.created,
        duplicatePrevented: outcome.duplicatePrevented,
        linkedCount: outcome.linkedKeys.length,
        linkFailureCount: outcome.linkFailures.length,
      });

      return { data: outcome };
    } catch (error) {
      const message = formatJiraHttpError(error);
      console.error('createEscalationIssue unexpected error:', message);
      return { error: message };
    }
  },
);

export const handler = resolver.getDefinitions();
