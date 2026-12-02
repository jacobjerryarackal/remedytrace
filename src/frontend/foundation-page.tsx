import React, { Component, useCallback, useEffect, useState } from 'react';
import {
  Button,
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

export const FOUNDATION_TIMEOUT_MS = 10_000;
const DEFAULT_MODULE_KEY = 'remedytrace-global-page';

export type FoundationViewState = 'loading' | 'success' | 'error' | 'timeout';

export interface FoundationLoadResult {
  state: Exclude<FoundationViewState, 'loading'>;
  status: FoundationStatus | null;
  moduleKey: string;
  errorMessage: string | null;
}

export interface FoundationClients {
  invokeFn?: typeof invoke;
  getContextFn?: typeof view.getContext;
  timeoutMs?: number;
}

function unwrapInvokeResponse(raw: unknown): FoundationStatusResponse {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Resolver returned an empty or non-object response.' };
  }
  if ('body' in raw) {
    const body = (raw as { body?: unknown }).body;
    if (body && typeof body === 'object') {
      return body as FoundationStatusResponse;
    }
  }
  return raw as FoundationStatusResponse;
}

export async function loadFoundationData(
  clients: FoundationClients = {},
): Promise<FoundationLoadResult> {
  const invokeFn = clients.invokeFn ?? invoke;
  const getContextFn = clients.getContextFn ?? view.getContext;
  const timeoutMs = clients.timeoutMs ?? FOUNDATION_TIMEOUT_MS;

  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<{ kind: 'timeout' }>((resolve) => {
    timerId = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
  });

  const fetchPromise = (async (): Promise<{ kind: 'result'; value: FoundationLoadResult }> => {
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

    const response = unwrapInvokeResponse(rawResponse);

    if (response.error) {
      return {
        kind: 'result',
        value: {
          state: 'error',
          status: null,
          moduleKey,
          errorMessage: response.error,
        },
      };
    }

    if (!response.data) {
      return {
        kind: 'result',
        value: {
          state: 'error',
          status: null,
          moduleKey,
          errorMessage: 'Resolver returned neither status data nor an error message.',
        },
      };
    }

    return {
      kind: 'result',
      value: {
        state: 'success',
        status: response.data,
        moduleKey,
        errorMessage: null,
      },
    };
  })();

  try {
    const outcome = await Promise.race([fetchPromise, timeoutPromise]);
    if (outcome.kind === 'timeout') {
      return {
        state: 'timeout',
        status: null,
        moduleKey: DEFAULT_MODULE_KEY,
        errorMessage: `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for Forge resolver response (getFoundationStatus).`,
      };
    }
    return outcome.value;
  } catch (err: unknown) {
    return {
      state: 'error',
      status: null,
      moduleKey: DEFAULT_MODULE_KEY,
      errorMessage: err instanceof Error ? err.message : 'Failed to reach Forge resolver.',
    };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FoundationErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Unexpected UI error rendering RemedyTrace.',
    };
  }

  public componentDidCatch(error: Error): void {
    console.error('FoundationErrorBoundary caught error:', error);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <Stack space="space.200">
          <Heading as="h2" size="large">
            RemedyTrace
          </Heading>
          <SectionMessage appearance="error" title="Unable to render RemedyTrace">
            <Stack space="space.100">
              <Text>{this.state.message}</Text>
              <Button appearance="primary" type="button" onClick={this.handleReset}>
                Retry
              </Button>
            </Stack>
          </SectionMessage>
        </Stack>
      );
    }
    return this.props.children;
  }
}

export const FoundationPage = ({ clients }: { clients?: FoundationClients }): React.ReactElement => {
  const [viewState, setViewState] = useState<FoundationViewState>('loading');
  const [status, setStatus] = useState<FoundationStatus | null>(null);
  const [moduleKey, setModuleKey] = useState<string>(DEFAULT_MODULE_KEY);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<number>(0);

  const handleRetry = useCallback(() => {
    setViewState('loading');
    setErrorMessage(null);
    setAttempt((n) => n + 1);
  }, []);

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
  }, [attempt, clients]);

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

      {(viewState === 'error' || viewState === 'timeout') && (
        <SectionMessage
          appearance="error"
          title={viewState === 'timeout' ? 'Foundation check timed out' : 'Foundation check failed'}
        >
          <Stack space="space.100">
            <Text>{errorMessage ?? 'Unable to load RemedyTrace foundation status.'}</Text>
            <Button appearance="primary" type="button" onClick={handleRetry}>
              Retry
            </Button>
          </Stack>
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
