import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { createFoundationStatus } from '../core/health';
import {
  BOUNDED_JQL_QUERY,
  buildJiraSearchRequest,
  JIRA_SEARCH_MAX_PAGES,
  JIRA_SEARCH_MAX_RESULTS,
  parseJiraSearchPage,
  summarizeJiraSearchPages,
  type ParsedJiraSearchPage,
} from '../core/jira-search';
import type {
  FoundationStatusResponse,
  IssuePanelContextPayload,
  IssuePanelContextResponse,
  JiraSearchProofResponse,
} from '../core/types';

const resolver = new Resolver();

function formatJiraApiError(error: unknown): string {
  if (error && typeof error === 'object') {
    const errObj = error as { name?: unknown; status?: unknown; message?: unknown };
    if (errObj.name === 'NEEDS_AUTHENTICATION_ERR' || errObj.status === 401) {
      return 'Jira authorization is required for read:jira-work before searching issues.';
    }
    if (typeof errObj.message === 'string' && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }
  return 'Unknown error querying Jira issues.';
}

async function readHttpErrorDetail(response: {
  status: number;
  statusText: string;
  text: () => Promise<string>;
}): Promise<string> {
  try {
    const rawText = await response.text();
    if (!rawText) {
      return `Jira search failed with HTTP ${response.status} ${response.statusText}`.trim();
    }
    try {
      const parsed = JSON.parse(rawText) as { errorMessages?: unknown };
      if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
        return `Jira search failed (HTTP ${response.status}): ${String(parsed.errorMessages[0])}`;
      }
    } catch {
      // Fall back to plain response body text when Jira returns non-JSON error output.
    }
    return `Jira search failed (HTTP ${response.status}): ${rawText.slice(0, 200)}`;
  } catch {
    return `Jira search failed with HTTP ${response.status} ${response.statusText}`.trim();
  }
}

resolver.define<Record<string, never>, FoundationStatusResponse>(
  'getFoundationStatus',
  async ({ context }): Promise<FoundationStatusResponse> => {
    try {
      console.info('getFoundationStatus invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
      });
      const data = createFoundationStatus('RemedyTrace');
      return { data };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading foundation status';
      console.error('getFoundationStatus failed:', message);
      return { error: message };
    }
  },
);

resolver.define<IssuePanelContextPayload, IssuePanelContextResponse>(
  'getIssuePanelContext',
  async ({ payload, context }): Promise<IssuePanelContextResponse> => {
    try {
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      console.info('getIssuePanelContext invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
        issueKey: issueKey || 'missing',
      });

      if (!issueKey) {
        return { error: 'Jira issue key is missing from request payload.' };
      }

      return { data: { issueKey } };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading issue panel context';
      console.error('getIssuePanelContext failed:', message);
      return { error: message };
    }
  },
);

resolver.define<Record<string, never>, JiraSearchProofResponse>(
  'searchRecentJiraIssues',
  async ({ context }): Promise<JiraSearchProofResponse> => {
    try {
      const pages: ParsedJiraSearchPage[] = [];
      let nextPageToken: string | undefined;

      for (let pageIndex = 0; pageIndex < JIRA_SEARCH_MAX_PAGES; pageIndex += 1) {
        const requestBody = buildJiraSearchRequest({
          jql: BOUNDED_JQL_QUERY,
          nextPageToken,
          maxResults: JIRA_SEARCH_MAX_RESULTS,
        });

        const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        });

        if (!response.ok) {
          const errorDetail = await readHttpErrorDetail(response);
          console.error('searchRecentJiraIssues HTTP error:', errorDetail);
          return { error: errorDetail };
        }

        const rawJson: unknown = await response.json();
        const parsedPage = parseJiraSearchPage(rawJson);
        pages.push(parsedPage);

        if (parsedPage.isLast || !parsedPage.nextPageToken) {
          break;
        }
        nextPageToken = parsedPage.nextPageToken;
      }

      const data = summarizeJiraSearchPages(pages, BOUNDED_JQL_QUERY);
      console.info('searchRecentJiraIssues invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
        pagesFetched: data.pagesFetched,
        loadedCount: data.loadedCount,
        limitReached: data.limitReached,
      });

      return { data };
    } catch (error) {
      const message = formatJiraApiError(error);
      console.error('searchRecentJiraIssues failed:', message);
      return { error: message };
    }
  },
);

export const handler = resolver.getDefinitions();
