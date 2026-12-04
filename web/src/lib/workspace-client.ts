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
import {
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
  executeSummarizeRemediationEvidence,
} from '@core/rovo-actions-core';
import { invokeResolverSafe, isRunningInsideForgeIframe } from '@/lib/forge-bridge';

function createStandaloneEmptyLiveSnapshot(): WorkspaceSnapshot {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const preview = params?.get('liveState');

  if (preview === 'error') {
    throw new Error('Jira authorization is required for read:jira-work before reading incident data.');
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

  return { ok: false, error: `Unknown action key: ${options.actionKey}` };
}
