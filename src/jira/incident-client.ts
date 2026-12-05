import api, { route } from '@forge/api';
import type { JiraCommentGateway, JiraExistingComment } from '../core/corrective-action-comment';
import { buildCommentAdfDocument } from '../core/escalation-draft';
import { extractAdfPlainText } from '../core/incident-intelligence/jira-adapter';
import { isBoundedJql } from '../core/jira-search';
import { parseIssueTypesResponse, type JiraIssueTypeInfo } from '../core/jira-discovery';
import type {
  JiraCandidateSearchResult,
  JiraReadDataSource,
  RawJiraIssue,
} from '../core/live-incident-service';
import type { RequestJiraLike } from './jira-discovery-client';

const CURRENT_ISSUE_FIELDS =
  'summary,description,status,labels,components,issuetype,created,project,issuelinks,subtasks';

export function formatJiraHttpError(error: unknown): string {
  if (error && typeof error === 'object') {
    const errObj = error as { name?: unknown; status?: unknown; code?: unknown; message?: unknown };
    if (errObj.name === 'NEEDS_AUTHENTICATION_ERR' || errObj.status === 401) {
      return 'Jira authorization is required for read:jira-work before reading incident data.';
    }
    if (errObj.status === 404 || errObj.code === 'DOWNSTREAM_NOT_FOUND') {
      return 'Jira issue not found (HTTP 404 DOWNSTREAM_NOT_FOUND). Verify the issue key exists on this site and that you have permission to view it.';
    }
    if (typeof errObj.message === 'string' && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }
  return 'Unexpected error communicating with Jira.';
}

async function readHttpFailure(response: {
  status: number;
  statusText: string;
  text: () => Promise<string>;
}, actionLabel: string): Promise<string> {
  if (response.status === 401) {
    return `${actionLabel} requires Jira authorization (HTTP 401).`;
  }
  if (response.status === 403) {
    return `${actionLabel} denied by your Jira permissions (HTTP 403).`;
  }
  if (response.status === 404) {
    return `${actionLabel} not found in Jira (HTTP 404 DOWNSTREAM_NOT_FOUND). Verify the issue key exists and is accessible.`;
  }
  if (response.status === 429) {
    return `Jira API rate limit reached during ${actionLabel} (HTTP 429). Please retry shortly.`;
  }

  try {
    const raw = await response.text();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { errorMessages?: unknown };
        if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
          return `${actionLabel} failed (HTTP ${response.status}): ${String(parsed.errorMessages[0])}`;
        }
      } catch {
        // Fallback to snippet
      }
      return `${actionLabel} failed (HTTP ${response.status}): ${raw.slice(0, 200)}`;
    }
  } catch {
    // Ignore body read error
  }
  return `${actionLabel} failed with HTTP ${response.status} ${response.statusText}`.trim();
}

function asIssue(raw: unknown): RawJiraIssue {
  if (!raw || typeof raw !== 'object' || typeof (raw as { key?: unknown }).key !== 'string') {
    throw new Error('Invalid Jira issue response: missing key.');
  }
  return raw as RawJiraIssue;
}

/**
 * Creates a request-scoped read-only Jira data source backed by api.asUser().
 * Caches issue types and fetched issues strictly within this single invocation instance
 * to avoid cross-user or cross-site data leakage.
 */
export function createAsUserJiraDataSource(
  requestJiraFn: RequestJiraLike = (url, options) => api.asUser().requestJira(url, options),
): JiraReadDataSource {
  const issueCache = new Map<string, RawJiraIssue>();
  let issueTypesCache: JiraIssueTypeInfo[] | null = null;

  async function getIssue(issueKey: string): Promise<RawJiraIssue> {
    const normalizedKey = issueKey.trim();
    if (!normalizedKey) {
      throw new Error('Jira issue key is required.');
    }

    const cached = issueCache.get(normalizedKey);
    if (cached) {
      return cached;
    }

    const response = await requestJiraFn(
      route`/rest/api/3/issue/${normalizedKey}?fields=${CURRENT_ISSUE_FIELDS}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, `fetching issue ${normalizedKey}`));
    }

    const parsed = asIssue(await response.json());
    issueCache.set(parsed.key, parsed);
    return parsed;
  }

  async function getIssueTypes(): Promise<JiraIssueTypeInfo[]> {
    if (issueTypesCache) {
      return issueTypesCache;
    }

    const response = await requestJiraFn(route`/rest/api/3/issuetype`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, 'loading Jira issue types'));
    }

    issueTypesCache = parseIssueTypesResponse(await response.json());
    return issueTypesCache;
  }

  async function searchIssues(options: {
    jql: string;
    fields: readonly string[];
    maxResults: number;
    maxPages: number;
  }): Promise<JiraCandidateSearchResult> {
    const trimmedJql = options.jql.trim();
    if (!isBoundedJql(trimmedJql)) {
      throw new Error('Jira search query must be bounded.');
    }

    const issues: RawJiraIssue[] = [];
    let nextPageToken: string | undefined;
    let pagesFetched = 0;
    let limitReached = false;

    for (let pageIndex = 0; pageIndex < options.maxPages; pageIndex += 1) {
      const body: Record<string, unknown> = {
        jql: trimmedJql,
        fields: [...options.fields],
        maxResults: options.maxResults,
      };
      if (nextPageToken) {
        body.nextPageToken = nextPageToken;
      }

      const response = await requestJiraFn(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw new Error(await readHttpFailure(response, 'searching historical incidents'));
      }

      pagesFetched += 1;
      const json = (await response.json()) as {
        issues?: unknown;
        nextPageToken?: unknown;
        isLast?: unknown;
      };
      if (!json || !Array.isArray(json.issues)) {
        throw new Error('Invalid Jira search response: missing issues array.');
      }

      for (const rawIssue of json.issues) {
        const issue = asIssue(rawIssue);
        issues.push(issue);
        issueCache.set(issue.key, issue);
      }

      const token =
        typeof json.nextPageToken === 'string' && json.nextPageToken.trim().length > 0
          ? json.nextPageToken.trim()
          : undefined;
      const isLast = json.isLast === true || !token;

      if (isLast) {
        limitReached = false;
        break;
      }

      nextPageToken = token;
      if (pageIndex === options.maxPages - 1) {
        limitReached = true;
      }
    }

    return {
      issues,
      pagesFetched,
      limitReached,
      jql: trimmedJql,
    };
  }

  async function fetchIssuesByKeys(
    keys: readonly string[],
    fields: readonly string[],
  ): Promise<ReadonlyMap<string, RawJiraIssue>> {
    const result = new Map<string, RawJiraIssue>();
    const missingKeys: string[] = [];

    for (const rawKey of keys) {
      const key = rawKey.trim();
      if (!key) continue;
      // Only reuse cached issue if it already includes assignee/duedate or fetch fresh batch
      const cached = issueCache.get(key);
      if (cached && cached.fields && 'assignee' in cached.fields && 'duedate' in cached.fields) {
        result.set(key, cached);
      } else if (!missingKeys.includes(key)) {
        missingKeys.push(key);
      }
    }

    // Batch via bounded JQL `issueKey in (...)` in chunks of up to 50 keys.
    const chunkSize = 50;
    for (let i = 0; i < missingKeys.length; i += chunkSize) {
      const chunk = missingKeys.slice(i, i + chunkSize);
      const keyList = chunk.map((k) => `"${k.replace(/"/g, '\\"')}"`).join(', ');
      const jql = `issueKey in (${keyList})`;

      const response = await requestJiraFn(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jql,
          fields: [...fields],
          maxResults: chunk.length,
        }),
      });

      if (!response.ok) {
        // Gracefully fall back if a single inaccessible key rejects batch query;
        // fallback per-key with best-effort user permission tolerance.
        for (const singleKey of chunk) {
          const singleResp = await requestJiraFn(
            route`/rest/api/3/issue/${singleKey}?fields=${fields.join(',')}`,
            {
              method: 'GET',
              headers: { Accept: 'application/json' },
            },
          );
          if (singleResp.ok) {
            const parsed = asIssue(await singleResp.json());
            result.set(parsed.key, parsed);
          }
        }
        continue;
      }

      const json = (await response.json()) as { issues?: unknown };
      if (Array.isArray(json.issues)) {
        for (const item of json.issues) {
          const parsed = asIssue(item);
          result.set(parsed.key, parsed);
        }
      }
    }

    return result;
  }

  return {
    getIssue,
    getIssueTypes,
    searchIssues,
    fetchIssuesByKeys,
  };
}

/**
 * Request-scoped comment gateway using api.asUser() for GET/POST /rest/api/3/issue/{key}/comment.
 */
export function createAsUserJiraCommentGateway(
  requestJiraFn: RequestJiraLike = (url, options) => api.asUser().requestJira(url, options),
): JiraCommentGateway {
  async function listComments(issueKey: string): Promise<readonly JiraExistingComment[]> {
    const normalizedKey = issueKey.trim();
    const response = await requestJiraFn(
      route`/rest/api/3/issue/${normalizedKey}/comment?maxResults=100`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, `reading comments on ${normalizedKey}`));
    }

    const json = (await response.json()) as {
      comments?: Array<{ id?: unknown; body?: unknown }>;
    };
    const items = Array.isArray(json?.comments) ? json.comments : [];
    return items.map((c, idx) => ({
      id: typeof c.id === 'string' ? c.id : String(c.id ?? idx),
      bodyText: extractAdfPlainText(c.body) ?? '',
    }));
  }

  async function addComment(issueKey: string, commentText: string): Promise<{ id: string }> {
    const normalizedKey = issueKey.trim();
    const response = await requestJiraFn(route`/rest/api/3/issue/${normalizedKey}/comment`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: buildCommentAdfDocument(commentText),
      }),
    });

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, `adding comment to ${normalizedKey}`));
    }

    const json = (await response.json()) as { id?: unknown };
    return {
      id: typeof json?.id === 'string' ? json.id : String(json?.id ?? 'created'),
    };
  }

  return {
    listComments,
    addComment,
  };
}
