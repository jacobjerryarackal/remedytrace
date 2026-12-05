import type { DiscoveredCorrectiveAction } from './corrective-actions';
import type { IncidentEvidenceSignal } from './incident-intelligence';
import type {
  WorkspaceIncidentRecord,
  WorkspaceRemediationRecord,
} from './workspace-types';

export type RemediationStatusFilter =
  | 'all'
  | 'unfinished'
  | 'overdue'
  | 'Open'
  | 'In progress'
  | 'Blocked'
  | 'Completed';

export type RemediationSortKey = 'recurrence' | 'age' | 'status';

export interface ShowcaseMatchAction {
  issueKey: string;
  issueUrl: string | null;
  summary: string;
  classification: DiscoveredCorrectiveAction['classification'];
  isUnfinished: boolean;
  isOverdue: boolean;
  assignee: string | null;
  dueDate: string | null;
  created: string | null;
  simulatedOpenedAt?: string | null;
  isSimulatedChronology?: boolean;
  isDueDateSimulated?: boolean;
  ageDays: number | null;
  relationshipType: string;
  linkedHistoricalIncidentKey: string;
}

export interface RecurringMatchShowcase {
  incident: WorkspaceIncidentRecord;
  topMatch: WorkspaceIncidentRecord['analysis']['matches'][number];
  primaryAction: ShowcaseMatchAction | null;
  remainingMatches: WorkspaceIncidentRecord[];
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Strips synthetic `[FIXTURE]` / `[DEMO]` display prefixes from UI titles only,
 * preserving underlying Jira summaries and matcher inputs unchanged.
 */
export function cleanDisplayTitle(summary: string): string {
  const cleaned = summary.replace(/^\s*(?:\[(?:FIXTURE|DEMO)\]\s*)+/i, '').trim();
  return cleaned.length > 0 ? cleaned : summary.trim();
}

/**
 * Computes whole-day age between an ISO created timestamp and reference ISO date.
 */
export function computeAgeDays(createdIso: string | null, referenceIso: string): number | null {
  if (!createdIso) return null;
  const createdMs = Date.parse(createdIso);
  const refMs = Date.parse(referenceIso);
  if (Number.isNaN(createdMs) || Number.isNaN(refMs)) return null;
  return Math.max(0, Math.floor((refMs - createdMs) / (1000 * 60 * 60 * 24)));
}

/**
 * Selects the single highest-signal recurring match for the Overview focal panel.
 * Prefers Strong matches backed by at least one unfinished corrective action.
 */
export function selectTopRecurringShowcase(
  incidents: WorkspaceIncidentRecord[],
  remediationActions: WorkspaceRemediationRecord[],
  generatedAtIso: string,
): RecurringMatchShowcase | null {
  const matched = incidents.filter((item) => item.analysis.matches.length > 0);
  if (matched.length === 0) return null;

  const actionIndex = new Map<string, WorkspaceRemediationRecord>();
  for (const act of remediationActions) {
    actionIndex.set(`${act.linkedHistoricalIncidentKey}::${act.issueKey}`, act);
  }

  const ranked = [...matched].sort((a, b) => {
    const matchA = a.analysis.matches[0];
    const matchB = b.analysis.matches[0];
    const unfinishedA = matchA.correctiveActions.some((c) => c.isUnfinished) ? 1 : 0;
    const unfinishedB = matchB.correctiveActions.some((c) => c.isUnfinished) ? 1 : 0;
    if (unfinishedA !== unfinishedB) return unfinishedB - unfinishedA;

    const strongA = matchA.tier === 'Strong' ? 1 : 0;
    const strongB = matchB.tier === 'Strong' ? 1 : 0;
    if (strongA !== strongB) return strongB - strongA;

    if (matchA.score !== matchB.score) return matchB.score - matchA.score;
    return a.key.localeCompare(b.key);
  });

  const incident = ranked[0];
  const topMatch = incident.analysis.matches[0];

  const sortedActions = [...topMatch.correctiveActions].sort((a, b) => {
    if (a.isUnfinished !== b.isUnfinished) return a.isUnfinished ? -1 : 1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return a.issueKey.localeCompare(b.issueKey);
  });

  const rawPrimary = sortedActions[0] ?? null;
  let primaryAction: ShowcaseMatchAction | null = null;
  if (rawPrimary) {
    const enriched = actionIndex.get(
      `${rawPrimary.linkedHistoricalIncidentKey}::${rawPrimary.issueKey}`,
    );
    primaryAction = {
      issueKey: rawPrimary.issueKey,
      issueUrl: rawPrimary.issueUrl,
      summary: rawPrimary.summary,
      classification: rawPrimary.classification,
      isUnfinished: rawPrimary.isUnfinished,
      isOverdue: rawPrimary.isOverdue,
      assignee: rawPrimary.assignee,
      dueDate: rawPrimary.dueDate,
      created: rawPrimary.created,
      simulatedOpenedAt: rawPrimary.simulatedOpenedAt ?? enriched?.simulatedOpenedAt ?? null,
      isSimulatedChronology: rawPrimary.isSimulatedChronology ?? enriched?.isSimulatedChronology ?? false,
      isDueDateSimulated: rawPrimary.isDueDateSimulated ?? enriched?.isDueDateSimulated ?? false,
      ageDays:
        enriched?.ageDays ??
        computeAgeDays(rawPrimary.simulatedOpenedAt ?? rawPrimary.created, generatedAtIso),
      relationshipType: rawPrimary.relationshipType,
      linkedHistoricalIncidentKey: rawPrimary.linkedHistoricalIncidentKey,
    };
  }

  return {
    incident,
    topMatch,
    primaryAction,
    remainingMatches: ranked.slice(1),
  };
}

/**
 * Extracts normalized unique matched terms from similarity evidence signals,
 * ordered longest-first to avoid partial highlights shadowing longer tokens.
 */
export function extractSharedEvidenceTerms(signals: IncidentEvidenceSignal[]): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const sig of signals) {
    if (sig.kind === 'issue-type-compatibility' || sig.kind === 'issue-link') continue;
    for (const raw of sig.matchedItems) {
      const cleaned = raw.trim();
      if (cleaned.length < 2) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      terms.push(cleaned);
    }
  }

  return terms.sort((a, b) => b.length - a.length || a.localeCompare(b));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits display text into highlighted/plain segments using matched evidence terms.
 * Safe for plain React text rendering (never outputs raw HTML).
 */
export function splitTextByHighlightTerms(text: string, terms: string[]): HighlightSegment[] {
  if (!text) return [];
  const validTerms = terms.map((t) => t.trim()).filter((t) => t.length >= 2);
  if (validTerms.length === 0) {
    return [{ text, highlighted: false }];
  }

  const ordered = [...validTerms].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(?<![A-Za-z0-9])(${ordered.map(escapeRegExp).join('|')})(?![A-Za-z0-9])`,
    'gi',
  );

  const segments: HighlightSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ text: text.slice(lastIndex, idx), highlighted: false });
    }
    const matchedText = match[0];
    if (matchedText) {
      segments.push({ text: matchedText, highlighted: true });
      lastIndex = idx + matchedText.length;
    }
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), highlighted: false });
  }

  return segments.length > 0 ? segments : [{ text, highlighted: false }];
}

/**
 * Filters and deterministically sorts corrective actions for the unified Remediation view.
 */
export function filterAndSortRemediation(
  actions: WorkspaceRemediationRecord[],
  options: {
    query: string;
    statusFilter: RemediationStatusFilter;
    serviceFilter: string;
    sortBy: RemediationSortKey;
  },
): WorkspaceRemediationRecord[] {
  const q = options.query.trim().toLowerCase();

  const filtered = actions.filter((act) => {
    if (options.serviceFilter !== 'all' && act.service !== options.serviceFilter) {
      return false;
    }
    if (options.statusFilter === 'unfinished' && !act.isUnfinished) return false;
    if (options.statusFilter === 'overdue' && !act.isOverdue) return false;
    if (
      (options.statusFilter === 'Open' ||
        options.statusFilter === 'In progress' ||
        options.statusFilter === 'Blocked' ||
        options.statusFilter === 'Completed') &&
      act.classification !== options.statusFilter
    ) {
      return false;
    }

    if (!q) return true;
    return (
      act.issueKey.toLowerCase().includes(q) ||
      act.summary.toLowerCase().includes(q) ||
      act.service.toLowerCase().includes(q) ||
      (act.assignee ?? 'unassigned').toLowerCase().includes(q) ||
      act.linkedHistoricalIncidentKey.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'recurrence') {
      return (
        b.laterRecurrenceCount - a.laterRecurrenceCount ||
        (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
        a.issueKey.localeCompare(b.issueKey)
      );
    }
    if (options.sortBy === 'age') {
      return (
        (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
        b.laterRecurrenceCount - a.laterRecurrenceCount ||
        a.issueKey.localeCompare(b.issueKey)
      );
    }
    return (
      a.classification.localeCompare(b.classification) ||
      b.laterRecurrenceCount - a.laterRecurrenceCount ||
      a.issueKey.localeCompare(b.issueKey)
    );
  });
}
