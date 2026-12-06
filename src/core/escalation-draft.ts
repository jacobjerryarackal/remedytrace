import type {
  LiveCorrectiveActionView,
  LiveIssueAnalysis,
  LiveMatchedHistoricalIncident,
} from './live-incident-service';
import { hasSampleDemoSummaryPrefix } from './sample-chronology';
import { cleanDisplayTitle, computeAgeDays } from './workspace-view-helpers';

export interface EscalationDraftUnfinishedAction {
  actionKey: string;
  summary: string;
  status: string;
  classification: string;
  assignee: string;
  ageDays: number | null;
  ageLabel: string;
  isSimulatedAge: boolean;
  dueDate: string | null;
  isDueDateSimulated: boolean;
  isOverdue: boolean;
  relationshipType: string;
}

export interface EscalationDraftResult {
  title: string;
  body: string;
  currentIncidentKey: string;
  earlierIncidentKey: string;
  similarityTier: 'Strong' | 'Possible';
  similarityScore: number;
  isSimulatedSampleData: boolean;
  evidenceSummary: string;
  unfinishedActions: EscalationDraftUnfinishedAction[];
  nothingWrittenStatement: string;
}

export const NOTHING_WRITTEN_STATEMENT =
  'Nothing was written or posted to Jira. This is a read-only escalation draft generated for your review.';

function formatShortIsoDate(iso: string | null | undefined): string {
  if (!iso) return 'Unknown date';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toISOString().slice(0, 10);
}

export function formatActionAgeLabel(
  action: LiveCorrectiveActionView,
  nowIso?: string,
): { ageDays: number | null; ageLabel: string; isSimulatedAge: boolean } {
  const effectiveAge =
    action.ageDays !== null && action.ageDays !== undefined
      ? action.ageDays
      : nowIso
        ? computeAgeDays(action.simulatedOpenedAt ?? action.created, nowIso)
        : null;
  const isSimulated = Boolean(action.isSimulatedChronology);
  if (effectiveAge === null) {
    return {
      ageDays: null,
      ageLabel: 'Age unknown',
      isSimulatedAge: isSimulated,
    };
  }
  return {
    ageDays: effectiveAge,
    ageLabel: `${effectiveAge}d open${isSimulated ? ' (simulated)' : ''}`,
    isSimulatedAge: isSimulated,
  };
}

/**
 * Builds a deterministic, read-only escalation draft from verified matcher and
 * corrective-action outputs. Returns null when no matched historical incident has
 * an unfinished corrective action.
 */
export function buildEscalationDraft(
  analysis: LiveIssueAnalysis,
  nowIso?: string,
): EscalationDraftResult | null {
  const matchWithUnfinished = analysis.matches.find((m) =>
    m.correctiveActions.some((a) => a.isUnfinished),
  );
  if (!matchWithUnfinished) {
    return null;
  }

  const unfinishedViews = matchWithUnfinished.correctiveActions.filter((a) => a.isUnfinished);
  const unfinishedActions: EscalationDraftUnfinishedAction[] = unfinishedViews.map((a) => {
    const { ageDays, ageLabel, isSimulatedAge } = formatActionAgeLabel(a, nowIso);
    return {
      actionKey: a.issueKey,
      summary: cleanDisplayTitle(a.summary),
      status: a.status ?? a.classification,
      classification: a.classification,
      assignee: a.assignee ?? 'Unassigned',
      ageDays,
      ageLabel,
      isSimulatedAge,
      dueDate: a.dueDate,
      isDueDateSimulated: Boolean(a.isDueDateSimulated),
      isOverdue: a.isOverdue,
      relationshipType: a.relationshipType,
    };
  });

  const isSimulatedSampleData = Boolean(
    analysis.assessment.isSampleDemoIssue ||
      analysis.assessment.simulatedOccurredAt ||
      hasSampleDemoSummaryPrefix(analysis.assessment.summary) ||
      matchWithUnfinished.isSampleDemo ||
      matchWithUnfinished.simulatedOccurredAt ||
      hasSampleDemoSummaryPrefix(matchWithUnfinished.summary) ||
      unfinishedActions.some(
        (a) => a.isSimulatedAge || a.isDueDateSimulated,
      ) ||
      unfinishedViews.some((a) => hasSampleDemoSummaryPrefix(a.summary)),
  );

  const earlierDateText = matchWithUnfinished.simulatedOccurredAt
    ? `${formatShortIsoDate(matchWithUnfinished.simulatedOccurredAt)} (simulated)`
    : formatShortIsoDate(matchWithUnfinished.created);

  const evidenceSummary =
    matchWithUnfinished.explanation.reasons.length > 0
      ? matchWithUnfinished.explanation.reasons.join('; ')
      : `Deterministic ${matchWithUnfinished.tier} similarity score ${matchWithUnfinished.score.toFixed(4)}.`;

  const actionKeysLabel = unfinishedActions.map((a) => a.actionKey).join(', ');
  const sampleTitlePrefix = isSimulatedSampleData ? '[SIMULATED SAMPLE] ' : '';
  const title = `${sampleTitlePrefix}Escalation Draft: ${analysis.assessment.issueKey} resembles ${matchWithUnfinished.historicalIssueKey} — Unfinished action ${actionKeysLabel}`;

  const actionLines = unfinishedActions.map((a) => {
    const duePart = a.dueDate
      ? ` | Due: ${a.dueDate}${a.isDueDateSimulated ? ' (simulated)' : ''}${a.isOverdue ? ' [Overdue]' : ''}`
      : '';
    return `- ${a.actionKey}: ${a.summary} | Status: ${a.status} | Owner: ${a.assignee} | Age: ${a.ageLabel}${duePart}`;
  });

  const bodyLines = [
    ...(isSimulatedSampleData
      ? ['[SIMULATED SAMPLE DATA — GENERATED FROM DEMO FIXTURES, NOT A REAL PRODUCTION INCIDENT]']
      : []),
    `Current Incident: ${analysis.assessment.issueKey} — ${cleanDisplayTitle(analysis.assessment.summary)}${
      isSimulatedSampleData ? ' (simulated sample fixture)' : ''
    }`,
    `Earlier Incident: ${matchWithUnfinished.historicalIssueKey} (${matchWithUnfinished.tier} match, score ${matchWithUnfinished.score.toFixed(4)}, occurred ${earlierDateText})`,
    `Evidence Summary: ${evidenceSummary} (Note: similarity reflects shared metadata/symptoms, not causation.)`,
    `Unfinished Corrective Action${unfinishedActions.length > 1 ? 's' : ''}:`,
    ...actionLines,
    '',
    NOTHING_WRITTEN_STATEMENT,
  ];

  return {
    title,
    body: bodyLines.join('\n'),
    currentIncidentKey: analysis.assessment.issueKey,
    earlierIncidentKey: matchWithUnfinished.historicalIssueKey,
    similarityTier: matchWithUnfinished.tier,
    similarityScore: matchWithUnfinished.score,
    isSimulatedSampleData,
    evidenceSummary,
    unfinishedActions,
    nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
  };
}

/**
 * Builds the canonical plain-text escalation comment displayed in the Issue Panel
 * confirmation modal and posted identically (as ADF paragraphs) after user confirmation.
 */
export function buildCorrectiveActionCommentBody(options: {
  currentIncidentKey: string;
  currentIncidentSummary: string;
  match: LiveMatchedHistoricalIncident;
  action: LiveCorrectiveActionView;
  isSampleDemo?: boolean;
  nowIso?: string;
}): string {
  const { ageLabel } = formatActionAgeLabel(options.action, options.nowIso);
  const isSample = Boolean(
    options.isSampleDemo ||
      hasSampleDemoSummaryPrefix(options.currentIncidentSummary) ||
      options.match.isSampleDemo ||
      options.match.simulatedOccurredAt ||
      hasSampleDemoSummaryPrefix(options.match.summary) ||
      options.action.isSimulatedChronology ||
      options.action.isDueDateSimulated ||
      hasSampleDemoSummaryPrefix(options.action.summary),
  );
  const evidence =
    options.match.explanation.reasons.length > 0
      ? options.match.explanation.reasons.join('; ')
      : `${options.match.tier} similarity (${options.match.score.toFixed(4)})`;
  const ownerText = options.action.assignee ?? 'Unassigned';
  const dueText = options.action.dueDate
    ? ` | Due: ${options.action.dueDate}${options.action.isDueDateSimulated ? ' (simulated)' : ''}${
        options.action.isOverdue ? ' [Overdue]' : ''
      }`
    : '';

  return [
    ...(isSample
      ? ['[SIMULATED SAMPLE DATA — NOT A REAL PRODUCTION OUTAGE]']
      : []),
    `[RemedyTrace] Possible recurring incident detected: ${options.currentIncidentKey} (${cleanDisplayTitle(options.currentIncidentSummary)})`,
    `Matched earlier incident: ${options.match.historicalIssueKey} (${options.match.tier} match, score ${options.match.score.toFixed(4)})`,
    `Evidence: ${evidence}`,
    `Unfinished action status: ${options.action.status ?? options.action.classification} | Owner: ${ownerText} | Age: ${ageLabel}${dueText}`,
  ].join('\n');
}

export function buildEscalationIssueSignature(
  currentIncidentKey: string,
  earlierIncidentKey: string,
): string {
  return `[RemedyTrace-Escalation: ${currentIncidentKey.trim().toUpperCase()} -> ${earlierIncidentKey.trim().toUpperCase()}]`;
}

export function hasMatchingEscalationCommentSignature(
  existingPlainText: string,
  currentIncidentKey: string,
  earlierIncidentKey: string,
): boolean {
  const normalized = normalizeCommentTextForComparison(existingPlainText).toUpperCase();
  const curMarker = `[REMEDYTRACE] POSSIBLE RECURRING INCIDENT DETECTED: ${currentIncidentKey.trim().toUpperCase()}`;
  const histMarker = `MATCHED EARLIER INCIDENT: ${earlierIncidentKey.trim().toUpperCase()}`;
  return normalized.includes(curMarker) && normalized.includes(histMarker);
}

export function normalizeCommentTextForComparison(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function buildCommentAdfDocument(plainText: string): {
  type: 'doc';
  version: 1;
  content: Array<{
    type: 'paragraph';
    content: Array<{ type: 'text'; text: string }>;
  }>;
} {
  const lines = plainText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const safeLines = lines.length > 0 ? lines : [plainText.trim() || '[RemedyTrace] Comment'];
  return {
    type: 'doc',
    version: 1,
    content: safeLines.map((line) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: line }],
    })),
  };
}
