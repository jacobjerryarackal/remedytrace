import {
  executeCreateEscalationRovo as executeCreateEscalationCore,
  executeDraftEscalation as executeDraftCore,
  executeFindSimilarIncidents as executeFindCore,
  executeGetLinkedCorrectiveActions as executeActionsCore,
  executeSummarizeRemediationEvidence as executeSummaryCore,
  extractIssueKeyInput,
} from '../core/rovo-actions-core';
import type { JiraEscalationGateway } from '../core/escalation-issue';
import type { JiraReadDataSource } from '../core/live-incident-service';
import {
  createAsUserJiraDataSource,
  createAsUserJiraEscalationGateway,
  formatJiraHttpError,
} from '../jira/incident-client';

export function executeFindSimilarIncidents(payload: unknown, dataSource: JiraReadDataSource) {
  return executeFindCore(payload, dataSource, formatJiraHttpError);
}

export function executeGetLinkedCorrectiveActions(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  return executeActionsCore(payload, dataSource, formatJiraHttpError);
}

export function executeSummarizeRemediationEvidence(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  return executeSummaryCore(payload, dataSource, formatJiraHttpError);
}

export async function findSimilarIncidentsAction(payload: unknown = {}, context: unknown = {}) {
  const issueKey = extractIssueKeyInput(payload);
  const result = await executeFindSimilarIncidents(payload, createAsUserJiraDataSource());
  console.info('findSimilarIncidentsAction completed', {
    hasContext: Boolean(context),
    issueKey: issueKey ?? 'missing',
    ok: result.ok,
    analysisStatus: result.analysisStatus,
    existingEscalationStatus: result.existingEscalationStatus,
    existingEscalationKey: result.existingEscalation?.issueKey ?? null,
    hasThresholds: Boolean(result.thresholds),
    errorType: 'errorType' in result ? result.errorType : null,
  });
  return result;
}

export async function getLinkedCorrectiveActionsAction(
  payload: unknown = {},
  context: unknown = {},
) {
  const issueKey = extractIssueKeyInput(payload);
  const result = await executeGetLinkedCorrectiveActions(payload, createAsUserJiraDataSource());
  console.info('getLinkedCorrectiveActionsAction completed', {
    hasContext: Boolean(context),
    issueKey: issueKey ?? 'missing',
    ok: result.ok,
    analysisStatus: result.analysisStatus,
    existingEscalationStatus: result.existingEscalationStatus,
    existingEscalationKey: result.existingEscalation?.issueKey ?? null,
    hasThresholds: Boolean(result.thresholds),
    errorType: 'errorType' in result ? result.errorType : null,
  });
  return result;
}

export function executeDraftEscalation(
  payload: unknown,
  dataSource: JiraReadDataSource,
) {
  return executeDraftCore(payload, dataSource, formatJiraHttpError);
}

export async function draftEscalationAction(payload: unknown = {}, context: unknown = {}) {
  const issueKey = extractIssueKeyInput(payload);
  const result = await executeDraftEscalation(payload, createAsUserJiraDataSource());
  console.info('draftEscalationAction completed', {
    hasContext: Boolean(context),
    issueKey: issueKey ?? 'missing',
    ok: result.ok,
    analysisStatus: result.analysisStatus,
    draftCreated: 'draftCreated' in result ? result.draftCreated : false,
    duplicatePrevented: 'duplicatePrevented' in result ? result.duplicatePrevented : false,
    existingEscalationStatus: result.existingEscalationStatus,
    existingEscalationKey: result.existingEscalation?.issueKey ?? null,
    hasThresholds: Boolean(result.thresholds),
    errorType: 'errorType' in result ? result.errorType : null,
  });
  return result;
}
export async function summarizeRemediationEvidenceAction(
  payload: unknown = {},
  context: unknown = {},
) {
  const issueKey = extractIssueKeyInput(payload);
  const result = await executeSummarizeRemediationEvidence(payload, createAsUserJiraDataSource());
  console.info('summarizeRemediationEvidenceAction completed', {
    hasContext: Boolean(context),
    issueKey: issueKey ?? 'missing',
    ok: result.ok,
    analysisStatus: result.analysisStatus,
    existingEscalationStatus: result.existingEscalationStatus,
    existingEscalationKey: result.existingEscalation?.issueKey ?? null,
    hasThresholds: Boolean(result.thresholds),
    errorType: 'errorType' in result ? result.errorType : null,
  });
  return result;
}

export function executeCreateEscalation(
  payload: unknown,
  dataSource: JiraReadDataSource,
  escalationGateway: JiraEscalationGateway,
) {
  return executeCreateEscalationCore(payload, dataSource, escalationGateway);
}

export async function createEscalationAction(payload: unknown = {}, context: unknown = {}) {
  const issueKey = extractIssueKeyInput(payload);
  const confirmedProvided =
    Boolean(payload && typeof payload === 'object' && (payload as { confirmed?: unknown }).confirmed === true);
  const result = await executeCreateEscalation(
    payload,
    createAsUserJiraDataSource(),
    createAsUserJiraEscalationGateway(),
  );
  console.info('createEscalationAction completed', {
    hasContext: Boolean(context),
    issueKey: issueKey ?? 'missing',
    confirmedProvided,
    ok: result.ok,
    confirmationRequired: result.confirmationRequired,
    created: result.created,
    duplicatePrevented: result.duplicatePrevented,
    writePerformed: result.writePerformed,
    escalationIssueKey: 'escalationIssueKey' in result ? result.escalationIssueKey : null,
    errorType: 'errorType' in result ? result.errorType : null,
  });
  return result;
}
