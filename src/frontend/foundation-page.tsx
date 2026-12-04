import React, { useEffect, useState } from 'react';
import {
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { TypedDynamicTable } from './typed-dynamic-table';
import { invoke, view } from '@forge/bridge';
import type { JiraDiscoveryReport } from '../core/jira-discovery';
import type { GlobalIncidentOverview } from '../core/live-incident-service';
import type {
  FoundationStatus,
  FoundationStatusResponse,
  GlobalIncidentOverviewResponse,
  JiraDiscoveryResponse,
  JiraSearchProofResponse,
  JiraSearchProofResult,
} from '../core/types';
import { unwrapInvokeResponse } from './bridge-utils';

const DEFAULT_MODULE_KEY = 'remedytrace-global-page';

export type FoundationViewState = 'loading' | 'success' | 'error';

export interface FoundationLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  status: FoundationStatus | null;
  moduleKey: string;
  errorMessage: string | null;
}

export interface JiraSearchLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  searchResult: JiraSearchProofResult | null;
  errorMessage: string | null;
}

export interface JiraDiscoveryLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  report: JiraDiscoveryReport | null;
  errorMessage: string | null;
}

export interface GlobalOverviewLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  overview: GlobalIncidentOverview | null;
  errorMessage: string | null;
}

export interface FoundationClients {
  invokeFn?: typeof invoke;
  getContextFn?: typeof view.getContext;
}

export function formatLoadedIssuesLabel(
  result: Pick<JiraSearchProofResult, 'loadedCount' | 'limitReached'>,
): string {
  return result.limitReached
    ? `${result.loadedCount} issues loaded (limit reached)`
    : `${result.loadedCount} issues loaded`;
}

export async function loadFoundationData(
  clients: FoundationClients = {},
): Promise<FoundationLoadResult> {
  const invokeFn = clients.invokeFn ?? invoke;
  const getContextFn = clients.getContextFn ?? view.getContext;

  try {
    const contextPromise = Promise.resolve()
      .then(() => getContextFn())
      .catch(() => null);

    const resolverPromise = invokeFn<Record<string, never>, FoundationStatusResponse>(
      'getFoundationStatus',
      {},
    );

    const [context, rawResponse] = await Promise.all([contextPromise, resolverPromise]);
    const moduleKey =
      context &&
      typeof context === 'object' &&
      'moduleKey' in context &&
      typeof context.moduleKey === 'string'
        ? context.moduleKey
        : DEFAULT_MODULE_KEY;

    const response = unwrapInvokeResponse<FoundationStatusResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        status: null,
        moduleKey,
        errorMessage: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        state: 'error',
        status: null,
        moduleKey,
        errorMessage: 'Resolver returned neither status data nor an error message.',
      };
    }

    return {
      state: 'success',
      status: response.data,
      moduleKey,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      status: null,
      moduleKey: DEFAULT_MODULE_KEY,
      errorMessage: err instanceof Error ? err.message : 'Failed to reach Forge resolver.',
    };
  }
}

export async function loadJiraSearchProof(
  clients: Pick<FoundationClients, 'invokeFn'> = {},
): Promise<JiraSearchLoadResult> {
  const invokeFn = clients.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<Record<string, never>, JiraSearchProofResponse>(
      'searchRecentJiraIssues',
      {},
    );
    const response = unwrapInvokeResponse<JiraSearchProofResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        searchResult: null,
        errorMessage: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        state: 'error',
        searchResult: null,
        errorMessage: 'Jira search resolver returned neither data nor an error message.',
      };
    }

    return {
      state: 'success',
      searchResult: response.data,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      searchResult: null,
      errorMessage: err instanceof Error ? err.message : 'Failed to reach Jira search resolver.',
    };
  }
}

export async function loadJiraDiscoveryData(
  clients: Pick<FoundationClients, 'invokeFn'> = {},
): Promise<JiraDiscoveryLoadResult> {
  const invokeFn = clients.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<Record<string, never>, JiraDiscoveryResponse>(
      'discoverJiraData',
      {},
    );
    const response = unwrapInvokeResponse<JiraDiscoveryResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        report: null,
        errorMessage: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        state: 'error',
        report: null,
        errorMessage: 'Jira discovery resolver returned neither data nor an error message.',
      };
    }

    return {
      state: 'success',
      report: response.data,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      report: null,
      errorMessage: err instanceof Error ? err.message : 'Failed to reach Jira discovery resolver.',
    };
  }
}

export async function loadGlobalIncidentOverview(
  clients: Pick<FoundationClients, 'invokeFn'> = {},
): Promise<GlobalOverviewLoadResult> {
  const invokeFn = clients.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<Record<string, never>, GlobalIncidentOverviewResponse>(
      'getGlobalIncidentOverview',
      {},
    );
    const response = unwrapInvokeResponse<GlobalIncidentOverviewResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        overview: null,
        errorMessage: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        state: 'error',
        overview: null,
        errorMessage: 'Global overview resolver returned neither data nor an error message.',
      };
    }

    return {
      state: 'success',
      overview: response.data,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      overview: null,
      errorMessage: err instanceof Error ? err.message : 'Failed to load incident overview.',
    };
  }
}

export const FoundationPage = ({ clients }: { clients?: FoundationClients }): React.ReactElement => {
  const [viewState, setViewState] = useState<FoundationViewState>('loading');
  const [status, setStatus] = useState<FoundationStatus | null>(null);
  const [moduleKey, setModuleKey] = useState<string>(DEFAULT_MODULE_KEY);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [overviewState, setOverviewState] = useState<FoundationViewState>('loading');
  const [overview, setOverview] = useState<GlobalIncidentOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setViewState('loading');
    setOverviewState('loading');

    loadFoundationData(clients).then((result) => {
      if (!active) return;
      setStatus(result.status);
      setModuleKey(result.moduleKey);
      setErrorMessage(result.errorMessage);
      setViewState(result.state);
    });

    loadGlobalIncidentOverview(clients).then((result) => {
      if (!active) return;
      setOverview(result.overview);
      setOverviewError(result.errorMessage);
      setOverviewState(result.state);
    });

    return () => {
      active = false;
    };
  }, [clients]);

  return (
    <Stack space="space.250">
      <Stack space="space.100">
        <Heading size="medium">Incident intelligence overview</Heading>
        <Text>
          Read-only view of eligible Jira incidents, historical matches, and linked corrective actions.
        </Text>
      </Stack>

      {overviewState === 'loading' && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" label="Loading incident overview" />
          <Text>Evaluating bounded incident history via Jira search</Text>
        </Inline>
      )}

      {overviewState === 'error' && (
        <SectionMessage appearance="error" title="Unable to load incident overview">
          <Text>{overviewError ?? 'Failed to retrieve Jira incident data.'}</Text>
        </SectionMessage>
      )}

      {overviewState === 'success' && overview && (
        <Stack space="space.200">
          <SectionMessage appearance="information" title={`Search window: ${overview.windowLabel}`}>
            <Text>{overview.dataScopeNote}</Text>
          </SectionMessage>

          <Inline space="space.300" alignBlock="center">
            <Text>{`Eligible incidents loaded: ${overview.eligibleIncidentCount}${
              overview.limitReached ? ' (limit reached)' : ''
            }`}</Text>
            <Text>{`Incidents with matches: ${overview.incidentsWithMatchesCount}`}</Text>
            <Text>{`Open linked corrective actions: ${overview.openLinkedCorrectiveActionsCount}`}</Text>
          </Inline>

          {overview.recentMatches.length === 0 ? (
            <EmptyState
              header="No recurring incident matches found in window"
              description={
                overview.emptyStateReason ??
                'No eligible historical matches were found within the current bounded Jira query.'
              }
            />
          ) : (
            <TypedDynamicTable
              label="Recent incident matches and linked corrective actions"
              head={{
                cells: [
                  { key: 'incident', content: 'Incident' },
                  { key: 'match', content: 'Matched history' },
                  { key: 'tier', content: 'Tier' },
                  { key: 'score', content: 'Score' },
                  { key: 'openActions', content: 'Open linked actions' },
                ],
              }}
              rows={overview.recentMatches.map((row) => ({
                key: `${row.incidentKey}-${row.matchedHistoricalKey}`,
                isHighlighted: false,
                cells: [
                  {
                    key: 'incident',
                    content: (
                      <Stack space="space.050">
                        <Text>
                          <Link href={row.incidentUrl} openNewTab>
                            {row.incidentKey}
                          </Link>
                        </Text>
                        <Text>{row.incidentSummary}</Text>
                      </Stack>
                    ),
                  },
                  {
                    key: 'match',
                    content: (
                      <Text>
                        <Link href={row.matchedHistoricalUrl} openNewTab>
                          {row.matchedHistoricalKey}
                        </Link>
                      </Text>
                    ),
                  },
                  {
                    key: 'tier',
                    content: (
                      <Lozenge appearance={row.tier === 'Strong' ? 'inprogress' : 'moved'}>
                        {row.tier}
                      </Lozenge>
                    ),
                  },
                  {
                    key: 'score',
                    content: <Text>{row.score.toFixed(2)}</Text>,
                  },
                  {
                    key: 'openActions',
                    content: (
                      <Text>
                        {row.actions.length === 0
                          ? 'No linked corrective action found'
                          : `${row.openActionCount} open / ${row.actions.length} linked`}
                      </Text>
                    ),
                  },
                ],
              }))}
            />
          )}
        </Stack>
      )}

      {/* Compact Phase 1 platform status confirmation */}
      {viewState === 'loading' && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" label="Checking foundation status" />
          <Text>Checking Forge foundation runtime</Text>
        </Inline>
      )}

      {viewState === 'error' && (
        <SectionMessage appearance="warning" title="Foundation check failed">
          <Text>{errorMessage ?? 'Unable to load RemedyTrace foundation status.'}</Text>
        </SectionMessage>
      )}

      {viewState === 'success' && status && (
        <Inline space="space.100" alignBlock="center">
          <Text>Foundation:</Text>
          <Lozenge appearance="success">{status.status}</Lozenge>
          <Text>{`Module: ${moduleKey} | Runtime: ${status.runtime} | Engine v2.0.0`}</Text>
        </Inline>
      )}
    </Stack>
  );
};
