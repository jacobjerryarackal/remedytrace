import React, { useEffect, useState } from 'react';
import {
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import type { FoundationStatus, FoundationStatusResponse } from '../core/types';
import { unwrapInvokeResponse } from './bridge-utils';

const DEFAULT_MODULE_KEY = 'remedytrace-global-page';

export type FoundationViewState = 'loading' | 'success' | 'error';

export interface FoundationLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  status: FoundationStatus | null;
  moduleKey: string;
  errorMessage: string | null;
}

export interface FoundationClients {
  invokeFn?: typeof invoke;
  getContextFn?: typeof view.getContext;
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

export const FoundationPage = ({ clients }: { clients?: FoundationClients }): React.ReactElement => {
  const [viewState, setViewState] = useState<FoundationViewState>('loading');
  const [status, setStatus] = useState<FoundationStatus | null>(null);
  const [moduleKey, setModuleKey] = useState<string>(DEFAULT_MODULE_KEY);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setViewState('loading');

    loadFoundationData(clients).then((result) => {
      if (!active) return;
      setStatus(result.status);
      setModuleKey(result.moduleKey);
      setErrorMessage(result.errorMessage);
      setViewState(result.state);
    });

    return () => {
      active = false;
    };
  }, [clients]);

  return (
    <Stack space="space.200">
      <Heading as="h2" size="large">
        RemedyTrace
      </Heading>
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
    </Stack>
  );
};
