import type { FoundationStatus } from './types';

export const APP_RUNTIME_NAME = 'nodejs24.x';
export const DASHBOARD_SURFACE = 'jira:globalPage' as const;
export const UI_TECHNOLOGY = 'ui-kit' as const;

/**
 * Builds the baseline foundation status payload without any Forge runtime dependency.
 */
export function createFoundationStatus(appName = 'RemedyTrace'): FoundationStatus {
  return {
    appName,
    runtime: APP_RUNTIME_NAME,
    dashboardSurface: DASHBOARD_SURFACE,
    uiTechnology: UI_TECHNOLOGY,
    coreIsolated: true,
    status: 'ready',
  };
}
