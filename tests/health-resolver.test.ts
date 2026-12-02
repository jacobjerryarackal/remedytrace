const mockDefinitions = new Map<string, (req: unknown) => Promise<unknown>>();

jest.mock('@forge/resolver', () => {
  return jest.fn().mockImplementation(() => ({
    define: (key: string, fn: (req: unknown) => Promise<unknown>) => {
      mockDefinitions.set(key, fn);
    },
    getDefinitions: () => mockDefinitions,
  }));
});

import '../src/resolvers/health-resolver';
import type { FoundationStatusResponse } from '../src/core/types';

describe('health resolver', () => {
  it('registers getFoundationStatus and returns ready core metadata', async () => {
    const fn = mockDefinitions.get('getFoundationStatus');
    expect(fn).toBeDefined();

    const response = (await fn!({ payload: {}, context: {} })) as FoundationStatusResponse;

    expect(response.error).toBeUndefined();
    expect(response.data).toEqual({
      appName: 'RemedyTrace',
      runtime: 'nodejs24.x',
      dashboardSurface: 'jira:globalPage',
      uiTechnology: 'ui-kit',
      coreIsolated: true,
      status: 'ready',
    });
  });
});
