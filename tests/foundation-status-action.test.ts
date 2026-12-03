import fs from 'node:fs';
import path from 'node:path';
import * as healthCore from '../src/core/health';
import {
  FOUNDATION_MODULE_NAME,
  foundationStatusAction,
} from '../src/actions/foundation-status-action';

describe('foundationStatusAction (Rovo action)', () => {
  it('returns status, moduleName, and runtime using existing foundation logic', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

    const result = await foundationStatusAction(
      { context: { moduleKey: 'get_foundation_status', cloudId: 'cloud-1' } },
      { principal: { accountId: 'user-1' } },
    );

    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(result).toEqual({
      ok: true,
      status: 'ready',
      moduleName: FOUNDATION_MODULE_NAME,
      dashboardSurface: 'jira:globalPage',
      runtime: 'nodejs24.x',
      uiTechnology: 'ui-kit',
      appName: 'RemedyTrace',
    });
    expect(infoSpy).toHaveBeenCalledWith('foundationStatusAction invoked', {
      actionKey: 'get_foundation_status',
      hasPrincipal: true,
    });

    infoSpy.mockRestore();
  });

  it('handles unavailable status gracefully without throwing', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const spy = jest.spyOn(healthCore, 'createFoundationStatus').mockReturnValue({
      appName: 'RemedyTrace',
      runtime: 'nodejs24.x',
      dashboardSurface: 'jira:globalPage',
      uiTechnology: 'ui-kit',
      coreIsolated: true,
      status: 'error',
    });

    const result = await foundationStatusAction({}, {});

    expect(result).toEqual({
      ok: false,
      error: 'RemedyTrace foundation status is currently unavailable.',
    });

    spy.mockRestore();
    infoSpy.mockRestore();
  });

  it('returns structured error payload when foundation status helper throws', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const spy = jest.spyOn(healthCore, 'createFoundationStatus').mockImplementation(() => {
      throw new Error('Foundation service unavailable');
    });

    const result = await foundationStatusAction({}, {});

    expect(result).toEqual({
      ok: false,
      error: 'Foundation service unavailable',
    });
    expect(errorSpy).toHaveBeenCalledWith(
      'foundationStatusAction failed:',
      'Foundation service unavailable',
    );

    spy.mockRestore();
    errorSpy.mockRestore();
    infoSpy.mockRestore();
  });

  it('does not import @forge/api or make any Jira API calls', () => {
    const actionSource = fs.readFileSync(
      path.resolve(__dirname, '../src/actions/foundation-status-action.ts'),
      'utf8',
    );
    const coreSource = fs.readFileSync(
      path.resolve(__dirname, '../src/core/health.ts'),
      'utf8',
    );

    expect(actionSource).not.toMatch(/@forge\/api/);
    expect(actionSource).not.toMatch(/requestJira|requestConfluence|fetch\(/);
    expect(coreSource).not.toMatch(/@forge\//);
  });
});
