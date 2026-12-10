import {
  analyzeLiveJiraIssue,
  type ExistingEscalationStatus,
  type JiraReadDataSource,
  type LiveIssueAnalysis,
} from './live-incident-service';
import {
  buildEscalationDraft,
  NOTHING_WRITTEN_STATEMENT,
} from './escalation-draft';
import {
  executeCreateEscalationIssue,
  prepareEscalationIssueDraft,
  type JiraEscalationGateway,
} from './escalation-issue';
import { DEFAULT_MATCHING_CONFIG } from './incident-intelligence/config';

function getConfiguredThresholds() {
  return {
    possible: DEFAULT_MATCHING_CONFIG.thresholds.possible,
    strong: DEFAULT_MATCHING_CONFIG.thresholds.strong,
  };
}

function buildEscalationContextPayload(analysis: LiveIssueAnalysis) {
  const existingEscalations = analysis.existingEscalations ?? [];
  const existingEscalation = analysis.existingEscalation ?? existingEscalations[0] ?? null;
  const existingEscalationStatus: ExistingEscalationStatus =
    analysis.existingEscalationStatus ?? (existingEscalation ? 'found' : 'none-found');
  return {
    existingEscalationStatus,
    existingEscalationLookupError: analysis.existingEscalationLookupError ?? null,
    existingEscalation,
    existingEscalations,
  };
}

export type RovoLookupErrorType =
  | 'INVALID_ISSUE_KEY'
  | 'ISSUE_NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'RATE_LIMITED'
  | 'API_ERROR';

export type RovoResultCategory =
  | 'verified-match'
  | 'no-earlier-candidates'
  | 'insufficient-evidence'
  | 'not-incident'
  | 'lookup-failed';

function classifyRovoResultCategory(analysis: LiveIssueAnalysis): RovoResultCategory {
  switch (analysis.assessment.analysisStatus) {
    case 'matched':
      return 'verified-match';
    case 'no-historical-incidents':
      return 'no-earlier-candidates';
    case 'not-eligible':
      return 'not-incident';
    case 'no-match':
    default:
      return 'insufficient-evidence';
  }
}

function detectSimulatedSampleData(analysis: LiveIssueAnalysis): boolean {
  if (analysis.assessment.isSampleDemoIssue || analysis.assessment.simulatedOccurredAt) return true;
  if (/^\s*\[DEMO\]/i.test(analysis.assessment.summary)) return true;
  return analysis.matches.some(
    (m) =>
      Boolean(m.isSampleDemo || m.simulatedOccurredAt || /^\s*\[DEMO\]/i.test(m.summary)) ||
      m.correctiveActions.some(
        (a) =>
          Boolean(a.isSimulatedChronology || a.isDueDateSimulated) ||
          /^\s*\[DEMO\]/i.test(a.summary),
      ),
  );
}

const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/;

export function isValidJiraIssueKey(issueKey: string | null): boolean {
  return Boolean(issueKey && JIRA_KEY_PATTERN.test(issueKey.trim().toUpperCase()));
}

export function extractIssueKeyInput(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const obj = payload as Record<string, unknown>;
  if (typeof obj.issueKey === 'string' && obj.issueKey.trim().length > 0) {
    return obj.issueKey.trim().toUpperCase();
  }
  const ctx = obj.context;
  if (ctx && typeof ctx === 'object') {
    const jira = (ctx as { jira?: unknown }).jira;
    if (
      jira &&
      typeof jira === 'object' &&
      typeof (jira as { issueKey?: unknown }).issueKey === 'string'
    ) {
      const val = (jira as { issueKey: string }).issueKey.trim();
      return val.length > 0 ? val.toUpperCase() : null;
    }
  }
  return null;
}

export function buildRovoLookupFailure(options: {
  issueKey: string | null;
  error: unknown;
  operationDescription: string;
  formatError?: (err: unknown) => string;
}): {
  ok: false;
  lookupFailed: true;
  analysisStatus: 'lookup-failed';
  resultCategory: 'lookup-failed';
  thresholds: { possible: number; strong: number };
  existingEscalationStatus: 'lookup-failed';
  existingEscalationLookupError: string;
  existingEscalation: null;
  existingEscalations: [];
  errorType: RovoLookupErrorType;
  issueKey: string | null;
  error: string;
  matches?: undefined;
  linkedActions?: undefined;
  matchedIncidentsWithActions?: undefined;
} {
  const formatter =
    options.formatError ??
    ((err: unknown) => (err instanceof Error ? err.message : 'Unexpected error communicating with Jira.'));
  const rawMessage = formatter(options.error);
  const lower = rawMessage.toLowerCase();

  let errorType: RovoLookupErrorType = 'API_ERROR';
  let detail = rawMessage;

  if (
    lower.includes('404') ||
    lower.includes('downstream_not_found') ||
    lower.includes('does not exist') ||
    lower.includes('not found')
  ) {
    errorType = 'ISSUE_NOT_FOUND';
    detail = options.issueKey
      ? `Jira issue ${options.issueKey} was not found (HTTP 404). It may have been deleted or moved, or you may lack permission to view it.`
      : rawMessage;
  } else if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission') ||
    lower.includes('needs_authentication_err') ||
    lower.includes('unauthorized')
  ) {
    errorType = 'PERMISSION_DENIED';
  } else if (lower.includes('429') || lower.includes('rate limit')) {
    errorType = 'RATE_LIMITED';
  }

  return {
    ok: false,
    lookupFailed: true,
    analysisStatus: 'lookup-failed',
    errorType,
    issueKey: options.issueKey,
    resultCategory: 'lookup-failed' as const,
    thresholds: getConfiguredThresholds(),
    existingEscalationStatus: 'lookup-failed' as const,
    existingEscalationLookupError: detail,
    existingEscalation: null,
    existingEscalations: [],
    error: detail,
  };
}

function validateKeyOrFailure(
  issueKey: string | null,
  missingMessage: string,
): {
  ok: false;
  lookupFailed: true;
  analysisStatus: 'lookup-failed';
  resultCategory: 'lookup-failed';
  thresholds: { possible: number; strong: number };
  existingEscalationStatus: 'lookup-failed';
  existingEscalationLookupError: string;
  existingEscalation: null;
  existingEscalations: [];
  errorType: 'INVALID_ISSUE_KEY';
  issueKey: string | null;
  error: string;
  matches?: undefined;
  linkedActions?: undefined;
  matchedIncidentsWithActions?: undefined;
} | null {
  if (!issueKey) {
    return {
      ok: false,
      lookupFailed: true,
      analysisStatus: 'lookup-failed',
      resultCategory: 'lookup-failed' as const,
      thresholds: getConfiguredThresholds(),
      existingEscalationStatus: 'lookup-failed' as const,
      existingEscalationLookupError: missingMessage,
      existingEscalation: null,
      existingEscalations: [],
      errorType: 'INVALID_ISSUE_KEY',
      issueKey: null,
      error: missingMessage,
    };
  }
  if (!isValidJiraIssueKey(issueKey)) {
    const error = `Invalid Jira issue key "${issueKey}". Expected standard PROJECT-123 format.`;
    return {
      ok: false,
      lookupFailed: true,
      analysisStatus: 'lookup-failed',
      resultCategory: 'lookup-failed' as const,
      thresholds: getConfiguredThresholds(),
      existingEscalationStatus: 'lookup-failed' as const,
      existingEscalationLookupError: error,
      existingEscalation: null,
      existingEscalations: [],
      errorType: 'INVALID_ISSUE_KEY',
      issueKey,
      error,
    };
  }
  return null;
}

export async function executeFindSimilarIncidents(
  payload: unknown,
  dataSource: JiraReadDataSource,
  formatError?: (err: unknown) => string,
) {
  const issueKey = extractIssueKeyInput(payload);
  const invalid = validateKeyOrFailure(
    issueKey,
    'Jira issue key (issueKey) is required to find similar historical incidents.',
  );
  if (invalid) return invalid;

  try {
    const analysis = await analyzeLiveJiraIssue({ issueKey: issueKey!, dataSource });
    const resultCategory = classifyRovoResultCategory(analysis);
    const isSimulatedSampleData = detectSimulatedSampleData(analysis);
    return {
      ok: true,
      lookupFailed: false,
      sourceAction: 'find_similar_incidents' as const,
      resultCategory,
      thresholds: getConfiguredThresholds(),
      ...buildEscalationContextPayload(analysis),
      isSimulatedSampleData,
      chronologyNote: isSimulatedSampleData
        ? 'Sample fixtures carry simulated chronological timestamps and corrective-action ages for ordering/testing; actualCreatedAt retains the real Jira creation timestamp.'
        : undefined,
      error: undefined as string | undefined,
      errorType: undefined as RovoLookupErrorType | undefined,
      issueKey: analysis.assessment.issueKey,
      summary: analysis.assessment.summary,
      issueType: analysis.assessment.issueType,
      actualCreatedAt: analysis.assessment.created ?? null,
      simulatedOccurredAt: analysis.assessment.simulatedOccurredAt ?? null,
      eligible: analysis.assessment.eligibility.eligible,
      eligibilityBasis: analysis.assessment.eligibility.matchedBy,
      eligibilityReason: analysis.assessment.eligibility.reason,
      analysisStatus: analysis.assessment.analysisStatus,
      algorithmVersion: analysis.assessment.algorithmVersion,
      searchWindow: analysis.assessment.searchWindowLabel,
      evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
      nonCausationNote: analysis.assessment.nonCausationNote,
      matches: analysis.matches.map((m) => ({
        historicalIssueKey: m.historicalIssueKey,
        summary: m.summary,
        status: m.status,
        created: m.created,
        actualCreatedAt: m.created,
        simulatedOccurredAt: m.simulatedOccurredAt ?? null,
        isSimulatedChronology: Boolean(m.simulatedOccurredAt),
        tier: m.tier,
        similarityScore: m.score,
        evidenceReasons: m.explanation.reasons,
        contributingFields: m.evidence.contributingFields,
        missingDataLimitations: m.evidence.missingDataLimitations,
        correctiveActionsCount: m.correctiveActions.length,
        correctiveActionsMessage: m.correctiveActionsMessage,
      })),
      noMatchExplanation: analysis.noMatchExplanation,
      limitations: analysis.limitations,
    };
  } catch (error) {
    return buildRovoLookupFailure({
      issueKey,
      error,
      operationDescription: 'finding similar incidents',
      formatError,
    });
  }
}

export async function executeGetLinkedCorrectiveActions(
  payload: unknown,
  dataSource: JiraReadDataSource,
  formatError?: (err: unknown) => string,
) {
  const issueKey = extractIssueKeyInput(payload);
  const invalid = validateKeyOrFailure(
    issueKey,
    'Jira issue key (issueKey) is required to retrieve linked corrective actions.',
  );
  if (invalid) return invalid;

  try {
    const analysis: LiveIssueAnalysis = await analyzeLiveJiraIssue({
      issueKey: issueKey!,
      dataSource,
    });
    const resultCategory = classifyRovoResultCategory(analysis);
    const isSimulatedSampleData = detectSimulatedSampleData(analysis);
    const linkedActions = analysis.matches.flatMap((m) =>
      m.correctiveActions.map((action) => ({
        actionKey: action.issueKey,
        summary: action.summary,
        status: action.status,
        classification: action.classification,
        isUnfinished: action.isUnfinished,
        isOverdue: action.isOverdue,
        assignee: action.assignee ?? 'Unassigned',
        dueDate: action.dueDate,
        isDueDateSimulated: Boolean(action.isDueDateSimulated),
        created: action.created,
        actualCreatedAt: action.created,
        simulatedOpenedAt: action.simulatedOpenedAt ?? null,
        ageDays: action.ageDays ?? null,
        isSimulatedAge: Boolean(action.isSimulatedChronology),
        relationshipType: action.relationshipType,
        linkedHistoricalIncidentKey: action.linkedHistoricalIncidentKey,
        matchTier: m.tier,
      })),
    );

    return {
      ok: true,
      lookupFailed: false,
      sourceAction: 'get_linked_corrective_actions' as const,
      resultCategory,
      thresholds: getConfiguredThresholds(),
      ...buildEscalationContextPayload(analysis),
      isSimulatedSampleData,
      chronologyNote: isSimulatedSampleData
        ? 'Sample corrective actions carry simulated opened/due timestamps for age testing; actualCreatedAt retains the real Jira creation timestamp.'
        : undefined,
      error: undefined as string | undefined,
      errorType: undefined as RovoLookupErrorType | undefined,
      issueKey: analysis.assessment.issueKey,
      eligible: analysis.assessment.eligibility.eligible,
      eligibilityBasis: analysis.assessment.eligibility.matchedBy,
      analysisStatus: analysis.assessment.analysisStatus,
      evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
      matchedHistoricalIncidentKeys: analysis.matches.map((m) => m.historicalIssueKey),
      linkedActionsCount: linkedActions.length,
      unfinishedActionsCount: linkedActions.filter((a) => a.isUnfinished).length,
      linkedActions,
      message:
        linkedActions.length === 0
          ? analysis.noMatchExplanation ?? 'No linked corrective action found.'
          : `${linkedActions.length} linked corrective action(s) found via explicit Jira relationships.`,
    };
  } catch (error) {
    return buildRovoLookupFailure({
      issueKey,
      error,
      operationDescription: 'getting linked corrective actions',
      formatError,
    });
  }
}

export async function executeSummarizeRemediationEvidence(
  payload: unknown,
  dataSource: JiraReadDataSource,
  formatError?: (err: unknown) => string,
) {
  const issueKey = extractIssueKeyInput(payload);
  const invalid = validateKeyOrFailure(
    issueKey,
    'Jira issue key (issueKey) is required to summarize remediation evidence.',
  );
  if (invalid) return invalid;

  try {
    const analysis = await analyzeLiveJiraIssue({ issueKey: issueKey!, dataSource });
    const resultCategory = classifyRovoResultCategory(analysis);
    const isSimulatedSampleData = detectSimulatedSampleData(analysis);
    return {
      ok: true,
      lookupFailed: false,
      sourceAction: 'summarize_remediation_evidence' as const,
      resultCategory,
      thresholds: getConfiguredThresholds(),
      ...buildEscalationContextPayload(analysis),
      isSimulatedSampleData,
      chronologyNote: isSimulatedSampleData
        ? 'Sample fixtures carry simulated chronological timestamps and corrective-action ages; real Jira creation timestamps remain unchanged.'
        : undefined,
      error: undefined as string | undefined,
      errorType: undefined as RovoLookupErrorType | undefined,
      issueKey: analysis.assessment.issueKey,
      summary: analysis.assessment.summary,
      issueType: analysis.assessment.issueType,
      actualCreatedAt: analysis.assessment.created ?? null,
      simulatedOccurredAt: analysis.assessment.simulatedOccurredAt ?? null,
      eligible: analysis.assessment.eligibility.eligible,
      eligibilityBasis: analysis.assessment.eligibility.matchedBy,
      eligibilityReason: analysis.assessment.eligibility.reason,
      analysisStatus: analysis.assessment.analysisStatus,
      algorithmVersion: analysis.assessment.algorithmVersion,
      searchWindow: analysis.assessment.searchWindowLabel,
      evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
      evidenceRelationshipDistinction:
        'Similarity between incidents is computed deterministically from text/metadata overlap; corrective actions are strictly verified via explicit Jira issue links or subtasks.',
      matchedIncidentsWithActions: analysis.matches.map((m) => ({
        historicalIssueKey: m.historicalIssueKey,
        actualCreatedAt: m.created,
        simulatedOccurredAt: m.simulatedOccurredAt ?? null,
        isSimulatedChronology: Boolean(m.simulatedOccurredAt),
        tier: m.tier,
        similarityScore: m.score,
        matchedBecause: m.explanation.reasons,
        limitations: m.explanation.limitations,
        explicitCorrectiveActions: m.correctiveActions.map((a) => ({
          issueKey: a.issueKey,
          summary: a.summary,
          classification: a.classification,
          status: a.status,
          isUnfinished: a.isUnfinished,
          isOverdue: a.isOverdue,
          assignee: a.assignee ?? 'Unassigned',
          dueDate: a.dueDate,
          isDueDateSimulated: Boolean(a.isDueDateSimulated),
          actualCreatedAt: a.created,
          simulatedOpenedAt: a.simulatedOpenedAt ?? null,
          ageDays: a.ageDays ?? null,
          isSimulatedAge: Boolean(a.isSimulatedChronology),
          relationshipType: a.relationshipType,
        })),
        correctiveActionsMessage: m.correctiveActionsMessage,
      })),
      noMatchExplanation: analysis.noMatchExplanation,
      limitations: analysis.limitations,
    };
  } catch (error) {
    return buildRovoLookupFailure({
      issueKey,
      error,
      operationDescription: 'summarizing remediation evidence',
      formatError,
    });
  }
}

export async function executeDraftEscalation(
  payload: unknown,
  dataSource: JiraReadDataSource,
  formatError?: (err: unknown) => string,
  nowIso?: string,
) {
  const issueKey = extractIssueKeyInput(payload);
  const invalid = validateKeyOrFailure(
    issueKey,
    'Jira issue key (issueKey) is required to draft an escalation note.',
  );
  if (invalid) return invalid;

  try {
    const analysis = await analyzeLiveJiraIssue({ issueKey: issueKey!, dataSource, nowIso });
    const resultCategory = classifyRovoResultCategory(analysis);
    const isSimulatedSampleData = detectSimulatedSampleData(analysis);
    const thresholds = getConfiguredThresholds();
    const escalationContext = buildEscalationContextPayload(analysis);

    if (escalationContext.existingEscalation) {
      const existing = escalationContext.existingEscalation;
      return {
        ok: true,
        lookupFailed: false,
        sourceAction: 'draft_escalation' as const,
        resultCategory,
        thresholds,
        ...escalationContext,
        draftCreated: false,
        duplicatePrevented: true,
        writePerformed: false as const,
        nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
        isSimulatedSampleData: existing.isSampleDemoIssue || isSimulatedSampleData,
        issueKey: analysis.assessment.issueKey,
        analysisStatus: analysis.assessment.analysisStatus,
        evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
        draft: null,
        title: null,
        body: null,
        message: `Existing escalation ${existing.issueKey} (${existing.status ?? 'Unknown status'}) already covers ${analysis.assessment.issueKey} -> ${existing.earlierIncidentKey}; skipped creating a duplicate escalation draft. ${NOTHING_WRITTEN_STATEMENT}`,
      };
    }

    const draft = buildEscalationDraft(analysis, nowIso);

    if (!draft) {
      return {
        ok: true,
        lookupFailed: false,
        sourceAction: 'draft_escalation' as const,
        resultCategory,
        thresholds,
        ...escalationContext,
        draftCreated: false,
        duplicatePrevented: false,
        writePerformed: false as const,
        nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
        isSimulatedSampleData,
        issueKey: analysis.assessment.issueKey,
        analysisStatus: analysis.assessment.analysisStatus,
        evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
        draft: null,
        title: null,
        body: null,
        message:
          analysis.assessment.analysisStatus === 'matched'
            ? `Matched earlier incident(s) for ${analysis.assessment.issueKey} have no unfinished corrective actions requiring escalation.`
            : analysis.noMatchExplanation ??
              'No matched earlier incident with unfinished corrective actions was found.',
      };
    }

    return {
      ok: true,
      lookupFailed: false,
      sourceAction: 'draft_escalation' as const,
      resultCategory,
      thresholds,
      ...escalationContext,
      draftCreated: true,
      duplicatePrevented: false,
      writePerformed: false as const,
      nothingWrittenStatement: draft.nothingWrittenStatement,
      isSimulatedSampleData: draft.isSimulatedSampleData || isSimulatedSampleData,
      issueKey: analysis.assessment.issueKey,
      analysisStatus: analysis.assessment.analysisStatus,
      evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
      title: draft.title,
      body: draft.body,
      draft,
      message: `Prepared read-only escalation draft for ${analysis.assessment.issueKey} referencing ${draft.earlierIncidentKey}. ${draft.nothingWrittenStatement}`,
    };
  } catch (error) {
    return buildRovoLookupFailure({
      issueKey,
      error,
      operationDescription: 'drafting escalation note',
      formatError,
    });
  }
}

function extractConfirmedFlag(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  return (payload as { confirmed?: unknown }).confirmed === true;
}

function extractOptionalProjectKey(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const raw = (payload as { projectKey?: unknown }).projectKey;
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

export async function executeCreateEscalationRovo(
  payload: unknown,
  dataSource: JiraReadDataSource,
  escalationGateway: JiraEscalationGateway,
  nowIso?: string,
) {
  const issueKey = extractIssueKeyInput(payload);
  const invalid = validateKeyOrFailure(
    issueKey,
    'Jira issue key (issueKey) is required to create an escalation issue.',
  );
  if (invalid) {
    return {
      ...invalid,
      sourceAction: 'create_escalation' as const,
      confirmationRequired: false,
      created: false,
      duplicatePrevented: false,
      writePerformed: false as const,
      nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
    };
  }

  const confirmed = extractConfirmedFlag(payload);
  const requestedProjectKey = extractOptionalProjectKey(payload);
  const thresholds = getConfiguredThresholds();

  if (!confirmed) {
    const prep = await prepareEscalationIssueDraft({
      incidentIssueKey: issueKey!,
      requestedProjectKey,
      dataSource,
      escalationGateway,
      nowIso,
    });

    if (!prep.ok) {
      const lookupFailed =
        prep.errorType === 'PERMISSION_DENIED' ||
        prep.errorType === 'ISSUE_NOT_FOUND' ||
        prep.errorType === 'RATE_LIMITED' ||
        prep.errorType === 'API_ERROR';
      return {
        ok: false as const,
        lookupFailed,
        analysisStatus: lookupFailed ? ('lookup-failed' as const) : undefined,
        resultCategory: lookupFailed ? ('lookup-failed' as const) : undefined,
        sourceAction: 'create_escalation' as const,
        confirmationRequired: true,
        created: false,
        duplicatePrevented: false,
        writePerformed: false as const,
        nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
        thresholds,
        issueKey: issueKey!,
        errorType: prep.errorType,
        error: prep.error,
      };
    }

    if (prep.existingEscalation) {
      const existing = prep.existingEscalation;
      return {
        ok: true as const,
        lookupFailed: false,
        sourceAction: 'create_escalation' as const,
        confirmationRequired: false,
        created: false,
        duplicatePrevented: true,
        writePerformed: false as const,
        nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
        thresholds,
        existingEscalationStatus: 'found' as const,
        existingEscalation: existing,
        existingEscalations: [existing],
        issueKey: issueKey!,
        escalationIssueKey: existing.issueKey,
        issueUrl: existing.issueUrl,
        projectKey: prep.draft.projectKey,
        summary: existing.summary,
        preview: prep.draft,
        isSampleDemoIssue: existing.isSampleDemoIssue || prep.draft.isSampleDemoIssue,
        message: `Existing escalation ${existing.issueKey} (${existing.status ?? 'Unknown status'}) already covers ${issueKey!} -> ${existing.earlierIncidentKey}; duplicate creation prevented. ${NOTHING_WRITTEN_STATEMENT}`,
      };
    }

    return {
      ok: false as const,
      lookupFailed: false,
      sourceAction: 'create_escalation' as const,
      confirmationRequired: true,
      created: false,
      duplicatePrevented: false,
      writePerformed: false as const,
      nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
      thresholds,
      existingEscalationStatus: 'none-found' as const,
      existingEscalation: null,
      existingEscalations: [],
      issueKey: issueKey!,
      projectKey: prep.draft.projectKey,
      preview: prep.draft,
      isSampleDemoIssue: prep.draft.isSampleDemoIssue,
      message: `Explicit user confirmation (confirmed: true) is required before creating Jira escalation issue "${prep.draft.summary}" in ${prep.draft.projectKey}. ${NOTHING_WRITTEN_STATEMENT}`,
    };
  }

  const outcome = await executeCreateEscalationIssue({
    incidentIssueKey: issueKey!,
    requestedProjectKey,
    dataSource,
    escalationGateway,
    nowIso,
  });

  if (!outcome.ok) {
    const lookupFailed =
      outcome.errorType === 'PERMISSION_DENIED' ||
      outcome.errorType === 'ISSUE_NOT_FOUND' ||
      outcome.errorType === 'RATE_LIMITED' ||
      outcome.errorType === 'API_ERROR';
    return {
      ok: false as const,
      lookupFailed,
      analysisStatus: lookupFailed ? ('lookup-failed' as const) : undefined,
      resultCategory: lookupFailed ? ('lookup-failed' as const) : undefined,
      sourceAction: 'create_escalation' as const,
      confirmationRequired: false,
      created: false,
      duplicatePrevented: false,
      writePerformed: false as const,
      nothingWrittenStatement: NOTHING_WRITTEN_STATEMENT,
      thresholds,
      issueKey: issueKey!,
      errorType: outcome.errorType,
      error: outcome.error,
    };
  }

  return {
    ok: true as const,
    lookupFailed: false,
    sourceAction: 'create_escalation' as const,
    confirmationRequired: false,
    created: outcome.created,
    duplicatePrevented: outcome.duplicatePrevented,
    writePerformed: outcome.created,
    nothingWrittenStatement: outcome.created ? null : NOTHING_WRITTEN_STATEMENT,
    thresholds,
    issueKey: issueKey!,
    escalationIssueKey: outcome.issueKey,
    issueUrl: outcome.issueUrl,
    projectKey: outcome.projectKey,
    issueTypeName: outcome.issueTypeName,
    summary: outcome.summary,
    linkedKeys: outcome.linkedKeys,
    linkFailures: outcome.linkFailures,
    isSampleDemoIssue: outcome.isSampleDemoIssue,
    message: outcome.message,
  };
}
