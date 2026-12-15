import type { DiscoveredEscalationIssue } from './escalation-signature';
import type { LiveIssueAnalysis } from './live-incident-service';
import {
  mergeConnectedContextPage,
} from './connected-context-view';
import type {
  ConnectedContextPageResult,
  ConnectedContextResult,
  TeamworkGraphProbeEntry,
  TeamworkGraphTeamNode,
  TeamworkGraphWorkItemNode,
} from './teamwork-graph';
import type { WorkspaceMode } from './workspace-types';

export const MAX_CONTEXTUAL_WORK_ITEMS = 6;

export type IncidentGraphEntityRole =
  | 'current-incident'
  | 'historical-match'
  | 'corrective-action'
  | 'existing-escalation'
  | 'workspace-context';

export type IncidentGraphRelationKind = 'assigned' | 'reported' | 'space';

export interface IncidentGraphWorkItemContext {
  id: string;
  key: string | null;
  issueId: string | null;
  summary: string | null;
  statusName: string | null;
  statusCategoryKey: string | null;
  issueTypeName: string | null;
  webUrl: string | null;
  createdAt: string | null;
  role: IncidentGraphEntityRole;
  roleLabel: string;
  relations: IncidentGraphRelationKind[];
  hasActorTie: boolean;
  provenanceLabels: string[];
  relevanceNote: string;
}

export interface IncidentGraphTeamContext {
  id: string;
  displayName: string | null;
  description: string | null;
  profileUrl: string | null;
  organizationId: string | null;
  relation: 'space-linked' | 'user-member';
  provenanceLabel: string;
}

export interface IncidentTeamworkGraphContext {
  incidentKey: string;
  projectKey: string | null;
  selectedSpaceKey: string | null;
  spaceMatchesIncidentProject: boolean;
  overallStatus: ConnectedContextResult['probe']['overallStatus'];
  generatedAtIso: string;
  directInvolvements: IncidentGraphWorkItemContext[];
  actorTiedInvolvements: IncidentGraphWorkItemContext[];
  contextualWorkItems: IncidentGraphWorkItemContext[];
  totalContextualAvailable: number;
  spaceTeams: IncidentGraphTeamContext[];
  userTeams: IncidentGraphTeamContext[];
  hasAnyRecords: boolean;
  queryStatuses: {
    jiraSpaceWorkItems: TeamworkGraphProbeEntry['status'];
    atlassianUserAssignedJiraWorkItems: TeamworkGraphProbeEntry['status'];
    atlassianUserReportedJiraWorkItems: TeamworkGraphProbeEntry['status'];
    atlassianTeamsBySpace: TeamworkGraphProbeEntry['status'];
    atlassianUserInTeams: TeamworkGraphProbeEntry['status'];
  };
  limitations: string[];
}

function normalizeKey(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

function buildProvenanceLabels(
  relations: readonly IncidentGraphRelationKind[],
  spaceKey: string | null,
): string[] {
  const labels: string[] = [];
  if (relations.includes('assigned')) {
    labels.push('Assigned to you (atlassianUserAssignedJiraWorkItems)');
  }
  if (relations.includes('reported')) {
    labels.push('Reported by you (atlassianUserReportedJiraWorkItems)');
  }
  if (relations.includes('space')) {
    labels.push(
      spaceKey
        ? `Jira space ${spaceKey} work item (jiraSpaceWorkItems)`
        : 'Jira space work item (jiraSpaceWorkItems)',
    );
  }
  return labels;
}

function isDoneStatus(statusCategoryKey: string | null): boolean {
  return (statusCategoryKey ?? '').trim().toLowerCase() === 'done';
}

/**
 * Associates already-fetched Teamwork Graph records with an investigated incident strictly
 * through exact Jira issue-key intersections. Never infers or fabricates graph links,
 * and keeps workspace context strictly separate from deterministic similarity matches.
 */
export function buildIncidentTeamworkGraphContext(options: {
  incidentKey: string;
  projectKey?: string | null;
  analysis: LiveIssueAnalysis;
  connectedContext: ConnectedContextResult;
  existingEscalations?: readonly DiscoveredEscalationIssue[];
}): IncidentTeamworkGraphContext {
  const incidentKeyNorm = normalizeKey(options.incidentKey || options.analysis.assessment.issueKey);
  const projectKeyNorm = normalizeKey(
    options.projectKey ?? options.analysis.assessment.projectKey ?? null,
  );
  const selectedSpaceKey = options.connectedContext.selectedSpace?.key ?? null;
  const selectedSpaceNorm = normalizeKey(selectedSpaceKey);
  const spaceMatchesIncidentProject =
    !projectKeyNorm || !selectedSpaceNorm || projectKeyNorm === selectedSpaceNorm;

  const directRoleMap = new Map<
    string,
    { role: IncidentGraphEntityRole; roleLabel: string; relevanceNote: string }
  >();

  const registerDirectRole = (
    rawKey: string | null | undefined,
    role: IncidentGraphEntityRole,
    roleLabel: string,
    relevanceNote: string,
  ) => {
    const key = normalizeKey(rawKey);
    if (!key || directRoleMap.has(key)) return;
    directRoleMap.set(key, { role, roleLabel, relevanceNote });
  };

  registerDirectRole(
    incidentKeyNorm,
    'current-incident',
    'Current incident',
    `Verified intersection with investigated incident ${incidentKeyNorm}.`,
  );

  const escalations =
    options.existingEscalations ?? options.analysis.existingEscalations ?? [];
  for (const esc of escalations) {
    registerDirectRole(
      esc.issueKey,
      'existing-escalation',
      'Existing escalation',
      `Verified intersection with existing escalation ${esc.issueKey} (${esc.status ?? 'Open'}).`,
    );
  }

  for (const match of options.analysis.matches) {
    for (const action of match.correctiveActions) {
      registerDirectRole(
        action.issueKey,
        'corrective-action',
        action.isUnfinished ? 'Unfinished corrective action' : 'Completed corrective action',
        `Linked corrective action (${action.relationshipType}) for matched incident ${match.historicalIssueKey}.`,
      );
    }
    registerDirectRole(
      match.historicalIssueKey,
      'historical-match',
      `${match.tier} historical match`,
      `Deterministic historical match (${match.score.toFixed(4)}) for ${incidentKeyNorm}.`,
    );
  }

  const dedupItems = new Map<
    string,
    { node: TeamworkGraphWorkItemNode; relations: IncidentGraphRelationKind[] }
  >();

  const registerGraphWorkItem = (
    node: TeamworkGraphWorkItemNode,
    relation: IncidentGraphRelationKind,
  ) => {
    const dedupKey = normalizeKey(node.key) || node.id;
    const existing = dedupItems.get(dedupKey);
    if (existing) {
      if (!existing.relations.includes(relation)) {
        existing.relations.push(relation);
      }
      if (!existing.node.summary && node.summary) {
        existing.node = { ...existing.node, summary: node.summary };
      }
      if (!existing.node.statusName && node.statusName) {
        existing.node = {
          ...existing.node,
          statusName: node.statusName,
          statusCategoryKey: node.statusCategoryKey,
        };
      }
      return;
    }
    dedupItems.set(dedupKey, { node, relations: [relation] });
  };

  if (spaceMatchesIncidentProject) {
    for (const item of options.connectedContext.probe.jiraSpaceWorkItems.items) {
      registerGraphWorkItem(item, 'space');
    }
  }
  for (const item of options.connectedContext.probe.atlassianUserAssignedJiraWorkItems.items) {
    registerGraphWorkItem(item, 'assigned');
  }
  for (const item of options.connectedContext.probe.atlassianUserReportedJiraWorkItems.items) {
    registerGraphWorkItem(item, 'reported');
  }

  const directInvolvements: IncidentGraphWorkItemContext[] = [];
  const contextualCandidates: IncidentGraphWorkItemContext[] = [];

  for (const entry of dedupItems.values()) {
    const itemKeyNorm = normalizeKey(entry.node.key);
    const directInfo = itemKeyNorm ? directRoleMap.get(itemKeyNorm) : undefined;
    const hasActorTie =
      entry.relations.includes('assigned') || entry.relations.includes('reported');
    const provenanceLabels = buildProvenanceLabels(
      entry.relations,
      spaceMatchesIncidentProject ? selectedSpaceKey : null,
    );

    if (directInfo) {
      directInvolvements.push({
        id: entry.node.id,
        key: entry.node.key,
        issueId: entry.node.issueId,
        summary: entry.node.summary,
        statusName: entry.node.statusName,
        statusCategoryKey: entry.node.statusCategoryKey,
        issueTypeName: entry.node.issueTypeName,
        webUrl: entry.node.webUrl,
        createdAt: entry.node.createdAt,
        role: directInfo.role,
        roleLabel: directInfo.roleLabel,
        relations: [...entry.relations],
        hasActorTie,
        provenanceLabels,
        relevanceNote: directInfo.relevanceNote,
      });
    } else {
      const relationSummary = entry.relations.includes('assigned')
        ? 'Assigned to caller via Teamwork Graph'
        : entry.relations.includes('reported')
          ? 'Reported by caller via Teamwork Graph'
          : selectedSpaceKey
            ? `Returned in Jira space ${selectedSpaceKey} graph slice`
            : 'Returned by Teamwork Graph';
      contextualCandidates.push({
        id: entry.node.id,
        key: entry.node.key,
        issueId: entry.node.issueId,
        summary: entry.node.summary,
        statusName: entry.node.statusName,
        statusCategoryKey: entry.node.statusCategoryKey,
        issueTypeName: entry.node.issueTypeName,
        webUrl: entry.node.webUrl,
        createdAt: entry.node.createdAt,
        role: 'workspace-context',
        roleLabel: 'Workspace context',
        relations: [...entry.relations],
        hasActorTie,
        provenanceLabels,
        relevanceNote: `${relationSummary} — contextual item only, not matched by deterministic incident similarity.`,
      });
    }
  }

  const rolePriority: Record<IncidentGraphEntityRole, number> = {
    'current-incident': 0,
    'corrective-action': 1,
    'existing-escalation': 2,
    'historical-match': 3,
    'workspace-context': 4,
  };

  directInvolvements.sort(
    (a, b) =>
      Number(b.hasActorTie) - Number(a.hasActorTie) ||
      rolePriority[a.role] - rolePriority[b.role] ||
      (a.key ?? a.id).localeCompare(b.key ?? b.id),
  );

  contextualCandidates.sort(
    (a, b) =>
      Number(b.hasActorTie) - Number(a.hasActorTie) ||
      Number(isDoneStatus(a.statusCategoryKey)) - Number(isDoneStatus(b.statusCategoryKey)) ||
      (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
      (a.key ?? a.id).localeCompare(b.key ?? b.id),
  );

  const contextualWorkItems = contextualCandidates.slice(0, MAX_CONTEXTUAL_WORK_ITEMS);
  const actorTiedInvolvements = directInvolvements.filter((item) => item.hasActorTie);

  const mapTeam = (
    team: TeamworkGraphTeamNode,
    relation: 'space-linked' | 'user-member',
  ): IncidentGraphTeamContext => ({
    id: team.id,
    displayName: team.displayName,
    description: team.description,
    profileUrl: team.profileUrl,
    organizationId: team.organizationId,
    relation,
    provenanceLabel:
      relation === 'space-linked'
        ? 'Linked to Jira space via atlassianTeamsBySpace'
        : 'Caller team membership via atlassianUserInTeams (user context, not verified space/incident ownership)',
  });

  const spaceTeams = spaceMatchesIncidentProject
    ? options.connectedContext.probe.atlassianTeamsBySpace.items.map((t) =>
        mapTeam(t, 'space-linked'),
      )
    : [];
  const userTeams = options.connectedContext.probe.atlassianUserInTeams.items.map((t) =>
    mapTeam(t, 'user-member'),
  );

  const limitations = [...options.connectedContext.limitations];
  if (!spaceMatchesIncidentProject) {
    limitations.push(
      `Teamwork Graph selected space "${selectedSpaceKey}" does not match incident project "${projectKeyNorm}"; space work items and space team links were omitted to prevent cross-project misattribution.`,
    );
  }

  return {
    incidentKey: incidentKeyNorm,
    projectKey: projectKeyNorm || null,
    selectedSpaceKey,
    spaceMatchesIncidentProject,
    overallStatus: options.connectedContext.probe.overallStatus,
    generatedAtIso: options.connectedContext.generatedAtIso,
    directInvolvements,
    actorTiedInvolvements,
    contextualWorkItems,
    totalContextualAvailable: contextualCandidates.length,
    spaceTeams,
    userTeams,
    hasAnyRecords:
      directInvolvements.length > 0 ||
      contextualWorkItems.length > 0 ||
      spaceTeams.length > 0 ||
      userTeams.length > 0,
    queryStatuses: {
      jiraSpaceWorkItems: options.connectedContext.probe.jiraSpaceWorkItems.status,
      atlassianUserAssignedJiraWorkItems:
        options.connectedContext.probe.atlassianUserAssignedJiraWorkItems.status,
      atlassianUserReportedJiraWorkItems:
        options.connectedContext.probe.atlassianUserReportedJiraWorkItems.status,
      atlassianTeamsBySpace: options.connectedContext.probe.atlassianTeamsBySpace.status,
      atlassianUserInTeams: options.connectedContext.probe.atlassianUserInTeams.status,
    },
    limitations: Array.from(new Set(limitations)),
  };
}

// ============================================================================
// Shared per-project Connected Context cache & in-flight request deduplicator
// ============================================================================

export interface ConnectedContextCacheEntry {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: ConnectedContextResult | null;
  error: string | null;
}

export function buildConnectedContextCacheKey(
  mode: WorkspaceMode,
  projectKey?: string | null,
): string {
  const cleanProject = normalizeKey(projectKey);
  return `${mode}:${cleanProject || '__DEFAULT__'}`;
}

export class ConnectedContextCacheStore {
  private entries = new Map<string, ConnectedContextCacheEntry>();
  private inflight = new Map<string, Promise<ConnectedContextResult>>();

  get(mode: WorkspaceMode, projectKey?: string | null): ConnectedContextCacheEntry {
    const key = buildConnectedContextCacheKey(mode, projectKey);
    return (
      this.entries.get(key) ?? {
        status: 'idle',
        data: null,
        error: null,
      }
    );
  }

  setReady(
    mode: WorkspaceMode,
    requestedProjectKey: string | null | undefined,
    data: ConnectedContextResult,
  ): void {
    const entry: ConnectedContextCacheEntry = {
      status: 'ready',
      data,
      error: null,
    };
    this.entries.set(buildConnectedContextCacheKey(mode, requestedProjectKey), entry);
    // Also index by resolved space key when caller omitted projectKey to prevent duplicate fetch
    if (!normalizeKey(requestedProjectKey) && data.selectedSpace?.key) {
      this.entries.set(buildConnectedContextCacheKey(mode, data.selectedSpace.key), entry);
    }
  }

  setLoading(mode: WorkspaceMode, projectKey?: string | null): void {
    const key = buildConnectedContextCacheKey(mode, projectKey);
    const prev = this.entries.get(key);
    this.entries.set(key, {
      status: 'loading',
      data: prev?.data ?? null,
      error: null,
    });
  }

  setError(mode: WorkspaceMode, projectKey: string | null | undefined, message: string): void {
    const key = buildConnectedContextCacheKey(mode, projectKey);
    const prev = this.entries.get(key);
    this.entries.set(key, {
      status: 'error',
      data: prev?.data ?? null,
      error: message,
    });
  }

  mergePage(
    mode: WorkspaceMode,
    projectKey: string | null | undefined,
    page: ConnectedContextPageResult,
  ): ConnectedContextResult | null {
    const current = this.get(mode, projectKey).data;
    if (!current) return null;
    const merged = mergeConnectedContextPage(current, page);
    this.setReady(mode, projectKey, merged);
    if (merged.selectedSpace?.key) {
      this.setReady(mode, merged.selectedSpace.key, merged);
    }
    return merged;
  }

  async ensureLoaded(options: {
    mode: WorkspaceMode;
    projectKey?: string | null;
    forceRefresh?: boolean;
    fetcher: (params: { mode: WorkspaceMode; projectKey?: string }) => Promise<ConnectedContextResult>;
    onStateChange?: () => void;
  }): Promise<ConnectedContextResult> {
    const cleanProject = normalizeKey(options.projectKey) || undefined;
    const cacheKey = buildConnectedContextCacheKey(options.mode, cleanProject);
    const existing = this.entries.get(cacheKey);

    if (!options.forceRefresh && existing?.status === 'ready' && existing.data) {
      return existing.data;
    }

    const activePromise = this.inflight.get(cacheKey);
    if (!options.forceRefresh && activePromise) {
      return activePromise;
    }

    this.setLoading(options.mode, cleanProject);
    options.onStateChange?.();

    const promise = options
      .fetcher({ mode: options.mode, ...(cleanProject ? { projectKey: cleanProject } : {}) })
      .then((result) => {
        this.setReady(options.mode, cleanProject, result);
        options.onStateChange?.();
        return result;
      })
      .catch((err) => {
        const msg =
          err instanceof Error ? err.message : 'Unable to load Teamwork Graph context.';
        this.setError(options.mode, cleanProject, msg);
        options.onStateChange?.();
        throw err;
      })
      .finally(() => {
        this.inflight.delete(cacheKey);
      });

    this.inflight.set(cacheKey, promise);
    return promise;
  }

  clear(): void {
    this.entries.clear();
    this.inflight.clear();
  }
}
