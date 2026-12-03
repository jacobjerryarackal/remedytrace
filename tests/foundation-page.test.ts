jest.mock('@forge/react', () => ({
  __esModule: true,
  Inline: 'Inline',
  Lozenge: 'Lozenge',
  SectionMessage: 'SectionMessage',
  Spinner: 'Spinner',
  Stack: 'Stack',
  Text: 'Text',
}));

jest.mock('@forge/bridge', () => ({
  __esModule: true,
  invoke: jest.fn(),
  view: { getContext: jest.fn() },
}));

import {
  formatLoadedIssuesLabel,
  loadFoundationData,
  loadJiraSearchProof,
} from '../src/frontend/foundation-page';
import type { FoundationStatusResponse, JiraSearchProofResponse } from '../src/core/types';

describe('loadFoundationData state transitions', () => {
  it('returns success state when resolver returns status data', async () => {
    const mockInvoke = jest.fn().mockResolvedValue({
      data: {
        appName: 'RemedyTrace',
        runtime: 'nodejs24.x',
        dashboardSurface: 'jira:globalPage',
        uiTechnology: 'ui-kit',
        coreIsolated: true,
        status: 'ready',
      },
    } satisfies FoundationStatusResponse);
    const mockGetContext = jest.fn().mockResolvedValue({
      moduleKey: 'remedytrace-global-page',
    });

    const result = await loadFoundationData({
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
      getContextFn: mockGetContext as unknown as typeof import('@forge/bridge').view.getContext,
    });

    expect(result.state).toBe('success');
    expect(result.moduleKey).toBe('remedytrace-global-page');
    expect(result.status?.status).toBe('ready');
    expect(result.errorMessage).toBeNull();
  });

  it('unwraps InvokeResponseWithMetadata body when present', async () => {
    const mockInvoke = jest.fn().mockResolvedValue({
      body: {
        data: {
          appName: 'RemedyTrace',
          runtime: 'nodejs24.x',
          dashboardSurface: 'jira:globalPage',
          uiTechnology: 'ui-kit',
          coreIsolated: true,
          status: 'ready',
        },
      },
    });
    const mockGetContext = jest.fn().mockRejectedValue(new Error('context unavailable'));

    const result = await loadFoundationData({
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
      getContextFn: mockGetContext as unknown as typeof import('@forge/bridge').view.getContext,
    });

    expect(result.state).toBe('success');
    expect(result.moduleKey).toBe('remedytrace-global-page');
    expect(result.status?.runtime).toBe('nodejs24.x');
  });

  it('returns error state when resolver returns an error payload', async () => {
    const mockInvoke = jest.fn().mockResolvedValue({
      error: 'Simulated resolver error',
    } satisfies FoundationStatusResponse);
    const mockGetContext = jest.fn().mockResolvedValue({});

    const result = await loadFoundationData({
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
      getContextFn: mockGetContext as unknown as typeof import('@forge/bridge').view.getContext,
    });

    expect(result.state).toBe('error');
    expect(result.status).toBeNull();
    expect(result.errorMessage).toBe('Simulated resolver error');
  });

  it('returns error state when invoke rejects', async () => {
    const mockInvoke = jest.fn().mockRejectedValue(new Error('Bridge connection lost'));
    const mockGetContext = jest.fn().mockResolvedValue({});

    const result = await loadFoundationData({
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
      getContextFn: mockGetContext as unknown as typeof import('@forge/bridge').view.getContext,
    });

    expect(result.state).toBe('error');
    expect(result.errorMessage).toBe('Bridge connection lost');
  });
});

describe('loadJiraSearchProof and loaded label formatting', () => {
  it('formats loaded count labels without implying total count', () => {
    expect(formatLoadedIssuesLabel({ loadedCount: 0, limitReached: false })).toBe('0 issues loaded');
    expect(formatLoadedIssuesLabel({ loadedCount: 14, limitReached: false })).toBe('14 issues loaded');
    expect(formatLoadedIssuesLabel({ loadedCount: 40, limitReached: true })).toBe(
      '40 issues loaded (limit reached)',
    );
  });

  it('loads search proof issues and handles empty or error responses', async () => {
    const successInvoke = jest.fn().mockResolvedValue({
      data: {
        loadedCount: 2,
        limitReached: false,
        pagesFetched: 1,
        jql: 'created >= -365d ORDER BY created DESC',
        previewIssues: [
          {
            id: '1',
            key: 'MOBL-57',
            summary: 'Example issue',
            status: 'Open',
            issueType: 'Task',
            labels: [],
            components: [],
            created: '2026-12-01T00:00:00.000Z',
          },
        ],
      },
    } satisfies JiraSearchProofResponse);

    const successResult = await loadJiraSearchProof({
      invokeFn: successInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(successResult.state).toBe('success');
    expect(successResult.searchResult?.loadedCount).toBe(2);

    const errorInvoke = jest.fn().mockResolvedValue({
      error: 'Jira search failed (HTTP 400): Unbounded JQL',
    } satisfies JiraSearchProofResponse);
    const errorResult = await loadJiraSearchProof({
      invokeFn: errorInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(errorResult.state).toBe('error');
    expect(errorResult.errorMessage).toContain('HTTP 400');
  });
});
