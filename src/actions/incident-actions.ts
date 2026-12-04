import {
  executeFindSimilarIncidents as executeFindCore,
  executeGetLinkedCorrectiveActions as executeActionsCore,
  executeSummarizeRemediationEvidence as executeSummaryCore,
  extractIssueKeyInput,
} from '../core/rovo-actions-core';
import type { JiraReadDataSource } from '../core/live-incident-service';
import {
  createAsUserJiraDataSource,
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
