import React, { useEffect, useState } from 'react';
import {
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { IssuePanelContextPayload, IssuePanelContextResponse } from '../core/types';
import { unwrapInvokeResponse } from './bridge-utils';

export type IssuePanelViewState = 'loading' | 'success' | 'missing-context' | 'error';

export interface IssuePanelLoadResult {
  state: Exclude<IssuePanelViewState, 'loading'>;
  issueKey: string | null;
  errorMessage: string | null;
}

export interface IssuePanelClients {
  invokeFn?: typeof invoke;
}

export function extractIssueKey(context: unknown): string | null {
  if (!context || typeof context !== 'object' || !('extension' in context)) {
    return null;
  }

  const extension = (context as { extension?: unknown }).extension;
  if (!extension || typeof extension !== 'object' || !('issue' in extension)) {
    return null;
  }

  const issue = (extension as { issue?: unknown }).issue;
  if (!issue || typeof issue !== 'object' || !('key' in issue)) {
    return null;
  }

  const rawKey = (issue as { key?: unknown }).key;
  if (typeof rawKey !== 'string') {
    return null;
  }

  const trimmed = rawKey.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function loadIssuePanelData(
  issueKey: string | null,
  clients: IssuePanelClients = {},
): Promise<IssuePanelLoadResult> {
  if (!issueKey) {
    return {
      state: 'missing-context',
      issueKey: null,
      errorMessage: 'Jira issue key is unavailable in the current panel context.',
    };
  }

  const invokeFn = clients.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<IssuePanelContextPayload, IssuePanelContextResponse>(
      'getIssuePanelContext',
      { issueKey },
    );
    const response = unwrapInvokeResponse<IssuePanelContextResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        issueKey: null,
        errorMessage: response.error,
      };
    }

    const returnedKey =
      'data' in response && typeof response.data?.issueKey === 'string'
        ? response.data.issueKey.trim()
        : '';

    if (!returnedKey) {
      return {
        state: 'error',
        issueKey: null,
        errorMessage: 'Resolver did not return a Jira issue key.',
      };
    }

    return {
      state: 'success',
      issueKey: returnedKey,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      issueKey: null,
      errorMessage: err instanceof Error ? err.message : 'Failed to reach Forge resolver.',
    };
  }
}

export const IssuePanelPage = ({
  clients,
}: {
  clients?: IssuePanelClients;
}): React.ReactElement => {
  const context = useProductContext();
  const [viewState, setViewState] = useState<IssuePanelViewState>('loading');
  const [issueKey, setIssueKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (context === undefined) {
      return;
    }

    let active = true;
    const contextIssueKey = extractIssueKey(context);
    setViewState('loading');

    loadIssuePanelData(contextIssueKey, clients).then((result) => {
      if (!active) return;
      setIssueKey(result.issueKey);
      setErrorMessage(result.errorMessage);
      setViewState(result.state);
    });

    return () => {
      active = false;
    };
  }, [context, clients]);

  return (
    <Stack space="space.150">
      <Heading as="h3" size="medium">
        RemedyTrace
      </Heading>

      {viewState === 'loading' && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" label="Loading issue context" />
          <Text>Reading Jira issue context</Text>
        </Inline>
      )}

      {viewState === 'missing-context' && (
        <SectionMessage appearance="warning" title="Issue context unavailable">
          <Text>{errorMessage ?? 'Jira issue key is unavailable in the current panel context.'}</Text>
        </SectionMessage>
      )}

      {viewState === 'error' && (
        <SectionMessage appearance="error" title="Issue panel check failed">
          <Text>{errorMessage ?? 'Unable to verify Jira issue context with resolver.'}</Text>
        </SectionMessage>
      )}

      {viewState === 'success' && issueKey && (
        <SectionMessage appearance="information" title="Issue panel connected">
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Text>Status:</Text>
              <Lozenge appearance="success">connected</Lozenge>
            </Inline>
            <Text>{`Issue Key: ${issueKey}`}</Text>
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
};
