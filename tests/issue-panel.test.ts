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
  router: {
    navigate: jest.fn(),
  },
}));

import {
  extractIssueKey,
  findUnfinishedWarning,
  isPermissionDeniedError,
  loadIssueIncidentAnalysis,
  loadIssuePanelData,
  openFullRemedyTraceView,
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

  it('classifies permission errors distinctly from generic API errors', async () => {
    const permInvoke = jest.fn().mockResolvedValue({
      error: 'Fetching issue MOBL-75 denied by your Jira permissions (HTTP 403).',
    } satisfies LiveIssueAnalysisResponse);

    const permRes = await loadIssueIncidentAnalysis('MOBL-75', {
      invokeFn: permInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(permRes.state).toBe('permission-denied');
    expect(isPermissionDeniedError(permRes.errorMessage!)).toBe(true);

    const apiErrInvoke = jest.fn().mockRejectedValue(new Error('Upstream timeout 504'));
    const apiRes = await loadIssueIncidentAnalysis('MOBL-75', {
      invokeFn: apiErrInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(apiRes.state).toBe('error');
  });

  it('formats unfinished corrective action warning cleanly with owner and days open', () => {
    const warning = findUnfinishedWarning(
      [
        {
          historicalIssueKey: 'MOBL-10',
          historicalIssueUrl: '/browse/MOBL-10',
          summary: '[DEMO] HikariPool-1 starvation',
          status: 'Resolved',
          created: '2026-09-12T00:00:00.000Z',
          score: 0.4964,
          tier: 'Possible',
          evidence: {
            signals: [],
            contributingFields: ['components'],
            missingDataLimitations: [],
          },
          explanation: {
            headline: 'Possible match',
            reasons: ['Same component checkout-api'],
            limitations: [],
          },
          correctiveActions: [
            {
              issueKey: 'MOBL-42',
              issueUrl: '/browse/MOBL-42',
              summary: '[DEMO] Enforce Postgres idle timeout',
              status: 'Open',
              statusCategory: 'To Do',
              classification: 'Open',
              classificationBasis: 'explicit-label',
              isUnfinished: true,
              isOverdue: true,
              assignee: null,
              dueDate: '2026-10-01',
              created: '2026-11-25T00:00:00.000Z',
              relationshipType: 'is blocked by',
              linkedHistoricalIncidentKey: 'MOBL-10',
            },
          ],
          correctiveActionsMessage: '1 linked action',
          inaccessibleLinkedKeys: [],
        },
      ],
      '2026-12-05T00:00:00.000Z',
    );

    expect(warning).toContain('MOBL-10');
    expect(warning).toContain('MOBL-42');
    expect(warning).toContain('Enforce Postgres idle timeout');
    expect(warning).not.toContain('[DEMO]');
    expect(warning).toContain('Unassigned');
    expect(warning).toContain('10d open');
    expect(warning).toContain('Overdue');
    expect(warning).not.toContain('(simulated)');

    const simWarning = findUnfinishedWarning(
      [
        {
          historicalIssueKey: 'MOBL-10',
          historicalIssueUrl: '/browse/MOBL-10',
          summary: '[DEMO] HikariPool-1 starvation',
          status: 'Done',
          created: '2026-12-05T00:00:00.000Z',
          simulatedOccurredAt: '2026-09-12T00:00:00.000Z',
          score: 0.4964,
          tier: 'Possible',
          evidence: {
            signals: [],
            contributingFields: ['components'],
            missingDataLimitations: [],
          },
          explanation: {
            headline: 'Possible match',
            reasons: ['Same component checkout-api'],
            limitations: [],
          },
          correctiveActions: [
            {
              issueKey: 'MOBL-42',
              issueUrl: '/browse/MOBL-42',
              summary: '[DEMO] Enforce Postgres idle timeout',
              status: 'Open',
              statusCategory: 'To Do',
              classification: 'Open',
              classificationBasis: 'explicit-label',
              isUnfinished: true,
              isOverdue: true,
              assignee: null,
              dueDate: '2026-10-01',
              created: '2026-12-05T00:00:00.000Z',
              simulatedOpenedAt: '2026-11-25T00:00:00.000Z',
              isSimulatedChronology: true,
              isDueDateSimulated: true,
              ageDays: 10,
              relationshipType: 'is blocked by',
              linkedHistoricalIncidentKey: 'MOBL-10',
            },
          ],
          correctiveActionsMessage: '1 linked action',
          inaccessibleLinkedKeys: [],
        },
      ],
      '2026-12-05T00:00:00.000Z',
    );
    expect(simWarning).toContain('10d open (simulated)');
  });

  it('navigates to RemedyTrace full view via router module navigation', async () => {
    const { router } = await import('@forge/bridge');
    await openFullRemedyTraceView('MOBL-75');
    expect(router.navigate).toHaveBeenCalledWith({
      target: 'module',
      moduleKey: 'remedytrace-global-page',
      path: '/incidents/MOBL-75',
    });
  });
});
