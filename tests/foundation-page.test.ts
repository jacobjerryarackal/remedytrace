jest.mock('@forge/react', () => ({
  __esModule: true,
  Button: 'Button',
  Heading: 'Heading',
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

import { loadFoundationData } from '../src/frontend/foundation-page';
import type { FoundationStatusResponse } from '../src/core/types';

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
      timeoutMs: 500,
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
      timeoutMs: 500,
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
      timeoutMs: 500,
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
      timeoutMs: 500,
    });

    expect(result.state).toBe('error');
    expect(result.errorMessage).toBe('Bridge connection lost');
  });

  it('returns timeout state when resolver hangs past timeoutMs', async () => {
    const mockInvoke = jest.fn().mockImplementation(() => new Promise(() => {}));
    const mockGetContext = jest.fn().mockResolvedValue({});

    const result = await loadFoundationData({
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
      getContextFn: mockGetContext as unknown as typeof import('@forge/bridge').view.getContext,
      timeoutMs: 25,
    });

    expect(result.state).toBe('timeout');
    expect(result.status).toBeNull();
    expect(result.errorMessage).toContain('Timed out');
  });
});
