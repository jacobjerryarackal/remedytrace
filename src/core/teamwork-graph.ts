export const TEAMWORK_GRAPH_MAX_PAGE_SIZE = 25;

const TWG_OPERATION_NAME_REGEX = /^[a-zA-Z0-9]{3,}_[a-zA-Z0-9]{4,}$/;

export function isValidTeamworkGraphOperationName(name: string): boolean {
  return (
    typeof name === 'string' &&
    name.length <= 100 &&
    TWG_OPERATION_NAME_REGEX.test(name)
  );
}

export type TeamworkGraphQueryKey =
  | 'echo'
  | 'jiraSpaceWorkItems'
  | 'atlassianTeamsBySpace'
  | 'atlassianUserInTeams'
  | 'atlassianUserAssignedJiraWorkItems'
  | 'atlassianUserReportedJiraWorkItems';

export type TeamworkGraphQueryStatus =
  | 'available'
  | 'empty'
  | 'unsupported'
  | 'permission-or-scope-unavailable'
  | 'error'
  | 'skipped';

export interface TeamworkGraphHttpResult {
  httpStatus: number;
  ok: boolean;
  data?: unknown;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
  rawError?: string;
}

export interface TeamworkGraphGateway {
  executeQuery(
    query: string,
    variables?: Record<string, unknown>,
    operationName?: string,
  ): Promise<TeamworkGraphHttpResult>;
}

export interface TeamworkGraphWorkItemNode {
  id: string;
  issueId: string | null;
  key: string | null;
  summary: string | null;
  statusName: string | null;
  statusCategoryKey: string | null;
  issueTypeName: string | null;
  webUrl: string | null;
  createdAt: string | null;
  dueAt: string | null;
  typename: string | null;
}

export interface TeamworkGraphTeamNode {
  id: string;
  displayName: string | null;
  description: string | null;
  profileUrl: string | null;
  organizationId: string | null;
  typename: string | null;
}

export type TeamworkGraphPaginatedQueryKey =
  | 'jiraSpaceWorkItems'
  | 'atlassianTeamsBySpace'
  | 'atlassianUserInTeams'
  | 'atlassianUserAssignedJiraWorkItems'
  | 'atlassianUserReportedJiraWorkItems';

export interface TeamworkGraphPageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

export interface TeamworkGraphSpaceSummary {
  id: string;
  key: string;
  name: string;
  projectTypeKey?: string | null;
}

export interface TeamworkGraphProbeEntry<T = unknown> {
  queryKey: TeamworkGraphQueryKey;
  operationName: string;
  status: TeamworkGraphQueryStatus;
  httpStatus: number | null;
  itemCount: number;
  items: T[];
  pageInfo?: TeamworkGraphPageInfo;
  graphqlErrors: string[];
  note: string | null;
  paginationError?: string | null;
  paginationErrorStatus?: TeamworkGraphQueryStatus | null;
}

export interface TeamworkGraphProbeResult {
  cloudId: string | null;
  aris: {
    workItemAri: string | null;
    spaceAri: string | null;
    userAri: string | null;
  };
  overallStatus:
    | 'available'
    | 'partial'
    | 'empty'
    | 'scope-or-permission-unavailable'
    | 'unavailable'
    | 'error';
  echo: TeamworkGraphProbeEntry<{ echo: string }>;
  jiraSpaceWorkItems: TeamworkGraphProbeEntry<TeamworkGraphWorkItemNode>;
  atlassianTeamsBySpace: TeamworkGraphProbeEntry<TeamworkGraphTeamNode>;
  atlassianUserInTeams: TeamworkGraphProbeEntry<TeamworkGraphTeamNode>;
  atlassianUserAssignedJiraWorkItems: TeamworkGraphProbeEntry<TeamworkGraphWorkItemNode>;
  atlassianUserReportedJiraWorkItems: TeamworkGraphProbeEntry<TeamworkGraphWorkItemNode>;
  limitations: string[];
}

export interface ConnectedContextResult {
  generatedAtIso: string;
  cloudId: string | null;
  pageSizeLimit: number;
  selectedSpace: TeamworkGraphSpaceSummary | null;
  availableSpaces: TeamworkGraphSpaceSummary[];
  currentUser: {
    accountId: string | null;
    userAri: string | null;
  };
  probe: TeamworkGraphProbeResult;
  limitations: string[];
}

export type TeamworkGraphDiagnosticErrorCategory =
  | 'none'
  | 'permission-or-scope'
  | 'validation-or-unsupported'
  | 'gateway-or-network'
  | 'skipped';

export interface TeamworkGraphQueryDiagnostic {
  queryKey: TeamworkGraphQueryKey;
  status: TeamworkGraphQueryStatus;
  httpStatus: number | null;
  graphqlErrorCategory: TeamworkGraphDiagnosticErrorCategory;
  graphqlErrorMessage: string | null;
  itemCount: number;
  hasNextPage: boolean;
  hasAfterCursor: boolean;
  requestId: string | null;
}

export function sanitizeTeamworkGraphDiagnosticMessage(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '[EMAIL_REDACTED]')
    .replace(/(after|cursor|token)\s*[:=]\s*["']?[A-Za-z0-9+/=._-]{8,}["']?/gi, '$1=[REDACTED]')
    .slice(0, 200);
}

export function buildTeamworkGraphQueryDiagnostic(options: {
  entry: TeamworkGraphProbeEntry<unknown>;
  hasAfterCursor: boolean;
  requestId?: string | null;
}): TeamworkGraphQueryDiagnostic {
  const { entry } = options;
  let graphqlErrorCategory: TeamworkGraphDiagnosticErrorCategory = 'none';
  if (entry.status === 'permission-or-scope-unavailable') {
    graphqlErrorCategory = 'permission-or-scope';
  } else if (entry.status === 'unsupported') {
    graphqlErrorCategory = 'validation-or-unsupported';
  } else if (entry.status === 'error') {
    graphqlErrorCategory = 'gateway-or-network';
  } else if (entry.status === 'skipped') {
    graphqlErrorCategory = 'skipped';
  }

  const rawError =
    entry.status === 'available' || entry.status === 'empty'
      ? null
      : entry.graphqlErrors[0] ?? entry.note;

  return {
    queryKey: entry.queryKey,
    status: entry.status,
    httpStatus: entry.httpStatus,
    graphqlErrorCategory,
    graphqlErrorMessage: sanitizeTeamworkGraphDiagnosticMessage(rawError),
    itemCount: entry.itemCount,
    hasNextPage: Boolean(entry.pageInfo?.hasNextPage),
    hasAfterCursor: options.hasAfterCursor,
    requestId: cleanNonEmpty(options.requestId ?? null),
  };
}

export interface ConnectedContextPageResult {
  generatedAtIso: string;
  queryKey: TeamworkGraphPaginatedQueryKey;
  entry: TeamworkGraphProbeEntry<TeamworkGraphWorkItemNode | TeamworkGraphTeamNode>;
}

export const TWG_OPERATIONS = {
  echo: 'remedytrace_twgEcho',
  jiraSpaceWorkItems: 'remedytrace_jiraSpaceWorkItems',
  atlassianTeamsBySpace: 'remedytrace_atlassianTeamsBySpace',
  atlassianUserInTeams: 'remedytrace_atlassianUserInTeams',
  atlassianUserAssignedJiraWorkItems: 'remedytrace_userAssignedWorkItems',
  atlassianUserReportedJiraWorkItems: 'remedytrace_userReportedWorkItems',
} as const satisfies Record<TeamworkGraphQueryKey, string>;

export const TWG_ECHO_QUERY = `
query ${TWG_OPERATIONS.echo}($msg: String!) {
  echo(myString: $msg)
}
`.trim();

const JIRA_WORK_ITEM_FIELDS_FRAGMENT = `
__typename
... on JiraWorkItem {
  id
  issueId
  key
  summary
  webUrl
  createdAt
  dueAt
  issueType {
    name
  }
  status {
    name
    statusCategory {
      key
      name
    }
  }
}
`.trim();

const ATLASSIAN_TEAM_FIELDS_FRAGMENT = `
__typename
... on AtlassianTeam {
  id
  displayName
  description
  profileUrl
  organizationId
}
`.trim();

export const TWG_JIRA_SPACE_WORK_ITEMS_QUERY = `
query ${TWG_OPERATIONS.jiraSpaceWorkItems}($spaceAri: ID!, $first: Int!, $after: String) {
  jiraSpaceWorkItems(spaceAri: $spaceAri, first: $first, after: $after) {
    edges {
      node {
        ${JIRA_WORK_ITEM_FIELDS_FRAGMENT}
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
`.trim();

export const TWG_ATLASSIAN_TEAMS_BY_SPACE_QUERY = `
query ${TWG_OPERATIONS.atlassianTeamsBySpace}($spaceAri: ID!, $first: Int!, $after: String) {
  atlassianTeamsBySpace(spaceAri: $spaceAri, first: $first, after: $after) {
    edges {
      node {
        ${ATLASSIAN_TEAM_FIELDS_FRAGMENT}
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
`.trim();

export const TWG_ATLASSIAN_USER_IN_TEAMS_QUERY = `
query ${TWG_OPERATIONS.atlassianUserInTeams}($userId: ID!, $first: Int!, $after: String) {
  atlassianUserInTeams(userId: $userId, first: $first, after: $after) {
    edges {
      node {
        ${ATLASSIAN_TEAM_FIELDS_FRAGMENT}
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
`.trim();

export const TWG_ATLASSIAN_USER_ASSIGNED_WORK_ITEMS_QUERY = `
query ${TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems}($userId: ID!, $first: Int!, $after: String) {
  atlassianUserAssignedJiraWorkItems(userId: $userId, first: $first, after: $after) {
    edges {
      node {
        ${JIRA_WORK_ITEM_FIELDS_FRAGMENT}
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
`.trim();

export const TWG_ATLASSIAN_USER_REPORTED_WORK_ITEMS_QUERY = `
query ${TWG_OPERATIONS.atlassianUserReportedJiraWorkItems}($userId: ID!, $first: Int!, $after: String) {
  atlassianUserReportedJiraWorkItems(userId: $userId, first: $first, after: $after) {
    edges {
      node {
        ${JIRA_WORK_ITEM_FIELDS_FRAGMENT}
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
`.trim();

function cleanNonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function clampTeamworkGraphPageSize(first?: number): number {
  if (typeof first !== 'number' || !Number.isFinite(first)) {
    return TEAMWORK_GRAPH_MAX_PAGE_SIZE;
  }
  return Math.max(1, Math.min(TEAMWORK_GRAPH_MAX_PAGE_SIZE, Math.floor(first)));
}

export function buildJiraWorkItemAri(
  cloudId: string | null | undefined,
  issueId: string | null | undefined,
): string | null {
  const c = cleanNonEmpty(cloudId);
  const i = cleanNonEmpty(issueId);
  if (!c || !i) return null;
  return `ari:cloud:jira:${c}:issue/${i}`;
}

export function buildJiraSpaceAri(
  cloudId: string | null | undefined,
  projectId: string | null | undefined,
): string | null {
  const c = cleanNonEmpty(cloudId);
  const p = cleanNonEmpty(projectId);
  if (!c || !p) return null;
  return `ari:cloud:jira:${c}:project/${p}`;
}

export function buildAtlassianUserAri(
  accountId: string | null | undefined,
): string | null {
  const a = cleanNonEmpty(accountId);
  if (!a) return null;
  if (a.startsWith('ari:cloud:identity::user/')) {
    return a;
  }
  return `ari:cloud:identity::user/${a}`;
}

export function extractCloudIdFromContext(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null;
  const rec = context as Record<string, unknown>;
  const direct = cleanNonEmpty(typeof rec.cloudId === 'string' ? rec.cloudId : null);
  if (direct) return direct;

  const installContext = cleanNonEmpty(
    typeof rec.installContext === 'string' ? rec.installContext : null,
  );
  if (installContext) {
    const match = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
      installContext,
    );
    if (match) return match[1];
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function parseWorkItemNode(raw: unknown): TeamworkGraphWorkItemNode | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = readString(rec.id);
  if (!id) return null;
  const statusRec = asRecord(rec.status);
  const catRec = asRecord(statusRec?.statusCategory);
  const typeRec = asRecord(rec.issueType);
  return {
    id,
    issueId: readString(rec.issueId),
    key: readString(rec.key),
    summary: readString(rec.summary),
    statusName: readString(statusRec?.name),
    statusCategoryKey: readString(catRec?.key),
    issueTypeName: readString(typeRec?.name),
    webUrl: readString(rec.webUrl),
    createdAt: readString(rec.createdAt),
    dueAt: readString(rec.dueAt),
    typename: readString(rec.__typename),
  };
}

function parseTeamNode(raw: unknown): TeamworkGraphTeamNode | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = readString(rec.id);
  if (!id) return null;
  return {
    id,
    displayName: readString(rec.displayName) ?? readString(rec.name),
    description: readString(rec.description),
    profileUrl: readString(rec.profileUrl),
    organizationId: readString(rec.organizationId),
    typename: readString(rec.__typename),
  };
}

function classifyGraphqlFailure(
  http: TeamworkGraphHttpResult,
): {
  status: 'unsupported' | 'permission-or-scope-unavailable' | 'error';
  messages: string[];
} {
  const messages = (http.errors ?? []).map((e) => e.message).filter(Boolean);
  if (http.rawError) messages.push(http.rawError);
  const combined = messages.join(' | ').toLowerCase();

  if (
    http.httpStatus === 401 ||
    http.httpStatus === 403 ||
    combined.includes('unauthorized') ||
    combined.includes('forbidden') ||
    combined.includes('scope') ||
    combined.includes('permission')
  ) {
    return { status: 'permission-or-scope-unavailable', messages };
  }

  if (
    combined.includes('cannot query field') ||
    combined.includes('unknown field') ||
    combined.includes('fieldundefined') ||
    combined.includes('validation error') ||
    combined.includes('not implemented') ||
    combined.includes('feature_unavailable')
  ) {
    return { status: 'unsupported', messages };
  }

  return { status: 'error', messages };
}

function extractConnectionNodes<T>(
  connectionRaw: unknown,
  parser: (rawNode: unknown) => T | null,
): T[] {
  const conn = asRecord(connectionRaw);
  if (!conn || !Array.isArray(conn.edges)) return [];
  const items: T[] = [];
  for (const edge of conn.edges) {
    const edgeRec = asRecord(edge);
    if (!edgeRec) continue;
    const parsed = parser(edgeRec.node);
    if (parsed) items.push(parsed);
  }
  return items;
}

function extractConnectionPageInfo(connectionRaw: unknown): TeamworkGraphPageInfo {
  const conn = asRecord(connectionRaw);
  const pageInfoRec = asRecord(conn?.pageInfo);
  return {
    hasNextPage: pageInfoRec?.hasNextPage === true,
    endCursor: readString(pageInfoRec?.endCursor),
  };
}

const EMPTY_PAGE_INFO: TeamworkGraphPageInfo = {
  hasNextPage: false,
  endCursor: null,
};

async function runSingleProbe<T>(options: {
  queryKey: TeamworkGraphQueryKey;
  gateway: TeamworkGraphGateway;
  query: string;
  variables?: Record<string, unknown>;
  operationName: string;
  skipReason?: string | null;
  extractItems: (data: Record<string, unknown>) => T[];
  extractPageInfo?: (data: Record<string, unknown>) => TeamworkGraphPageInfo;
}): Promise<TeamworkGraphProbeEntry<T>> {
  if (!isValidTeamworkGraphOperationName(options.operationName)) {
    return {
      queryKey: options.queryKey,
      operationName: options.operationName,
      status: 'error',
      httpStatus: null,
      itemCount: 0,
      items: [],
      pageInfo: EMPTY_PAGE_INFO,
      graphqlErrors: [
        `Invalid Teamwork Graph operation name "${options.operationName}". Expected [company]_[operation] with company >= 3 chars and operation >= 4 chars.`,
      ],
      note: 'Invalid Teamwork Graph operation name format.',
    };
  }

  if (options.skipReason) {
    return {
      queryKey: options.queryKey,
      operationName: options.operationName,
      status: 'skipped',
      httpStatus: null,
      itemCount: 0,
      items: [],
      pageInfo: EMPTY_PAGE_INFO,
      graphqlErrors: [],
      note: options.skipReason,
    };
  }

  const http = await options.gateway.executeQuery(
    options.query,
    options.variables,
    options.operationName,
  );

  if (!http.ok || (http.errors && http.errors.length > 0)) {
    const failure = classifyGraphqlFailure(http);
    return {
      queryKey: options.queryKey,
      operationName: options.operationName,
      status: failure.status,
      httpStatus: http.httpStatus,
      itemCount: 0,
      items: [],
      pageInfo: EMPTY_PAGE_INFO,
      graphqlErrors: failure.messages,
      note: failure.messages[0] ?? `HTTP ${http.httpStatus}`,
    };
  }

  const dataRec = asRecord(http.data) ?? {};
  const items = options.extractItems(dataRec);
  const pageInfo = options.extractPageInfo ? options.extractPageInfo(dataRec) : EMPTY_PAGE_INFO;

  if (items.length === 0) {
    return {
      queryKey: options.queryKey,
      operationName: options.operationName,
      status: 'empty',
      httpStatus: http.httpStatus,
      itemCount: 0,
      items: [],
      pageInfo,
      graphqlErrors: [],
      note: 'Query succeeded with 0 returned nodes (either no linked graph items exist or ungranted scopes filtered results).',
    };
  }

  return {
    queryKey: options.queryKey,
    operationName: options.operationName,
    status: 'available',
    httpStatus: http.httpStatus,
    itemCount: items.length,
    items,
    pageInfo,
    graphqlErrors: [],
    note: null,
  };
}

export async function probeTeamworkGraphQueries(options: {
  gateway: TeamworkGraphGateway;
  cloudId: string | null;
  issueId: string | null;
  issueKey?: string | null;
  projectId: string | null;
  userAccountId: string | null;
  first?: number;
  cursors?: Partial<Record<TeamworkGraphPaginatedQueryKey, string | null | undefined>>;
}): Promise<TeamworkGraphProbeResult> {
  const first = clampTeamworkGraphPageSize(options.first);
  const workItemAri = buildJiraWorkItemAri(options.cloudId, options.issueId);
  const spaceAri = buildJiraSpaceAri(options.cloudId, options.projectId);
  const userAri = buildAtlassianUserAri(options.userAccountId);
  const limitations: string[] = [];

  if (!options.cloudId) {
    limitations.push('Missing Forge cloudId in invocation context; cannot construct Jira ARIs.');
  }

  const withCursor = (
    baseVars: Record<string, unknown>,
    queryKey: TeamworkGraphPaginatedQueryKey,
  ): Record<string, unknown> => {
    const after = cleanNonEmpty(options.cursors?.[queryKey] ?? null);
    return after ? { ...baseVars, after } : baseVars;
  };

  const echo = await runSingleProbe<{ echo: string }>({
    queryKey: 'echo',
    gateway: options.gateway,
    query: TWG_ECHO_QUERY,
    variables: { msg: `remedytrace-${options.issueKey ?? 'probe'}` },
    operationName: TWG_OPERATIONS.echo,
    extractItems: (data) => {
      const val = readString(data.echo);
      return val ? [{ echo: val }] : [];
    },
  });

  const jiraSpaceWorkItems = await runSingleProbe<TeamworkGraphWorkItemNode>({
    queryKey: 'jiraSpaceWorkItems',
    gateway: options.gateway,
    query: TWG_JIRA_SPACE_WORK_ITEMS_QUERY,
    variables: spaceAri ? withCursor({ spaceAri, first }, 'jiraSpaceWorkItems') : undefined,
    operationName: TWG_OPERATIONS.jiraSpaceWorkItems,
    skipReason: spaceAri
      ? null
      : 'Skipped jiraSpaceWorkItems: missing cloudId or Jira numeric project id.',
    extractItems: (data) =>
      extractConnectionNodes(data.jiraSpaceWorkItems, parseWorkItemNode),
    extractPageInfo: (data) => extractConnectionPageInfo(data.jiraSpaceWorkItems),
  });

  const atlassianTeamsBySpace = await runSingleProbe<TeamworkGraphTeamNode>({
    queryKey: 'atlassianTeamsBySpace',
    gateway: options.gateway,
    query: TWG_ATLASSIAN_TEAMS_BY_SPACE_QUERY,
    variables: spaceAri ? withCursor({ spaceAri, first }, 'atlassianTeamsBySpace') : undefined,
    operationName: TWG_OPERATIONS.atlassianTeamsBySpace,
    skipReason: spaceAri
      ? null
      : 'Skipped atlassianTeamsBySpace: missing cloudId or Jira numeric project id.',
    extractItems: (data) =>
      extractConnectionNodes(data.atlassianTeamsBySpace, parseTeamNode),
    extractPageInfo: (data) => extractConnectionPageInfo(data.atlassianTeamsBySpace),
  });

  const atlassianUserInTeams = await runSingleProbe<TeamworkGraphTeamNode>({
    queryKey: 'atlassianUserInTeams',
    gateway: options.gateway,
    query: TWG_ATLASSIAN_USER_IN_TEAMS_QUERY,
    variables: userAri ? withCursor({ userId: userAri, first }, 'atlassianUserInTeams') : undefined,
    operationName: TWG_OPERATIONS.atlassianUserInTeams,
    skipReason: userAri
      ? null
      : 'Skipped atlassianUserInTeams: missing user accountId.',
    extractItems: (data) =>
      extractConnectionNodes(data.atlassianUserInTeams, parseTeamNode),
    extractPageInfo: (data) => extractConnectionPageInfo(data.atlassianUserInTeams),
  });

  const atlassianUserAssignedJiraWorkItems = await runSingleProbe<TeamworkGraphWorkItemNode>({
    queryKey: 'atlassianUserAssignedJiraWorkItems',
    gateway: options.gateway,
    query: TWG_ATLASSIAN_USER_ASSIGNED_WORK_ITEMS_QUERY,
    variables: userAri
      ? withCursor({ userId: userAri, first }, 'atlassianUserAssignedJiraWorkItems')
      : undefined,
    operationName: TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems,
    skipReason: userAri
      ? null
      : 'Skipped atlassianUserAssignedJiraWorkItems: missing user accountId.',
    extractItems: (data) =>
      extractConnectionNodes(data.atlassianUserAssignedJiraWorkItems, parseWorkItemNode),
    extractPageInfo: (data) =>
      extractConnectionPageInfo(data.atlassianUserAssignedJiraWorkItems),
  });

  const atlassianUserReportedJiraWorkItems = await runSingleProbe<TeamworkGraphWorkItemNode>({
    queryKey: 'atlassianUserReportedJiraWorkItems',
    gateway: options.gateway,
    query: TWG_ATLASSIAN_USER_REPORTED_WORK_ITEMS_QUERY,
    variables: userAri
      ? withCursor({ userId: userAri, first }, 'atlassianUserReportedJiraWorkItems')
      : undefined,
    operationName: TWG_OPERATIONS.atlassianUserReportedJiraWorkItems,
    skipReason: userAri
      ? null
      : 'Skipped atlassianUserReportedJiraWorkItems: missing user accountId.',
    extractItems: (data) =>
      extractConnectionNodes(data.atlassianUserReportedJiraWorkItems, parseWorkItemNode),
    extractPageInfo: (data) =>
      extractConnectionPageInfo(data.atlassianUserReportedJiraWorkItems),
  });

  const curated = [
    jiraSpaceWorkItems,
    atlassianTeamsBySpace,
    atlassianUserInTeams,
    atlassianUserAssignedJiraWorkItems,
    atlassianUserReportedJiraWorkItems,
  ];
  const anyAvailable = curated.some((c) => c.status === 'available');
  const anyScopeIssue = curated.some((c) => c.status === 'permission-or-scope-unavailable');
  const anyError = curated.some((c) => c.status === 'error' || c.status === 'unsupported');
  const allSkipped = curated.every((c) => c.status === 'skipped');

  for (const entry of [echo, ...curated]) {
    if (entry.note && entry.status !== 'available') {
      limitations.push(`${entry.queryKey} (${entry.status}): ${entry.note}`);
    }
  }

  let overallStatus: TeamworkGraphProbeResult['overallStatus'];
  if (allSkipped) {
    overallStatus = 'unavailable';
  } else if (anyAvailable && !anyError && !anyScopeIssue) {
    overallStatus = 'available';
  } else if (anyAvailable) {
    overallStatus = 'partial';
  } else if (anyScopeIssue) {
    overallStatus = 'scope-or-permission-unavailable';
  } else if (anyError) {
    overallStatus = 'error';
  } else {
    overallStatus = 'empty';
  }

  return {
    cloudId: options.cloudId,
    aris: {
      workItemAri,
      spaceAri,
      userAri,
    },
    overallStatus,
    echo,
    jiraSpaceWorkItems,
    atlassianTeamsBySpace,
    atlassianUserInTeams,
    atlassianUserAssignedJiraWorkItems,
    atlassianUserReportedJiraWorkItems,
    limitations,
  };
}

export async function fetchConnectedContextPage(options: {
  gateway: TeamworkGraphGateway;
  queryKey: TeamworkGraphPaginatedQueryKey;
  cloudId: string | null;
  projectId: string | null;
  userAccountId: string | null;
  first?: number;
  after?: string | null;
  nowIso?: string;
}): Promise<ConnectedContextPageResult> {
  const first = clampTeamworkGraphPageSize(options.first);
  const spaceAri = buildJiraSpaceAri(options.cloudId, options.projectId);
  const userAri = buildAtlassianUserAri(options.userAccountId);
  const after = cleanNonEmpty(options.after ?? null);
  const generatedAtIso = options.nowIso ?? new Date().toISOString();

  if (options.queryKey === 'jiraSpaceWorkItems') {
    const entry = await runSingleProbe<TeamworkGraphWorkItemNode>({
      queryKey: 'jiraSpaceWorkItems',
      gateway: options.gateway,
      query: TWG_JIRA_SPACE_WORK_ITEMS_QUERY,
      variables: spaceAri ? (after ? { spaceAri, first, after } : { spaceAri, first }) : undefined,
      operationName: TWG_OPERATIONS.jiraSpaceWorkItems,
      skipReason: spaceAri
        ? null
        : 'Skipped jiraSpaceWorkItems: missing cloudId or Jira numeric project id.',
      extractItems: (data) => extractConnectionNodes(data.jiraSpaceWorkItems, parseWorkItemNode),
      extractPageInfo: (data) => extractConnectionPageInfo(data.jiraSpaceWorkItems),
    });
    return { generatedAtIso, queryKey: options.queryKey, entry };
  }

  if (options.queryKey === 'atlassianTeamsBySpace') {
    const entry = await runSingleProbe<TeamworkGraphTeamNode>({
      queryKey: 'atlassianTeamsBySpace',
      gateway: options.gateway,
      query: TWG_ATLASSIAN_TEAMS_BY_SPACE_QUERY,
      variables: spaceAri ? (after ? { spaceAri, first, after } : { spaceAri, first }) : undefined,
      operationName: TWG_OPERATIONS.atlassianTeamsBySpace,
      skipReason: spaceAri
        ? null
        : 'Skipped atlassianTeamsBySpace: missing cloudId or Jira numeric project id.',
      extractItems: (data) => extractConnectionNodes(data.atlassianTeamsBySpace, parseTeamNode),
      extractPageInfo: (data) => extractConnectionPageInfo(data.atlassianTeamsBySpace),
    });
    return { generatedAtIso, queryKey: options.queryKey, entry };
  }

  if (options.queryKey === 'atlassianUserInTeams') {
    const entry = await runSingleProbe<TeamworkGraphTeamNode>({
      queryKey: 'atlassianUserInTeams',
      gateway: options.gateway,
      query: TWG_ATLASSIAN_USER_IN_TEAMS_QUERY,
      variables: userAri ? (after ? { userId: userAri, first, after } : { userId: userAri, first }) : undefined,
      operationName: TWG_OPERATIONS.atlassianUserInTeams,
      skipReason: userAri ? null : 'Skipped atlassianUserInTeams: missing user accountId.',
      extractItems: (data) => extractConnectionNodes(data.atlassianUserInTeams, parseTeamNode),
      extractPageInfo: (data) => extractConnectionPageInfo(data.atlassianUserInTeams),
    });
    return { generatedAtIso, queryKey: options.queryKey, entry };
  }

  if (options.queryKey === 'atlassianUserAssignedJiraWorkItems') {
    const entry = await runSingleProbe<TeamworkGraphWorkItemNode>({
      queryKey: 'atlassianUserAssignedJiraWorkItems',
      gateway: options.gateway,
      query: TWG_ATLASSIAN_USER_ASSIGNED_WORK_ITEMS_QUERY,
      variables: userAri ? (after ? { userId: userAri, first, after } : { userId: userAri, first }) : undefined,
      operationName: TWG_OPERATIONS.atlassianUserAssignedJiraWorkItems,
      skipReason: userAri
        ? null
        : 'Skipped atlassianUserAssignedJiraWorkItems: missing user accountId.',
      extractItems: (data) =>
        extractConnectionNodes(data.atlassianUserAssignedJiraWorkItems, parseWorkItemNode),
      extractPageInfo: (data) =>
        extractConnectionPageInfo(data.atlassianUserAssignedJiraWorkItems),
    });
    return { generatedAtIso, queryKey: options.queryKey, entry };
  }

  const entry = await runSingleProbe<TeamworkGraphWorkItemNode>({
    queryKey: 'atlassianUserReportedJiraWorkItems',
    gateway: options.gateway,
    query: TWG_ATLASSIAN_USER_REPORTED_WORK_ITEMS_QUERY,
    variables: userAri ? (after ? { userId: userAri, first, after } : { userId: userAri, first }) : undefined,
    operationName: TWG_OPERATIONS.atlassianUserReportedJiraWorkItems,
    skipReason: userAri
      ? null
      : 'Skipped atlassianUserReportedJiraWorkItems: missing user accountId.',
    extractItems: (data) =>
      extractConnectionNodes(data.atlassianUserReportedJiraWorkItems, parseWorkItemNode),
    extractPageInfo: (data) =>
      extractConnectionPageInfo(data.atlassianUserReportedJiraWorkItems),
  });
  return { generatedAtIso, queryKey: options.queryKey, entry };
}

export async function buildConnectedContextResult(options: {
  gateway: TeamworkGraphGateway;
  cloudId: string | null;
  userAccountId: string | null;
  availableSpaces: TeamworkGraphSpaceSummary[];
  requestedProjectKey?: string | null;
  first?: number;
  cursors?: Partial<Record<TeamworkGraphPaginatedQueryKey, string | null | undefined>>;
  nowIso?: string;
}): Promise<ConnectedContextResult> {
  const first = clampTeamworkGraphPageSize(options.first);
  const reqKey = cleanNonEmpty(options.requestedProjectKey ?? null);
  const selectedSpace =
    (reqKey
      ? options.availableSpaces.find((s) => s.key.toUpperCase() === reqKey.toUpperCase())
      : undefined) ??
    options.availableSpaces.find((s) => s.key.toUpperCase() === 'MOBL') ??
    options.availableSpaces[0] ??
    null;

  const probe = await probeTeamworkGraphQueries({
    gateway: options.gateway,
    cloudId: options.cloudId,
    issueId: null,
    issueKey: selectedSpace?.key ?? 'workspace',
    projectId: selectedSpace?.id ?? null,
    userAccountId: options.userAccountId,
    first,
    cursors: options.cursors,
  });

  const limitations = [...probe.limitations];
  if (!selectedSpace) {
    limitations.push(
      'No accessible Jira space was returned for this account, so space-scoped Teamwork Graph queries were skipped.',
    );
  }
  if (probe.atlassianTeamsBySpace.status === 'empty') {
    limitations.push(
      'Direct Jira-space-to-Atlassian-team links returned 0 records from atlassianTeamsBySpace. Current user team memberships are displayed separately and are not inferred as space owners.',
    );
  }

  return {
    generatedAtIso: options.nowIso ?? new Date().toISOString(),
    cloudId: options.cloudId,
    pageSizeLimit: TEAMWORK_GRAPH_MAX_PAGE_SIZE,
    selectedSpace,
    availableSpaces: options.availableSpaces,
    currentUser: {
      accountId: options.userAccountId,
      userAri: buildAtlassianUserAri(options.userAccountId),
    },
    probe,
    limitations: Array.from(new Set(limitations)),
  };
}
