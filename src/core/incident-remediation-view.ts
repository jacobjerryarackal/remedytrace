import { buildCorrectiveActionCommentBody } from './escalation-draft';
import { hasSampleDemoSummaryPrefix } from './sample-chronology';
import type { CreateEscalationIssueOutcome } from './escalation-issue';
import type { DiscoveredEscalationIssue } from './escalation-signature';
import type {
  LiveCorrectiveActionView,
  LiveIssueAnalysis,
  LiveMatchedHistoricalIncident,
} from './live-incident-service';
import type { WorkspaceMode } from './workspace-types';

export interface GlobalCommentConfirmationPreview {
  incidentIssueKey: string;
  targetActionIssueKey: string;
  targetActionSummary: string;
  targetActionStatus: string;
  matchedHistoricalKey: string;
  isSampleDemoIssue: boolean;
  commentBody: string;
  operationLabel: string;
}

export interface EscalationEligibilityView {
  existingEscalations: DiscoveredEscalationIssue[];
  unfinishedActionsCount: number;
  hasExistingEscalation: boolean;
  canCreateEscalation: boolean;
  blockedReason: string | null;
}

export function isDemoModeWriteBlocked(
  mode: WorkspaceMode,
  isSyntheticDemo: boolean,
): boolean {
  return mode !== 'live' || isSyntheticDemo;
}

export function buildConnectedContextPath(projectKey?: string | null): string {
  const clean = typeof projectKey === 'string' ? projectKey.trim() : '';
  if (!clean) return '/connected-context';
  return `/connected-context?space=${encodeURIComponent(clean)}`;
}

export function resolveConnectedContextSpaceParam(options: {
  urlSpaceParam?: string | null;
  selectedProjectKey?: string | null;
}): string {
  const fromUrl = typeof options.urlSpaceParam === 'string' ? options.urlSpaceParam.trim() : '';
  if (fromUrl) return fromUrl;
  const fromState =
    typeof options.selectedProjectKey === 'string' ? options.selectedProjectKey.trim() : '';
  return fromState;
}

export function buildGlobalCommentConfirmationPreview(options: {
  analysis: LiveIssueAnalysis;
  match: LiveMatchedHistoricalIncident;
  action: LiveCorrectiveActionView;
  isSyntheticDemo?: boolean;
  nowIso?: string;
}): GlobalCommentConfirmationPreview {
  const isSampleDemoIssue = Boolean(
    options.isSyntheticDemo ||
      options.analysis.assessment.isSampleDemoIssue ||
      options.analysis.assessment.simulatedOccurredAt ||
      hasSampleDemoSummaryPrefix(options.analysis.assessment.summary) ||
      options.match.isSampleDemo ||
      options.match.simulatedOccurredAt ||
      hasSampleDemoSummaryPrefix(options.match.summary) ||
      options.action.isSimulatedChronology ||
      options.action.isDueDateSimulated ||
      hasSampleDemoSummaryPrefix(options.action.summary),
  );
  const commentBody = buildCorrectiveActionCommentBody({
    currentIncidentKey: options.analysis.assessment.issueKey,
    currentIncidentSummary: options.analysis.assessment.summary,
    match: options.match,
    action: options.action,
    isSampleDemo: isSampleDemoIssue,
    nowIso: options.nowIso,
  });

  return {
    incidentIssueKey: options.analysis.assessment.issueKey,
    targetActionIssueKey: options.action.issueKey,
    targetActionSummary: options.action.summary,
    targetActionStatus: options.action.status ?? options.action.classification,
    matchedHistoricalKey: options.match.historicalIssueKey,
    isSampleDemoIssue,
    commentBody,
    operationLabel: 'Add Jira comment to corrective action',
  };
}

export function evaluateGlobalEscalationEligibility(options: {
  mode: WorkspaceMode;
  isSyntheticDemo: boolean;
  analysis: LiveIssueAnalysis;
  sessionCreatedEscalation?: CreateEscalationIssueOutcome | null;
  sessionDiscoveredEscalation?: DiscoveredEscalationIssue | null;
}): EscalationEligibilityView {
  const baseExisting =
    options.analysis.existingEscalations ??
    (options.analysis.existingEscalation ? [options.analysis.existingEscalation] : []);
  const deduped = new Map<string, DiscoveredEscalationIssue>();
  for (const item of baseExisting) {
    deduped.set(item.issueKey.toUpperCase(), item);
  }
  if (options.sessionDiscoveredEscalation) {
    deduped.set(
      options.sessionDiscoveredEscalation.issueKey.toUpperCase(),
      options.sessionDiscoveredEscalation,
    );
  }
  if (options.sessionCreatedEscalation?.issueKey) {
    const k = options.sessionCreatedEscalation.issueKey.toUpperCase();
    if (!deduped.has(k)) {
      const earlierKey = options.analysis.matches[0]?.historicalIssueKey ?? '';
      deduped.set(k, {
        issueKey: options.sessionCreatedEscalation.issueKey,
        issueUrl: options.sessionCreatedEscalation.issueUrl ?? '',
        summary: options.sessionCreatedEscalation.summary,
        status: 'Open',
        issueType: options.sessionCreatedEscalation.issueTypeName,
        projectKey: options.sessionCreatedEscalation.projectKey,
        earlierIncidentKey: earlierKey,
        signature: `[RemedyTrace-Escalation: ${options.analysis.assessment.issueKey} -> ${earlierKey}]`,
        isSampleDemoIssue: options.sessionCreatedEscalation.isSampleDemoIssue,
        discoveryBasis: 'issue-link',
        linkedIncidentKeys: options.sessionCreatedEscalation.linkedKeys,
      });
    }
  }

  const existingEscalations = Array.from(deduped.values());
  const unfinishedActionsCount = options.analysis.matches.reduce(
    (sum, m) => sum + m.correctiveActions.filter((a) => a.isUnfinished).length,
    0,
  );
  const hasExistingEscalation = existingEscalations.length > 0;

  if (isDemoModeWriteBlocked(options.mode, options.isSyntheticDemo)) {
    return {
      existingEscalations,
      unfinishedActionsCount,
      hasExistingEscalation,
      canCreateEscalation: false,
      blockedReason:
        'Demo Mode is strictly read-only. Switch to Live Jira inside Jira to create escalation issues.',
    };
  }

  if (hasExistingEscalation) {
    return {
      existingEscalations,
      unfinishedActionsCount,
      hasExistingEscalation: true,
      canCreateEscalation: false,
      blockedReason: `Existing RemedyTrace escalation ${existingEscalations[0].issueKey} already covers this incident pair.`,
    };
  }

  if (unfinishedActionsCount === 0) {
    return {
      existingEscalations,
      unfinishedActionsCount: 0,
      hasExistingEscalation: false,
      canCreateEscalation: false,
      blockedReason: 'No matched unfinished corrective actions require escalation.',
    };
  }

  return {
    existingEscalations,
    unfinishedActionsCount,
    hasExistingEscalation: false,
    canCreateEscalation: true,
    blockedReason: null,
  };
}
