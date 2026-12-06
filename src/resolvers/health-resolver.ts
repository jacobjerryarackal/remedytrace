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
