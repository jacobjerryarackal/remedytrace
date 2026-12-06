export type FoundationHealthState = 'ready' | 'error';

export interface FoundationStatus {
  appName: string;
  runtime: string;
  dashboardSurface: 'jira:globalPage';
  uiTechnology: 'ui-kit';
  coreIsolated: boolean;
  status: FoundationHealthState;
}

export interface FoundationStatusResponse {
  data?: FoundationStatus;
  error?: string;
}

export interface IssuePanelContextPayload {
  issueKey?: string;
}

export interface IssuePanelContextData {
  issueKey: string;
}

export interface IssuePanelContextResponse {
  data?: IssuePanelContextData;
  error?: string;
}

export interface JiraSearchRequestBody {
  jql: string;
  fields: string[];
  maxResults: number;
  nextPageToken?: string;
}

export interface JiraIssuePreview {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  issueType: string | null;
  labels: string[];
  components: string[];
  created: string | null;
}

export interface JiraSearchProofResult {
  loadedCount: number;
  limitReached: boolean;
  pagesFetched: number;
  jql: string;
  previewIssues: JiraIssuePreview[];
}

export interface JiraSearchProofResponse {
  data?: JiraSearchProofResult;
  error?: string;
}

import type { JiraDiscoveryReport } from './jira-discovery';
import type { GlobalIncidentOverview, LiveIssueAnalysis } from './live-incident-service';
import type { AddCorrectiveActionCommentOutcome } from './corrective-action-comment';
import type { DiscoveredEscalationIssue } from './escalation-signature';
import type {
  CreateEscalationIssueOutcome,
  EscalationIssueDraftPreview,
} from './escalation-issue';

export interface RovoFoundationStatusResult {
  ok: boolean;
  status?: FoundationHealthState;
  moduleName?: string;
  dashboardSurface?: 'jira:globalPage';
  runtime?: string;
  uiTechnology?: 'ui-kit';
  appName?: string;
  error?: string;
}

export interface JiraDiscoveryResponse {
  data?: JiraDiscoveryReport;
  error?: string;
}

export interface LiveIssueAnalysisResponse {
  data?: LiveIssueAnalysis;
  error?: string;
}

export interface GlobalIncidentOverviewResponse {
  data?: GlobalIncidentOverview;
  error?: string;
}

export interface AddCorrectiveActionCommentPayload {
  incidentIssueKey: string;
  targetActionIssueKey: string;
}

export interface AddCorrectiveActionCommentResponse {
  data?: AddCorrectiveActionCommentOutcome;
  error?: string;
}

export interface EscalationIssueActionPayload {
  incidentIssueKey: string;
  requestedProjectKey?: string;
}

export interface PrepareEscalationIssueResponse {
  data?: EscalationIssueDraftPreview;
  existingEscalation?: DiscoveredEscalationIssue | null;
  error?: string;
}

export interface CreateEscalationIssueResponse {
  data?: CreateEscalationIssueOutcome;
  error?: string;
}
