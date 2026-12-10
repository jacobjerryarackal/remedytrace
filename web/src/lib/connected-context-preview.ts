import type {
  ConnectedContextPageResult,
  ConnectedContextResult,
  TeamworkGraphPaginatedQueryKey,
} from '@core/teamwork-graph';

export type ConnectedContextPreviewVariant = 'available' | 'empty' | 'partial' | 'error';

const BASE_USER_ARI = 'ari:cloud:identity::user/712020:preview-actor';
const BASE_SPACE_ARI = 'ari:cloud:jira:preview-cloud:project/10000';

const SAMPLE_TEAM_NAMES = [
  'Team Pulse',
  'Team Echo',
  'Team Atlas',
  'Team Vault',
  'Team Orbit',
  'Team Forge',
  'Team Signal',
  'Team Harbor',
  'Team Summit',
  'Team Beacon',
  'Team Bridge',
  'Team Horizon',
  'Team Delta',
  'Team Prisma',
  'Team Core',
  'Team Foundry',
  'Team Crest',
  'Team Mesh',
  'Team Compass',
  'Team Nimbus',
];

function makePreviewWorkItem(
  key: string,
  issueId: string,
  summary: string,
  issueTypeName: string,
  statusName: string,
  statusCategoryKey: string,
) {
  return {
    id: `ari:cloud:jira:preview-cloud:issue/${issueId}`,
    issueId,
    key,
    summary,
    statusName,
    statusCategoryKey,
    issueTypeName,
    webUrl: `#preview-jira-${key}`,
    createdAt: '2026-11-28T09:15:00.000Z',
    dueAt: null,
    typename: 'JiraWorkItem',
  };
}

export function buildStandalonePreviewConnectedContext(
  variant: ConnectedContextPreviewVariant,
  requestedProjectKey?: string,
): ConnectedContextResult {
  const spaceKey = requestedProjectKey?.trim() || 'MOBL';
  const availableSpaces = [
    { id: '10000', key: 'MOBL', name: 'Mobile Dev', projectTypeKey: 'software' },
    { id: '10001', key: 'SAM1', name: 'Sample Operations', projectTypeKey: 'software' },
  ];
  const selectedSpace =
    availableSpaces.find((s) => s.key === spaceKey) ?? availableSpaces[0];

  if (variant === 'error') {
    const failedEntry = (queryKey: TeamworkGraphPaginatedQueryKey, op: string) => ({
      queryKey,
      operationName: op,
      status: 'permission-or-scope-unavailable' as const,
      httpStatus: 403,
      itemCount: 0,
      items: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      graphqlErrors: [
        'Missing Teamwork Graph read scope or user consent on this Atlassian organization.',
      ],
      note: 'Missing Teamwork Graph read scope or user consent on this Atlassian organization.',
    });

    return {
      generatedAtIso: '2026-12-09T07:35:12.480Z',
      cloudId: 'preview-cloud',
      pageSizeLimit: 25,
      selectedSpace,
      availableSpaces,
      currentUser: { accountId: '712020:preview-actor', userAri: BASE_USER_ARI },
      probe: {
        cloudId: 'preview-cloud',
        aris: { workItemAri: null, spaceAri: BASE_SPACE_ARI, userAri: BASE_USER_ARI },
        overallStatus: 'scope-or-permission-unavailable',
        echo: {
          queryKey: 'echo',
          operationName: 'remedytrace_twgEcho',
          status: 'permission-or-scope-unavailable',
          httpStatus: 403,
          itemCount: 0,
          items: [],
          pageInfo: { hasNextPage: false, endCursor: null },
          graphqlErrors: ['HTTP 403 Forbidden'],
          note: 'HTTP 403 Forbidden',
        },
        jiraSpaceWorkItems: failedEntry('jiraSpaceWorkItems', 'remedytrace_jiraSpaceWorkItems'),
        atlassianTeamsBySpace: failedEntry(
          'atlassianTeamsBySpace',
          'remedytrace_atlassianTeamsBySpace',
        ),
        atlassianUserInTeams: failedEntry(
          'atlassianUserInTeams',
          'remedytrace_atlassianUserInTeams',
        ),
        atlassianUserAssignedJiraWorkItems: failedEntry(
          'atlassianUserAssignedJiraWorkItems',
          'remedytrace_userAssignedWorkItems',
        ),
        atlassianUserReportedJiraWorkItems: failedEntry(
          'atlassianUserReportedJiraWorkItems',
          'remedytrace_userReportedWorkItems',
        ),
        limitations: ['Teamwork Graph authorization is unavailable for this account.'],
      },
      limitations: ['Teamwork Graph authorization is unavailable for this account.'],
    };
  }

  if (variant === 'empty') {
    const emptyEntry = (queryKey: TeamworkGraphPaginatedQueryKey, op: string) => ({
      queryKey,
      operationName: op,
      status: 'empty' as const,
      httpStatus: 200,
      itemCount: 0,
      items: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      graphqlErrors: [],
      note: 'Query succeeded with 0 returned nodes.',
    });

    return {
      generatedAtIso: '2026-12-09T07:35:12.480Z',
      cloudId: 'preview-cloud',
      pageSizeLimit: 25,
      selectedSpace,
      availableSpaces,
      currentUser: { accountId: '712020:preview-actor', userAri: BASE_USER_ARI },
      probe: {
        cloudId: 'preview-cloud',
        aris: { workItemAri: null, spaceAri: BASE_SPACE_ARI, userAri: BASE_USER_ARI },
        overallStatus: 'empty',
        echo: {
          queryKey: 'echo',
          operationName: 'remedytrace_twgEcho',
          status: 'available',
          httpStatus: 200,
          itemCount: 1,
          items: [{ echo: 'remedytrace-MOBL' }],
          pageInfo: { hasNextPage: false, endCursor: null },
          graphqlErrors: [],
          note: null,
        },
        jiraSpaceWorkItems: emptyEntry('jiraSpaceWorkItems', 'remedytrace_jiraSpaceWorkItems'),
        atlassianTeamsBySpace: emptyEntry(
          'atlassianTeamsBySpace',
          'remedytrace_atlassianTeamsBySpace',
        ),
        atlassianUserInTeams: emptyEntry(
          'atlassianUserInTeams',
          'remedytrace_atlassianUserInTeams',
        ),
        atlassianUserAssignedJiraWorkItems: emptyEntry(
          'atlassianUserAssignedJiraWorkItems',
          'remedytrace_userAssignedWorkItems',
        ),
        atlassianUserReportedJiraWorkItems: emptyEntry(
          'atlassianUserReportedJiraWorkItems',
          'remedytrace_userReportedWorkItems',
        ),
        limitations: ['No connected graph records returned for this workspace.'],
      },
      limitations: ['No connected graph records returned for this workspace.'],
    };
  }

  const spaceItems = [
    makePreviewWorkItem(
      'FIXTURE-17',
      '10305',
      'New payments rollout failing settlement webhook signature checks',
      'Incident',
      'Open',
      'new',
    ),
    makePreviewWorkItem(
      'FIXTURE-05',
      '10286',
      'Payments capture returning 403 signature_verification_failed after canary deploy',
      'Incident',
      'Done',
      'done',
    ),
    makePreviewWorkItem(
      'DEMO-ACT-04',
      '10310',
      'Fail Helm deploy when SETTLEMENT_SIGNING_SECRET is missing',
      'Task',
      'Open',
      'new',
    ),
    makePreviewWorkItem(
      'MOBL-314',
      '10314',
      '[RemedyTrace] Escalation for recurring payments-gateway webhook signature mismatch',
      'Task',
      'To Do',
      'new',
    ),
    makePreviewWorkItem(
      'MOBL-296',
      '10296',
      'Auth JWKS key rotation stale edge cache timeout',
      'Incident',
      'In Progress',
      'indeterminate',
    ),
  ];

  const assignedItems = [
    makePreviewWorkItem(
      'DEMO-ACT-04',
      '10310',
      'Fail Helm deploy when SETTLEMENT_SIGNING_SECRET is missing',
      'Task',
      'Open',
      'new',
    ),
    makePreviewWorkItem(
      'MOBL-296',
      '10296',
      'Auth JWKS key rotation stale edge cache timeout',
      'Incident',
      'In Progress',
      'indeterminate',
    ),
  ];

  const reportedItems = [
    makePreviewWorkItem(
      'FIXTURE-17',
      '10305',
      'New payments rollout failing settlement webhook signature checks',
      'Incident',
      'Open',
      'new',
    ),
    makePreviewWorkItem(
      'FIXTURE-05',
      '10286',
      'Payments capture returning 403 signature_verification_failed after canary deploy',
      'Incident',
      'Done',
      'done',
    ),
    makePreviewWorkItem(
      'MOBL-282',
      '10282',
      'Redis cluster key eviction latency during peak traffic',
      'Incident',
      'Done',
      'done',
    ),
  ];

  const teams = SAMPLE_TEAM_NAMES.map((name, idx) => ({
    id: `ari:cloud:identity:team/preview-team-${idx + 1}`,
    displayName: name,
    description: idx < 3 ? `Cross-functional ${name.toLowerCase()} reliability group` : null,
    profileUrl: `#preview-team-${idx + 1}`,
    organizationId: 'org-preview-01',
    typename: 'AtlassianTeam',
  }));

  const isPartial = variant === 'partial';

  return {
    generatedAtIso: '2026-12-09T07:35:12.480Z',
    cloudId: 'preview-cloud',
    pageSizeLimit: 25,
    selectedSpace,
    availableSpaces,
    currentUser: { accountId: '712020:preview-actor', userAri: BASE_USER_ARI },
    probe: {
      cloudId: 'preview-cloud',
      aris: { workItemAri: null, spaceAri: BASE_SPACE_ARI, userAri: BASE_USER_ARI },
      overallStatus: isPartial ? 'partial' : 'available',
      echo: {
        queryKey: 'echo',
        operationName: 'remedytrace_twgEcho',
        status: 'available',
        httpStatus: 200,
        itemCount: 1,
        items: [{ echo: `remedytrace-${selectedSpace.key}` }],
        pageInfo: { hasNextPage: false, endCursor: null },
        graphqlErrors: [],
        note: null,
      },
      jiraSpaceWorkItems: {
        queryKey: 'jiraSpaceWorkItems',
        operationName: 'remedytrace_jiraSpaceWorkItems',
        status: 'available',
        httpStatus: 200,
        itemCount: spaceItems.length,
        items: spaceItems,
        pageInfo: { hasNextPage: !isPartial, endCursor: isPartial ? null : 'cursor-space-page-2' },
        graphqlErrors: [],
        note: null,
      },
      atlassianTeamsBySpace: {
        queryKey: 'atlassianTeamsBySpace',
        operationName: 'remedytrace_atlassianTeamsBySpace',
        status: 'empty',
        httpStatus: 200,
        itemCount: 0,
        items: [],
        pageInfo: { hasNextPage: false, endCursor: null },
        graphqlErrors: [],
        note: 'Query succeeded with 0 returned nodes (no space-team links defined in Atlassian Teams).',
      },
      atlassianUserInTeams: {
        queryKey: 'atlassianUserInTeams',
        operationName: 'remedytrace_atlassianUserInTeams',
        status: 'available',
        httpStatus: 200,
        itemCount: teams.length,
        items: teams,
        pageInfo: { hasNextPage: false, endCursor: null },
        graphqlErrors: [],
        note: null,
      },
      atlassianUserAssignedJiraWorkItems: isPartial
        ? {
            queryKey: 'atlassianUserAssignedJiraWorkItems',
            operationName: 'remedytrace_userAssignedWorkItems',
            status: 'permission-or-scope-unavailable',
            httpStatus: 403,
            itemCount: 0,
            items: [],
            pageInfo: { hasNextPage: false, endCursor: null },
            graphqlErrors: ['Missing read:graph:user-assigned scope for assigned work items.'],
            note: 'Missing read:graph:user-assigned scope for assigned work items.',
          }
        : {
            queryKey: 'atlassianUserAssignedJiraWorkItems',
            operationName: 'remedytrace_userAssignedWorkItems',
            status: 'available',
            httpStatus: 200,
            itemCount: assignedItems.length,
            items: assignedItems,
            pageInfo: { hasNextPage: false, endCursor: null },
            graphqlErrors: [],
            note: null,
          },
      atlassianUserReportedJiraWorkItems: {
        queryKey: 'atlassianUserReportedJiraWorkItems',
        operationName: 'remedytrace_userReportedWorkItems',
        status: 'available',
        httpStatus: 200,
        itemCount: reportedItems.length,
        items: reportedItems,
        pageInfo: { hasNextPage: true, endCursor: 'cursor-reported-page-2' },
        graphqlErrors: [],
        note: null,
      },
      limitations: [
        'Direct Jira-space-to-Atlassian-team links returned 0 records from atlassianTeamsBySpace.',
      ],
    },
    limitations: [
      'Direct Jira-space-to-Atlassian-team links returned 0 records from atlassianTeamsBySpace. Current user team memberships are displayed separately and are not inferred as space owners.',
    ],
  };
}

let previewFailOnceConsumed = false;

export function buildStandalonePreviewConnectedContextPage(
  queryKey: TeamworkGraphPaginatedQueryKey,
): ConnectedContextPageResult {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const simError = params?.get('twgPreviewPageError');

  if ((simError === 'permission' || simError === 'error') && !previewFailOnceConsumed) {
    previewFailOnceConsumed = true;
    const isPerm = simError === 'permission';
    return {
      generatedAtIso: '2026-12-09T07:36:05.000Z',
      queryKey,
      entry: {
        queryKey,
        operationName:
          queryKey === 'jiraSpaceWorkItems'
            ? 'remedytrace_jiraSpaceWorkItems'
            : 'remedytrace_userReportedWorkItems',
        status: isPerm ? 'permission-or-scope-unavailable' : 'error',
        httpStatus: isPerm ? 403 : 502,
        itemCount: 0,
        items: [],
        pageInfo: { hasNextPage: false, endCursor: null },
        graphqlErrors: [
          isPerm
            ? 'HTTP 403 Forbidden: intermittent Teamwork Graph scope check failed'
            : 'HTTP 502 Bad Gateway',
        ],
        note: isPerm
          ? 'HTTP 403 Forbidden: intermittent Teamwork Graph scope check failed'
          : 'HTTP 502 Bad Gateway',
      },
    };
  }

  const nextItem =
    queryKey === 'jiraSpaceWorkItems'
      ? makePreviewWorkItem(
          'MOBL-281',
          '10281',
          'Checkout pool idle connection drop during failover',
          'Incident',
          'Done',
          'done',
        )
      : makePreviewWorkItem(
          'MOBL-279',
          '10279',
          'Historical notification webhook consumer lag spike',
          'Incident',
          'Done',
          'done',
        );

  return {
    generatedAtIso: '2026-12-09T07:36:10.000Z',
    queryKey,
    entry: {
      queryKey,
      operationName:
        queryKey === 'jiraSpaceWorkItems'
          ? 'remedytrace_jiraSpaceWorkItems'
          : 'remedytrace_userReportedWorkItems',
      status: 'available',
      httpStatus: 200,
      itemCount: 1,
      items: [nextItem],
      pageInfo: { hasNextPage: false, endCursor: null },
      graphqlErrors: [],
      note: null,
    },
  };
}
