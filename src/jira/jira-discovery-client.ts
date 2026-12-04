import api, { route } from '@forge/api';
import {
  buildDiscoverySearchRequest,
  DISCOVERY_MAX_PAGES,
  DISCOVERY_MOBL_JQL,
  DISCOVERY_SITE_RECENT_JQL,
  extractSingleIssueDiagnosticCheck,
  parseDiscoverySearchPage,
  parseIssueTypesResponse,
  summarizeJiraDiscovery,
  type DiscoveryIssueRecord,
  type DiscoverySingleIssueCheck,
  type JiraDiscoveryReport,
} from '../core/jira-discovery';

export interface RequestJiraLike {
  (
    url: ReturnType<typeof route>,
    options?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ): Promise<{
    ok: boolean;
    status: number;
    statusText: string;
    json: () => Promise<unknown>;
    text: () => Promise<string>;
  }>;
}

async function readErrorBody(response: {
  status: number;
  statusText: string;
  text: () => Promise<string>;
}): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) {
      return `HTTP ${response.status} ${response.statusText}`.trim();
    }
    try {
      const parsed = JSON.parse(raw) as { errorMessages?: unknown };
      if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
        return `HTTP ${response.status}: ${String(parsed.errorMessages[0])}`;
      }
    } catch {
      // Ignore JSON parse fallback
    }
    return `HTTP ${response.status}: ${raw.slice(0, 200)}`;
  } catch {
    return `HTTP ${response.status} ${response.statusText}`.trim();
  }
}

async function fetchBoundedDiscoveryIssues(
  requestJiraFn: RequestJiraLike,
  jql: string,
): Promise<{ issues: DiscoveryIssueRecord[]; limitReached: boolean }> {
  const issues: DiscoveryIssueRecord[] = [];
  let nextPageToken: string | undefined;
  let limitReached = false;

  for (let page = 0; page < DISCOVERY_MAX_PAGES; page += 1) {
    const payload = buildDiscoverySearchRequest({ jql, nextPageToken });
    const response = await requestJiraFn(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const detail = await readErrorBody(response);
      throw new Error(`Jira search failed for "${jql}": ${detail}`);
    }

    const rawJson = await response.json();
    const parsed = parseDiscoverySearchPage(rawJson);
    issues.push(...parsed.issues);

    if (parsed.isLast || !parsed.nextPageToken) {
      limitReached = false;
      break;
    }

    nextPageToken = parsed.nextPageToken;
    if (page === DISCOVERY_MAX_PAGES - 1) {
      limitReached = true;
    }
  }

  return { issues, limitReached };
}

function selectRepresentativeKeysForGetIssue(
  moblIssues: readonly DiscoveryIssueRecord[],
  siteRecentIssues: readonly DiscoveryIssueRecord[],
): string[] {
  const candidates: string[] = [];
  const all = [...moblIssues, ...siteRecentIssues];

  // Prioritize any linked/subtask issue or MOBL-57, then first recent issues up to 3 total.
  const prioritized = [
    ...all.filter((i) => i.links.length > 0 || i.subtaskKeys.length > 0),
    ...all.filter((i) => i.key === 'MOBL-57'),
    ...all,
  ];

  for (const item of prioritized) {
    if (!candidates.includes(item.key)) {
      candidates.push(item.key);
    }
    if (candidates.length >= 3) {
      break;
    }
  }

  return candidates;
}

/**
 * Performs read-only authenticated Jira discovery via GET /rest/api/3/issuetype,
 * bounded POST /rest/api/3/search/jql, and GET /rest/api/3/issue/{key}.
 */
export async function runReadOnlyJiraDiscovery(
  requestJiraFn: RequestJiraLike = (url, options) => api.asUser().requestJira(url, options),
): Promise<JiraDiscoveryReport> {
  // 1. Inspect available Jira issue types
  const typesResponse = await requestJiraFn(route`/rest/api/3/issuetype`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!typesResponse.ok) {
    const detail = await readErrorBody(typesResponse);
    throw new Error(`Failed to fetch Jira issue types: ${detail}`);
  }
  const availableIssueTypes = parseIssueTypesResponse(await typesResponse.json());

  // 2. Inspect recent issues in MOBL project (may be empty if site has no MOBL project)
  let moblResult: { issues: DiscoveryIssueRecord[]; limitReached: boolean } = {
    issues: [],
    limitReached: false,
  };
  try {
    moblResult = await fetchBoundedDiscoveryIssues(requestJiraFn, DISCOVERY_MOBL_JQL);
  } catch (err) {
    console.warn(
      'Discovery query for MOBL returned error (continuing with site-wide query):',
      err instanceof Error ? err.message : String(err),
    );
  }

  // 3. Inspect recent issues across accessible projects (bounded 365d, capped)
  const siteRecentResult = await fetchBoundedDiscoveryIssues(requestJiraFn, DISCOVERY_SITE_RECENT_JQL);

  // 4. Inspect up to 3 representative issues via GET /rest/api/3/issue/{issueIdOrKey}
  const sampleKeys = selectRepresentativeKeysForGetIssue(
    moblResult.issues,
    siteRecentResult.issues,
  );
  const sampledSingleIssues: DiscoverySingleIssueCheck[] = [];
  const fieldsQuery = 'summary,status,issuetype,labels,components,created,description,issuelinks,subtasks,assignee,duedate';

  for (const issueKey of sampleKeys) {
    const issueResp = await requestJiraFn(
      route`/rest/api/3/issue/${issueKey}?fields=${fieldsQuery}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );
    if (issueResp.ok) {
      sampledSingleIssues.push(extractSingleIssueDiagnosticCheck(await issueResp.json()));
    }
  }

  return summarizeJiraDiscovery({
    availableIssueTypes,
    moblIssues: moblResult.issues,
    moblLimitReached: moblResult.limitReached,
    siteRecentIssues: siteRecentResult.issues,
    siteRecentLimitReached: siteRecentResult.limitReached,
    sampledSingleIssues,
  });
}
