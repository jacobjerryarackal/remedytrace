import api, { route } from '@forge/api';
import type { JiraCommentGateway, JiraExistingComment } from '../core/corrective-action-comment';
import {
  REMEDYTRACE_ESCALATION_PROPERTY_KEY,
  parseAllEscalationSignatures,
  type PersistedEscalationPropertyValue,
} from '../core/escalation-signature';
import type {
  EscalationCreateIssueInput,
  ExistingEscalationIssueMatch,
  JiraEscalationGateway,
} from '../core/escalation-issue';
import type { JiraIssueLinkTypeOption, ProjectIssueTypeOption } from '../core/sample-data-loader';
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
  'summary,description,status,labels,components,issuetype,created,project,issuelinks,subtasks,assignee';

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
      route`/rest/api/3/issue/${normalizedKey}?fields=${CURRENT_ISSUE_FIELDS}&properties=${REMEDYTRACE_ESCALATION_PROPERTY_KEY}`,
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
      const cached = issueCache.get(key);
      const hasAllRequestedFields =
        cached?.fields &&
        fields.every((field) => field in (cached.fields as Record<string, unknown>));
      if (cached && hasAllRequestedFields) {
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
        if (response.status === 401 || response.status === 429 || response.status >= 500) {
          throw new Error(await readHttpFailure(response, 'fetching linked Jira issues'));
        }
        // Gracefully fall back if a single inaccessible key rejects batch query;
        // fallback per-key with best-effort user permission tolerance for 403/404.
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
          } else if (
            singleResp.status === 401 ||
            singleResp.status === 429 ||
            singleResp.status >= 500
          ) {
            throw new Error(
              await readHttpFailure(singleResp, `fetching linked issue ${singleKey}`),
            );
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
      route`/rest/api/3/issue/${normalizedKey}/comment?orderBy=-created&maxResults=100`,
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

/**
 * Request-scoped escalation issue gateway using api.asUser() only after explicit UI confirmation.
 */
export function createAsUserJiraEscalationGateway(
  requestJiraFn: RequestJiraLike = (url, options) => api.asUser().requestJira(url, options),
): JiraEscalationGateway {
  async function getProjectIssueTypes(projectKey: string): Promise<readonly ProjectIssueTypeOption[]> {
    const normalizedProject = projectKey.trim().toUpperCase();
    const response = await requestJiraFn(
      route`/rest/api/3/issue/createmeta/${normalizedProject}/issuetypes?maxResults=50`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      if (response.status === 404) {
        const projResp = await requestJiraFn(
          route`/rest/api/3/project/${normalizedProject}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json' },
          },
        );
        if (!projResp.ok) {
          throw new Error(await readHttpFailure(projResp, `reading issue types for ${normalizedProject}`));
        }
        const projJson = (await projResp.json()) as {
          issueTypes?: Array<{ id?: unknown; name?: unknown; subtask?: unknown }>;
        };
        const projTypes = Array.isArray(projJson?.issueTypes) ? projJson.issueTypes : [];
        return projTypes
          .filter((t) => typeof t.id === 'string' && typeof t.name === 'string')
          .map((t) => ({
            id: String(t.id),
            name: String(t.name),
            subtask: Boolean(t.subtask),
          }));
      }
      throw new Error(await readHttpFailure(response, `reading issue types for ${normalizedProject}`));
    }

    const body = (await response.json()) as {
      issueTypes?: Array<{ id?: unknown; name?: unknown; subtask?: unknown }>;
      values?: Array<{ id?: unknown; name?: unknown; subtask?: unknown }>;
    };
    const list = Array.isArray(body?.issueTypes)
      ? body.issueTypes
      : Array.isArray(body?.values)
        ? body.values
        : [];
    return list
      .filter((t) => typeof t.id === 'string' && typeof t.name === 'string')
      .map((t) => ({
        id: String(t.id),
        name: String(t.name),
        subtask: Boolean(t.subtask),
      }));
  }

  async function getIssueLinkTypes(): Promise<readonly JiraIssueLinkTypeOption[]> {
    const response = await requestJiraFn(route`/rest/api/3/issueLinkType`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, 'reading Jira issue link types'));
    }

    const json = (await response.json()) as {
      issueLinkTypes?: Array<{ id?: unknown; name?: unknown; inward?: unknown; outward?: unknown }>;
    };
    const list = Array.isArray(json?.issueLinkTypes) ? json.issueLinkTypes : [];
    return list
      .filter((lt) => typeof lt.name === 'string')
      .map((lt) => ({
        id: typeof lt.id === 'string' ? lt.id : String(lt.id ?? lt.name),
        name: String(lt.name),
        inward: typeof lt.inward === 'string' ? lt.inward : 'relates to',
        outward: typeof lt.outward === 'string' ? lt.outward : 'relates to',
      }));
  }

  async function findExistingEscalation(options: {
    projectKey: string;
    signature: string;
    summary: string;
  }): Promise<ExistingEscalationIssueMatch | null> {
    const safeProject = options.projectKey.trim().toUpperCase().replace(/"/g, '\\"');
    const jql = `project = "${safeProject}" AND created >= -365d AND (labels = "remedytrace-escalation" OR summary ~ "Escalation") ORDER BY created DESC`;

    const response = await requestJiraFn(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        fields: ['summary', 'description', 'labels'],
        maxResults: 50,
      }),
    });

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, `checking existing escalations in ${safeProject}`));
    }

    const json = (await response.json()) as {
      issues?: Array<{
        key?: unknown;
        fields?: { summary?: unknown; description?: unknown };
      }>;
    };
    const issues = Array.isArray(json?.issues) ? json.issues : [];
    const targetSig = options.signature.trim().toUpperCase();

    for (const item of issues) {
      const key = typeof item?.key === 'string' ? item.key.trim() : '';
      if (!key) continue;
      const summary = typeof item.fields?.summary === 'string' ? item.fields.summary.trim() : '';
      const desc = extractAdfPlainText(item.fields?.description) ?? '';
      const parsedSigs = parseAllEscalationSignatures(desc);
      if (parsedSigs.some((s) => s.signature.toUpperCase() === targetSig)) {
        return { key, summary };
      }
    }

    return null;
  }

  async function createIssue(input: EscalationCreateIssueInput): Promise<{ key: string }> {
    const buildPayload = (includeLabels: boolean) => ({
      fields: {
        project: { key: input.projectKey },
        issuetype: { id: input.issueTypeId },
        summary: input.summary,
        description: buildCommentAdfDocument(input.description),
        ...(includeLabels && input.labels.length > 0 ? { labels: input.labels } : {}),
      },
    });

    const postIssue = async (includeLabels: boolean) =>
      requestJiraFn(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildPayload(includeLabels)),
      });

    let response = await postIssue(true);
    if (!response.ok && response.status === 400 && input.labels.length > 0) {
      const errBody = await response.text();
      if (errBody.toLowerCase().includes('labels')) {
        response = await postIssue(false);
      } else {
        throw new Error(`creating escalation issue failed (HTTP 400): ${errBody.slice(0, 200)}`);
      }
    }

    if (!response.ok) {
      throw new Error(await readHttpFailure(response, 'creating escalation issue'));
    }

    const json = (await response.json()) as { key?: unknown };
    const createdKey = typeof json?.key === 'string' ? json.key.trim() : '';
    if (!createdKey) {
      throw new Error('Jira created escalation issue but did not return an issue key.');
    }
    return { key: createdKey };
  }

  async function createIssueLink(options: {
    linkTypeName: string;
    inwardIssueKey: string;
    outwardIssueKey: string;
  }): Promise<void> {
    const response = await requestJiraFn(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: { name: options.linkTypeName },
        inwardIssue: { key: options.inwardIssueKey },
        outwardIssue: { key: options.outwardIssueKey },
      }),
    });

    if (!response.ok) {
      throw new Error(
        await readHttpFailure(
          response,
          `linking ${options.outwardIssueKey} to ${options.inwardIssueKey}`,
        ),
      );
    }
  }

  async function recordEscalationProperty(options: {
    incidentIssueKey: string;
    propertyValue: PersistedEscalationPropertyValue;
  }): Promise<void> {
    const normalizedIncident = options.incidentIssueKey.trim().toUpperCase();
    const response = await requestJiraFn(
      route`/rest/api/3/issue/${normalizedIncident}/properties/${REMEDYTRACE_ESCALATION_PROPERTY_KEY}`,
      {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(options.propertyValue),
      },
    );

    if (!response.ok) {
      throw new Error(
        await readHttpFailure(
          response,
          `recording escalation metadata property on ${normalizedIncident}`,
        ),
      );
    }
  }

  return {
    getProjectIssueTypes,
    getIssueLinkTypes,
    findExistingEscalation,
    createIssue,
    createIssueLink,
    recordEscalationProperty,
  };
}
