jest.mock('@forge/react', () => ({
  __esModule: true,
  Heading: 'Heading',
  Inline: 'Inline',
  Lozenge: 'Lozenge',
  SectionMessage: 'SectionMessage',
  Spinner: 'Spinner',
  Stack: 'Stack',
  Text: 'Text',
  useProductContext: jest.fn(),
}));

jest.mock('@forge/bridge', () => ({
  __esModule: true,
  invoke: jest.fn(),
}));

import { extractIssueKey, loadIssuePanelData } from '../src/frontend/issue-panel-view';
import type { IssuePanelContextResponse } from '../src/core/types';

describe('issue panel context and resolver loading', () => {
  it('extracts trimmed issue key from Jira product context', () => {
    expect(
      extractIssueKey({
        extension: {
          type: 'jira:issuePanel',
          issue: { key: ' REM-101 ' },
        },
      }),
    ).toBe('REM-101');
  });

  it('returns null when issue key is missing from context', () => {
    expect(extractIssueKey(undefined)).toBeNull();
    expect(extractIssueKey({})).toBeNull();
    expect(extractIssueKey({ extension: {} })).toBeNull();
    expect(extractIssueKey({ extension: { issue: { key: '   ' } } })).toBeNull();
  });

  it('returns missing-context state without calling invoke when issue key is absent', async () => {
    const mockInvoke = jest.fn();

    const result = await loadIssuePanelData(null, {
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });

    expect(mockInvoke).not.toHaveBeenCalled();
    expect(result.state).toBe('missing-context');
    expect(result.issueKey).toBeNull();
    expect(result.errorMessage).toContain('unavailable');
  });

  it('passes issue key to getIssuePanelContext and returns resolver issue key', async () => {
    const mockInvoke = jest.fn().mockResolvedValue({
      data: { issueKey: 'REM-101' },
    } satisfies IssuePanelContextResponse);

    const result = await loadIssuePanelData('REM-101', {
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });

    expect(mockInvoke).toHaveBeenCalledWith('getIssuePanelContext', { issueKey: 'REM-101' });
    expect(result.state).toBe('success');
    expect(result.issueKey).toBe('REM-101');
    expect(result.errorMessage).toBeNull();
  });

  it('handles wrapped body responses and resolver errors gracefully', async () => {
    const wrappedInvoke = jest.fn().mockResolvedValue({
      body: { data: { issueKey: 'REM-202' } },
    });
    const wrappedResult = await loadIssuePanelData('REM-202', {
      invokeFn: wrappedInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(wrappedResult.state).toBe('success');
    expect(wrappedResult.issueKey).toBe('REM-202');

    const errorPayloadInvoke = jest.fn().mockResolvedValue({
      error: 'Resolver validation failed',
    } satisfies IssuePanelContextResponse);
    const errorPayloadResult = await loadIssuePanelData('REM-202', {
      invokeFn: errorPayloadInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(errorPayloadResult.state).toBe('error');
    expect(errorPayloadResult.errorMessage).toBe('Resolver validation failed');

    const rejectedInvoke = jest.fn().mockRejectedValue(new Error('Network failure'));
    const rejectedResult = await loadIssuePanelData('REM-202', {
      invokeFn: rejectedInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(rejectedResult.state).toBe('error');
    expect(rejectedResult.errorMessage).toBe('Network failure');
  });
});
