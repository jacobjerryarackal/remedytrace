import {
  BOUNDED_JQL_QUERY,
  buildJiraSearchRequest,
  isBoundedJql,
  JIRA_PREVIEW_LIMIT,
  JIRA_SEARCH_FIELDS,
  JIRA_SEARCH_MAX_RESULTS,
  parseJiraSearchPage,
  summarizeJiraSearchPages,
} from '../src/core/jira-search';

describe('JQL request builder and response parser', () => {
  it('validates bounded vs unbounded JQL queries', () => {
    expect(isBoundedJql('created >= -365d ORDER BY created DESC')).toBe(true);
    expect(isBoundedJql('project = MOBL ORDER BY key DESC')).toBe(true);
    expect(isBoundedJql('')).toBe(false);
    expect(isBoundedJql('   ')).toBe(false);
    expect(isBoundedJql('ORDER BY created DESC')).toBe(false);
    expect(isBoundedJql('order by key asc')).toBe(false);
  });

  it('builds a bounded POST /rest/api/3/search/jql payload with explicit fields', () => {
    const firstPage = buildJiraSearchRequest();
    expect(firstPage).toEqual({
      jql: BOUNDED_JQL_QUERY,
      fields: [...JIRA_SEARCH_FIELDS],
      maxResults: JIRA_SEARCH_MAX_RESULTS,
    });
    expect(firstPage).not.toHaveProperty('nextPageToken');

    const secondPage = buildJiraSearchRequest({ nextPageToken: '  token-page-2  ' });
    expect(secondPage.nextPageToken).toBe('token-page-2');
  });

  it('throws on unbounded JQL or invalid maxResults', () => {
    expect(() => buildJiraSearchRequest({ jql: 'ORDER BY created DESC' })).toThrow('bounded');
    expect(() => buildJiraSearchRequest({ maxResults: 0 })).toThrow('maxResults');
  });

  it('parses issue fields and pagination tokens accurately', () => {
    const pageWithMore = parseJiraSearchPage({
      isLast: false,
      nextPageToken: 'abc-123',
      issues: [
        {
          id: '10057',
          key: 'MOBL-57',
          fields: {
            summary: 'Checkout timeout under burst load',
            status: { name: 'In Progress' },
            issuetype: { name: 'Bug' },
            labels: ['incident', 'checkout'],
            components: [{ name: 'checkout-api' }],
            created: '2026-12-01T10:00:00.000+0000',
          },
        },
        {
          id: '10058',
          key: 'MOBL-58',
          fields: {},
        },
      ],
    });

    expect(pageWithMore.isLast).toBe(false);
    expect(pageWithMore.nextPageToken).toBe('abc-123');
    expect(pageWithMore.issues).toEqual([
      {
        id: '10057',
        key: 'MOBL-57',
        summary: 'Checkout timeout under burst load',
        status: 'In Progress',
        issueType: 'Bug',
        labels: ['incident', 'checkout'],
        components: ['checkout-api'],
        created: '2026-12-01T10:00:00.000+0000',
      },
      {
        id: '10058',
        key: 'MOBL-58',
        summary: '(No summary)',
        status: null,
        issueType: null,
        labels: [],
        components: [],
        created: null,
      },
    ]);

    const finalPage = parseJiraSearchPage({ issues: [], isLast: true });
    expect(finalPage.isLast).toBe(true);
    expect(finalPage.nextPageToken).toBeUndefined();
    expect(finalPage.issues).toEqual([]);
  });

  it('summarizes loaded issues with preview limit and cap indicator', () => {
    const makeIssues = (start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: String(start + idx),
        key: `MOBL-${start + idx}`,
        summary: `Issue ${start + idx}`,
        status: 'Open',
        issueType: 'Task',
        labels: [],
        components: [],
        created: '2026-12-01T00:00:00.000Z',
      }));

    const underCap = summarizeJiraSearchPages([
      { issues: makeIssues(1, 7), nextPageToken: undefined, isLast: true },
    ]);
    expect(underCap.loadedCount).toBe(7);
    expect(underCap.limitReached).toBe(false);
    expect(underCap.pagesFetched).toBe(1);
    expect(underCap.previewIssues).toHaveLength(JIRA_PREVIEW_LIMIT);
    expect(underCap.previewIssues.map((i) => i.key)).toEqual([
      'MOBL-1',
      'MOBL-2',
      'MOBL-3',
      'MOBL-4',
      'MOBL-5',
    ]);

    const atCapWithMore = summarizeJiraSearchPages([
      { issues: makeIssues(1, 20), nextPageToken: 'p2', isLast: false },
      { issues: makeIssues(21, 20), nextPageToken: 'p3', isLast: false },
    ]);
    expect(atCapWithMore.loadedCount).toBe(40);
    expect(atCapWithMore.limitReached).toBe(true);
    expect(atCapWithMore.pagesFetched).toBe(2);
    expect(atCapWithMore.previewIssues).toHaveLength(5);
  });
});
