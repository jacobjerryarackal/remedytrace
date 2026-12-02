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
