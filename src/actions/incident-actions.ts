import {
  analyzeLiveJiraIssue,
  type JiraReadDataSource,
  type LiveIssueAnalysis,
} from '../core/live-incident-service';
import {
  createAsUserJiraDataSource,
  formatJiraHttpError,
} from '../jira/incident-client';

function extractIssueKeyInput(payload: unknown): string | null {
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
    if (jira && typeof jira === 'object' && typeof (jira as { issueKey?: unknown }).issueKey === 'string') {
      const val = (jira as { issueKey: string }).issueKey.trim();
      return val.length > 0 ? val.toUpperCase() : null;
    }
  }
  return null;
}

export async function executeFindSimilarIncidents(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  const issueKey = extractIssueKeyInput(payload);
  if (!issueKey) {
    return {
      ok: false,
      error: 'Jira issue key (issueKey) is required to find similar historical incidents.',
    };
  }

  try {
    const analysis = await analyzeLiveJiraIssue({ issueKey, dataSource });
    return {
      ok: true,
      issueKey: analysis.assessment.issueKey,
      eligible: analysis.assessment.eligibility.eligible,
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
    return {
      ok: false,
      error: formatJiraHttpError(error),
    };
  }
}

export async function executeGetLinkedCorrectiveActions(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  const issueKey = extractIssueKeyInput(payload);
  if (!issueKey) {
    return {
      ok: false,
      error: 'Jira issue key (issueKey) is required to retrieve linked corrective actions.',
    };
  }

  try {
    const analysis: LiveIssueAnalysis = await analyzeLiveJiraIssue({ issueKey, dataSource });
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
        created: action.created,
        relationshipType: action.relationshipType,
        linkedHistoricalIncidentKey: action.linkedHistoricalIncidentKey,
        matchTier: m.tier,
      })),
    );

    return {
      ok: true,
      issueKey: analysis.assessment.issueKey,
      eligible: analysis.assessment.eligibility.eligible,
      analysisStatus: analysis.assessment.analysisStatus,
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
    return {
      ok: false,
      error: formatJiraHttpError(error),
    };
  }
}

export async function executeSummarizeRemediationEvidence(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  const issueKey = extractIssueKeyInput(payload);
  if (!issueKey) {
    return {
      ok: false,
      error: 'Jira issue key (issueKey) is required to summarize remediation evidence.',
    };
  }

  try {
    const analysis = await analyzeLiveJiraIssue({ issueKey, dataSource });
    return {
      ok: true,
      issueKey: analysis.assessment.issueKey,
      summary: analysis.assessment.summary,
      eligible: analysis.assessment.eligibility.eligible,
      eligibilityReason: analysis.assessment.eligibility.reason,
      analysisStatus: analysis.assessment.analysisStatus,
      algorithmVersion: analysis.assessment.algorithmVersion,
      searchWindow: analysis.assessment.searchWindowLabel,
      evaluatedCandidateCount: analysis.assessment.evaluatedCandidateCount,
      evidenceRelationshipDistinction:
        'Similarity between incidents is computed deterministically from text/metadata overlap; corrective actions are strictly verified via explicit Jira issue links or subtasks.',
      matchedIncidentsWithActions: analysis.matches.map((m) => ({
        historicalIssueKey: m.historicalIssueKey,
        tier: m.tier,
        similarityScore: m.score,
        matchedBecause: m.explanation.reasons,
        limitations: m.explanation.limitations,
        explicitCorrectiveActions: m.correctiveActions.map((a) => ({
          issueKey: a.issueKey,
          summary: a.summary,
          classification: a.classification,
          status: a.status,
          assignee: a.assignee ?? 'Unassigned',
          dueDate: a.dueDate,
          relationshipType: a.relationshipType,
        })),
        correctiveActionsMessage: m.correctiveActionsMessage,
      })),
      noMatchExplanation: analysis.noMatchExplanation,
      limitations: analysis.limitations,
    };
  } catch (error) {
    return {
      ok: false,
      error: formatJiraHttpError(error),
    };
  }
}

export async function findSimilarIncidentsAction(payload: unknown = {}, context: unknown = {}) {
  console.info('findSimilarIncidentsAction invoked', {
    hasContext: Boolean(context),
    issueKey: extractIssueKeyInput(payload) ?? 'missing',
  });
  return executeFindSimilarIncidents(payload, createAsUserJiraDataSource());
}

export async function getLinkedCorrectiveActionsAction(
  payload: unknown = {},
  context: unknown = {},
) {
  console.info('getLinkedCorrectiveActionsAction invoked', {
    hasContext: Boolean(context),
    issueKey: extractIssueKeyInput(payload) ?? 'missing',
  });
  return executeGetLinkedCorrectiveActions(payload, createAsUserJiraDataSource());
}

export async function summarizeRemediationEvidenceAction(
  payload: unknown = {},
  context: unknown = {},
) {
  console.info('summarizeRemediationEvidenceAction invoked', {
    hasContext: Boolean(context),
    issueKey: extractIssueKeyInput(payload) ?? 'missing',
  });
  return executeSummarizeRemediationEvidence(payload, createAsUserJiraDataSource());
}
