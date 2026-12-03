const mockDefinitions = new Map<string, (req: unknown) => Promise<unknown>>();
const mockRequestJira = jest.fn();

jest.mock('@forge/api', () => ({
  __esModule: true,
  default: {
    asUser: () => ({
      requestJira: mockRequestJira,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, part, idx) => acc + part + (idx < values.length ? String(values[idx]) : ''), ''),
}));

jest.mock('@forge/resolver', () => {
  return jest.fn().mockImplementation(() => ({
    define: (key: string, fn: (req: unknown) => Promise<unknown>) => {
      mockDefinitions.set(key, fn);
    },
    getDefinitions: () => mockDefinitions,
  }));
});

import * as healthCore from '../src/core/health';
import '../src/resolvers/health-resolver';
import type {
  FoundationStatusResponse,
  IssuePanelContextResponse,
  JiraSearchProofResponse,
} from '../src/core/types';

describe('health resolver', () => {
  beforeEach(() => {
    mockRequestJira.mockReset();
  });

  it('registers getFoundationStatus and returns serializable core metadata', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const fn = mockDefinitions.get('getFoundationStatus');
    expect(fn).toBeDefined();

    const response = (await fn!({
      payload: {},
      context: { extension: { type: 'jira:globalPage' } },
    })) as FoundationStatusResponse;

    expect(response.error).toBeUndefined();
    expect(JSON.parse(JSON.stringify(response))).toEqual(response);
    expect(response.data).toEqual({
      appName: 'RemedyTrace',
      runtime: 'nodejs24.x',
      dashboardSurface: 'jira:globalPage',
      uiTechnology: 'ui-kit',
      coreIsolated: true,
      status: 'ready',
    });
    expect(infoSpy).toHaveBeenCalled();
    infoSpy.mockRestore();
  });

  it('returns error payload instead of throwing when core helper fails', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const spy = jest.spyOn(healthCore, 'createFoundationStatus').mockImplementation(() => {
      throw new Error('Core failure');
    });

    const fn = mockDefinitions.get('getFoundationStatus');
    const response = (await fn!({ payload: {}, context: {} })) as FoundationStatusResponse;

    expect(response.data).toBeUndefined();
    expect(response.error).toBe('Core failure');

    spy.mockRestore();
    errorSpy.mockRestore();
    infoSpy.mockRestore();
  });

  it('registers getIssuePanelContext and returns the issue key it receives', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const fn = mockDefinitions.get('getIssuePanelContext');
    expect(fn).toBeDefined();

    const response = (await fn!({
      payload: { issueKey: 'REM-42' },
      context: { extension: { type: 'jira:issuePanel' } },
    })) as IssuePanelContextResponse;

    expect(response.error).toBeUndefined();
    expect(JSON.parse(JSON.stringify(response))).toEqual(response);
    expect(response.data).toEqual({ issueKey: 'REM-42' });
    expect(infoSpy).toHaveBeenCalled();
    infoSpy.mockRestore();
  });

  it('returns error payload when getIssuePanelContext receives no issue key', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const fn = mockDefinitions.get('getIssuePanelContext');

    const response = (await fn!({
      payload: { issueKey: '   ' },
      context: { extension: { type: 'jira:issuePanel' } },
    })) as IssuePanelContextResponse;

    expect(response.data).toBeUndefined();
    expect(response.error).toBe('Jira issue key is missing from request payload.');
    infoSpy.mockRestore();
  });

  it('searches POST /rest/api/3/search/jql asUser and caps pagination at 2 pages', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    mockRequestJira
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          isLast: false,
          nextPageToken: 'page-2-token',
          issues: Array.from({ length: 20 }, (_, i) => ({
            id: String(i + 1),
            key: `MOBL-${i + 1}`,
            fields: { summary: `Issue ${i + 1}` },
          })),
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          isLast: false,
          nextPageToken: 'page-3-token',
          issues: Array.from({ length: 20 }, (_, i) => ({
            id: String(i + 21),
            key: `MOBL-${i + 21}`,
            fields: { summary: `Issue ${i + 21}` },
          })),
        }),
      });

    const fn = mockDefinitions.get('searchRecentJiraIssues');
    expect(fn).toBeDefined();

    const response = (await fn!({
      payload: {},
      context: { extension: { type: 'jira:globalPage' } },
    })) as JiraSearchProofResponse;

    expect(mockRequestJira).toHaveBeenCalledTimes(2);
    expect(mockRequestJira.mock.calls[0][0]).toBe('/rest/api/3/search/jql');
    expect(JSON.parse(mockRequestJira.mock.calls[1][1].body).nextPageToken).toBe('page-2-token');
    expect(response.error).toBeUndefined();
    expect(response.data?.loadedCount).toBe(40);
    expect(response.data?.limitReached).toBe(true);
    expect(response.data?.pagesFetched).toBe(2);
    expect(response.data?.previewIssues).toHaveLength(5);
    infoSpy.mockRestore();
  });

  it('returns readable error without throwing when asUser Jira search fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRequestJira.mockRejectedValueOnce({
      name: 'NEEDS_AUTHENTICATION_ERR',
      status: 401,
    });

    const fn = mockDefinitions.get('searchRecentJiraIssues');
    const response = (await fn!({
      payload: {},
      context: { extension: { type: 'jira:globalPage' } },
    })) as JiraSearchProofResponse;

    expect(response.data).toBeUndefined();
    expect(response.error).toContain('read:jira-work');
    errorSpy.mockRestore();
  });
});
