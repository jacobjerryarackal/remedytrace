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
import { invoke, router } from '@forge/bridge';
import { TypedDynamicTable } from './typed-dynamic-table';
import type { CorrectiveActionStatus } from '../core/corrective-actions';
import type { LiveIssueAnalysis, LiveMatchedHistoricalIncident } from '../core/live-incident-service';
import type {
  IssuePanelContextPayload,
  IssuePanelContextResponse,
  LiveIssueAnalysisResponse,
} from '../core/types';
import { cleanDisplayTitle, computeAgeDays } from '../core/workspace-view-helpers';
import { unwrapInvokeResponse } from './bridge-utils';

export type IssuePanelViewState =
  | 'loading'
  | 'success'
  | 'missing-context'
  | 'permission-denied'
  | 'error';

export interface IssuePanelLoadResult {
  state: Exclude<IssuePanelViewState, 'loading' | 'permission-denied'>;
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
  navigateToFullViewFn?: (issueKey: string) => Promise<void> | void;
  nowIso?: string;
}

export function isPermissionDeniedError(message: string): boolean {
  return /\b401\b|\b403\b|NEEDS_AUTHENTICATION_ERR|permission|forbidden|unauthorized|not authorized/i.test(
    message,
  );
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
        state: isPermissionDeniedError(response.error) ? 'permission-denied' : 'error',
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
    const msg = err instanceof Error ? err.message : 'Failed to analyze Jira issue.';
    return {
      state: isPermissionDeniedError(msg) ? 'permission-denied' : 'error',
      analysis: null,
      errorMessage: msg,
    };
  }
}

export async function openFullRemedyTraceView(
  issueKey: string | null,
  clients: IssuePanelClients = {},
): Promise<void> {
  if (clients.navigateToFullViewFn && issueKey) {
    await clients.navigateToFullViewFn(issueKey);
    return;
  }

  const targetPath = issueKey ? `/incidents/${encodeURIComponent(issueKey)}` : '/';
  await router.navigate({
    target: 'module',
    moduleKey: 'remedytrace-global-page',
    path: targetPath,
  });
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

function formatMatchDateLabel(match: LiveMatchedHistoricalIncident): string {
  if (match.simulatedOccurredAt) {
    return `Occurred: ${formatDateLabel(match.simulatedOccurredAt)} (simulated, Jira created: ${formatDateLabel(match.created)})`;
  }
  return `Created: ${formatDateLabel(match.created)}`;
}

function formatDaysOpenLabel(
  action: LiveMatchedHistoricalIncident['correctiveActions'][number],
  nowIso: string,
): string {
  const days =
    action.ageDays !== null && action.ageDays !== undefined
      ? action.ageDays
      : computeAgeDays(action.simulatedOpenedAt ?? action.created, nowIso);
  if (days === null) return 'Age N/A';
  return `${days}d open${action.isSimulatedChronology ? ' (simulated)' : ''}`;
}

export function findUnfinishedWarning(
  matches: readonly LiveMatchedHistoricalIncident[],
  nowIso: string,
): string | null {
  for (const match of matches) {
    const firstUnfinished = match.correctiveActions.find((a) => a.isUnfinished);
    if (firstUnfinished) {
      const days =
        firstUnfinished.ageDays !== null && firstUnfinished.ageDays !== undefined
          ? firstUnfinished.ageDays
          : computeAgeDays(firstUnfinished.simulatedOpenedAt ?? firstUnfinished.created, nowIso);
      const ageLabel =
        days !== null
          ? `, ${days}d open${firstUnfinished.isSimulatedChronology ? ' (simulated)' : ''}`
          : '';
      return (
        `Resembles ${match.historicalIssueKey} (${match.tier} match). ` +
        `Linked corrective action ${firstUnfinished.issueKey} (${cleanDisplayTitle(firstUnfinished.summary)}) is ` +
        `${firstUnfinished.classification.toLowerCase()}` +
        `${firstUnfinished.assignee ? `, assigned to ${firstUnfinished.assignee}` : ', Unassigned'}` +
        `${ageLabel}${firstUnfinished.isOverdue ? ', Overdue' : ''}.`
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

  const contextIssueKey = context !== undefined ? extractIssueKey(context) : null;
  const effectiveNowIso = clients?.nowIso ?? new Date().toISOString();

  const triggerReload = useCallback(() => {
    setReloadCounter((count) => count + 1);
  }, []);

  const handleOpenFullView = useCallback(() => {
    void openFullRemedyTraceView(analysis?.assessment.issueKey ?? contextIssueKey, clients);
  }, [analysis?.assessment.issueKey, contextIssueKey, clients]);

  useEffect(() => {
    if (context === undefined) {
      return;
    }

    let active = true;
    const key = extractIssueKey(context);
    setViewState('loading');

    loadIssueIncidentAnalysis(key, clients).then((result) => {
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

  if (viewState === 'permission-denied') {
    return (
      <SectionMessage
        appearance="warning"
        title="Jira permission required"
        actions={
          <Inline space="space.100">
            <Button onClick={triggerReload}>Retry</Button>
            <Button onClick={handleOpenFullView}>Open full view</Button>
          </Inline>
        }
      >
        <Text>
          {errorMessage ??
            'RemedyTrace reads Jira using the current user permissions and could not read this issue.'}
        </Text>
      </SectionMessage>
    );
  }

  if (viewState === 'error' || !analysis) {
    return (
      <SectionMessage
        appearance="error"
        title="Incident analysis failed"
        actions={
          <Inline space="space.100">
            <Button onClick={triggerReload}>Retry</Button>
            <Button onClick={handleOpenFullView}>Open full view</Button>
          </Inline>
        }
      >
        <Text>{errorMessage ?? 'Unable to load incident analysis from Jira.'}</Text>
      </SectionMessage>
    );
  }

  const { assessment, matches, noMatchExplanation, limitations } = analysis;
  const unfinishedWarning = findUnfinishedWarning(matches, effectiveNowIso);

  return (
    <Stack space="space.200">
      {unfinishedWarning && (
        <SectionMessage appearance="warning" title="Unfinished corrective action detected">
          <Text>{unfinishedWarning}</Text>
        </SectionMessage>
      )}

      {/* Navigation + Incident Assessment Summary */}
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Heading size="small">Incident intelligence</Heading>
          <Button appearance="subtle" onClick={handleOpenFullView}>
            Open full view
          </Button>
        </Inline>
        <Inline space="space.100" alignBlock="center">
          <Text>
            <Link href={assessment.issueUrl} openNewTab>
              {assessment.issueKey}
            </Link>
          </Text>
          <Lozenge appearance={assessment.eligibility.eligible ? 'inprogress' : 'default'}>
            {assessment.eligibility.eligible
              ? assessment.eligibility.matchedBy === 'label'
                ? `Incident via label (${assessment.issueType ?? 'Issue'})`
                : `Incident (${assessment.issueType ?? 'Eligible'})`
              : 'Not an incident'}
          </Lozenge>
          {assessment.status && <Lozenge appearance="default">{assessment.status}</Lozenge>}
        </Inline>
        <Text>{cleanDisplayTitle(assessment.summary)}</Text>
        <Text>
          {`Compared ${assessment.evaluatedCandidateCount} historical incident${
            assessment.evaluatedCandidateCount === 1 ? '' : 's'
          } (${assessment.searchWindowLabel})${
            assessment.candidateLimitReached ? ' (retrieval cap reached)' : ''
          }`}
        </Text>
        <Text>{assessment.nonCausationNote}</Text>
      </Stack>

      {/* A & B & C: Historical matches, weighted evidence, and corrective actions */}
      {matches.length > 0 ? (
        <Stack space="space.200">
          <Heading size="small">Matched historical incidents</Heading>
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
                <Text>{`Score ${match.score.toFixed(4)} | ${formatMatchDateLabel(match)}`}</Text>
                <Link href={match.historicalIssueUrl} openNewTab>
                  Open issue
                </Link>
              </Inline>

              <Text>{cleanDisplayTitle(match.summary)}</Text>

              {/* B. Evidence explanation + per-signal weights & contributions */}
              <Stack space="space.050">
                <Heading size="xsmall">Why it matched</Heading>
                <Text>{match.explanation.reasons.join('; ')}</Text>
                {match.evidence.signals.map((sig, idx) => (
                  <Text key={`${match.historicalIssueKey}-sig-${idx}`}>
                    {`${sig.label}: ${sig.detail} (+${sig.weightedContribution.toFixed(4)}, weight ${sig.weight.toFixed(2)})`}
                  </Text>
                ))}
                {match.explanation.limitations.length > 0 && (
                  <Text>{`Missing-data warnings: ${match.explanation.limitations.join(' ')}`}</Text>
                )}
              </Stack>

              {/* C. Corrective actions */}
              <Stack space="space.050">
                <Heading size="xsmall">Linked corrective actions</Heading>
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
                        { key: 'age', content: 'Days open / Due' },
                      ],
                    }}
                    rows={match.correctiveActions.map((action) => ({
                      key: `${match.historicalIssueKey}-${action.issueKey}`,
                      isHighlighted: action.isUnfinished,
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
                          content: <Text>{cleanDisplayTitle(action.summary)}</Text>,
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
                          key: 'age',
                          content: (
                            <Text>
                              {`${formatDaysOpenLabel(action, effectiveNowIso)} | Due: ${formatDateLabel(
                                action.dueDate,
                              )}${action.dueDate && action.isDueDateSimulated ? ' (simulated)' : ''}`}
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
        /* E. No-match or non-incident state */
        <SectionMessage
          appearance="information"
          title={
            assessment.analysisStatus === 'not-eligible'
              ? 'Not classified as an incident'
              : assessment.analysisStatus === 'no-historical-incidents'
                ? 'No earlier historical incidents'
                : 'No strong match found'
          }
          actions={<Button onClick={handleOpenFullView}>Open full view</Button>}
        >
          <Text>
            {assessment.analysisStatus === 'not-eligible'
              ? assessment.eligibility.reason
              : `Compared ${assessment.evaluatedCandidateCount} eligible historical incident${
                  assessment.evaluatedCandidateCount === 1 ? '' : 's'
                } in ${assessment.searchWindowLabel}. ${
                  noMatchExplanation ??
                  'None exceeded historical similarity confidence thresholds.'
                }`}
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
