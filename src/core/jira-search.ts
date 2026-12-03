import type {
  JiraIssuePreview,
  JiraSearchProofResult,
  JiraSearchRequestBody,
} from './types';

export const BOUNDED_JQL_QUERY = 'created >= -365d ORDER BY created DESC';
export const JIRA_SEARCH_FIELDS = [
  'summary',
  'status',
  'labels',
  'components',
  'issuetype',
  'created',
] as const;
export const JIRA_SEARCH_MAX_RESULTS = 20;
export const JIRA_SEARCH_MAX_PAGES = 2;
export const JIRA_PREVIEW_LIMIT = 5;

export interface ParsedJiraSearchPage {
  issues: JiraIssuePreview[];
  nextPageToken: string | undefined;
  isLast: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readNameField(value: unknown): string | null {
  const record = asRecord(value);
  return record ? readOptionalString(record.name) : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => readOptionalString(item))
    .filter((item): item is string => item !== null);
}

function readComponentNames(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => readNameField(item))
    .filter((name): name is string => name !== null);
}

/**
 * Ensures the JQL expression has at least one search restriction before any ORDER BY clause.
 */
export function isBoundedJql(jql: string): boolean {
  const trimmed = jql.trim();
  if (!trimmed) {
    return false;
  }
  return !/^order\s+by\b/i.test(trimmed);
}

/**
 * Builds a POST /rest/api/3/search/jql request payload with explicit fields and bounded JQL.
 */
export function buildJiraSearchRequest(options?: {
  jql?: string;
  nextPageToken?: string | null;
  maxResults?: number;
}): JiraSearchRequestBody {
  const jql = (options?.jql ?? BOUNDED_JQL_QUERY).trim();
  if (!isBoundedJql(jql)) {
    throw new Error('JQL query must include a search restriction (bounded JQL is required).');
  }

  const maxResults = options?.maxResults ?? JIRA_SEARCH_MAX_RESULTS;
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 5000) {
    throw new Error('maxResults must be an integer between 1 and 5000.');
  }

  const body: JiraSearchRequestBody = {
    jql,
    fields: [...JIRA_SEARCH_FIELDS],
    maxResults,
  };

  const token = readOptionalString(options?.nextPageToken);
  if (token) {
    body.nextPageToken = token;
  }

  return body;
}

/**
 * Parses a single POST /rest/api/3/search/jql page response.
 */
export function parseJiraSearchPage(raw: unknown): ParsedJiraSearchPage {
  const payload = asRecord(raw);
  if (!payload || !Array.isArray(payload.issues)) {
    throw new Error('Invalid Jira search response: expected an issues array.');
  }

  const issues: JiraIssuePreview[] = payload.issues.map((rawIssue, index) => {
    const issue = asRecord(rawIssue);
    if (!issue) {
      throw new Error(`Invalid Jira issue entry at index ${index}.`);
    }

    const id = readOptionalString(issue.id);
    const key = readOptionalString(issue.key);
    if (!id || !key) {
      throw new Error(`Jira issue at index ${index} is missing id or key (ensure fields were requested).`);
    }

    const fields = asRecord(issue.fields) ?? {};
    return {
      id,
      key,
      summary: readOptionalString(fields.summary) ?? '(No summary)',
      status: readNameField(fields.status),
      issueType: readNameField(fields.issuetype),
      labels: readStringArray(fields.labels),
      components: readComponentNames(fields.components),
      created: readOptionalString(fields.created),
    };
  });

  const nextPageToken = readOptionalString(payload.nextPageToken) ?? undefined;
  const isLast = payload.isLast === true || nextPageToken === undefined;

  return {
    issues,
    nextPageToken,
    isLast,
  };
}

/**
 * Aggregates up to the page cap into the preview summary shown on the global page.
 */
export function summarizeJiraSearchPages(
  pages: ParsedJiraSearchPage[],
  jql: string = BOUNDED_JQL_QUERY,
): JiraSearchProofResult {
  const allIssues = pages.flatMap((page) => page.issues);
  const lastPage = pages.length > 0 ? pages[pages.length - 1] : undefined;
  const limitReached = Boolean(
    pages.length >= JIRA_SEARCH_MAX_PAGES && lastPage && !lastPage.isLast && lastPage.nextPageToken,
  );

  return {
    loadedCount: allIssues.length,
    limitReached,
    pagesFetched: pages.length,
    jql,
    previewIssues: allIssues.slice(0, JIRA_PREVIEW_LIMIT),
  };
}
