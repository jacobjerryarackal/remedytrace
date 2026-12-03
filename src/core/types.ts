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
