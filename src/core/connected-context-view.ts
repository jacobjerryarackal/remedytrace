import type {
  ConnectedContextPageResult,
  ConnectedContextResult,
  TeamworkGraphPaginatedQueryKey,
  TeamworkGraphProbeEntry,
  TeamworkGraphTeamNode,
  TeamworkGraphWorkItemNode,
} from './teamwork-graph';
import type { WorkspaceIncidentRecord } from './workspace-types';

export type ConnectedContextEntityKind = 'space' | 'user' | 'work-item' | 'team';

export type ConnectedContextEdgeType =
  | 'SPACE_HAS_WORK_ITEM'
  | 'USER_ASSIGNED_WORK_ITEM'
  | 'USER_REPORTED_WORK_ITEM'
  | 'USER_IN_TEAM'
  | 'SPACE_LINKED_TEAM';

export type WorkItemRelationTag = 'space' | 'assigned' | 'reported';
export type TeamRelationTag = 'user-member' | 'space-linked';

export interface ConnectedContextWorkItemView extends TeamworkGraphWorkItemNode {
  relations: WorkItemRelationTag[];
  matchedIncidentKey: string | null;
  matchedIncidentTier: 'Strong' | 'Possible' | 'No strong match' | null;
  matchedIncidentTopKey: string | null;
}

export interface ConnectedContextTeamView extends TeamworkGraphTeamNode {
  relations: TeamRelationTag[];
}

export interface ConnectedContextNode {
  id: string;
  kind: ConnectedContextEntityKind;
  label: string;
  subtitle: string | null;
  ari: string | null;
  webUrl: string | null;
  statusName: string | null;
  statusCategoryKey: string | null;
  issueTypeName: string | null;
  createdAt: string | null;
  dueAt: string | null;
  description: string | null;
  organizationId: string | null;
  relations: Array<WorkItemRelationTag | TeamRelationTag>;
  matchedIncidentKey: string | null;
  matchedIncidentTier: 'Strong' | 'Possible' | 'No strong match' | null;
}

export interface ConnectedContextEdge {
  id: string;
  edgeType: ConnectedContextEdgeType;
  label: string;
  sourceId: string;
  targetId: string;
  queryKey: TeamworkGraphPaginatedQueryKey;
}

export interface ConnectedContextGraphModel {
  spaceNode: ConnectedContextNode | null;
  userNode: ConnectedContextNode | null;
  nodes: ConnectedContextNode[];
  edges: ConnectedContextEdge[];
  workItems: ConnectedContextWorkItemView[];
  assignedWorkItems: ConnectedContextWorkItemView[];
  reportedWorkItems: ConnectedContextWorkItemView[];
  spaceWorkItems: ConnectedContextWorkItemView[];
  userTeams: ConnectedContextTeamView[];
  spaceTeams: ConnectedContextTeamView[];
  spaceTeamsUnavailable: boolean;
  counts: {
    spaceWorkItemsRetrieved: number;
    spaceWorkItemsHasMore: boolean;
    assignedWorkItemsRetrieved: number;
    assignedWorkItemsHasMore: boolean;
    reportedWorkItemsRetrieved: number;
    reportedWorkItemsHasMore: boolean;
    userTeamsRetrieved: number;
    userTeamsHasMore: boolean;
    spaceTeamsRetrieved: number;
    uniqueWorkItemsRetrieved: number;
  };
}

function normalizeKey(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

export function formatPaginationCapNote(
  entry: Pick<TeamworkGraphProbeEntry<unknown>, 'itemCount' | 'pageInfo' | 'status'>,
  pageSizeLimit: number,
): string {
  if (entry.status === 'skipped') return 'Skipped';
  if (entry.status === 'permission-or-scope-unavailable') return 'Permission or scope unavailable';
  if (entry.status === 'unsupported') return 'Unsupported query in API schema';
  if (entry.status === 'error') return 'Query error';
  if (entry.itemCount === 0) return '0 returned';
  if (entry.pageInfo?.hasNextPage) {
    return `${entry.itemCount} retrieved (page cap ${pageSizeLimit} · more available)`;
  }
  return `${entry.itemCount} retrieved (page complete)`;
}

export function buildConnectedContextGraphModel(
  context: ConnectedContextResult,
  workspaceIncidents: WorkspaceIncidentRecord[] = [],
): ConnectedContextGraphModel {
  const incidentByKey = new Map<string, WorkspaceIncidentRecord>();
  for (const inc of workspaceIncidents) {
    const k = normalizeKey(inc.key);
    if (k) incidentByKey.set(k, inc);
  }

  const workItemMap = new Map<string, ConnectedContextWorkItemView>();

  const registerWorkItem = (node: TeamworkGraphWorkItemNode, relation: WorkItemRelationTag) => {
    const dedupKey = normalizeKey(node.key) || node.id;
    const existing = workItemMap.get(dedupKey);
    const inc = node.key ? incidentByKey.get(normalizeKey(node.key)) : undefined;
    if (existing) {
      if (!existing.relations.includes(relation)) {
        existing.relations.push(relation);
      }
      if (!existing.summary && node.summary) existing.summary = node.summary;
      if (!existing.webUrl && node.webUrl) existing.webUrl = node.webUrl;
      if (!existing.statusName && node.statusName) existing.statusName = node.statusName;
      if (!existing.issueTypeName && node.issueTypeName) existing.issueTypeName = node.issueTypeName;
      return;
    }

    workItemMap.set(dedupKey, {
      ...node,
      relations: [relation],
      matchedIncidentKey: inc ? inc.key : null,
      matchedIncidentTier: inc
        ? inc.analysis.matches[0]?.tier ?? 'No strong match'
        : null,
      matchedIncidentTopKey: inc?.analysis.matches[0]?.historicalIssueKey ?? null,
    });
  };

  for (const item of context.probe.jiraSpaceWorkItems.items) {
    registerWorkItem(item, 'space');
  }
  for (const item of context.probe.atlassianUserAssignedJiraWorkItems.items) {
    registerWorkItem(item, 'assigned');
  }
  for (const item of context.probe.atlassianUserReportedJiraWorkItems.items) {
    registerWorkItem(item, 'reported');
  }

  const teamMap = new Map<string, ConnectedContextTeamView>();
  const registerTeam = (node: TeamworkGraphTeamNode, relation: TeamRelationTag) => {
    const existing = teamMap.get(node.id);
    if (existing) {
      if (!existing.relations.includes(relation)) {
        existing.relations.push(relation);
      }
      return;
    }
    teamMap.set(node.id, {
      ...node,
      relations: [relation],
    });
  };

  for (const team of context.probe.atlassianUserInTeams.items) {
    registerTeam(team, 'user-member');
  }
  for (const team of context.probe.atlassianTeamsBySpace.items) {
    registerTeam(team, 'space-linked');
  }

  const nodes: ConnectedContextNode[] = [];
  const edges: ConnectedContextEdge[] = [];

  const spaceNodeId = context.selectedSpace ? `space:${context.selectedSpace.id}` : null;
  const spaceNode: ConnectedContextNode | null =
    context.selectedSpace && spaceNodeId
      ? {
          id: spaceNodeId,
          kind: 'space',
          label: context.selectedSpace.key,
          subtitle: context.selectedSpace.name,
          ari: context.probe.aris.spaceAri,
          webUrl: null,
          statusName: null,
          statusCategoryKey: null,
          issueTypeName: 'Jira Space',
          createdAt: null,
          dueAt: null,
          description: `Project ID ${context.selectedSpace.id}`,
          organizationId: null,
          relations: [],
          matchedIncidentKey: null,
          matchedIncidentTier: null,
        }
      : null;

  const userNodeId = context.currentUser.userAri ? `user:${context.currentUser.userAri}` : null;
  const userNode: ConnectedContextNode | null =
    context.currentUser.userAri && userNodeId
      ? {
          id: userNodeId,
          kind: 'user',
          label: 'Current user',
          subtitle: context.currentUser.accountId,
          ari: context.currentUser.userAri,
          webUrl: null,
          statusName: null,
          statusCategoryKey: null,
          issueTypeName: 'Atlassian User',
          createdAt: null,
          dueAt: null,
          description: 'Authenticated request-scoped caller (api.asUser())',
          organizationId: null,
          relations: [],
          matchedIncidentKey: null,
          matchedIncidentTier: null,
        }
      : null;

  if (spaceNode) nodes.push(spaceNode);
  if (userNode) nodes.push(userNode);

  const workItems = Array.from(workItemMap.values());
  for (const wi of workItems) {
    const nodeId = `wi:${wi.id}`;
    nodes.push({
      id: nodeId,
      kind: 'work-item',
      label: wi.key ?? wi.issueId ?? wi.id,
      subtitle: wi.summary,
      ari: wi.id,
      webUrl: wi.webUrl,
      statusName: wi.statusName,
      statusCategoryKey: wi.statusCategoryKey,
      issueTypeName: wi.issueTypeName,
      createdAt: wi.createdAt,
      dueAt: wi.dueAt,
      description: null,
      organizationId: null,
      relations: wi.relations,
      matchedIncidentKey: wi.matchedIncidentKey,
      matchedIncidentTier: wi.matchedIncidentTier,
    });

    if (spaceNodeId && wi.relations.includes('space')) {
      edges.push({
        id: `edge:space:${nodeId}`,
        edgeType: 'SPACE_HAS_WORK_ITEM',
        label: 'Space work item',
        sourceId: spaceNodeId,
        targetId: nodeId,
        queryKey: 'jiraSpaceWorkItems',
      });
    }
    if (userNodeId && wi.relations.includes('assigned')) {
      edges.push({
        id: `edge:assigned:${nodeId}`,
        edgeType: 'USER_ASSIGNED_WORK_ITEM',
        label: 'Assigned',
        sourceId: userNodeId,
        targetId: nodeId,
        queryKey: 'atlassianUserAssignedJiraWorkItems',
      });
    }
    if (userNodeId && wi.relations.includes('reported')) {
      edges.push({
        id: `edge:reported:${nodeId}`,
        edgeType: 'USER_REPORTED_WORK_ITEM',
        label: 'Reported',
        sourceId: userNodeId,
        targetId: nodeId,
        queryKey: 'atlassianUserReportedJiraWorkItems',
      });
    }
  }

  const allTeams = Array.from(teamMap.values());
  for (const team of allTeams) {
    const nodeId = `team:${team.id}`;
    nodes.push({
      id: nodeId,
      kind: 'team',
      label: team.displayName ?? team.id,
      subtitle: team.description,
      ari: team.id,
      webUrl: team.profileUrl,
      statusName: null,
      statusCategoryKey: null,
      issueTypeName: 'Atlassian Team',
      createdAt: null,
      dueAt: null,
      description: team.description,
      organizationId: team.organizationId,
      relations: team.relations,
      matchedIncidentKey: null,
      matchedIncidentTier: null,
    });

    if (userNodeId && team.relations.includes('user-member')) {
      edges.push({
        id: `edge:user-team:${nodeId}`,
        edgeType: 'USER_IN_TEAM',
        label: 'User membership',
        sourceId: userNodeId,
        targetId: nodeId,
        queryKey: 'atlassianUserInTeams',
      });
    }
    // Never invent a space -> team edge when atlassianTeamsBySpace returns 0 teams.
    if (spaceNodeId && team.relations.includes('space-linked')) {
      edges.push({
        id: `edge:space-team:${nodeId}`,
        edgeType: 'SPACE_LINKED_TEAM',
        label: 'Space team',
        sourceId: spaceNodeId,
        targetId: nodeId,
        queryKey: 'atlassianTeamsBySpace',
      });
    }
  }

  return {
    spaceNode,
    userNode,
    nodes,
    edges,
    workItems,
    assignedWorkItems: workItems.filter((w) => w.relations.includes('assigned')),
    reportedWorkItems: workItems.filter((w) => w.relations.includes('reported')),
    spaceWorkItems: workItems.filter((w) => w.relations.includes('space')),
    userTeams: allTeams.filter((t) => t.relations.includes('user-member')),
    spaceTeams: allTeams.filter((t) => t.relations.includes('space-linked')),
    spaceTeamsUnavailable:
      context.probe.atlassianTeamsBySpace.items.length === 0 &&
      (context.probe.atlassianTeamsBySpace.status === 'empty' ||
        context.probe.atlassianTeamsBySpace.status === 'permission-or-scope-unavailable' ||
        context.probe.atlassianTeamsBySpace.status === 'unsupported' ||
        context.probe.atlassianTeamsBySpace.status === 'error'),
    counts: {
      spaceWorkItemsRetrieved: context.probe.jiraSpaceWorkItems.itemCount,
      spaceWorkItemsHasMore: Boolean(context.probe.jiraSpaceWorkItems.pageInfo?.hasNextPage),
      assignedWorkItemsRetrieved: context.probe.atlassianUserAssignedJiraWorkItems.itemCount,
      assignedWorkItemsHasMore: Boolean(
        context.probe.atlassianUserAssignedJiraWorkItems.pageInfo?.hasNextPage,
      ),
      reportedWorkItemsRetrieved: context.probe.atlassianUserReportedJiraWorkItems.itemCount,
      reportedWorkItemsHasMore: Boolean(
        context.probe.atlassianUserReportedJiraWorkItems.pageInfo?.hasNextPage,
      ),
      userTeamsRetrieved: context.probe.atlassianUserInTeams.itemCount,
      userTeamsHasMore: Boolean(context.probe.atlassianUserInTeams.pageInfo?.hasNextPage),
      spaceTeamsRetrieved: context.probe.atlassianTeamsBySpace.itemCount,
      uniqueWorkItemsRetrieved: workItems.length,
    },
  };
}

function dedupeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const seen = new Set(existing.map((i) => i.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function mergeProbeEntry<T extends { id: string }>(
  prev: TeamworkGraphProbeEntry<T>,
  incoming: TeamworkGraphProbeEntry<unknown>,
): TeamworkGraphProbeEntry<T> {
  const isFailure =
    incoming.status === 'permission-or-scope-unavailable' ||
    incoming.status === 'error' ||
    incoming.status === 'unsupported' ||
    incoming.status === 'skipped';

  if (isFailure) {
    const errorMessage =
      incoming.note ??
      incoming.graphqlErrors[0] ??
      'Additional results could not be loaded from Teamwork Graph.';

    if (prev.items.length > 0) {
      return {
        ...prev,
        httpStatus: incoming.httpStatus ?? prev.httpStatus,
        graphqlErrors: incoming.graphqlErrors,
        paginationError: errorMessage,
        paginationErrorStatus: incoming.status,
      };
    }

    return {
      ...prev,
      status: incoming.status,
      httpStatus: incoming.httpStatus,
      pageInfo: incoming.pageInfo ?? { hasNextPage: false, endCursor: null },
      graphqlErrors: incoming.graphqlErrors,
      note: incoming.note,
      paginationError: errorMessage,
      paginationErrorStatus: incoming.status,
    };
  }

  const nextItems = dedupeById(prev.items, incoming.items as T[]);
  return {
    ...prev,
    status: nextItems.length > 0 ? 'available' : incoming.status,
    httpStatus: incoming.httpStatus,
    items: nextItems,
    itemCount: nextItems.length,
    pageInfo: incoming.pageInfo ?? { hasNextPage: false, endCursor: null },
    graphqlErrors: [],
    note: incoming.note,
    paginationError: null,
    paginationErrorStatus: null,
  };
}

export function mergeConnectedContextPage(
  current: ConnectedContextResult,
  page: ConnectedContextPageResult,
): ConnectedContextResult {
  const probe = { ...current.probe };

  if (page.queryKey === 'jiraSpaceWorkItems') {
    probe.jiraSpaceWorkItems = mergeProbeEntry(probe.jiraSpaceWorkItems, page.entry);
  } else if (page.queryKey === 'atlassianUserAssignedJiraWorkItems') {
    probe.atlassianUserAssignedJiraWorkItems = mergeProbeEntry(
      probe.atlassianUserAssignedJiraWorkItems,
      page.entry,
    );
  } else if (page.queryKey === 'atlassianUserReportedJiraWorkItems') {
    probe.atlassianUserReportedJiraWorkItems = mergeProbeEntry(
      probe.atlassianUserReportedJiraWorkItems,
      page.entry,
    );
  } else if (page.queryKey === 'atlassianUserInTeams') {
    probe.atlassianUserInTeams = mergeProbeEntry(probe.atlassianUserInTeams, page.entry);
  } else if (page.queryKey === 'atlassianTeamsBySpace') {
    probe.atlassianTeamsBySpace = mergeProbeEntry(probe.atlassianTeamsBySpace, page.entry);
  }

  return {
    ...current,
    generatedAtIso: page.generatedAtIso,
    probe,
  };
}
