import {
  analyzeLiveJiraIssue,
  type JiraReadDataSource,
  type LiveCorrectiveActionView,
  type LiveMatchedHistoricalIncident,
} from './live-incident-service';
import { isValidJiraIssueKey } from './rovo-actions-core';
import {
  buildCorrectiveActionCommentBody,
  hasMatchingEscalationCommentSignature,
  normalizeCommentTextForComparison,
} from './escalation-draft';

export interface JiraExistingComment {
  id: string;
  bodyText: string;
}

export interface JiraCommentGateway {
  listComments(issueKey: string): Promise<readonly JiraExistingComment[]>;
  addComment(issueKey: string, commentText: string): Promise<{ id: string }>;
}

export type CommentActionErrorType =
  | 'INVALID_ISSUE_KEY'
  | 'GUARD_REJECTED'
  | 'PERMISSION_DENIED'
  | 'ISSUE_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'API_ERROR';

export interface AddCorrectiveActionCommentOutcome {
  ok: true;
  posted: boolean;
  duplicatePrevented: boolean;
  commentId: string | null;
  incidentIssueKey: string;
  targetActionIssueKey: string;
  matchedHistoricalIncidentKey: string;
  commentText: string;
  message: string;
}

export interface AddCorrectiveActionCommentFailure {
  ok: false;
  errorType: CommentActionErrorType;
  error: string;
}

export type AddCorrectiveActionCommentExecutionResult =
  | AddCorrectiveActionCommentOutcome
  | AddCorrectiveActionCommentFailure;

function classifyCommentFailure(error: unknown, fallbackMessage?: string): AddCorrectiveActionCommentFailure {
  const msg = error instanceof Error ? error.message : fallbackMessage ?? 'Unexpected Jira error.';
  const lower = msg.toLowerCase();
  if (lower.includes('401') || lower.includes('403') || lower.includes('permission') || lower.includes('unauthorized')) {
    return { ok: false, errorType: 'PERMISSION_DENIED', error: msg };
  }
  if (lower.includes('404') || lower.includes('downstream_not_found') || lower.includes('not found')) {
    return { ok: false, errorType: 'ISSUE_NOT_FOUND', error: msg };
  }
  if (lower.includes('429') || lower.includes('rate limit')) {
    return { ok: false, errorType: 'RATE_LIMITED', error: msg };
  }
  return { ok: false, errorType: 'API_ERROR', error: msg };
}

function findVerifiedLinkedUnfinishedAction(
  matches: readonly LiveMatchedHistoricalIncident[],
  targetActionIssueKey: string,
): { match: LiveMatchedHistoricalIncident; action: LiveCorrectiveActionView } | null {
  const normalizedTarget = targetActionIssueKey.trim().toUpperCase();
  for (const match of matches) {
    const found = match.correctiveActions.find(
      (act) => act.issueKey.trim().toUpperCase() === normalizedTarget,
    );
    if (found) {
      return { match, action: found };
    }
  }
  return null;
}

/**
 * Server-side guard + duplicate-safe Jira comment workflow.
 * Verifies against live Jira that `targetActionIssueKey` is an unfinished corrective action
 * explicitly linked to a matched historical incident of `incidentIssueKey` BEFORE inspecting or
 * posting comments.
 */
export async function executeAddCorrectiveActionComment(options: {
  incidentIssueKey: string;
  targetActionIssueKey: string;
  dataSource: JiraReadDataSource;
  commentGateway: JiraCommentGateway;
  nowIso?: string;
}): Promise<AddCorrectiveActionCommentExecutionResult> {
  const incidentKey = options.incidentIssueKey?.trim().toUpperCase() || null;
  const targetKey = options.targetActionIssueKey?.trim().toUpperCase() || null;

  if (!isValidJiraIssueKey(incidentKey)) {
    return {
      ok: false,
      errorType: 'INVALID_ISSUE_KEY',
      error: 'Valid current incident Jira issue key is required before posting a comment.',
    };
  }
  if (!isValidJiraIssueKey(targetKey)) {
    return {
      ok: false,
      errorType: 'INVALID_ISSUE_KEY',
      error: 'Valid target corrective-action Jira issue key is required.',
    };
  }
  if (incidentKey === targetKey) {
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: `Rejected: ${targetKey} is the current incident, not a linked historical corrective action.`,
    };
  }

  let analysis;
  try {
    analysis = await analyzeLiveJiraIssue({
      issueKey: incidentKey!,
      dataSource: options.dataSource,
      nowIso: options.nowIso,
    });
  } catch (error) {
    return classifyCommentFailure(error);
  }

  const verified = findVerifiedLinkedUnfinishedAction(analysis.matches, targetKey!);
  if (!verified) {
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: `Rejected: ${targetKey} is not linked to any matched historical incident of ${incidentKey}.`,
    };
  }
  if (!verified.action.isUnfinished) {
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: `Rejected: corrective action ${targetKey} is already completed (${verified.action.status ?? verified.action.classification}).`,
    };
  }

  const commentText = buildCorrectiveActionCommentBody({
    currentIncidentKey: analysis.assessment.issueKey,
    currentIncidentSummary: analysis.assessment.summary,
    match: verified.match,
    action: verified.action,
    isSampleDemo: Boolean(analysis.assessment.isSampleDemoIssue || verified.match.isSampleDemo),
    nowIso: options.nowIso,
  });

  try {
    const existingComments = await options.commentGateway.listComments(targetKey!);
    const normalizedTargetBody = normalizeCommentTextForComparison(commentText);
    const matchingExisting = existingComments.find(
      (c) =>
        normalizeCommentTextForComparison(c.bodyText) === normalizedTargetBody ||
        hasMatchingEscalationCommentSignature(
          c.bodyText,
          analysis.assessment.issueKey,
          verified.match.historicalIssueKey,
        ),
    );

    if (matchingExisting) {
      return {
        ok: true,
        posted: false,
        duplicatePrevented: true,
        commentId: matchingExisting.id,
        incidentIssueKey: analysis.assessment.issueKey,
        targetActionIssueKey: targetKey!,
        matchedHistoricalIncidentKey: verified.match.historicalIssueKey,
        commentText,
        message: `An identical RemedyTrace comment already exists on ${targetKey}; duplicate skipped.`,
      };
    }

    const created = await options.commentGateway.addComment(targetKey!, commentText);
    return {
      ok: true,
      posted: true,
      duplicatePrevented: false,
      commentId: created.id,
      incidentIssueKey: analysis.assessment.issueKey,
      targetActionIssueKey: targetKey!,
      matchedHistoricalIncidentKey: verified.match.historicalIssueKey,
      commentText,
      message: `Comment added to ${targetKey} (${created.id ? `comment #${created.id}` : 'posted'}).`,
    };
  } catch (error) {
    return classifyCommentFailure(error);
  }
}
