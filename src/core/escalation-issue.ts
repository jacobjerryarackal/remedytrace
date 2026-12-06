import {
  type DiscoveredEscalationIssue,
  type PersistedEscalationPropertyValue,
} from './escalation-signature';
import {
  DEFAULT_ELIGIBILITY_CONFIG,
  type IncidentEligibilityConfig,
} from './incident-eligibility';
import {
  buildEscalationIssueSignature,
  formatActionAgeLabel,
} from './escalation-draft';
import {
  analyzeLiveJiraIssue,
  type JiraReadDataSource,
  type LiveIssueAnalysis,
  type LiveMatchedHistoricalIncident,
} from './live-incident-service';
import { isValidJiraIssueKey } from './rovo-actions-core';
import type { JiraIssueLinkTypeOption, ProjectIssueTypeOption } from './sample-data-loader';
import { hasSampleDemoSummaryPrefix } from './sample-chronology';
import { cleanDisplayTitle } from './workspace-view-helpers';

export interface ExistingEscalationIssueMatch {
  key: string;
  summary: string;
}

export interface EscalationCreateIssueInput {
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description: string;
  labels: string[];
}

export interface JiraEscalationGateway {
  getProjectIssueTypes(projectKey: string): Promise<readonly ProjectIssueTypeOption[]>;
  getIssueLinkTypes(): Promise<readonly JiraIssueLinkTypeOption[]>;
  findExistingEscalation(options: {
    projectKey: string;
    signature: string;
    summary: string;
  }): Promise<ExistingEscalationIssueMatch | null>;
  createIssue(input: EscalationCreateIssueInput): Promise<{ key: string }>;
  createIssueLink(options: {
    linkTypeName: string;
    inwardIssueKey: string;
    outwardIssueKey: string;
  }): Promise<void>;
  recordEscalationProperty?(options: {
    incidentIssueKey: string;
    propertyValue: PersistedEscalationPropertyValue;
  }): Promise<void>;
}

export interface EscalationIntendedLink {
  targetKey: string;
  roleLabel: string;
}

export interface EscalationIssueDraftPreview {
  operationLabel: string;
  incidentIssueKey: string;
  earlierIncidentKey: string;
  unfinishedActionKeys: string[];
  projectKey: string;
  issueTypeId: string;
  issueTypeName: string;
  summary: string;
  description: string;
  labels: string[];
  signature: string;
  linkTypeName: string | null;
  intendedLinks: EscalationIntendedLink[];
  isSampleDemoIssue: boolean;
}

export type EscalationErrorType =
  | 'INVALID_ISSUE_KEY'
  | 'GUARD_REJECTED'
  | 'NO_SAFE_ISSUE_TYPE'
  | 'PERMISSION_DENIED'
  | 'ISSUE_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'API_ERROR';

export interface EscalationLinkFailure {
  targetKey: string;
  error: string;
}

export interface CreateEscalationIssueOutcome {
  ok: true;
  created: boolean;
  duplicatePrevented: boolean;
  issueKey: string;
  issueUrl: string;
  projectKey: string;
  issueTypeName: string;
  summary: string;
  linkedKeys: string[];
  linkFailures: EscalationLinkFailure[];
  isSampleDemoIssue: boolean;
  message: string;
}

export interface PrepareEscalationIssueFailure {
  ok: false;
  errorType: EscalationErrorType;
  error: string;
}

export type PrepareEscalationIssueResult =
  | {
      ok: true;
      draft: EscalationIssueDraftPreview;
      existingEscalation?: DiscoveredEscalationIssue | null;
    }
  | PrepareEscalationIssueFailure;

export type CreateEscalationIssueResult =
  | CreateEscalationIssueOutcome
  | PrepareEscalationIssueFailure;

const PREFERRED_ESCALATION_TYPES = [
  'task',
  'improvement',
  'story',
  'bug',
  'change',
  '[system] change',
  'sub-task',
] as const;

function classifyEscalationFailure(
  error: unknown,
  fallbackType: EscalationErrorType = 'API_ERROR',
): PrepareEscalationIssueFailure {
  const msg = error instanceof Error ? error.message : 'Unexpected Jira API error.';
  const lower = msg.toLowerCase();
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission') ||
    lower.includes('unauthorized') ||
    lower.includes('needs_authentication_err')
  ) {
    return { ok: false, errorType: 'PERMISSION_DENIED', error: msg };
  }
  if (
    lower.includes('404') ||
    lower.includes('downstream_not_found') ||
    lower.includes('not found')
  ) {
    return { ok: false, errorType: 'ISSUE_NOT_FOUND', error: msg };
  }
  if (lower.includes('429') || lower.includes('rate limit')) {
    return { ok: false, errorType: 'RATE_LIMITED', error: msg };
  }
  return { ok: false, errorType: fallbackType, error: msg };
}

/**
 * Resolves a safe non-Incident, non-subtask follow-up issue type configured in the
 * target Jira project. Never selects any Incident issue type or invents issue types.
 */
export function selectSafeEscalationIssueType(
  projectIssueTypes: readonly ProjectIssueTypeOption[],
  eligibilityConfig: IncidentEligibilityConfig = DEFAULT_ELIGIBILITY_CONFIG,
): ProjectIssueTypeOption | null {
  const excludedIncidentNames = new Set(
    eligibilityConfig.incidentIssueTypes.map((t) => t.trim().toLowerCase()),
  );

  const safeCandidates = projectIssueTypes.filter((t) => {
    if (t.subtask) return false;
    const norm = t.name.trim().toLowerCase();
    if (!norm) return false;
    if (excludedIncidentNames.has(norm) || norm.includes('incident')) {
      return false;
    }
    return true;
  });

  if (safeCandidates.length === 0) {
    return null;
  }

  for (const preferred of PREFERRED_ESCALATION_TYPES) {
    if (preferred === 'sub-task') continue;
    const found = safeCandidates.find((c) => c.name.trim().toLowerCase() === preferred);
    if (found) return found;
  }

  return safeCandidates[0];
}

export function selectSafeEscalationLinkType(
  linkTypes: readonly JiraIssueLinkTypeOption[],
): string | null {
  if (linkTypes.length === 0) return null;
  const relates = linkTypes.find((lt) => lt.name.trim().toLowerCase() === 'relates');
  if (relates) return relates.name;
  const blocks = linkTypes.find((lt) => lt.name.trim().toLowerCase() === 'blocks');
  if (blocks) return blocks.name;
  return linkTypes[0].name;
}

function truncateSummary(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 255) return clean;
  return `${clean.slice(0, 252)}...`;
}

function findPrimaryMatchWithUnfinishedActions(
  analysis: LiveIssueAnalysis,
): LiveMatchedHistoricalIncident | null {
  return (
    analysis.matches.find((m) => m.correctiveActions.some((a) => a.isUnfinished)) ?? null
  );
}

function detectSampleFlag(
  analysis: LiveIssueAnalysis,
  match: LiveMatchedHistoricalIncident,
): boolean {
  if (
    analysis.assessment.isSampleDemoIssue ||
    analysis.assessment.simulatedOccurredAt ||
    hasSampleDemoSummaryPrefix(analysis.assessment.summary)
  ) {
    return true;
  }
  if (
    match.isSampleDemo ||
    match.simulatedOccurredAt ||
    hasSampleDemoSummaryPrefix(match.summary)
  ) {
    return true;
  }
  return match.correctiveActions.some(
    (a) =>
      Boolean(a.isSimulatedChronology || a.isDueDateSimulated) ||
      hasSampleDemoSummaryPrefix(a.summary),
  );
}

/**
 * Constructs a deterministic escalation issue draft preview from verified analysis data
 * and an actually resolved safe Jira project issue type.
 */
export function buildEscalationIssueDraft(options: {
  analysis: LiveIssueAnalysis;
  projectKey: string;
  issueType: ProjectIssueTypeOption;
  linkTypeName: string | null;
  nowIso?: string;
}): EscalationIssueDraftPreview | null {
  if (!options.analysis.assessment.eligibility.eligible) {
    return null;
  }
  const match = findPrimaryMatchWithUnfinishedActions(options.analysis);
  if (!match) {
    return null;
  }

  const unfinished = match.correctiveActions.filter((a) => a.isUnfinished);
  if (unfinished.length === 0) {
    return null;
  }

  const isSampleDemoIssue = detectSampleFlag(options.analysis, match);
  const signature = buildEscalationIssueSignature(
    options.analysis.assessment.issueKey,
    match.historicalIssueKey,
  );
  const unfinishedActionKeys = unfinished.map((a) => a.issueKey);

  const summaryPrefix = isSampleDemoIssue ? '[SIMULATED SAMPLE] ' : '';
  const summary = truncateSummary(
    `${summaryPrefix}Escalation: ${options.analysis.assessment.issueKey} resembles ${match.historicalIssueKey} with unfinished action ${unfinishedActionKeys.join(', ')}`,
  );

  const evidenceSummary =
    match.explanation.reasons.length > 0
      ? match.explanation.reasons.join('; ')
      : `Deterministic ${match.tier} similarity score ${match.score.toFixed(4)}.`;

  const earlierDateLabel = match.simulatedOccurredAt
    ? `${match.simulatedOccurredAt.slice(0, 10)} (simulated)`
    : match.created
      ? match.created.slice(0, 10)
      : 'Unknown date';

  const actionLines = unfinished.map((a) => {
    const { ageLabel } = formatActionAgeLabel(a, options.nowIso);
    const duePart = a.dueDate
      ? ` | Due: ${a.dueDate}${a.isDueDateSimulated ? ' (simulated)' : ''}${a.isOverdue ? ' [Overdue]' : ''}`
      : '';
    return `- ${a.issueKey}: ${cleanDisplayTitle(a.summary)} | Status: ${a.status ?? a.classification} | Owner: ${a.assignee ?? 'Unassigned'} | Age: ${ageLabel}${duePart}`;
  });

  const descriptionLines = [
    ...(isSampleDemoIssue
      ? [
          '[SIMULATED SAMPLE DATA — GENERATED FROM REMEDYTRACE DEMO FIXTURES, NOT A REAL PRODUCTION INCIDENT]',
        ]
      : []),
    `Current Incident: ${options.analysis.assessment.issueKey} — ${cleanDisplayTitle(options.analysis.assessment.summary)}${
      isSampleDemoIssue ? ' (simulated sample fixture)' : ''
    }`,
    `Matched Earlier Incident: ${match.historicalIssueKey} (${match.tier} match, score ${match.score.toFixed(4)}, occurred ${earlierDateLabel})`,
    `Evidence Summary: ${evidenceSummary} (Note: similarity reflects shared metadata/symptoms, not causation.)`,
    `Unfinished Corrective Action${unfinished.length > 1 ? 's' : ''}:`,
    ...actionLines,
    '',
    signature,
  ];

  const intendedLinks: EscalationIntendedLink[] = [
    {
      targetKey: options.analysis.assessment.issueKey,
      roleLabel: 'Current recurring incident',
    },
    {
      targetKey: match.historicalIssueKey,
      roleLabel: 'Matched earlier incident',
    },
    ...unfinished.map((a) => ({
      targetKey: a.issueKey,
      roleLabel: 'Unfinished corrective action',
    })),
  ];

  return {
    operationLabel: `Create Jira issue (POST /rest/api/3/issue) in ${options.projectKey} as ${options.issueType.name}`,
    incidentIssueKey: options.analysis.assessment.issueKey,
    earlierIncidentKey: match.historicalIssueKey,
    unfinishedActionKeys,
    projectKey: options.projectKey,
    issueTypeId: options.issueType.id,
    issueTypeName: options.issueType.name,
    summary,
    description: descriptionLines.join('\n'),
    labels: [
      'remedytrace-escalation',
      ...(isSampleDemoIssue ? ['remedytrace-simulated-sample'] : []),
    ],
    signature,
    linkTypeName: options.linkTypeName,
    intendedLinks,
    isSampleDemoIssue,
  };
}

function validateAndExtractGuardState(options: {
  analysis: LiveIssueAnalysis;
  requestedProjectKey?: string | null;
}):
  | { ok: true; projectKey: string; match: LiveMatchedHistoricalIncident }
  | PrepareEscalationIssueFailure {
  if (!options.analysis.assessment.eligibility.eligible) {
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: `Rejected: ${options.analysis.assessment.issueKey} is not classified as an incident (${options.analysis.assessment.eligibility.reason}).`,
    };
  }

  const match = findPrimaryMatchWithUnfinishedActions(options.analysis);
  if (!match) {
    const hasMatchWithoutUnfinished = options.analysis.matches.length > 0;
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: hasMatchWithoutUnfinished
        ? `Rejected: matched historical incident(s) for ${options.analysis.assessment.issueKey} have no unfinished corrective actions requiring escalation.`
        : `Rejected: ${options.analysis.assessment.issueKey} has no matched historical incidents with unfinished corrective actions.`,
    };
  }

  const currentProjectKey = options.analysis.assessment.projectKey?.trim().toUpperCase() || null;
  if (!currentProjectKey) {
    return {
      ok: false,
      errorType: 'GUARD_REJECTED',
      error: `Rejected: could not verify Jira project key for ${options.analysis.assessment.issueKey}.`,
    };
  }

  if (options.requestedProjectKey && options.requestedProjectKey.trim().length > 0) {
    const requested = options.requestedProjectKey.trim().toUpperCase();
    if (requested !== currentProjectKey) {
      return {
        ok: false,
        errorType: 'GUARD_REJECTED',
        error: `Rejected: cross-project escalation creation is forbidden (requested "${requested}", incident belongs to "${currentProjectKey}").`,
      };
    }
  }

  return { ok: true, projectKey: currentProjectKey, match };
}

/**
 * Read-only preview step for the Issue Panel confirmation modal.
 * Performs ZERO Jira write calls.
 */
export async function prepareEscalationIssueDraft(options: {
  incidentIssueKey: string;
  requestedProjectKey?: string | null;
  dataSource: JiraReadDataSource;
  escalationGateway: Pick<JiraEscalationGateway, 'getProjectIssueTypes' | 'getIssueLinkTypes'>;
  eligibilityConfig?: IncidentEligibilityConfig;
  nowIso?: string;
}): Promise<PrepareEscalationIssueResult> {
  const incidentKey = options.incidentIssueKey?.trim().toUpperCase() || null;
  if (!isValidJiraIssueKey(incidentKey)) {
    return {
      ok: false,
      errorType: 'INVALID_ISSUE_KEY',
      error: 'Valid current incident Jira issue key is required to prepare an escalation issue.',
    };
  }

  let analysis: LiveIssueAnalysis;
  try {
    analysis = await analyzeLiveJiraIssue({
      issueKey: incidentKey!,
      dataSource: options.dataSource,
      eligibilityConfig: options.eligibilityConfig,
      nowIso: options.nowIso,
    });
  } catch (error) {
    return classifyEscalationFailure(error);
  }

  const guard = validateAndExtractGuardState({
    analysis,
    requestedProjectKey: options.requestedProjectKey,
  });
  if (!guard.ok) return guard;

  try {
    const projectIssueTypes = await options.escalationGateway.getProjectIssueTypes(guard.projectKey);
    const safeType = selectSafeEscalationIssueType(projectIssueTypes, options.eligibilityConfig);
    if (!safeType) {
      return {
        ok: false,
        errorType: 'NO_SAFE_ISSUE_TYPE',
        error: `No non-Incident, non-subtask follow-up issue type is available in Jira project ${guard.projectKey}.`,
      };
    }

    let linkTypeName: string | null = null;
    try {
      const linkTypes = await options.escalationGateway.getIssueLinkTypes();
      linkTypeName = selectSafeEscalationLinkType(linkTypes);
    } catch {
      linkTypeName = null;
    }

    const draft = buildEscalationIssueDraft({
      analysis,
      projectKey: guard.projectKey,
      issueType: safeType,
      linkTypeName,
      nowIso: options.nowIso,
    });
    if (!draft) {
      return {
        ok: false,
        errorType: 'GUARD_REJECTED',
        error: `Rejected: unable to build verified escalation draft for ${incidentKey}.`,
      };
    }

    return {
      ok: true,
      draft,
      existingEscalation: analysis.existingEscalation ?? null,
    };
  } catch (error) {
    return classifyEscalationFailure(error);
  }
}

/**
 * Guarded, duplicate-safe escalation Jira issue creation executed strictly after
 * explicit Jira UI confirmation via api.asUser().
 */
export async function executeCreateEscalationIssue(options: {
  incidentIssueKey: string;
  requestedProjectKey?: string | null;
  dataSource: JiraReadDataSource;
  escalationGateway: JiraEscalationGateway;
  eligibilityConfig?: IncidentEligibilityConfig;
  nowIso?: string;
}): Promise<CreateEscalationIssueResult> {
  const prep = await prepareEscalationIssueDraft({
    incidentIssueKey: options.incidentIssueKey,
    requestedProjectKey: options.requestedProjectKey,
    dataSource: options.dataSource,
    escalationGateway: options.escalationGateway,
    eligibilityConfig: options.eligibilityConfig,
    nowIso: options.nowIso,
  });

  if (!prep.ok) {
    return prep;
  }

  const { draft, existingEscalation } = prep;

  if (existingEscalation) {
    return {
      ok: true,
      created: false,
      duplicatePrevented: true,
      issueKey: existingEscalation.issueKey,
      issueUrl: existingEscalation.issueUrl,
      projectKey: draft.projectKey,
      issueTypeName: existingEscalation.issueType ?? draft.issueTypeName,
      summary: existingEscalation.summary,
      linkedKeys: [],
      linkFailures: [],
      isSampleDemoIssue: existingEscalation.isSampleDemoIssue,
      message: `Existing RemedyTrace escalation issue ${existingEscalation.issueKey} already tracks this match; duplicate creation prevented.`,
    };
  }

  try {
    const existing = await options.escalationGateway.findExistingEscalation({
      projectKey: draft.projectKey,
      signature: draft.signature,
      summary: draft.summary,
    });
    if (existing) {
      return {
        ok: true,
        created: false,
        duplicatePrevented: true,
        issueKey: existing.key,
        issueUrl: `/browse/${encodeURIComponent(existing.key)}`,
        projectKey: draft.projectKey,
        issueTypeName: draft.issueTypeName,
        summary: existing.summary || draft.summary,
        linkedKeys: [],
        linkFailures: [],
        isSampleDemoIssue: draft.isSampleDemoIssue,
        message: `Existing RemedyTrace escalation issue ${existing.key} already tracks this match; duplicate creation prevented.`,
      };
    }

    const created = await options.escalationGateway.createIssue({
      projectKey: draft.projectKey,
      issueTypeId: draft.issueTypeId,
      summary: draft.summary,
      description: draft.description,
      labels: draft.labels,
    });

    if (options.escalationGateway.recordEscalationProperty) {
      try {
        await options.escalationGateway.recordEscalationProperty({
          incidentIssueKey: draft.incidentIssueKey,
          propertyValue: {
            escalationIssueKey: created.key,
            earlierIncidentKey: draft.earlierIncidentKey,
            signature: draft.signature,
            createdAt: options.nowIso ?? new Date().toISOString(),
          },
        });
      } catch {
        // Issue properties in Jira REST v3 are best-effort (requires Edit Issues and is non-atomic).
      }
    }

    const linkedKeys: string[] = [];
    const linkFailures: EscalationLinkFailure[] = [];

    if (draft.intendedLinks.length > 0 && !draft.linkTypeName) {
      for (const link of draft.intendedLinks) {
        linkFailures.push({
          targetKey: link.targetKey,
          error: 'No Jira issue link type available on this site to link issues.',
        });
      }
    } else if (draft.linkTypeName) {
      for (const link of draft.intendedLinks) {
        try {
          await options.escalationGateway.createIssueLink({
            linkTypeName: draft.linkTypeName,
            inwardIssueKey: link.targetKey,
            outwardIssueKey: created.key,
          });
          linkedKeys.push(link.targetKey);
        } catch (linkErr) {
          const errMsg =
            linkErr instanceof Error ? linkErr.message : 'Failed to create Jira issue link.';
          linkFailures.push({ targetKey: link.targetKey, error: errMsg });
        }
      }
    }

    const linkNote =
      linkFailures.length === 0
        ? `Linked ${linkedKeys.length} issue(s): ${linkedKeys.join(', ')}.`
        : `Created ${created.key}, linked ${linkedKeys.length}/${draft.intendedLinks.length} issue(s); ${linkFailures.length} link(s) failed (${linkFailures.map((f) => `${f.targetKey}: ${f.error}`).join('; ')}).`;

    return {
      ok: true,
      created: true,
      duplicatePrevented: false,
      issueKey: created.key,
      issueUrl: `/browse/${encodeURIComponent(created.key)}`,
      projectKey: draft.projectKey,
      issueTypeName: draft.issueTypeName,
      summary: draft.summary,
      linkedKeys,
      linkFailures,
      isSampleDemoIssue: draft.isSampleDemoIssue,
      message: `Created escalation issue ${created.key} (${draft.issueTypeName} in ${draft.projectKey}). ${linkNote}`,
    };
  } catch (error) {
    return classifyEscalationFailure(error);
  }
}
