import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';
import { TypedDynamicTable } from './typed-dynamic-table';
import type { CorrectiveActionStatus } from '../core/corrective-actions';
import type { AddCorrectiveActionCommentOutcome } from '../core/corrective-action-comment';
import { buildCorrectiveActionCommentBody } from '../core/escalation-draft';
import type {
  CreateEscalationIssueOutcome,
  EscalationIssueDraftPreview,
} from '../core/escalation-issue';
import type {
  DiscoveredEscalationIssue,
  LiveIssueAnalysis,
  LiveMatchedHistoricalIncident,
} from '../core/live-incident-service';
import type {
  AddCorrectiveActionCommentPayload,
  AddCorrectiveActionCommentResponse,
  CreateEscalationIssueResponse,
  EscalationIssueActionPayload,
  IssuePanelContextPayload,
  IssuePanelContextResponse,
  LiveIssueAnalysisResponse,
  PrepareEscalationIssueResponse,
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

export interface PendingCommentModalState {
  operationLabel: string;
  incidentIssueKey: string;
  targetActionIssueKey: string;
  actionSummary: string;
  matchedHistoricalIncidentKey: string;
  isSampleDemoIssue: boolean;
  exactCommentText: string;
}

export type SubmitCommentUiResult =
  | { status: 'ignored-double-click' }
  | { status: 'posted'; data: AddCorrectiveActionCommentOutcome }
  | { status: 'duplicate'; data: AddCorrectiveActionCommentOutcome }
  | { status: 'permission-denied'; message: string }
  | { status: 'error'; message: string };

export type PrepareEscalationUiResult =
  | { status: 'ready'; preview: EscalationIssueDraftPreview }
  | { status: 'already-exists'; existingEscalation: DiscoveredEscalationIssue }
  | { status: 'permission-denied'; message: string }
  | { status: 'error'; message: string };

/**
 * Collects unique verified RemedyTrace escalations from server analysis and in-session creation state.
 */
export function resolvePanelEscalations(
  analysis: LiveIssueAnalysis | null,
  createdEscalation: CreateEscalationIssueOutcome | null,
): DiscoveredEscalationIssue[] {
  const result: DiscoveredEscalationIssue[] = [];
  const seen = new Set<string>();

  if (createdEscalation) {
    const createdKey = createdEscalation.issueKey.trim().toUpperCase();
    seen.add(createdKey);
    const matchedEarlierKey = analysis?.matches[0]?.historicalIssueKey ?? '';
    result.push({
      issueKey: createdKey,
      issueUrl: createdEscalation.issueUrl,
      summary: createdEscalation.summary,
      status: null,
      projectKey: createdEscalation.projectKey,
      issueType: createdEscalation.issueTypeName,
      earlierIncidentKey: matchedEarlierKey,
      signature: '',
      isSampleDemoIssue: createdEscalation.isSampleDemoIssue,
      discoveryBasis: 'issue-link',
    });
  }

  const fromAnalysis: DiscoveredEscalationIssue[] = [];
  if (analysis?.existingEscalations && analysis.existingEscalations.length > 0) {
    fromAnalysis.push(...analysis.existingEscalations);
  } else if (analysis?.existingEscalation) {
    fromAnalysis.push(analysis.existingEscalation);
  }

  for (const esc of fromAnalysis) {
    const key = esc.issueKey.trim().toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(esc);
    } else if (createdEscalation && key === createdEscalation.issueKey.trim().toUpperCase()) {
      // Preserve real status from server analysis if available
      const idx = result.findIndex((r) => r.issueKey.trim().toUpperCase() === key);
      if (idx >= 0 && !result[idx].status && esc.status) {
        result[idx] = { ...result[idx], status: esc.status };
      }
    }
  }

  return result;
}

export type SubmitEscalationUiResult =
  | { status: 'ignored-double-click' }
  | { status: 'created'; data: CreateEscalationIssueOutcome }
  | { status: 'duplicate'; data: CreateEscalationIssueOutcome }
  | { status: 'permission-denied'; message: string }
  | { status: 'error'; message: string };

/**
 * Pure helper preparing confirmation modal state when the user clicks "Add comment".
 * Never invokes any Jira write resolver on its own.
 */
export function openAddCommentConfirmation(options: {
  analysis: LiveIssueAnalysis;
  match: LiveMatchedHistoricalIncident;
  action: LiveMatchedHistoricalIncident['correctiveActions'][number];
  nowIso?: string;
}): PendingCommentModalState {
  const isSampleDemoIssue = Boolean(
    options.analysis.assessment.isSampleDemoIssue ||
      options.analysis.assessment.simulatedOccurredAt ||
      options.match.isSampleDemo ||
      options.match.simulatedOccurredAt ||
      options.action.isSimulatedChronology ||
      options.action.isDueDateSimulated,
  );
  return {
    operationLabel: `Add Jira comment (POST /rest/api/3/issue/${options.action.issueKey}/comment)`,
    incidentIssueKey: options.analysis.assessment.issueKey,
    targetActionIssueKey: options.action.issueKey,
    actionSummary: cleanDisplayTitle(options.action.summary),
    matchedHistoricalIncidentKey: options.match.historicalIssueKey,
    isSampleDemoIssue,
    exactCommentText: buildCorrectiveActionCommentBody({
      currentIncidentKey: options.analysis.assessment.issueKey,
      currentIncidentSummary: options.analysis.assessment.summary,
      match: options.match,
      action: options.action,
      isSampleDemo: isSampleDemoIssue,
      nowIso: options.nowIso,
    }),
  };
}

/**
 * Read-only preview loader when clicking "Create escalation issue".
 * Performs zero Jira write operations before explicit modal confirmation.
 */
export async function openCreateEscalationConfirmation(options: {
  incidentIssueKey: string;
  invokeFn?: typeof invoke;
}): Promise<PrepareEscalationUiResult> {
  const invokeFn = options.invokeFn ?? invoke;
  try {
    const rawResponse = await invokeFn<
      EscalationIssueActionPayload,
      PrepareEscalationIssueResponse
    >('prepareEscalationIssueDraft', {
      incidentIssueKey: options.incidentIssueKey,
    });
    const response = unwrapInvokeResponse<PrepareEscalationIssueResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        status: isPermissionDeniedError(response.error) ? 'permission-denied' : 'error',
        message: response.error,
      };
    }
    if ('existingEscalation' in response && response.existingEscalation) {
      return {
        status: 'already-exists',
        existingEscalation: response.existingEscalation,
      };
    }
    if (!('data' in response) || !response.data) {
      return {
        status: 'error',
        message: 'Escalation preview resolver returned an empty response.',
      };
    }
    return { status: 'ready', preview: response.data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to prepare escalation preview.';
    return {
      status: isPermissionDeniedError(msg) ? 'permission-denied' : 'error',
      message: msg,
    };
  }
}

/**
 * Confirmation submit handler for creating a Jira escalation issue with
 * synchronous per-incident double-click protection.
 */
export async function submitConfirmedEscalationIssue(options: {
  preview: EscalationIssueDraftPreview;
  inFlightKeys: Set<string>;
  invokeFn?: typeof invoke;
}): Promise<SubmitEscalationUiResult> {
  const key = options.preview.incidentIssueKey.trim().toUpperCase();
  if (options.inFlightKeys.has(key)) {
    return { status: 'ignored-double-click' };
  }
  options.inFlightKeys.add(key);
  const invokeFn = options.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<
      EscalationIssueActionPayload,
      CreateEscalationIssueResponse
    >('createEscalationIssue', {
      incidentIssueKey: options.preview.incidentIssueKey,
      requestedProjectKey: options.preview.projectKey,
    });
    const response = unwrapInvokeResponse<CreateEscalationIssueResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        status: isPermissionDeniedError(response.error) ? 'permission-denied' : 'error',
        message: response.error,
      };
    }
    if (!('data' in response) || !response.data) {
      return {
        status: 'error',
        message: 'Escalation creation resolver returned an empty response.',
      };
    }

    return response.data.duplicatePrevented
      ? { status: 'duplicate', data: response.data }
      : { status: 'created', data: response.data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to create Jira escalation issue.';
    return {
      status: isPermissionDeniedError(msg) ? 'permission-denied' : 'error',
      message: msg,
    };
  } finally {
    options.inFlightKeys.delete(key);
  }
}

/**
 * Confirmation submit handler with synchronous per-key double-click lock.
 */
export async function submitConfirmedCorrectiveActionComment(options: {
  pending: PendingCommentModalState;
  inFlightKeys: Set<string>;
  invokeFn?: typeof invoke;
}): Promise<SubmitCommentUiResult> {
  const key = options.pending.targetActionIssueKey.trim().toUpperCase();
  if (options.inFlightKeys.has(key)) {
    return { status: 'ignored-double-click' };
  }
  options.inFlightKeys.add(key);
  const invokeFn = options.invokeFn ?? invoke;

  try {
    const rawResponse = await invokeFn<
      AddCorrectiveActionCommentPayload,
      AddCorrectiveActionCommentResponse
    >('addCorrectiveActionComment', {
      incidentIssueKey: options.pending.incidentIssueKey,
      targetActionIssueKey: options.pending.targetActionIssueKey,
    });
    const response = unwrapInvokeResponse<AddCorrectiveActionCommentResponse>(rawResponse);

    if ('error' in response && response.error) {
      return {
        status: isPermissionDeniedError(response.error) ? 'permission-denied' : 'error',
        message: response.error,
      };
    }

    if (!('data' in response) || !response.data) {
      return {
        status: 'error',
        message: 'Comment resolver returned an empty response.',
      };
    }

    return response.data.duplicatePrevented
      ? { status: 'duplicate', data: response.data }
      : { status: 'posted', data: response.data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to add Jira comment.';
    return {
      status: isPermissionDeniedError(msg) ? 'permission-denied' : 'error',
      message: msg,
    };
  } finally {
    options.inFlightKeys.delete(key);
  }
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

  const [pendingComment, setPendingComment] = useState<PendingCommentModalState | null>(null);
  const [commentSubmitting, setCommentSubmitting] = useState<boolean>(false);
  const [commentModalError, setCommentModalError] = useState<{
    message: string;
    isPermissionDenied: boolean;
  } | null>(null);
  const [commentNotice, setCommentNotice] = useState<{
    appearance: 'success' | 'information';
    text: string;
  } | null>(null);
  const [commentedKeys, setCommentedKeys] = useState<Record<string, boolean>>({});
  const inFlightCommentKeysRef = useRef<Set<string>>(new Set());

  const [preparingEscalation, setPreparingEscalation] = useState<boolean>(false);
  const [pendingEscalation, setPendingEscalation] = useState<EscalationIssueDraftPreview | null>(
    null,
  );
  const [escalationSubmitting, setEscalationSubmitting] = useState<boolean>(false);
  const [escalationModalError, setEscalationModalError] = useState<{
    message: string;
    isPermissionDenied: boolean;
  } | null>(null);
  const [escalationNotice, setEscalationNotice] = useState<{
    appearance: 'success' | 'information' | 'warning' | 'error';
    text: string;
    issueKey?: string;
    issueUrl?: string;
  } | null>(null);
  const [createdEscalation, setCreatedEscalation] = useState<CreateEscalationIssueOutcome | null>(
    null,
  );
  const inFlightEscalationKeysRef = useRef<Set<string>>(new Set());

  const contextIssueKey = context !== undefined ? extractIssueKey(context) : null;
  const effectiveNowIso = clients?.nowIso ?? new Date().toISOString();

  const triggerReload = useCallback(() => {
    setReloadCounter((count) => count + 1);
  }, []);

  const handleOpenFullView = useCallback(() => {
    void openFullRemedyTraceView(analysis?.assessment.issueKey ?? contextIssueKey, clients);
  }, [analysis?.assessment.issueKey, contextIssueKey, clients]);

  const handleOpenCommentModal = useCallback(
    (
      match: LiveMatchedHistoricalIncident,
      action: LiveMatchedHistoricalIncident['correctiveActions'][number],
    ) => {
      if (!analysis) return;
      setCommentModalError(null);
      setPendingComment(
        openAddCommentConfirmation({
          analysis,
          match,
          action,
          nowIso: effectiveNowIso,
        }),
      );
    },
    [analysis, effectiveNowIso],
  );

  const handleCloseCommentModal = useCallback(() => {
    if (commentSubmitting) return;
    setPendingComment(null);
    setCommentModalError(null);
  }, [commentSubmitting]);

  const handleConfirmPostComment = useCallback(async () => {
    if (!pendingComment) return;
    setCommentSubmitting(true);
    setCommentModalError(null);

    const result = await submitConfirmedCorrectiveActionComment({
      pending: pendingComment,
      inFlightKeys: inFlightCommentKeysRef.current,
      invokeFn: clients?.invokeFn,
    });

    setCommentSubmitting(false);

    if (result.status === 'ignored-double-click') {
      return;
    }

    if (result.status === 'posted' || result.status === 'duplicate') {
      const targetKey = pendingComment.targetActionIssueKey;
      setCommentedKeys((prev) => ({ ...prev, [targetKey]: true }));
      setCommentNotice({
        appearance: result.status === 'posted' ? 'success' : 'information',
        text: result.data.message,
      });
      setPendingComment(null);
      return;
    }

    setCommentModalError({
      message: result.message,
      isPermissionDenied: result.status === 'permission-denied',
    });
  }, [pendingComment, clients]);

  const handleOpenEscalationModal = useCallback(async () => {
    if (!analysis || preparingEscalation) return;
    setPreparingEscalation(true);
    setEscalationModalError(null);

    const prep = await openCreateEscalationConfirmation({
      incidentIssueKey: analysis.assessment.issueKey,
      invokeFn: clients?.invokeFn,
    });
    setPreparingEscalation(false);

    if (prep.status === 'already-exists') {
      const existing = prep.existingEscalation;
      setCreatedEscalation({
        ok: true,
        created: false,
        duplicatePrevented: true,
        issueKey: existing.issueKey,
        issueUrl: existing.issueUrl,
        projectKey: existing.projectKey ?? analysis.assessment.projectKey ?? '',
        issueTypeName: existing.issueType ?? 'Task',
        summary: existing.summary,
        linkedKeys: [],
        linkFailures: [],
        isSampleDemoIssue: existing.isSampleDemoIssue,
        message: `Existing RemedyTrace escalation issue ${existing.issueKey} already tracks this match; duplicate creation prevented.`,
      });
      setEscalationNotice({
        appearance: 'information',
        text: `Existing RemedyTrace escalation issue ${existing.issueKey} already tracks this match; duplicate creation prevented.`,
        issueKey: existing.issueKey,
        issueUrl: existing.issueUrl,
      });
      return;
    }

    if (prep.status === 'ready') {
      setPendingEscalation(prep.preview);
      return;
    }

    setEscalationNotice({
      appearance: prep.status === 'permission-denied' ? 'warning' : 'error',
      text: prep.message,
    });
  }, [analysis, preparingEscalation, clients]);

  const handleCloseEscalationModal = useCallback(() => {
    if (escalationSubmitting) return;
    setPendingEscalation(null);
    setEscalationModalError(null);
  }, [escalationSubmitting]);

  const handleConfirmCreateEscalation = useCallback(async () => {
    if (!pendingEscalation) return;
    setEscalationSubmitting(true);
    setEscalationModalError(null);

    const result = await submitConfirmedEscalationIssue({
      preview: pendingEscalation,
      inFlightKeys: inFlightEscalationKeysRef.current,
      invokeFn: clients?.invokeFn,
    });

    setEscalationSubmitting(false);

    if (result.status === 'ignored-double-click') {
      return;
    }

    if (result.status === 'created' || result.status === 'duplicate') {
      setCreatedEscalation(result.data);
      const hasLinkFailures = result.data.linkFailures.length > 0;
      setEscalationNotice({
        appearance: hasLinkFailures
          ? 'warning'
          : result.status === 'created'
            ? 'success'
            : 'information',
        text: result.data.message,
        issueKey: result.data.issueKey,
        issueUrl: result.data.issueUrl,
      });
      setPendingEscalation(null);
      return;
    }

    setEscalationModalError({
      message: result.message,
      isPermissionDenied: result.status === 'permission-denied',
    });
  }, [pendingEscalation, clients]);

  useEffect(() => {
    if (context === undefined) {
      return;
    }

    let active = true;
    const key = extractIssueKey(context);
    setViewState('loading');
    setCreatedEscalation(null);
    setEscalationNotice(null);
    setPendingEscalation(null);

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
  const hasUnfinishedActions = matches.some((m) => m.correctiveActions.some((a) => a.isUnfinished));
  const existingEscalations = resolvePanelEscalations(analysis, createdEscalation);
  const primaryEscalation = existingEscalations[0] ?? null;

  return (
    <Stack space="space.200">
      {unfinishedWarning && (
        <SectionMessage appearance="warning" title="Unfinished corrective action detected">
          <Text>{unfinishedWarning}</Text>
        </SectionMessage>
      )}

      {commentNotice && (
        <SectionMessage appearance={commentNotice.appearance} title="Corrective action comment">
          <Text>{commentNotice.text}</Text>
        </SectionMessage>
      )}

      {escalationNotice && (
        <SectionMessage appearance={escalationNotice.appearance} title="Escalation issue">
          <Stack space="space.050">
            <Text>{escalationNotice.text}</Text>
            {escalationNotice.issueKey && escalationNotice.issueUrl && (
              <Text>
                <Link href={escalationNotice.issueUrl} openNewTab>
                  {`Open ${escalationNotice.issueKey}`}
                </Link>
              </Text>
            )}
          </Stack>
        </SectionMessage>
      )}

      {/* Navigation + Incident Assessment Summary */}
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Heading size="small">Incident intelligence</Heading>
          <Inline space="space.100" alignBlock="center">
            {primaryEscalation ? (
              <Text>
                <Link href={primaryEscalation.issueUrl} openNewTab>
                  {`Escalation: ${primaryEscalation.issueKey}`}
                </Link>
              </Text>
            ) : (
              hasUnfinishedActions && (
                <Button
                  appearance="primary"
                  isDisabled={preparingEscalation}
                  onClick={() => void handleOpenEscalationModal()}
                >
                  {preparingEscalation ? 'Preparing draft...' : 'Create escalation issue'}
                </Button>
              )
            )}
            <Button appearance="subtle" onClick={handleOpenFullView}>
              Open full view
            </Button>
          </Inline>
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

      {existingEscalations.length > 0 && (
        <Stack space="space.100">
          <Heading size="small">Existing RemedyTrace escalations</Heading>
          {existingEscalations.map((esc) => (
            <Stack key={`existing-esc-${esc.issueKey}`} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text>
                  <Link href={esc.issueUrl} openNewTab>
                    {esc.issueKey}
                  </Link>
                </Text>
                <Lozenge appearance="default">{esc.status ?? 'Open'}</Lozenge>
                {esc.isSampleDemoIssue && <Lozenge appearance="moved">Simulated sample</Lozenge>}
                <Link href={esc.issueUrl} openNewTab>
                  {`Open ${esc.issueKey}`}
                </Link>
              </Inline>
              <Text>{cleanDisplayTitle(esc.summary)}</Text>
            </Stack>
          ))}
        </Stack>
      )}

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
                        { key: 'followUp', content: 'Follow-up' },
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
                        {
                          key: 'followUp',
                          content: action.isUnfinished ? (
                            <Button
                              appearance="subtle"
                              isDisabled={Boolean(commentedKeys[action.issueKey])}
                              onClick={() => handleOpenCommentModal(match, action)}
                            >
                              {commentedKeys[action.issueKey] ? 'Comment added' : 'Add comment'}
                            </Button>
                          ) : (
                            <Text>-</Text>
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

      <ModalTransition>
        {pendingComment && (
          <Modal onClose={handleCloseCommentModal}>
            <ModalHeader>
              <ModalTitle>{`Confirm Jira comment on ${pendingComment.targetActionIssueKey}`}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                <Text>{`Operation: ${pendingComment.operationLabel}`}</Text>
                <Text>{`Target issue: ${pendingComment.targetActionIssueKey} — ${pendingComment.actionSummary}`}</Text>
                <Text>{`Linked from matched historical incident ${pendingComment.matchedHistoricalIncidentKey} for ${pendingComment.incidentIssueKey}.`}</Text>
                {pendingComment.isSampleDemoIssue && (
                  <SectionMessage appearance="warning" title="Simulated sample data notice">
                    <Text>
                      This comment references simulated RemedyTrace sample fixtures, not a real production incident.
                    </Text>
                  </SectionMessage>
                )}
                <SectionMessage appearance="information" title="Exact comment text to post">
                  <Stack space="space.050">
                    {pendingComment.exactCommentText.split('\n').map((line, idx) => (
                      <Text key={`preview-line-${idx}`}>{line}</Text>
                    ))}
                  </Stack>
                </SectionMessage>
                <Text>
                  Posts as your Jira user via Jira REST API v3 only after you click Confirm. Adding a comment does not replace direct assignee notifications.
                </Text>
                {commentModalError && (
                  <SectionMessage
                    appearance={commentModalError.isPermissionDenied ? 'warning' : 'error'}
                    title={
                      commentModalError.isPermissionDenied
                        ? 'Jira comment permission required'
                        : 'Comment request failed'
                    }
                  >
                    <Text>{commentModalError.message}</Text>
                  </SectionMessage>
                )}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button
                appearance="subtle"
                isDisabled={commentSubmitting}
                onClick={handleCloseCommentModal}
              >
                Cancel
              </Button>
              <Button
                appearance="primary"
                isDisabled={
                  commentSubmitting || Boolean(commentedKeys[pendingComment.targetActionIssueKey])
                }
                onClick={() => void handleConfirmPostComment()}
              >
                {commentSubmitting ? 'Posting comment...' : 'Confirm and add comment'}
              </Button>
            </ModalFooter>
          </Modal>
        )}

        {pendingEscalation && (
          <Modal onClose={handleCloseEscalationModal}>
            <ModalHeader>
              <ModalTitle>{`Confirm Jira escalation issue in ${pendingEscalation.projectKey}`}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                <Text>{`Operation: ${pendingEscalation.operationLabel}`}</Text>
                <Text>{`Project: ${pendingEscalation.projectKey} | Issue type: ${pendingEscalation.issueTypeName}`}</Text>
                {pendingEscalation.isSampleDemoIssue && (
                  <SectionMessage appearance="warning" title="Simulated sample data warning">
                    <Text>
                      You are creating a Jira issue derived from RemedyTrace simulated sample data, not a real production incident.
                    </Text>
                  </SectionMessage>
                )}
                <SectionMessage appearance="information" title="Proposed issue summary and description">
                  <Stack space="space.050">
                    <Text>{`Summary: ${pendingEscalation.summary}`}</Text>
                    {pendingEscalation.description.split('\n').map((line, idx) => (
                      <Text key={`esc-desc-${idx}`}>{line}</Text>
                    ))}
                  </Stack>
                </SectionMessage>
                <Stack space="space.050">
                  <Text>{`Intended issue links (${pendingEscalation.linkTypeName ?? 'unavailable on site'}):`}</Text>
                  {pendingEscalation.intendedLinks.map((link) => (
                    <Text key={`esc-link-${link.targetKey}`}>
                      {`- ${link.targetKey} (${link.roleLabel})`}
                    </Text>
                  ))}
                </Stack>
                <Text>
                  Creates this Jira issue as your Jira user only after you click Confirm and create escalation issue.
                </Text>
                {escalationModalError && (
                  <SectionMessage
                    appearance={escalationModalError.isPermissionDenied ? 'warning' : 'error'}
                    title={
                      escalationModalError.isPermissionDenied
                        ? 'Jira permission required'
                        : 'Escalation creation failed'
                    }
                  >
                    <Text>{escalationModalError.message}</Text>
                  </SectionMessage>
                )}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button
                appearance="subtle"
                isDisabled={escalationSubmitting}
                onClick={handleCloseEscalationModal}
              >
                Cancel
              </Button>
              <Button
                appearance="primary"
                isDisabled={escalationSubmitting || Boolean(createdEscalation)}
                onClick={() => void handleConfirmCreateEscalation()}
              >
                {escalationSubmitting
                  ? 'Creating escalation issue...'
                  : 'Confirm and create escalation issue'}
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
};
