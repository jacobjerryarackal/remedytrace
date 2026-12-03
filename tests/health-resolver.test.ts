const mockDefinitions = new Map<string, (req: unknown) => Promise<unknown>>();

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
import type { FoundationStatusResponse, IssuePanelContextResponse } from '../src/core/types';

describe('health resolver', () => {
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
});
