jest.mock('@forge/react', () => ({
  __esModule: true,
  Button: 'Button',
  DynamicTable: 'DynamicTable',
  Heading: 'Heading',
  Inline: 'Inline',
  Link: 'Link',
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

import {
  extractIssueKey,
  loadIssueIncidentAnalysis,
  loadIssuePanelData,
} from '../src/frontend/issue-panel-view';
import type { IssuePanelContextResponse, LiveIssueAnalysisResponse } from '../src/core/types';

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

  it('loads live issue incident analysis via analyzeIssueIncident', async () => {
    const mockInvoke = jest.fn().mockResolvedValue({
      data: {
        assessment: {
          issueKey: 'ITS-6258',
          issueUrl: '/browse/ITS-6258',
          summary: 'API outage',
          issueType: '[System] Incident',
          status: 'Open',
          eligibility: {
            eligible: true,
            matchedBy: 'issue-type',
            reason: 'Eligible via Jira issue type "[System] Incident".',
            issueType: '[System] Incident',
            matchedLabels: [],
            warnings: [],
          },
          analysisStatus: 'no-historical-incidents',
          algorithmVersion: '2.0.0',
          searchWindowLabel: 'Last 365 days',
          evaluatedCandidateCount: 0,
          candidateLimitReached: false,
          nonCausationNote: 'Deterministic similarity score reflects shared text and metadata evidence.',
        },
        matches: [],
        noMatchExplanation: 'No other eligible historical incidents were found.',
        limitations: [],
      },
    } satisfies LiveIssueAnalysisResponse);

    const res = await loadIssueIncidentAnalysis('ITS-6258', {
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(mockInvoke).toHaveBeenCalledWith('analyzeIssueIncident', { issueKey: 'ITS-6258' });
    expect(res.state).toBe('success');
    expect(res.analysis?.assessment.issueKey).toBe('ITS-6258');
  });
});
