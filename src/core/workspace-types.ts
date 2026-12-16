import type { DiscoveredCorrectiveAction } from './corrective-actions';
import type {
  AdversarialHoldoutEvaluationResult,
  EvaluationResult,
} from './incident-intelligence';
import type { LiveIssueAnalysis } from './live-incident-service';

export type WorkspaceMode = 'live' | 'demo';

export interface WorkspaceIncidentRecord {
  key: string;
  issueUrl: string | null;
  summary: string;
  description: string | null;
  status: string | null;
  issueType: string | null;
  labels: string[];
  components: string[];
  created: string | null;
  simulatedOccurredAt?: string | null;
  projectKey: string | null;
  missingFields: string[];
  isSyntheticDemo: boolean;
  analysis: LiveIssueAnalysis;
}

export interface WorkspaceRemediationRecord extends DiscoveredCorrectiveAction {
  issueUrl: string | null;
  ageDays: number | null;
  service: string;
  linkedHistoricalIncidentSummary: string;
  laterRecurrenceKeys: string[];
  laterRecurrenceCount: number;
  isSyntheticDemo: boolean;
}

export interface WorkspaceRovoActionSpec {
  key: string;
  name: string;
  actionVerb: 'GET' | 'CREATE';
  readOnly: boolean;
  exposedViaMcp: boolean;
  confirmationRequired: boolean;
  description: string;
  requiredInput: string | null;
}

export interface WorkspaceRovoSkillSpec {
  key: string;
  name: string;
  status: 'Preview';
  sourceDir: string;
  description: string;
  toolKeys: string[];
}

export interface WorkspaceRovoMcpSpec {
  key: string;
  name: string;
  rovoTag: string;
  endpointUrl: string;
  readOnlyOnly: true;
  note: string;
  excludedKeys: string[];
  toolKeys: string[];
}

export interface WorkspaceSnapshot {
  mode: WorkspaceMode;
  isDemoData: boolean;
  bannerNotice: string | null;
  generatedAtIso: string;
  windowLabel: string;
  retrievalLimit: number;
  limitReached: boolean;
  dataScopeNote: string;
  algorithmVersion: string;
  sampleDataCount: number;
  summary: {
    eligibleIncidentCount: number;
    incidentsWithMatchesCount: number;
    openCorrectiveActionsCount: number;
    completedCorrectiveActionsCount: number;
    overdueCorrectiveActionsCount: number;
  };
  incidents: WorkspaceIncidentRecord[];
  remediationActions: WorkspaceRemediationRecord[];
  emptyStateReason: string | null;
  errorNotice: string | null;
  rovoCapabilities: {
    agentKey: string;
    agentName: string;
    confirmationGatedWriteEnabled: true;
    note: string;
    actions: WorkspaceRovoActionSpec[];
    skill: WorkspaceRovoSkillSpec;
    mcpServer: WorkspaceRovoMcpSpec;
  };
  evaluation: EvaluationResult;
  holdoutEvaluation?: AdversarialHoldoutEvaluationResult;
}

export interface WorkspaceResponse {
  data?: WorkspaceSnapshot;
  error?: string;
}

export const ROVO_AGENT_CAPABILITIES: WorkspaceSnapshot['rovoCapabilities'] = {
  agentKey: 'remedytrace-assistant',
  agentName: 'RemedyTrace Assistant',
  confirmationGatedWriteEnabled: true,
  note: 'Five Rovo actions are strictly read-only (actionVerb: GET), while create_escalation uses actionVerb: CREATE on RemedyTrace Assistant only with duplicate prevention and explicit confirmed=true confirmation—separate from confirmation-gated Global Page/Issue Panel modals and sample-data operations.',
  skill: {
    key: 'remedytrace-triage-skill',
    name: 'RemedyTrace Incident Triage & Escalation Skill',
    status: 'Preview',
    sourceDir: 'skills/remedytrace-triage-skill',
    description:
      'Guides RemedyTrace Assistant through deterministic similarity triage, corrective-action verification, evidence summarization, read-only drafting, and user-confirmed escalation creation.',
    toolKeys: [
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
      'create_escalation',
    ],
  },
  mcpServer: {
    key: 'remedytrace-mcp',
    name: 'RemedyTrace MCP',
    rovoTag: 'remtrace',
    endpointUrl: 'https://mcp.atlassian.com/forge/687cc33d-db4b-4248-87f0-9b91191d3b62',
    readOnlyOnly: true,
    note: 'Exposes strictly 4 read-only (actionVerb: GET) tools via OAuth 2.1 after Site/Org Admin opt-in under Connected apps. Write actions and internal diagnostics remain excluded.',
    excludedKeys: ['create_escalation', 'get_foundation_status'],
    toolKeys: [
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
    ],
  },
  actions: [
    {
      key: 'get_foundation_status',
      name: 'Get foundation status',
      actionVerb: 'GET',
      readOnly: true,
      exposedViaMcp: false,
      confirmationRequired: false,
      description: 'Returns RemedyTrace runtime, module readiness, and UI configuration without calling Jira.',
      requiredInput: null,
    },
    {
      key: 'find_similar_incidents',
      name: 'Find similar incidents',
      actionVerb: 'GET',
      readOnly: true,
      exposedViaMcp: true,
      confirmationRequired: false,
      description: 'Searches bounded Jira history for similar incidents and returns deterministic evidence, thresholds, and existing escalations.',
      requiredInput: 'issueKey',
    },
    {
      key: 'get_linked_corrective_actions',
      name: 'Get linked corrective actions',
      actionVerb: 'GET',
      readOnly: true,
      exposedViaMcp: true,
      confirmationRequired: false,
      description: 'Retrieves explicit Jira issue links and subtasks representing remediation follow-ups.',
      requiredInput: 'issueKey',
    },
    {
      key: 'summarize_remediation_evidence',
      name: 'Summarize remediation evidence',
      actionVerb: 'GET',
      readOnly: true,
      exposedViaMcp: true,
      confirmationRequired: false,
      description: 'Combines deterministic match evidence with verified Jira corrective-action status and limitations.',
      requiredInput: 'issueKey',
    },
    {
      key: 'draft_escalation',
      name: 'Draft escalation note',
      actionVerb: 'GET',
      readOnly: true,
      exposedViaMcp: true,
      confirmationRequired: false,
      description: 'Prepares a suggested escalation title and body when unfinished linked actions exist, or reports duplicate prevention without writing to Jira.',
      requiredInput: 'issueKey',
    },
    {
      key: 'create_escalation',
      name: 'Create escalation issue',
      actionVerb: 'CREATE',
      readOnly: false,
      exposedViaMcp: false,
      confirmationRequired: true,
      description: 'Duplicate-safe Jira escalation issue creation on RemedyTrace Assistant only. Returns a non-writing preview when confirmed is false; writes only when confirmed=true.',
      requiredInput: 'issueKey, confirmed',
    },
  ],
};

/**
 * Selects a real Jira issue key for Ask Rovo examples only when Live Jira mode
 * is active and non-synthetic incidents exist. Demo Mode always returns <ISSUE-KEY>.
 */
export function getRovoExampleIssueKey(
  snapshot: {
    mode?: WorkspaceMode;
    isDemoData: boolean;
    incidents: ReadonlyArray<
      Pick<WorkspaceIncidentRecord, 'key' | 'isSyntheticDemo'> & {
        analysis: { matches: ReadonlyArray<unknown> };
      }
    >;
  },
  activeMode?: WorkspaceMode,
): string {
  if (activeMode === 'demo' || snapshot.mode === 'demo' || snapshot.isDemoData) {
    return '<ISSUE-KEY>';
  }
  const liveIncidents = snapshot.incidents.filter((inc) => !inc.isSyntheticDemo);
  return (
    liveIncidents.find((inc) => inc.analysis.matches.length > 0)?.key ??
    liveIncidents[0]?.key ??
    '<ISSUE-KEY>'
  );
}
