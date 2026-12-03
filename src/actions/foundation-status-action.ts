import { createFoundationStatus } from '../core/health';
import type { RovoFoundationStatusResult } from '../core/types';

export const FOUNDATION_MODULE_NAME = 'remedytrace-global-page';

function readActionMeta(payload: unknown, context: unknown): {
  actionKey: string;
  hasPrincipal: boolean;
} {
  const payloadContext =
    payload && typeof payload === 'object' && 'context' in payload
      ? (payload as { context?: unknown }).context
      : undefined;
  const actionKey =
    payloadContext &&
    typeof payloadContext === 'object' &&
    'moduleKey' in payloadContext &&
    typeof (payloadContext as { moduleKey?: unknown }).moduleKey === 'string'
      ? (payloadContext as { moduleKey: string }).moduleKey
      : 'get_foundation_status';

  const hasPrincipal = Boolean(
    context &&
      typeof context === 'object' &&
      'principal' in context &&
      (context as { principal?: unknown }).principal,
  );

  return { actionKey, hasPrincipal };
}

/**
 * Forge `action` function handler (payload, context) returning RemedyTrace foundation status
 * without making any Jira API calls.
 */
export async function foundationStatusAction(
  payload: unknown = {},
  context: unknown = {},
): Promise<RovoFoundationStatusResult> {
  try {
    const meta = readActionMeta(payload, context);
    console.info('foundationStatusAction invoked', meta);

    const foundation = createFoundationStatus('RemedyTrace');
    if (!foundation || foundation.status !== 'ready') {
      return {
        ok: false,
        error: 'RemedyTrace foundation status is currently unavailable.',
      };
    }

    return {
      ok: true,
      status: foundation.status,
      moduleName: FOUNDATION_MODULE_NAME,
      dashboardSurface: foundation.dashboardSurface,
      runtime: foundation.runtime,
      uiTechnology: foundation.uiTechnology,
      appName: foundation.appName,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown error retrieving foundation status.';
    console.error('foundationStatusAction failed:', message);
    return {
      ok: false,
      error: message,
    };
  }
}
