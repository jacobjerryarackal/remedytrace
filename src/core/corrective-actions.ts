import { isRemedyTraceEscalationIssue } from './escalation-signature';
import { classifyIncidentEligibility, type IncidentEligibilityConfig } from './incident-eligibility';
import { extractAdfPlainText } from './incident-intelligence/jira-adapter';
import { parseSampleChronologyFromDescription } from './sample-chronology';

export type CorrectiveActionStatus =
  | 'Open'
  | 'In progress'
  | 'Completed'
  | 'Blocked'
  | 'Unknown';

export type CorrectiveActionClassificationBasis =
  | 'explicit-issue-type'
  | 'explicit-label'
  | 'explicit-linked-follow-up';

export interface LinkedIssueReference {
  key: string;
  relationshipType: string;
  relationshipDirection: 'inward' | 'outward' | 'subtask' | 'parent';
  summaryHint?: string | null;
  statusHint?: string | null;
  issueTypeHint?: string | null;
}

export interface DiscoveredCorrectiveAction {
  issueKey: string;
  summary: string;
  status: string | null;
  statusCategory: string | null;
  classification: CorrectiveActionStatus;
  classificationBasis: CorrectiveActionClassificationBasis;
  isUnfinished: boolean;
  isOverdue: boolean;
  assignee: string | null;
  dueDate: string | null;
  created: string | null;
  simulatedOpenedAt?: string | null;
  isSimulatedChronology?: boolean;
  isDueDateSimulated?: boolean;
  relationshipType: string;
  linkedHistoricalIncidentKey: string;
}

export const CORRECTIVE_ACTION_ISSUE_TYPES = [
  'corrective action',
  'corrective-action',
  'remediation',
  'post-incident review',
  '[system] post-incident review',
  '[system] problem',
] as const;

export const CORRECTIVE_ACTION_LABELS = [
  'corrective-action',
  'remediation',
  'postmortem-action',
  'follow-up',
] as const;

export const CORRECTIVE_ACTION_FETCH_FIELDS = [
  'summary',
  'description',
  'status',
  'issuetype',
  'labels',
  'assignee',
  'duedate',
  'created',
  'project',
  'issuelinks',
] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Extracts explicit Jira issue links and subtasks from a raw Jira issue payload.
 * Never infers relationships from text similarity.
 */
export function extractExplicitIssueRelationships(rawIssue: unknown): LinkedIssueReference[] {
  const issue = asRecord(rawIssue);
  if (!issue) return [];
  const fields = asRecord(issue.fields) ?? {};

  const refs: LinkedIssueReference[] = [];
  const seen = new Set<string>();

  if (Array.isArray(fields.issuelinks)) {
    for (const rawLink of fields.issuelinks) {
      const link = asRecord(rawLink);
      if (!link) continue;
      const typeRec = asRecord(link.type);
      const typeName = typeRec ? readOptionalString(typeRec.name) : null;

      const addTarget = (
        targetRaw: unknown,
        direction: 'inward' | 'outward',
        relLabel: string | null,
      ) => {
        const target = asRecord(targetRaw);
        const key = target ? readOptionalString(target.key) : null;
        if (!key) return;
        const relationshipType = relLabel ?? typeName ?? 'Related';
        const dedupeKey = `${key}:${direction}:${relationshipType}`;
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);

        const targetFields = target ? asRecord(target.fields) : null;
        const statusRec = targetFields ? asRecord(targetFields.status) : null;
        const typeObj = targetFields ? asRecord(targetFields.issuetype) : null;

        refs.push({
          key,
          relationshipType,
          relationshipDirection: direction,
          summaryHint: targetFields ? readOptionalString(targetFields.summary) : null,
          statusHint: statusRec ? readOptionalString(statusRec.name) : null,
          issueTypeHint: typeObj ? readOptionalString(typeObj.name) : null,
        });
      };

      if (link.inwardIssue) {
        addTarget(
          link.inwardIssue,
          'inward',
          typeRec ? readOptionalString(typeRec.inward) : null,
        );
      }
      if (link.outwardIssue) {
        addTarget(
          link.outwardIssue,
          'outward',
          typeRec ? readOptionalString(typeRec.outward) : null,
        );
      }
    }
  }

  if (Array.isArray(fields.subtasks)) {
    for (const rawSub of fields.subtasks) {
      const sub = asRecord(rawSub);
      const key = sub ? readOptionalString(sub.key) : null;
      if (!key) continue;
      const dedupeKey = `${key}:subtask`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const subFields = asRecord(sub?.fields);
      const statusRec = subFields ? asRecord(subFields.status) : null;
      const typeObj = subFields ? asRecord(subFields.issuetype) : null;

      refs.push({
        key,
        relationshipType: 'Sub-task',
        relationshipDirection: 'subtask',
        summaryHint: subFields ? readOptionalString(subFields.summary) : null,
        statusHint: statusRec ? readOptionalString(statusRec.name) : null,
        issueTypeHint: typeObj ? readOptionalString(typeObj.name) : null,
      });
    }
  }

  return refs;
}

/**
 * Classifies a Jira status + statusCategory strictly without assuming unknown statuses are open.
 */
export function classifyCorrectiveActionStatus(
  statusName: string | null,
  statusCategoryName: string | null,
  statusCategoryKey?: string | null,
): CorrectiveActionStatus {
  const statusNorm = normalize(statusName);
  const catNameNorm = normalize(statusCategoryName);
  const catKeyNorm = normalize(statusCategoryKey);

  if (!statusNorm && !catNameNorm && !catKeyNorm) {
    return 'Unknown';
  }

  if (
    /\b(blocked|impeded|impediment|on hold|paused|stalled|waiting for customer|waiting for support)\b/i.test(
      statusNorm,
    )
  ) {
    return 'Blocked';
  }

  if (
    catKeyNorm === 'done' ||
    catNameNorm === 'done' ||
    /^(done|closed|resolved|completed|verified|fixed|declined|won't fix)$/i.test(statusNorm)
  ) {
    return 'Completed';
  }

  if (
    catKeyNorm === 'indeterminate' ||
    catNameNorm === 'in progress' ||
    /^(in progress|in review|under review|testing|active|reviewing)$/i.test(statusNorm)
  ) {
    return 'In progress';
  }

  if (
    catKeyNorm === 'new' ||
    catNameNorm === 'to do' ||
    /^(open|to do|backlog|new|reopened|selected for development|triage)$/i.test(statusNorm)
  ) {
    return 'Open';
  }

  return 'Unknown';
}

function classifyActionBasis(
  rawIssue: unknown,
  relationshipDirection: LinkedIssueReference['relationshipDirection'],
  eligibilityConfig?: IncidentEligibilityConfig,
): CorrectiveActionClassificationBasis | null {
  if (isRemedyTraceEscalationIssue(rawIssue)) {
    return null;
  }

  const issue = asRecord(rawIssue);
  if (!issue) return null;
  const key = readOptionalString(issue.key) ?? '';
  const fields = asRecord(issue.fields) ?? {};
  const issueType = readOptionalString(asRecord(fields.issuetype)?.name);
  const projectKey = readOptionalString(asRecord(fields.project)?.key);
  const labels = Array.isArray(fields.labels)
    ? fields.labels.map(readOptionalString).filter((l): l is string => l !== null)
    : [];

  const typeNorm = normalize(issueType);
  const explicitTypes = new Set<string>(CORRECTIVE_ACTION_ISSUE_TYPES);
  if (typeNorm && explicitTypes.has(typeNorm)) {
    return 'explicit-issue-type';
  }

  const explicitLabelSet = new Set<string>(CORRECTIVE_ACTION_LABELS);
  if (labels.some((l) => explicitLabelSet.has(normalize(l)))) {
    return 'explicit-label';
  }

  // If the linked item is itself another incident (e.g. "relates to" between two incidents),
  // do NOT treat a peer incident as a corrective action unless it carries a corrective-action label.
  const incidentCheck = classifyIncidentEligibility(
    { key, issueType, labels, projectKey },
    eligibilityConfig,
  );
  if (incidentCheck.eligible) {
    return null;
  }

  // Never classify a top-level Task (or Bug/Story/Change) as a corrective action merely because
  // it is linked to an incident. Only explicit child Jira Sub-tasks qualify without a corrective-action label/type.
  if (
    relationshipDirection === 'subtask' &&
    (typeNorm === 'sub-task' || typeNorm === 'subtask')
  ) {
    return 'explicit-linked-follow-up';
  }

  return null;
}

/**
 * Resolves corrective actions explicitly linked to a matched historical incident.
 * Returns only verified explicit relationships; never fabricates missing actions or overdue states.
 */
export function resolveLinkedCorrectiveActions(options: {
  historicalIncidentKey: string;
  relationships: readonly LinkedIssueReference[];
  issuesByKey: ReadonlyMap<string, unknown>;
  nowIso?: string;
  eligibilityConfig?: IncidentEligibilityConfig;
}): {
  actions: DiscoveredCorrectiveAction[];
  inaccessibleLinkedKeys: string[];
  emptyMessage: string | null;
} {
  const nowMs = options.nowIso ? Date.parse(options.nowIso) : Date.now();
  const actions: DiscoveredCorrectiveAction[] = [];
  const inaccessibleLinkedKeys: string[] = [];
  const seenKeys = new Set<string>();

  for (const rel of options.relationships) {
    if (rel.key.toUpperCase() === options.historicalIncidentKey.toUpperCase()) {
      continue;
    }
    if (seenKeys.has(rel.key)) {
      continue;
    }

    const rawLinked = options.issuesByKey.get(rel.key);
    if (!rawLinked) {
      inaccessibleLinkedKeys.push(rel.key);
      continue;
    }

    const basis = classifyActionBasis(
      rawLinked,
      rel.relationshipDirection,
      options.eligibilityConfig,
    );
    if (!basis) {
      continue;
    }
    seenKeys.add(rel.key);

    const linkedObj = asRecord(rawLinked)!;
    const fields = asRecord(linkedObj.fields) ?? {};
    const statusObj = asRecord(fields.status);
    const statusName = statusObj ? readOptionalString(statusObj.name) : null;
    const catObj = statusObj ? asRecord(statusObj.statusCategory) : null;
    const statusCategoryName = catObj ? readOptionalString(catObj.name) : null;
    const statusCategoryKey = catObj ? readOptionalString(catObj.key) : null;

    const classification = classifyCorrectiveActionStatus(
      statusName,
      statusCategoryName,
      statusCategoryKey,
    );
    const isUnfinished =
      classification === 'Open' ||
      classification === 'In progress' ||
      classification === 'Blocked';

    const actionLabels = Array.isArray(fields.labels)
      ? fields.labels.map(readOptionalString).filter((l): l is string => l !== null)
      : [];
    const actionDescription = extractAdfPlainText(fields.description);
    const chronology = parseSampleChronologyFromDescription(actionDescription, actionLabels);

    const jiraDueDate = readOptionalString(fields.duedate);
    const dueDate = jiraDueDate ?? chronology.dueAtDate;
    const dueMs = dueDate ? Date.parse(dueDate) : Number.NaN;
    // Never assume an unfinished task without an explicit due date is overdue.
    const isOverdue = Boolean(
      isUnfinished && dueDate && !Number.isNaN(dueMs) && dueMs < nowMs,
    );

    const assigneeObj = asRecord(fields.assignee);
    const assignee = assigneeObj
      ? readOptionalString(assigneeObj.displayName) ?? readOptionalString(assigneeObj.accountId)
      : null;

    actions.push({
      issueKey: rel.key,
      summary: readOptionalString(fields.summary) ?? '(No summary)',
      status: statusName,
      statusCategory: statusCategoryName,
      classification,
      classificationBasis: basis,
      isUnfinished,
      isOverdue,
      assignee,
      dueDate,
      created: readOptionalString(fields.created),
      ...(chronology.openedAtIso
        ? {
            simulatedOpenedAt: chronology.openedAtIso,
            isSimulatedChronology: true,
          }
        : {}),
      ...(!jiraDueDate && chronology.dueAtDate ? { isDueDateSimulated: true } : {}),
      relationshipType: rel.relationshipType,
      linkedHistoricalIncidentKey: options.historicalIncidentKey,
    });
  }

  return {
    actions,
    inaccessibleLinkedKeys,
    emptyMessage: actions.length === 0 ? 'No linked corrective action found.' : null,
  };
}
