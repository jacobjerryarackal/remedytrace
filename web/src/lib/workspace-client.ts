import {
  buildDemoWorkspaceSnapshot,
  createDemoReadDataSource,
} from '@core/demo-workspace';
import { runIncidentIntelligenceEvaluation } from '@core/incident-intelligence';
import {
  ROVO_READ_ONLY_CAPABILITIES,
  type WorkspaceMode,
  type WorkspaceResponse,
  type WorkspaceSnapshot,
} from '@core/workspace-types';
import type {
  JiraProjectOption,
  LoadSampleIncidentsResult,
  RemoveSampleDataResult,
  RemoveSampleStepResult,
  SampleLoadStepId,
  SampleLoadStepResult,
} from '@core/sample-data-loader';
import {
  executeDraftEscalation,
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '@core/rovo-actions-core';
import type {
  ConnectedContextPageResult,
  ConnectedContextResult,
  TeamworkGraphPaginatedQueryKey,
} from '@core/teamwork-graph';
import {
  buildStandalonePreviewConnectedContext,
  buildStandalonePreviewConnectedContextPage,
  type ConnectedContextPreviewVariant,
} from '@/lib/connected-context-preview';
import { invokeResolverSafe, isRunningInsideForgeIframe } from '@/lib/forge-bridge';

function createStandaloneEmptyLiveSnapshot(): WorkspaceSnapshot {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const preview = params?.get('liveState');

  if (preview === 'error') {
    throw new Error('Jira authorization is required for read:jira-work before reading incident data.');
  }

  if (preview === 'sample') {
    const escalationPreview = params?.get('escalationPreview') === '1';
    const demo = buildDemoWorkspaceSnapshot();
    const simulatedIncidents = demo.incidents.map((inc) => {
      const sampleEscalation =
        escalationPreview && inc.key === 'FIXTURE-17' && inc.analysis.matches[0]
          ? {
              issueKey: 'MOBL-314',
              issueUrl: '/browse/MOBL-314',
              summary:
                '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
              status: 'To Do',
              projectKey: 'MOBL',
              issueType: 'Task',
              earlierIncidentKey: inc.analysis.matches[0].historicalIssueKey,
              signature: `[RemedyTrace-Escalation: ${inc.key} -> ${inc.analysis.matches[0].historicalIssueKey}]`,
              isSampleDemoIssue: true,
              discoveryBasis: 'issue-link' as const,
            }
          : null;
      return {
        ...inc,
        simulatedOccurredAt: inc.created,
        analysis: {
          ...inc.analysis,
          ...(sampleEscalation
            ? {
                existingEscalation: sampleEscalation,
                existingEscalations: [sampleEscalation],
              }
            : {}),
          assessment: {
            ...inc.analysis.assessment,
            simulatedOccurredAt: inc.created,
          },
          matches: inc.analysis.matches.map((m) => ({
            ...m,
            simulatedOccurredAt: m.created,
            correctiveActions: m.correctiveActions.map((a) => ({
              ...a,
              simulatedOpenedAt: a.created,
              isSimulatedChronology: true,
              isDueDateSimulated: Boolean(a.dueDate),
            })),
          })),
        },
      };
    });
    const simulatedActions = demo.remediationActions.map((act) => ({
      ...act,
      simulatedOpenedAt: act.created,
      isSimulatedChronology: true,
      isDueDateSimulated: Boolean(act.dueDate),
    }));
    return {
      ...demo,
      mode: 'live',
      isDemoData: false,
      bannerNotice: null,
      windowLabel: 'Last 365 days',
      retrievalLimit: 100,
      sampleDataCount: demo.incidents.length,
      incidents: simulatedIncidents,
      remediationActions: simulatedActions,
      dataScopeNote: `Retrieved ${demo.incidents.length} eligible incidents from Last 365 days (bounded retrieval limit: 100).`,
    };
  }

  return {
    mode: 'live',
    isDemoData: false,
    bannerNotice: null,
    generatedAtIso: new Date().toISOString(),
    windowLabel: 'Last 365 days',
    retrievalLimit: 100,
    limitReached: false,
    dataScopeNote:
      'Standalone preview outside Jira iframe. Open RemedyTrace inside Jira to load authenticated live incidents.',
    algorithmVersion: '2.0.0',
    sampleDataCount: 0,
    summary: {
      eligibleIncidentCount: 0,
      incidentsWithMatchesCount: 0,
      openCorrectiveActionsCount: 0,
      completedCorrectiveActionsCount: 0,
      overdueCorrectiveActionsCount: 0,
    },
    incidents: [],
    remediationActions: [],
    emptyStateReason:
      'No live Jira session is attached in standalone browser preview. Switch to Demo Mode to explore the deterministic 25-incident corpus, or open RemedyTrace inside Jira.',
    errorNotice: null,
    rovoCapabilities: ROVO_READ_ONLY_CAPABILITIES,
    evaluation: runIncidentIntelligenceEvaluation(),
  };
}

export async function fetchWorkspaceSnapshot(mode: WorkspaceMode): Promise<WorkspaceSnapshot> {
  if (!isRunningInsideForgeIframe()) {
    if (mode === 'demo') {
      return buildDemoWorkspaceSnapshot();
    }
    return createStandaloneEmptyLiveSnapshot();
  }

  const functionKey = mode === 'demo' ? 'getDemoWorkspace' : 'getLiveWorkspace';
  const response = await invokeResolverSafe<Record<string, never>, WorkspaceResponse>(
    functionKey,
    {},
  );

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error(`Resolver ${functionKey} returned empty workspace data.`);
  }
  if (response.data.mode !== mode) {
    throw new Error(
      `Workspace mode isolation violation: expected "${mode}", received "${response.data.mode}".`,
    );
  }
  return response.data;
}

export async function invokeRovoActionPreview(options: {
  mode: WorkspaceMode;
  actionKey: string;
  issueKey: string;
}): Promise<unknown> {
  if (isRunningInsideForgeIframe()) {
    const response = await invokeResolverSafe<
      { mode: WorkspaceMode; actionKey: string; issueKey: string },
      { data?: unknown; error?: string }
    >('previewRovoAction', options);
    if (response.error) {
      throw new Error(response.error);
    }
    return response.data;
  }

  if (options.actionKey === 'get_foundation_status') {
    return {
      ok: true,
      status: 'ready',
      moduleName: 'remedytrace-global-page',
      runtime: 'nodejs24.x',
      uiTechnology: 'custom-ui',
    };
  }

  if (options.mode === 'live') {
    return {
      ok: false,
      error:
        'Live Jira Rovo action execution requires an authenticated Jira session. Switch to Demo Mode or run inside Jira.',
    };
  }

  const demoSource = createDemoReadDataSource();
  if (options.actionKey === 'find_similar_incidents') {
    return executeFindSimilarIncidents({ issueKey: options.issueKey }, demoSource);
  }
  if (options.actionKey === 'get_linked_corrective_actions') {
    return executeGetLinkedCorrectiveActions({ issueKey: options.issueKey }, demoSource);
  }
  if (options.actionKey === 'summarize_remediation_evidence') {
    return executeSummarizeRemediationEvidence({ issueKey: options.issueKey }, demoSource);
  }
  if (options.actionKey === 'draft_escalation') {
    return executeDraftEscalation({ issueKey: options.issueKey }, demoSource);
  }

  return { ok: false, error: `Unknown action key: ${options.actionKey}` };
}

export async function fetchSampleProjects(): Promise<{
  projects: JiraProjectOption[];
  existingSampleCount: number;
}> {
  if (!isRunningInsideForgeIframe()) {
    return {
      projects: [{ id: '10000', key: 'MOBL', name: 'Mobile Engineering', projectTypeKey: 'software' }],
      existingSampleCount: 0,
    };
  }

  const response = await invokeResolverSafe<
    Record<string, never>,
    { data?: { projects: JiraProjectOption[]; existingSampleCount: number }; error?: string }
  >('listSampleProjects', {});

  if (response.error) {
    throw new Error(response.error);
  }
  return response.data ?? { projects: [], existingSampleCount: 0 };
}

export async function triggerLoadSampleIncidents(
  projectKey: string,
): Promise<LoadSampleIncidentsResult> {
  if (!isRunningInsideForgeIframe()) {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (params?.get('sampleError') === '403') {
      throw new Error(
        'Loading sample incidents was denied by Jira permissions. Check that your Jira account has Create Issues permissions.',
      );
    }
    return {
      projectKey,
      incidentIssueTypeUsed: 'Incident',
      usedIncidentLabelFallback: false,
      actionIssueTypeUsed: 'Task',
      incidentsCreated: 25,
      incidentsReused: 0,
      correctiveActionsCreated: 7,
      correctiveActionsReused: 0,
      linksCreated: 7,
      linksReused: 0,
      transitionsApplied: 3,
      createdKeys: [],
      stepTimingsMs: {},
      message: `Standalone preview simulated loading 25 incidents into ${projectKey}.`,
    };
  }

  const response = await invokeResolverSafe<
    { projectKey: string },
    { data?: LoadSampleIncidentsResult; error?: string }
  >('loadSampleIncidents', { projectKey });

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error('Resolver loadSampleIncidents returned an empty response.');
  }
  return response.data;
}

export async function triggerLoadSampleStep(
  projectKey: string,
  step: SampleLoadStepId,
): Promise<SampleLoadStepResult> {
  if (!isRunningInsideForgeIframe()) {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (params?.get('sampleError') === '403') {
      throw new Error(
        'Loading sample incidents was denied by Jira permissions. Check that your Jira account has Create Issues permissions.',
      );
    }
    const countsByStep: Record<SampleLoadStepId, number> = {
      'incident-batch-1': 12,
      'incident-batch-2': 13,
      'corrective-actions': 7,
      'issue-links': 7,
      'status-transitions': 3,
    };
    return {
      step,
      projectKey,
      incidentIssueTypeUsed: 'Task',
      usedIncidentLabelFallback: true,
      actionIssueTypeUsed: 'Task',
      createdCount: countsByStep[step],
      reusedCount: 0,
      skippedCount: 0,
      createdKeys: [],
      warnings: [],
      durationMs: 42,
      message: `${step}: ${countsByStep[step]} created, 0 reused (42ms).`,
    };
  }

  const response = await invokeResolverSafe<
    { projectKey: string; step: SampleLoadStepId },
    { data?: SampleLoadStepResult; error?: string }
  >('loadSampleStep', { projectKey, step });

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error(`Resolver loadSampleStep (${step}) returned an empty response.`);
  }
  return response.data;
}

export async function triggerRemoveSampleStep(
  projectKey?: string,
  batchSize?: number,
): Promise<RemoveSampleStepResult> {
  if (!isRunningInsideForgeIframe()) {
    return {
      deletedCount: 0,
      deletedKeys: [],
      skippedNonDemoKeys: [],
      remainingCount: 0,
      hasMore: false,
      failedKeys: [],
      durationMs: 25,
      message: 'Standalone preview has no live Jira issues to remove.',
    };
  }

  const response = await invokeResolverSafe<
    { projectKey?: string; batchSize?: number },
    { data?: RemoveSampleStepResult; error?: string }
  >('removeSampleStep', { ...(projectKey ? { projectKey } : {}), ...(batchSize ? { batchSize } : {}) });

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error('Resolver removeSampleStep returned an empty response.');
  }
  return response.data;
}

export async function triggerRemoveSampleData(
  projectKey?: string,
): Promise<RemoveSampleDataResult> {
  if (!isRunningInsideForgeIframe()) {
    return {
      deletedCount: 0,
      deletedKeys: [],
      skippedNonDemoKeys: [],
      failedKeys: [],
      message: 'Standalone preview has no live Jira issues to remove.',
    };
  }

  const response = await invokeResolverSafe<
    { projectKey?: string },
    { data?: RemoveSampleDataResult; error?: string }
  >('removeSampleData', projectKey ? { projectKey } : {});

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error('Resolver removeSampleData returned an empty response.');
  }
  return response.data;
}

export async function fetchConnectedContext(options: {
  mode: WorkspaceMode;
  projectKey?: string;
}): Promise<ConnectedContextResult> {
  if (!isRunningInsideForgeIframe()) {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const previewParam = params?.get('twgPreview') as ConnectedContextPreviewVariant | null;
    if (
      previewParam === 'available' ||
      previewParam === 'empty' ||
      previewParam === 'partial' ||
      previewParam === 'error'
    ) {
      return buildStandalonePreviewConnectedContext(previewParam, options.projectKey);
    }
    if (options.mode === 'demo') {
      throw new Error(
        'Teamwork Graph runs strictly via live Jira api.asUser() permissions. Switch to Live Jira inside Jira to inspect real graph relationships.',
      );
    }
    return buildStandalonePreviewConnectedContext('available', options.projectKey);
  }

  if (options.mode !== 'live') {
    throw new Error(
      'Teamwork Graph runs strictly via live Jira api.asUser() permissions. Switch to Live Jira to inspect real graph relationships.',
    );
  }

  const response = await invokeResolverSafe<
    { projectKey?: string },
    { data?: ConnectedContextResult; error?: string }
  >('getConnectedContext', options.projectKey ? { projectKey: options.projectKey } : {});

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error('Resolver getConnectedContext returned an empty response.');
  }
  return response.data;
}

export async function fetchConnectedContextPageClient(options: {
  queryKey: TeamworkGraphPaginatedQueryKey;
  projectId?: string | null;
  after?: string | null;
}): Promise<ConnectedContextPageResult> {
  if (!isRunningInsideForgeIframe()) {
    return buildStandalonePreviewConnectedContextPage(options.queryKey);
  }

  const response = await invokeResolverSafe<
    { queryKey: TeamworkGraphPaginatedQueryKey; projectId?: string | null; after?: string | null },
    { data?: ConnectedContextPageResult; error?: string }
  >('getConnectedContextPage', {
    queryKey: options.queryKey,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.after ? { after: options.after } : {}),
  });

  if (response.error) {
    throw new Error(response.error);
  }
  if (!response.data) {
    throw new Error(`Resolver getConnectedContextPage (${options.queryKey}) returned an empty response.`);
  }
  return response.data;
}
