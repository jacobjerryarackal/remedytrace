import api from '@forge/api';
import type {
  TeamworkGraphGateway,
  TeamworkGraphHttpResult,
} from '../core/teamwork-graph';

type RequestTeamworkGraphFn = (
  query: string,
  variables?: Record<string, unknown>,
  operationName?: string,
  extensions?: Record<string, unknown>,
  headers?: Record<string, string>,
) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

/**
 * Request-scoped Teamwork Graph gateway strictly using api.asUser() (never asApp()).
 */
export function createAsUserTeamworkGraphGateway(
  requestTwgFn?: RequestTeamworkGraphFn,
): TeamworkGraphGateway {
  const executor: RequestTeamworkGraphFn =
    requestTwgFn ??
    ((query, variables, operationName) => {
      const userApi = api.asUser() as unknown as {
        requestTeamworkGraph?: RequestTeamworkGraphFn;
      };
      if (typeof userApi.requestTeamworkGraph !== 'function') {
        throw new Error('Forge api.asUser().requestTeamworkGraph is unavailable in this runtime.');
      }
      return userApi.requestTeamworkGraph(query, variables, operationName);
    });
  return {
    async executeQuery(
      query: string,
      variables?: Record<string, unknown>,
      operationName?: string,
    ): Promise<TeamworkGraphHttpResult> {
      try {
        const response = await executor(query, variables, operationName);
        if (!response.ok) {
          let rawError = `HTTP ${response.status} ${response.statusText}`.trim();
          try {
            const text = await response.text();
            if (text) {
              rawError = `${rawError}: ${text.slice(0, 300)}`;
            }
          } catch {
            // Ignore body parse failure
          }
          return {
            httpStatus: response.status,
            ok: false,
            rawError,
          };
        }

        const body = (await response.json()) as {
          data?: unknown;
          errors?: Array<{ message?: unknown; extensions?: Record<string, unknown> }>;
        };
        const errors = Array.isArray(body?.errors)
          ? body.errors
              .filter((e) => e && typeof e.message === 'string')
              .map((e) => ({
                message: String(e.message),
                ...(e.extensions ? { extensions: e.extensions } : {}),
              }))
          : undefined;

        return {
          httpStatus: response.status,
          ok: true,
          data: body?.data,
          ...(errors && errors.length > 0 ? { errors } : {}),
        };
      } catch (err) {
        return {
          httpStatus: 0,
          ok: false,
          rawError: err instanceof Error ? err.message : 'Teamwork Graph request threw an error.',
        };
      }
    },
  };
}
