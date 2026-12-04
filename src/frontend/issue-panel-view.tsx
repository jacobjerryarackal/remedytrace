import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { TypedDynamicTable } from './typed-dynamic-table';
import { invoke } from '@forge/bridge';
import type { CorrectiveActionStatus } from '../core/corrective-actions';
import type { LiveIssueAnalysis, LiveMatchedHistoricalIncident } from '../core/live-incident-service';
import type {
  IssuePanelContextPayload,
  IssuePanelContextResponse,
  LiveIssueAnalysisResponse,
} from '../core/types';
import { unwrapInvokeResponse } from './bridge-utils';

export type IssuePanelViewState = 'loading' | 'success' | 'missing-context' | 'error';

export interface IssuePanelLoadResult {
  state: Exclude<IssuePanelViewState, 'loading'>;
  issueKey: string | null;
  errorMessage: string | null;
}

export interface IssuePanelAnalysisResult {
  state: Exclude<IssuePanelViewState, 'loading'>;
  analysis: LiveIssueAnalysis | null;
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

/**
 * Preserved Phase 1 context verification helper.
 */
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

export async function loadIssueIncidentAnalysis(
  issueKey: string | null,
  clients: IssuePanelClients = {},
): Promise<IssuePanelAnalysisResult> {
  if (!issueKey) {
    return {
      state: 'missing-context',
      analysis: null,
      errorMessage: 'Jira issue key is unavailable in the current panel context.',
    };
  }

  const invokeFn = clients.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<IssuePanelContextPayload, LiveIssueAnalysisResponse>(
      'analyzeIssueIncident',
      { issueKey },
    );
    const response = unwrapInvokeResponse<LiveIssueAnalysisResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        state: 'error',
        analysis: null,
        errorMessage: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        state: 'error',
        analysis: null,
        errorMessage: 'Incident analysis resolver returned neither data nor an error message.',
      };
    }

    return {
      state: 'success',
      analysis: response.data,
      errorMessage: null,
    };
  } catch (err: unknown) {
    return {
      state: 'error',
      analysis: null,
      errorMessage: err instanceof Error ? err.message : 'Failed to analyze Jira issue.',
    };
  }
}

function tierAppearance(tier: 'Strong' | 'Possible'): 'inprogress' | 'moved' {
  return tier === 'Strong' ? 'inprogress' : 'moved';
}

function actionStatusAppearance(
  classification: CorrectiveActionStatus,
  isOverdue: boolean,
): 'success' | 'removed' | 'inprogress' | 'default' {
  if (classification === 'Completed') return 'success';
  if (classification === 'Blocked' || isOverdue) return 'removed';
  if (classification === 'Open' || classification === 'In progress') return 'inprogress';
  return 'default';
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return 'Not set';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().slice(0, 10);
}

function findUnfinishedWarning(matches: readonly LiveMatchedHistoricalIncident[]): string | null {
  for (const match of matches) {
    const firstUnfinished = match.correctiveActions.find((a) => a.isUnfinished);
    if (firstUnfinished) {
      return (
        `This resembles ${match.historicalIssueKey} (${match.tier} match). ` +
        `Linked corrective action ${firstUnfinished.issueKey} is ${firstUnfinished.classification.toLowerCase()}` +
        `${firstUnfinished.assignee ? ` (assigned to ${firstUnfinished.assignee})` : ' (Unassigned)'}.`
      );
    }
  }
  return null;
}

export const IssuePanelPage = ({
  clients,
}: {
  clients?: IssuePanelClients;
}): React.ReactElement => {
  const context = useProductContext();
  const [viewState, setViewState] = useState<IssuePanelViewState>('loading');
  const [analysis, setAnalysis] = useState<LiveIssueAnalysis | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState<number>(0);

  const triggerReload = useCallback(() => {
    setReloadCounter((count) => count + 1);
  }, []);

  useEffect(() => {
    if (context === undefined) {
      return;
    }

    let active = true;
    const contextIssueKey = extractIssueKey(context);
    setViewState('loading');

    loadIssueIncidentAnalysis(contextIssueKey, clients).then((result) => {
      if (!active) return;
      setAnalysis(result.analysis);
      setErrorMessage(result.errorMessage);
      setViewState(result.state);
    });

    return () => {
      active = false;
    };
  }, [context, clients, reloadCounter]);

  if (viewState === 'loading') {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" label="Checking incident history" />
        <Text>Checking incident history and linked corrective actions</Text>
      </Inline>
    );
  }

  if (viewState === 'missing-context') {
    return (
      <SectionMessage appearance="warning" title="Issue context unavailable">
        <Text>{errorMessage ?? 'Jira issue key is unavailable in the current panel context.'}</Text>
      </SectionMessage>
    );
  }

  if (viewState === 'error' || !analysis) {
    return (
      <SectionMessage
        appearance="error"
        title="Incident analysis failed"
        actions={<Button onClick={triggerReload}>Retry</Button>}
      >
        <Text>{errorMessage ?? 'Unable to load incident analysis from Jira.'}</Text>
      </SectionMessage>
    );
  }

  const { assessment, matches, noMatchExplanation, limitations } = analysis;
  const unfinishedWarning = findUnfinishedWarning(matches);

  return (
    <Stack space="space.200">
      {unfinishedWarning && (
        <SectionMessage appearance="warning" title="Unfinished corrective action detected">
          <Text>{unfinishedWarning}</Text>
        </SectionMessage>
      )}

      {/* A. Incident assessment */}
      <Stack space="space.100">
        <Heading size="small">Incident assessment</Heading>
        <Inline space="space.100" alignBlock="center">
          <Text>
            <Link href={assessment.issueUrl} openNewTab>
              {assessment.issueKey}
            </Link>
          </Text>
          <Lozenge appearance={assessment.eligibility.eligible ? 'inprogress' : 'default'}>
            {assessment.eligibility.eligible ? 'Eligible incident' : 'Not classified as incident'}
          </Lozenge>
          {assessment.status && <Lozenge appearance="default">{assessment.status}</Lozenge>}
        </Inline>
        <Text>{assessment.eligibility.reason}</Text>
        <Text>
          {`Engine v${assessment.algorithmVersion} | Window: ${assessment.searchWindowLabel} | Candidates evaluated: ${assessment.evaluatedCandidateCount}${
            assessment.candidateLimitReached ? ' (retrieval cap reached)' : ''
          }`}
        </Text>
        <Text>{assessment.nonCausationNote}</Text>
      </Stack>

      {/* B & C & D: Ranked historical matches, forgotten remediation, and evidence */}
      {matches.length > 0 ? (
        <Stack space="space.200">
          <Heading size="small">Similar historical incidents</Heading>
          {matches.map((match) => (
            <Stack key={match.historicalIssueKey} space="space.100">
              <Inline space="space.100" alignBlock="center">
                <Text>
                  <Link href={match.historicalIssueUrl} openNewTab>
                    {match.historicalIssueKey}
                  </Link>
                </Text>
                <Lozenge appearance={tierAppearance(match.tier)}>{match.tier}</Lozenge>
                {match.status && <Lozenge appearance="default">{match.status}</Lozenge>}
                <Text>{`Score ${match.score.toFixed(2)} | Created: ${formatDateLabel(match.created)}`}</Text>
              </Inline>

              <Text>{match.summary}</Text>

              {/* D. Evidence and limitations */}
              <Stack space="space.050">
                <Text>
                  {`Evidence (${match.evidence.contributingFields.join(', ') || 'none'}): ${match.explanation.reasons.join(
                    '; ',
                  )}`}
                </Text>
                {match.explanation.limitations.length > 0 && (
                  <Text>{`Missing-data warnings: ${match.explanation.limitations.join(' ')}`}</Text>
                )}
              </Stack>

              {/* C. Forgotten remediation */}
              <Stack space="space.050">
                <Heading size="xsmall">Forgotten remediation</Heading>
                {match.correctiveActions.length === 0 ? (
                  <Text>{match.correctiveActionsMessage}</Text>
                ) : (
                  <TypedDynamicTable
                    label={`Linked corrective actions for ${match.historicalIssueKey}`}
                    head={{
                      cells: [
                        { key: 'key', content: 'Action' },
                        { key: 'summary', content: 'Summary' },
                        { key: 'status', content: 'Status' },
                        { key: 'assignee', content: 'Assignee' },
                        { key: 'due', content: 'Due / Created' },
                        { key: 'rel', content: 'Relationship' },
                      ],
                    }}
                    rows={match.correctiveActions.map((action) => ({
                      key: `${match.historicalIssueKey}-${action.issueKey}`,
                      isHighlighted: false,
                      cells: [
                        {
                          key: 'key',
                          content: (
                            <Text>
                              <Link href={action.issueUrl} openNewTab>
                                {action.issueKey}
                              </Link>
                            </Text>
                          ),
                        },
                        {
                          key: 'summary',
                          content: <Text>{action.summary}</Text>,
                        },
                        {
                          key: 'status',
                          content: (
                            <Inline space="space.050" alignBlock="center">
                              <Lozenge
                                appearance={actionStatusAppearance(
                                  action.classification,
                                  action.isOverdue,
                                )}
                              >
                                {action.isOverdue
                                  ? `${action.classification} (Overdue)`
                                  : action.classification}
                              </Lozenge>
                              {action.status && action.status !== action.classification && (
                                <Text>{action.status}</Text>
                              )}
                            </Inline>
                          ),
                        },
                        {
                          key: 'assignee',
                          content: <Text>{action.assignee ?? 'Unassigned'}</Text>,
                        },
                        {
                          key: 'due',
                          content: (
                            <Text>
                              {`Due: ${formatDateLabel(action.dueDate)} | Created: ${formatDateLabel(
                                action.created,
                              )}`}
                            </Text>
                          ),
                        },
                        {
                          key: 'rel',
                          content: (
                            <Text>
                              {`${action.relationshipType} -> ${action.linkedHistoricalIncidentKey}`}
                            </Text>
                          ),
                        },
                      ],
                    }))}
                  />
                )}
                {match.inaccessibleLinkedKeys.length > 0 && (
                  <Text>
                    {`Some linked items (${match.inaccessibleLinkedKeys.join(
                      ', ',
                    )}) could not be read under your Jira permissions.`}
                  </Text>
                )}
              </Stack>
            </Stack>
          ))}
        </Stack>
      ) : (
        /* E. No-match or ineligible state */
        <SectionMessage
          appearance="information"
          title={
            assessment.analysisStatus === 'not-eligible'
              ? 'Not classified as an incident'
              : 'No reliable historical match found'
          }
        >
          <Text>
            {noMatchExplanation ??
              'No eligible historical incident matched above confidence thresholds.'}
          </Text>
        </SectionMessage>
      )}

      {limitations.length > 0 && (
        <Stack space="space.050">
          <Heading size="xsmall">Assessment limitations</Heading>
          {limitations.map((item, idx) => (
            <Text key={`lim-${idx}`}>{item}</Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
};
