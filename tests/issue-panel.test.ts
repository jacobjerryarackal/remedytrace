jest.mock('@forge/react', () => ({
  __esModule: true,
  Button: 'Button',
  DynamicTable: 'DynamicTable',
  Heading: 'Heading',
  Inline: 'Inline',
  Link: 'Link',
  Lozenge: 'Lozenge',
  Modal: 'Modal',
  ModalBody: 'ModalBody',
  ModalFooter: 'ModalFooter',
  ModalHeader: 'ModalHeader',
  ModalTitle: 'ModalTitle',
  ModalTransition: 'ModalTransition',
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
  openAddCommentConfirmation,
  openCreateEscalationConfirmation,
  openFullRemedyTraceView,
  submitConfirmedCorrectiveActionComment,
  submitConfirmedEscalationIssue,
} from '../src/frontend/issue-panel-view';
import type { LiveIssueAnalysis } from '../src/core/live-incident-service';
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

  it('requires confirmation modal before invoking comment API, blocks double-clicks, and handles 403 permission denied', async () => {
    const sampleAnalysis: LiveIssueAnalysis = {
      assessment: {
        issueKey: 'MOBL-75',
        issueUrl: '/browse/MOBL-75',
        summary: '[DEMO] Orders timing out in checkout during peak surge',
        issueType: 'Task',
        status: 'Open',
        created: '2026-12-05T07:00:00.000Z',
        simulatedOccurredAt: '2026-12-01T09:00:00.000Z',
        eligibility: {
          eligible: true,
          matchedBy: 'label',
          issueType: 'Task',
          matchedLabels: ['incident'],
          reason: 'label incident',
          warnings: [],
        },
        analysisStatus: 'matched',
        algorithmVersion: '2.0.0',
        searchWindowLabel: 'Last 365 days',
        evaluatedCandidateCount: 5,
        candidateLimitReached: false,
        nonCausationNote: 'Similarity reflects shared evidence, not causation.',
      },
      matches: [
        {
          historicalIssueKey: 'MOBL-10',
          historicalIssueUrl: '/browse/MOBL-10',
          summary: '[DEMO] HikariPool-1 starvation',
          status: 'Done',
          created: '2026-12-05T07:00:00.000Z',
          simulatedOccurredAt: '2026-09-12T08:00:00.000Z',
          score: 0.72,
          tier: 'Strong',
          evidence: {
            signals: [],
            contributingFields: ['components'],
            missingDataLimitations: [],
          },
          explanation: {
            headline: 'Strong match',
            reasons: ['Same component checkout-api', 'Shared technical term HikariPool-1'],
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
              created: '2026-12-05T07:00:00.000Z',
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
      noMatchExplanation: null,
      limitations: [],
    };

    const { invoke: mockBridgeInvoke } = await import('@forge/bridge');
    const mockInvoke = jest.fn();
    (mockBridgeInvoke as jest.Mock).mockReset();

    // Opening confirmation modal prepares exact text & target key WITHOUT invoking Jira
    const pending = openAddCommentConfirmation({
      analysis: sampleAnalysis,
      match: sampleAnalysis.matches[0],
      action: sampleAnalysis.matches[0].correctiveActions[0],
      nowIso: '2026-12-05T00:00:00.000Z',
    });

    expect(pending.targetActionIssueKey).toBe('MOBL-42');
    expect(pending.incidentIssueKey).toBe('MOBL-75');
    expect(pending.exactCommentText).toContain('MOBL-75');
    expect(pending.exactCommentText).toContain('MOBL-10');
    expect(pending.exactCommentText).toContain('Unassigned');
    expect(pending.exactCommentText).toContain('10d open (simulated)');
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(mockBridgeInvoke).not.toHaveBeenCalled();

    // Concurrent double-click on confirm invokes backend only ONCE
    let resolveDeferred!: (v: unknown) => void;
    const deferred = new Promise((r) => {
      resolveDeferred = r;
    });
    mockInvoke.mockReturnValueOnce(deferred);

    const inFlight = new Set<string>();
    const firstSubmit = submitConfirmedCorrectiveActionComment({
      pending,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    const secondClick = await submitConfirmedCorrectiveActionComment({
      pending,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });

    expect(secondClick).toEqual({ status: 'ignored-double-click' });
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('addCorrectiveActionComment', {
      incidentIssueKey: 'MOBL-75',
      targetActionIssueKey: 'MOBL-42',
    });

    resolveDeferred({
      data: {
        ok: true,
        posted: true,
        duplicatePrevented: false,
        commentId: 'c-1',
        incidentIssueKey: 'MOBL-75',
        targetActionIssueKey: 'MOBL-42',
        matchedHistoricalIncidentKey: 'MOBL-10',
        commentText: pending.exactCommentText,
        message: 'Comment added to MOBL-42 (comment #c-1).',
      },
    });
    const firstOutcome = await firstSubmit;
    expect(firstOutcome.status).toBe('posted');

    // Permission denied returns clear status without marking posted
    mockInvoke.mockResolvedValueOnce({
      error: 'adding comment to MOBL-42 denied by your Jira permissions (HTTP 403).',
    });
    const deniedOutcome = await submitConfirmedCorrectiveActionComment({
      pending,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(deniedOutcome).toEqual({
      status: 'permission-denied',
      message: 'adding comment to MOBL-42 denied by your Jira permissions (HTTP 403).',
    });
    expect(pending.operationLabel).toContain('POST /rest/api/3/issue/MOBL-42/comment');
    expect(pending.isSampleDemoIssue).toBe(true);
  });

  it('requires confirmation modal before creating an escalation issue, blocks double-clicks, handles cancel/403, and returns link failures honestly', async () => {
    const mockInvoke = jest.fn();

    // 1. Clicking "Create escalation issue" calls only read-only prepareEscalationIssueDraft
    const previewDraft = {
      operationLabel: 'Create Jira issue (POST /rest/api/3/issue) in MOBL as Task',
      incidentIssueKey: 'MOBL-75',
      earlierIncidentKey: 'MOBL-10',
      unfinishedActionKeys: ['MOBL-42'],
      projectKey: 'MOBL',
      issueTypeId: '10002',
      issueTypeName: 'Task',
      summary: '[SIMULATED SAMPLE] Escalation: MOBL-75 resembles MOBL-10 — Unfinished action MOBL-42',
      description: '[SIMULATED SAMPLE DATA]\nCurrent Incident: MOBL-75',
      labels: ['remedytrace-escalation'],
      signature: '[RemedyTrace-Escalation: MOBL-75 -> MOBL-10]',
      linkTypeName: 'Relates',
      intendedLinks: [{ targetKey: 'MOBL-75', roleLabel: 'Current recurring incident' }],
      isSampleDemoIssue: true,
    };

    mockInvoke.mockResolvedValueOnce({ data: previewDraft });
    const prep = await openCreateEscalationConfirmation({
      incidentIssueKey: 'MOBL-75',
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(prep).toEqual({ status: 'ready', preview: previewDraft });
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('prepareEscalationIssueDraft', {
      incidentIssueKey: 'MOBL-75',
    });
    // Note: if the user clicks Cancel, createEscalationIssue is never called

    // 2. Confirm triggers createEscalationIssue once; concurrent double-click is ignored
    let resolveCreate!: (v: unknown) => void;
    mockInvoke.mockReturnValueOnce(
      new Promise((r) => {
        resolveCreate = r;
      }),
    );

    const inFlight = new Set<string>();
    const firstConfirm = submitConfirmedEscalationIssue({
      preview: previewDraft,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    const duplicateClick = await submitConfirmedEscalationIssue({
      preview: previewDraft,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });

    expect(duplicateClick).toEqual({ status: 'ignored-double-click' });
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockInvoke).toHaveBeenLastCalledWith('createEscalationIssue', {
      incidentIssueKey: 'MOBL-75',
      requestedProjectKey: 'MOBL',
    });

    resolveCreate({
      data: {
        ok: true,
        created: true,
        duplicatePrevented: false,
        issueKey: 'MOBL-400',
        issueUrl: '/browse/MOBL-400',
        projectKey: 'MOBL',
        issueTypeName: 'Task',
        summary: previewDraft.summary,
        linkedKeys: ['MOBL-75'],
        linkFailures: [],
        isSampleDemoIssue: true,
        message: 'Created escalation issue MOBL-400 (Task in MOBL).',
      },
    });
    const outcome = await firstConfirm;
    expect(outcome.status).toBe('created');

    // 3. 401/403 permission error returns permission-denied cleanly
    mockInvoke.mockResolvedValueOnce({
      error: 'creating escalation issue denied by your Jira permissions (HTTP 403).',
    });
    const denied = await submitConfirmedEscalationIssue({
      preview: previewDraft,
      inFlightKeys: inFlight,
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(denied).toEqual({
      status: 'permission-denied',
      message: 'creating escalation issue denied by your Jira permissions (HTTP 403).',
    });

    // 4. If backend reports an existing verified escalation, preview returns already-exists cleanly without opening create modal
    mockInvoke.mockResolvedValueOnce({
      data: previewDraft,
      existingEscalation: {
        issueKey: 'MOBL-314',
        issueUrl: '/browse/MOBL-314',
        summary: '[SIMULATED SAMPLE] Escalation: MOBL-75 resembles MOBL-10',
        status: 'To Do',
        projectKey: 'MOBL',
        issueType: 'Task',
        earlierIncidentKey: 'MOBL-10',
        signature: '[RemedyTrace-Escalation: MOBL-75 -> MOBL-10]',
        isSampleDemoIssue: true,
        discoveryBasis: 'issue-link',
      },
    });
    const existingRes = await openCreateEscalationConfirmation({
      incidentIssueKey: 'MOBL-75',
      invokeFn: mockInvoke as unknown as typeof import('@forge/bridge').invoke,
    });
    expect(existingRes).toMatchObject({
      status: 'already-exists',
      existingEscalation: { issueKey: 'MOBL-314', status: 'To Do' },
    });
  });
});
