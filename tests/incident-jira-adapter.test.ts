import {
  extractAdfPlainText,
  INCIDENT_JIRA_SEARCH_FIELDS,
  mapJiraIssueToIncident,
} from '../src/core/incident-intelligence';

describe('Jira incident adapter and ADF extraction', () => {
  it('extracts plain text recursively from Atlassian Document Format JSON', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'HikariPool-1 exhausted' },
            { type: 'text', text: 'on pg_stat_activity.' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Timeout 30000ms' }],
                },
              ],
            },
          ],
        },
      ],
    };

    const text = extractAdfPlainText(adf);
    expect(text).toContain('HikariPool-1 exhausted on pg_stat_activity.');
    expect(text).toContain('Timeout 30000ms');
  });

  it('maps complete and incomplete Jira issues safely without inventing missing fields', () => {
    expect(INCIDENT_JIRA_SEARCH_FIELDS).toEqual([
      'summary',
      'description',
      'status',
      'labels',
      'components',
      'issuetype',
      'created',
      'project',
    ]);

    const sparse = mapJiraIssueToIncident({
      id: '10099',
      key: 'MOBL-99',
      fields: {
        summary: 'API gateway 504',
        description: null,
        labels: [],
        components: [],
      },
    });

    expect(sparse.key).toBe('MOBL-99');
    expect(sparse.description).toBeNull();
    expect(sparse.issueType).toBeNull();
    expect(sparse.components).toEqual([]);
    expect(sparse.labels).toEqual([]);
    expect(sparse.project).toBeNull();
    expect(sparse.metadata?.source).toBe('jira');
    expect(sparse.metadata?.isSyntheticFixture).toBe(false);
    expect(sparse.metadata?.isComplete).toBe(false);
    expect(sparse.metadata?.missingFields).toEqual([
      'description',
      'components',
      'labels',
      'issueType',
      'created',
      'project',
    ]);
  });

  it('throws on malformed Jira issue records lacking key', () => {
    expect(() => mapJiraIssueToIncident({ fields: {} })).toThrow('missing issue key');
  });
});
