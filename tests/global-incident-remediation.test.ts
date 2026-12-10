import { buildDemoWorkspaceSnapshot } from '../src/core/demo-workspace';
import {
  buildConnectedContextPath,
  buildGlobalCommentConfirmationPreview,
  evaluateGlobalEscalationEligibility,
  isDemoModeWriteBlocked,
  resolveConnectedContextSpaceParam,
} from '../src/core/incident-remediation-view';

describe('Global Page remediation actions, Demo Mode guards, and Connected Context space routing', () => {
  test('blocks Jira writes whenever mode is demo or record is synthetic', () => {
    expect(isDemoModeWriteBlocked('demo', false)).toBe(true);
    expect(isDemoModeWriteBlocked('demo', true)).toBe(true);
    expect(isDemoModeWriteBlocked('live', true)).toBe(true);
    expect(isDemoModeWriteBlocked('live', false)).toBe(false);
  });

  test('builds exact comment confirmation preview including sample-data warning when simulated', () => {
    const demo = buildDemoWorkspaceSnapshot();
    const matchedIncident = demo.incidents.find(
      (i) => i.analysis.matches[0]?.correctiveActions.some((a) => a.isUnfinished),
    );
    expect(matchedIncident).toBeDefined();

    const match = matchedIncident!.analysis.matches[0];
    const unfinished = match.correctiveActions.find((a) => a.isUnfinished)!;

    const preview = buildGlobalCommentConfirmationPreview({
      analysis: matchedIncident!.analysis,
      match,
      action: unfinished,
      isSyntheticDemo: matchedIncident!.isSyntheticDemo,
      nowIso: '2026-12-10T00:00:00.000Z',
    });

    expect(preview.incidentIssueKey).toBe(matchedIncident!.key);
    expect(preview.targetActionIssueKey).toBe(unfinished.issueKey);
    expect(preview.matchedHistoricalKey).toBe(match.historicalIssueKey);
    expect(preview.isSampleDemoIssue).toBe(true);
    expect(preview.operationLabel).toBe('Add Jira comment to corrective action');
    expect(preview.commentBody).toContain('[SIMULATED SAMPLE DATA');
    expect(preview.commentBody).toContain(
      `[RemedyTrace] Possible recurring incident detected: ${matchedIncident!.key}`,
    );
    expect(preview.commentBody).toContain(
      `Matched earlier incident: ${match.historicalIssueKey}`,
    );
  });

  test('enforces escalation eligibility, Demo Mode read-only guard, and duplicate prevention', () => {
    const demo = buildDemoWorkspaceSnapshot();
    const target = demo.incidents.find(
      (i) => i.analysis.matches[0]?.correctiveActions.some((a) => a.isUnfinished),
    )!;
    const noMatch = demo.incidents.find((i) => i.analysis.matches.length === 0)!;

    // 1. Blocked in Demo Mode
    const demoEligibility = evaluateGlobalEscalationEligibility({
      mode: 'demo',
      isSyntheticDemo: true,
      analysis: target.analysis,
    });
    expect(demoEligibility.canCreateEscalation).toBe(false);
    expect(demoEligibility.blockedReason).toContain('Demo Mode is strictly read-only');

    // 2. Allowed in Live Mode for non-synthetic live incident with unfinished actions & no existing escalation
    const liveEligibility = evaluateGlobalEscalationEligibility({
      mode: 'live',
      isSyntheticDemo: false,
      analysis: target.analysis,
    });
    expect(liveEligibility.canCreateEscalation).toBe(true);
    expect(liveEligibility.hasExistingEscalation).toBe(false);
    expect(liveEligibility.unfinishedActionsCount).toBeGreaterThan(0);

    // 3. Blocked when an existing persisted escalation already covers the incident pair
    const withExisting = evaluateGlobalEscalationEligibility({
      mode: 'live',
      isSyntheticDemo: false,
      analysis: {
        ...target.analysis,
        existingEscalations: [
          {
            issueKey: 'MOBL-314',
            issueUrl: '/browse/MOBL-314',
            summary: '[RemedyTrace] Existing escalation',
            status: 'To Do',
            projectKey: 'MOBL',
            issueType: 'Task',
            earlierIncidentKey: target.analysis.matches[0].historicalIssueKey,
            signature: `[RemedyTrace-Escalation: ${target.key} -> ${target.analysis.matches[0].historicalIssueKey}]`,
            isSampleDemoIssue: false,
            discoveryBasis: 'issue-link',
          },
        ],
      },
    });
    expect(withExisting.canCreateEscalation).toBe(false);
    expect(withExisting.hasExistingEscalation).toBe(true);
    expect(withExisting.existingEscalations.map((e) => e.issueKey)).toEqual(['MOBL-314']);

    // 4. Blocked after session creation prevents double-creation
    const afterCreated = evaluateGlobalEscalationEligibility({
      mode: 'live',
      isSyntheticDemo: false,
      analysis: target.analysis,
      sessionCreatedEscalation: {
        ok: true,
        created: true,
        duplicatePrevented: false,
        issueKey: 'MOBL-999',
        issueUrl: '/browse/MOBL-999',
        projectKey: 'MOBL',
        issueTypeName: 'Task',
        summary: 'Created escalation',
        linkedKeys: [target.key],
        linkFailures: [],
        isSampleDemoIssue: false,
        message: 'Created MOBL-999',
      },
    });
    expect(afterCreated.canCreateEscalation).toBe(false);
    expect(afterCreated.hasExistingEscalation).toBe(true);
    expect(afterCreated.existingEscalations.map((e) => e.issueKey)).toEqual(['MOBL-999']);

    // 5. Blocked for no-match incident with 0 unfinished actions
    const noMatchEligibility = evaluateGlobalEscalationEligibility({
      mode: 'live',
      isSyntheticDemo: false,
      analysis: noMatch.analysis,
    });
    expect(noMatchEligibility.canCreateEscalation).toBe(false);
    expect(noMatchEligibility.unfinishedActionsCount).toBe(0);
  });

  test('builds and resolves Connected Context ?space= URL parameters safely', () => {
    expect(buildConnectedContextPath('MOBL')).toBe('/connected-context?space=MOBL');
    expect(buildConnectedContextPath('  SAM 1  ')).toBe('/connected-context?space=SAM%201');
    expect(buildConnectedContextPath(null)).toBe('/connected-context');

    expect(
      resolveConnectedContextSpaceParam({
        urlSpaceParam: ' SAM1 ',
        selectedProjectKey: 'MOBL',
      }),
    ).toBe('SAM1');
    expect(
      resolveConnectedContextSpaceParam({
        urlSpaceParam: '',
        selectedProjectKey: 'MOBL',
      }),
    ).toBe('MOBL');
  });
});
