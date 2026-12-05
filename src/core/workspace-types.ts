import type { DiscoveredCorrectiveAction } from './corrective-actions';
import type { EvaluationResult } from './incident-intelligence';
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
  actionVerb: 'GET';
  readOnly: true;
  description: string;
  requiredInput: string | null;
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
    writeOperationsEnabled: false;
    note: string;
    actions: WorkspaceRovoActionSpec[];
  };
  evaluation: EvaluationResult;
}

export interface WorkspaceResponse {
  data?: WorkspaceSnapshot;
  error?: string;
}

export const ROVO_READ_ONLY_CAPABILITIES: WorkspaceSnapshot['rovoCapabilities'] = {
  agentKey: 'remedytrace-assistant',
  agentName: 'RemedyTrace Assistant',
  writeOperationsEnabled: false,
  note: 'Registered Rovo actions are strictly read-only (actionVerb: GET) and separate from confirmation-gated Jira sample-data operations.',
  actions: [
    {
      key: 'get_foundation_status',
      name: 'Get foundation status',
      actionVerb: 'GET',
      readOnly: true,
      description: 'Returns RemedyTrace runtime, module readiness, and UI configuration without calling Jira.',
      requiredInput: null,
    },
    {
      key: 'find_similar_incidents',
      name: 'Find similar incidents',
      actionVerb: 'GET',
      readOnly: true,
      description: 'Searches bounded Jira history for similar incidents and returns deterministic evidence and scores.',
      requiredInput: 'issueKey',
    },
    {
      key: 'get_linked_corrective_actions',
      name: 'Get linked corrective actions',
      actionVerb: 'GET',
      readOnly: true,
      description: 'Retrieves explicit Jira issue links and subtasks representing remediation follow-ups.',
      requiredInput: 'issueKey',
    },
    {
      key: 'summarize_remediation_evidence',
      name: 'Summarize remediation evidence',
      actionVerb: 'GET',
      readOnly: true,
      description: 'Combines deterministic match evidence with verified Jira corrective-action status and limitations.',
      requiredInput: 'issueKey',
    },
    {
      key: 'draft_escalation',
      name: 'Draft escalation note',
      actionVerb: 'GET',
      readOnly: true,
      description: 'Prepares a suggested escalation title and body when unfinished linked actions exist, without writing anything to Jira.',
      requiredInput: 'issueKey',
    },
  ],
};
