import {
  buildConnectedContextCacheKey,
  buildIncidentTeamworkGraphContext,
  ConnectedContextCacheStore,
  MAX_CONTEXTUAL_WORK_ITEMS,
} from '../src/core/incident-graph-context';
import type { DiscoveredEscalationIssue } from '../src/core/escalation-signature';
import type { LiveIssueAnalysis } from '../src/core/live-incident-service';
import type {
  ConnectedContextPageResult,
  ConnectedContextResult,
  TeamworkGraphProbeEntry,
  TeamworkGraphTeamNode,
  TeamworkGraphWorkItemNode,
} from '../src/core/teamwork-graph';

function makeWorkItem(
  key: string,
  summary: string,
  statusName = 'Open',
  statusCategoryKey = 'new',
  createdAt = '2026-12-01T10:00:00.000Z',
): TeamworkGraphWorkItemNode {
  return {
    id: `ari:cloud:jira:cloud-1:issue/${key}`,
    issueId: key,
    key,
    summary,
    statusName,
    statusCategoryKey,
    issueTypeName: key.startsWith('ACT') || key.startsWith('ESC') ? 'Task' : 'Incident',
    webUrl: `/browse/${key}`,
    createdAt,
    dueAt: null,
    typename: 'JiraWorkItem',
  };
}

function makeTeam(id: string, displayName: string): TeamworkGraphTeamNode {
  return {
    id,
    displayName,
    description: `${displayName} description`,
    profileUrl: `/teams/${id}`,
    organizationId: 'org-1',
    typename: 'AtlassianTeam',
  };
}

function makeEntry<T>(
  queryKey: TeamworkGraphProbeEntry<T>['queryKey'],
  items: T[],
  status?: TeamworkGraphProbeEntry<T>['status'],
): TeamworkGraphProbeEntry<T> {
  return {
    queryKey,
    operationName: `remedytrace_${queryKey}`,
    status: status ?? (items.length > 0 ? 'available' : 'empty'),
    httpStatus: status === 'permission-or-scope-unavailable' ? 403 : 200,
    itemCount: items.length,
    items,
    pageInfo: { hasNextPage: false, endCursor: null },
    graphqlErrors: status === 'permission-or-scope-unavailable' ? ['HTTP 403 Forbidden'] : [],
    note: null,
  };
}

function buildSampleAnalysis(): LiveIssueAnalysis {
  return {
    assessment: {
      issueKey: 'MOBL-305',
      issueUrl: '/browse/MOBL-305',
      summary: 'Payments webhook signature mismatch',
      issueType: 'Incident',
      status: 'Open',
      projectKey: 'MOBL',
      eligibility: {
        eligible: true,
        matchedBy: 'issue-type',
        reason: 'Eligible incident',
        issueType: 'Incident',
        matchedLabels: ['incident'],
        warnings: [],
      },
      analysisStatus: 'matched',
      algorithmVersion: '2.0.0',
      searchWindowLabel: 'Last 365 days',
      evaluatedCandidateCount: 10,
      candidateLimitReached: false,
      nonCausationNote: 'Deterministic similarity score reflects shared evidence only.',
    },
    matches: [
      {
        historicalIssueKey: 'MOBL-286',
        historicalIssueUrl: '/browse/MOBL-286',
        summary: 'Historical webhook signature error',
        status: 'Resolved',
        created: '2026-10-01T10:00:00.000Z',
        score: 0.6596,
        tier: 'Strong',
        evidence: {
          signals: [],
          contributingFields: ['summary'],
          missingDataLimitations: [],
        },
        explanation: {
          headline: 'Strong match',
          reasons: [],
          limitations: [],
        },
        correctiveActions: [
          {
            issueKey: 'MOBL-310',
            summary: 'Add deploy secret check',
            status: 'Open',
            statusCategory: 'To Do',
            classification: 'Open',
            classificationBasis: 'explicit-linked-follow-up',
            isUnfinished: true,
            isOverdue: false,
            assignee: null,
            dueDate: null,
            created: '2026-10-02T10:00:00.000Z',
            relationshipType: 'is blocked by',
            linkedHistoricalIncidentKey: 'MOBL-286',
            issueUrl: '/browse/MOBL-310',
          },
        ],
        correctiveActionsMessage: '1 linked corrective action',
        inaccessibleLinkedKeys: [],
      },
    ],
    noMatchExplanation: null,
    limitations: [],
    existingEscalationStatus: 'found',
    existingEscalations: [
      {
        issueKey: 'MOBL-314',
        issueUrl: '/browse/MOBL-314',
        summary: 'Existing escalation',
        status: 'To Do',
        issueType: 'Task',
        projectKey: 'MOBL',
        earlierIncidentKey: 'MOBL-286',
        signature: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
        isSampleDemoIssue: false,
        discoveryBasis: 'issue-link',
      },
    ],
  };
}

function buildConnectedContext(overrides: Partial<{
  selectedSpaceKey: string;
  spaceItems: TeamworkGraphWorkItemNode[];
  assignedItems: TeamworkGraphWorkItemNode[];
  reportedItems: TeamworkGraphWorkItemNode[];
  spaceTeams: TeamworkGraphTeamNode[];
  userTeams: TeamworkGraphTeamNode[];
  overallStatus: ConnectedContextResult['probe']['overallStatus'];
  entryStatus: TeamworkGraphProbeEntry['status'];
}> = {}): ConnectedContextResult {
  const spaceKey = overrides.selectedSpaceKey ?? 'MOBL';
  const spaceItems = overrides.spaceItems ?? [];
  const assignedItems = overrides.assignedItems ?? [];
  const reportedItems = overrides.reportedItems ?? [];
  const spaceTeams = overrides.spaceTeams ?? [];
  const userTeams = overrides.userTeams ?? [];
  const overallStatus = overrides.overallStatus ?? 'available';

  return {
    generatedAtIso: '2026-12-15T12:00:00.000Z',
    cloudId: 'cloud-1',
    pageSizeLimit: 25,
    selectedSpace: { id: '10000', key: spaceKey, name: `${spaceKey} Project`, projectTypeKey: 'software' },
    availableSpaces: [{ id: '10000', key: spaceKey, name: `${spaceKey} Project`, projectTypeKey: 'software' }],
    currentUser: { accountId: 'acc-1', userAri: 'ari:cloud:identity::user/acc-1' },
    probe: {
      cloudId: 'cloud-1',
      aris: { workItemAri: null, spaceAri: 'ari:cloud:jira:cloud-1:project/10000', userAri: 'ari:cloud:identity::user/acc-1' },
      overallStatus,
      echo: makeEntry('echo', [{ echo: 'ok' }], overrides.entryStatus ?? 'available'),
      jiraSpaceWorkItems: makeEntry('jiraSpaceWorkItems', spaceItems, overrides.entryStatus),
      atlassianTeamsBySpace: makeEntry('atlassianTeamsBySpace', spaceTeams, overrides.entryStatus),
      atlassianUserInTeams: makeEntry('atlassianUserInTeams', userTeams, overrides.entryStatus),
      atlassianUserAssignedJiraWorkItems: makeEntry(
        'atlassianUserAssignedJiraWorkItems',
        assignedItems,
        overrides.entryStatus,
      ),
      atlassianUserReportedJiraWorkItems: makeEntry(
        'atlassianUserReportedJiraWorkItems',
        reportedItems,
        overrides.entryStatus,
      ),
      limitations: [],
    },
    limitations: [],
  };
}

describe('incident-graph-context', () => {
  it('identifies direct involvement for current incident, historical match, corrective action, and existing escalation with exact provenance', () => {
    const analysis = buildSampleAnalysis();
    const connectedContext = buildConnectedContext({
      spaceItems: [
        makeWorkItem('MOBL-305', 'Current incident'),
        makeWorkItem('MOBL-286', 'Historical incident', 'Done', 'done'),
        makeWorkItem('MOBL-310', 'Unfinished corrective action'),
        makeWorkItem('MOBL-314', 'Existing escalation'),
      ],
      assignedItems: [makeWorkItem('MOBL-310', 'Unfinished corrective action')],
      reportedItems: [
        makeWorkItem('MOBL-305', 'Current incident'),
        makeWorkItem('MOBL-286', 'Historical incident', 'Done', 'done'),
      ],
    });

    const result = buildIncidentTeamworkGraphContext({
      incidentKey: 'MOBL-305',
      projectKey: 'MOBL',
      analysis,
      connectedContext,
      existingEscalations: analysis.existingEscalations as DiscoveredEscalationIssue[],
    });

    const byKey = new Map(result.directInvolvements.map((item) => [item.key, item]));
    expect(byKey.get('MOBL-305')?.role).toBe('current-incident');
    expect(byKey.get('MOBL-305')?.provenanceLabels).toEqual([
      'Reported by you (atlassianUserReportedJiraWorkItems)',
      'Jira space MOBL work item (jiraSpaceWorkItems)',
    ]);
    expect(byKey.get('MOBL-286')?.role).toBe('historical-match');
    expect(byKey.get('MOBL-286')?.hasActorTie).toBe(true);
    expect(byKey.get('MOBL-310')?.role).toBe('corrective-action');
    expect(byKey.get('MOBL-310')?.provenanceLabels).toContain(
      'Assigned to you (atlassianUserAssignedJiraWorkItems)',
    );
    expect(byKey.get('MOBL-314')?.role).toBe('existing-escalation');
    expect(byKey.get('MOBL-314')?.hasActorTie).toBe(false);
    expect(result.actorTiedInvolvements.map((i) => i.key).sort()).toEqual([
      'MOBL-286',
      'MOBL-305',
      'MOBL-310',
    ]);
    expect(result.contextualWorkItems).toHaveLength(0);
  });

  it('bounds space-linked contextual work items to MAX_CONTEXTUAL_WORK_ITEMS and separates them from matches', () => {
    const analysis = buildSampleAnalysis();
    const extraSpaceItems = Array.from({ length: 10 }, (_, idx) =>
      makeWorkItem(
        `MOBL-${400 + idx}`,
        `Context item ${idx}`,
        idx % 2 === 0 ? 'In Progress' : 'Done',
        idx % 2 === 0 ? 'indeterminate' : 'done',
      ),
    );
    const connectedContext = buildConnectedContext({
      spaceItems: [makeWorkItem('MOBL-305', 'Current incident'), ...extraSpaceItems],
      assignedItems: [makeWorkItem('MOBL-409', 'Context item 9', 'Done', 'done')],
    });

    const result = buildIncidentTeamworkGraphContext({
      incidentKey: 'MOBL-305',
      projectKey: 'MOBL',
      analysis,
      connectedContext,
    });

    expect(result.totalContextualAvailable).toBe(10);
    expect(result.contextualWorkItems).toHaveLength(MAX_CONTEXTUAL_WORK_ITEMS);
    expect(result.contextualWorkItems[0].key).toBe('MOBL-409'); // Actor-tied item prioritized
    expect(result.contextualWorkItems.every((w) => w.role === 'workspace-context')).toBe(true);
    expect(result.contextualWorkItems.every((w) => w.relevanceNote.includes('not matched'))).toBe(
      true,
    );
  });

  it('separates user team memberships from space-linked teams and prevents fabricated relationships', () => {
    const analysis = buildSampleAnalysis();
    const connectedContext = buildConnectedContext({
      spaceTeams: [],
      userTeams: [makeTeam('team-1', 'Platform SRE')],
      spaceItems: [makeWorkItem('MOBL-296', 'Unmatched auth alert')],
    });

    const result = buildIncidentTeamworkGraphContext({
      incidentKey: 'MOBL-305',
      projectKey: 'MOBL',
      analysis,
      connectedContext,
    });

    expect(result.spaceTeams).toHaveLength(0);
    expect(result.userTeams).toHaveLength(1);
    expect(result.userTeams[0].relation).toBe('user-member');
    expect(result.userTeams[0].provenanceLabel).toContain('not verified space/incident ownership');
    expect(result.directInvolvements).toHaveLength(0);

    // Cross-project mismatch omits space work items and space teams cleanly
    const mismatched = buildIncidentTeamworkGraphContext({
      incidentKey: 'SAM1-34',
      projectKey: 'SAM1',
      analysis: {
        ...analysis,
        assessment: { ...analysis.assessment, issueKey: 'SAM1-34', projectKey: 'SAM1' },
      },
      connectedContext: buildConnectedContext({
        selectedSpaceKey: 'MOBL',
        spaceItems: [makeWorkItem('MOBL-999', 'Wrong space item')],
        spaceTeams: [makeTeam('team-mobl', 'MOBL Team')],
      }),
    });

    expect(mismatched.spaceMatchesIncidentProject).toBe(false);
    expect(mismatched.contextualWorkItems).toHaveLength(0);
    expect(mismatched.spaceTeams).toHaveLength(0);
    expect(mismatched.limitations[0]).toContain('omitted to prevent cross-project misattribution');
  });

  it('preserves empty, permission-denied, and error states cleanly without fabricating data', () => {
    const analysis = buildSampleAnalysis();

    const emptyResult = buildIncidentTeamworkGraphContext({
      incidentKey: 'MOBL-305',
      projectKey: 'MOBL',
      analysis,
      connectedContext: buildConnectedContext({ overallStatus: 'empty' }),
    });
    expect(emptyResult.overallStatus).toBe('empty');
    expect(emptyResult.hasAnyRecords).toBe(false);
    expect(emptyResult.directInvolvements).toHaveLength(0);
    expect(emptyResult.contextualWorkItems).toHaveLength(0);
    expect(emptyResult.spaceTeams).toHaveLength(0);
    expect(emptyResult.userTeams).toHaveLength(0);

    const deniedResult = buildIncidentTeamworkGraphContext({
      incidentKey: 'MOBL-305',
      projectKey: 'MOBL',
      analysis,
      connectedContext: buildConnectedContext({
        overallStatus: 'scope-or-permission-unavailable',
        entryStatus: 'permission-or-scope-unavailable',
      }),
    });
    expect(deniedResult.overallStatus).toBe('scope-or-permission-unavailable');
    expect(deniedResult.queryStatuses.jiraSpaceWorkItems).toBe('permission-or-scope-unavailable');
    expect(deniedResult.hasAnyRecords).toBe(false);
  });

  it('reuses cached Connected Context per project and mode, deduplicates in-flight calls, and updates on pagination', async () => {
    const store = new ConnectedContextCacheStore();
    expect(buildConnectedContextCacheKey('live', 'mobl')).toBe('live:MOBL');
    expect(buildConnectedContextCacheKey('demo', 'mobl')).toBe('demo:MOBL');

    let fetchCount = 0;
    const fetcher = async ({ mode, projectKey }: { mode: 'live' | 'demo'; projectKey?: string }) => {
      fetchCount += 1;
      return buildConnectedContext({
        selectedSpaceKey: projectKey ?? (mode === 'live' ? 'MOBL' : 'DEMO'),
        spaceItems: [makeWorkItem(`${projectKey ?? 'MOBL'}-1`, 'Cached item')],
      });
    };

    // Concurrent calls for MOBL share 1 request
    const [r1, r2] = await Promise.all([
      store.ensureLoaded({ mode: 'live', projectKey: 'MOBL', fetcher }),
      store.ensureLoaded({ mode: 'live', projectKey: 'MOBL', fetcher }),
    ]);
    expect(fetchCount).toBe(1);
    expect(r1).toBe(r2);

    // Switching incidents inside the same MOBL project reuses cache (0 extra requests)
    await store.ensureLoaded({ mode: 'live', projectKey: 'MOBL', fetcher });
    expect(fetchCount).toBe(1);

    // Different project SAM1 triggers a separate isolated fetch
    const samResult = await store.ensureLoaded({ mode: 'live', projectKey: 'SAM1', fetcher });
    expect(fetchCount).toBe(2);
    expect(samResult.selectedSpace?.key).toBe('SAM1');
    expect(store.get('live', 'MOBL').data?.selectedSpace?.key).toBe('MOBL');

    // Pagination merge updates shared cache directly
    const page: ConnectedContextPageResult = {
      generatedAtIso: '2026-12-15T12:05:00.000Z',
      queryKey: 'jiraSpaceWorkItems',
      entry: makeEntry('jiraSpaceWorkItems', [makeWorkItem('MOBL-2', 'Paginated item')]),
    };
    const merged = store.mergePage('live', 'MOBL', page);
    expect(merged?.probe.jiraSpaceWorkItems.items.map((i) => i.key)).toEqual(['MOBL-1', 'MOBL-2']);

    // Force refresh fetches new data
    await store.ensureLoaded({ mode: 'live', projectKey: 'MOBL', forceRefresh: true, fetcher });
    expect(fetchCount).toBe(3);

    // Errors are captured cleanly without throwing away cache isolation
    await expect(
      store.ensureLoaded({
        mode: 'live',
        projectKey: 'ERRP',
        fetcher: async () => {
          throw new Error('HTTP 503 TWG unavailable');
        },
      }),
    ).rejects.toThrow('HTTP 503 TWG unavailable');
    expect(store.get('live', 'ERRP').status).toBe('error');
    expect(store.get('live', 'ERRP').error).toContain('HTTP 503');
  });
});
