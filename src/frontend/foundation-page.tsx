import React, { useEffect, useState } from 'react';
import {
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import type {
  FoundationStatus,
  FoundationStatusResponse,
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

export interface FoundationClients {
  invokeFn?: typeof invoke;
  getContextFn?: typeof view.getContext;
}

export function formatLoadedIssuesLabel(result: Pick<JiraSearchProofResult, 'loadedCount' | 'limitReached'>): string {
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
      context && typeof context === 'object' && 'moduleKey' in context && typeof context.moduleKey === 'string'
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

export const FoundationPage = ({ clients }: { clients?: FoundationClients }): React.ReactElement => {
  const [viewState, setViewState] = useState<FoundationViewState>('loading');
  const [status, setStatus] = useState<FoundationStatus | null>(null);
  const [moduleKey, setModuleKey] = useState<string>(DEFAULT_MODULE_KEY);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [searchState, setSearchState] = useState<FoundationViewState>('loading');
  const [searchResult, setSearchResult] = useState<JiraSearchProofResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setViewState('loading');
    setSearchState('loading');

    loadFoundationData(clients).then((result) => {
      if (!active) return;
      setStatus(result.status);
      setModuleKey(result.moduleKey);
      setErrorMessage(result.errorMessage);
      setViewState(result.state);
    });

    loadJiraSearchProof(clients).then((result) => {
      if (!active) return;
      setSearchResult(result.searchResult);
      setSearchError(result.errorMessage);
      setSearchState(result.state);
    });

    return () => {
      active = false;
    };
  }, [clients]);

  return (
    <Stack space="space.200">
      <Text>Phase 1 foundation shell on Jira Global Page.</Text>

      {viewState === 'loading' && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" label="Loading foundation status" />
          <Text>Checking Forge resolver connectivity</Text>
        </Inline>
      )}

      {viewState === 'error' && (
        <SectionMessage appearance="error" title="Foundation check failed">
          <Text>{errorMessage ?? 'Unable to load RemedyTrace foundation status.'}</Text>
        </SectionMessage>
      )}

      {viewState === 'success' && status && (
        <SectionMessage appearance="information" title="Foundation active">
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Text>Status:</Text>
              <Lozenge appearance="success">{status.status}</Lozenge>
            </Inline>
            <Text>{`Module: ${moduleKey}`}</Text>
            <Text>{`Surface: ${status.dashboardSurface} (${status.uiTechnology})`}</Text>
            <Text>{`Runtime: ${status.runtime}`}</Text>
          </Stack>
        </SectionMessage>
      )}

      {searchState === 'loading' && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" label="Loading Jira issues" />
          <Text>Loading Jira issues via POST /rest/api/3/search/jql</Text>
        </Inline>
      )}

      {searchState === 'error' && (
        <SectionMessage appearance="error" title="Jira issue search failed">
          <Text>{searchError ?? 'Unable to query Jira issues.'}</Text>
        </SectionMessage>
      )}

      {searchState === 'success' && searchResult && (
        <SectionMessage appearance="information" title="Jira search proof">
          <Stack space="space.100">
            <Text>{formatLoadedIssuesLabel(searchResult)}</Text>
            {searchResult.previewIssues.length === 0 ? (
              <Text>No issues matched the bounded query.</Text>
            ) : (
              <Stack space="space.050">
                <Text>{`First ${searchResult.previewIssues.length} issues:`}</Text>
                {searchResult.previewIssues.map((issue) => (
                  <Text key={issue.id}>{`${issue.key}: ${issue.summary}`}</Text>
                ))}
              </Stack>
            )}
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
};
