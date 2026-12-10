import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  GitBranch,
  Layers,
  ShieldAlert,
  User,
  Users,
} from 'lucide-react';
import type {
  ConnectedContextEdge,
  ConnectedContextEdgeType,
  ConnectedContextGraphModel,
  ConnectedContextNode,
} from '@core/connected-context-view';
import { Badge } from '@/components/ui/badge';
import { JiraExternalLink, formatShortDate } from '@/components/shared';

type EdgeFilter = 'all' | ConnectedContextEdgeType;

interface MeasuredLine {
  id: string;
  edgeType: ConnectedContextEdgeType;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
}

const DEFAULT_GRAPH_WORK_ITEMS_LIMIT = 12;
const DEFAULT_GRAPH_TEAMS_LIMIT = 6;

function edgeStrokeClass(edgeType: ConnectedContextEdgeType, active: boolean): string {
  if (!active) return 'stroke-borderHairline opacity-55';
  if (edgeType === 'USER_ASSIGNED_WORK_ITEM') return 'stroke-accent';
  if (edgeType === 'USER_REPORTED_WORK_ITEM') return 'stroke-warnText';
  if (edgeType === 'USER_IN_TEAM') return 'stroke-okText';
  return 'stroke-inkMuted';
}

function relationLabel(tag: string): string {
  if (tag === 'assigned') return 'Assigned';
  if (tag === 'reported') return 'Reported';
  if (tag === 'space') return 'Space';
  if (tag === 'user-member') return 'Member';
  if (tag === 'space-linked') return 'Space team';
  return tag;
}

export function ConnectedContextGraph({
  model,
  spaceKey,
}: {
  model: ConnectedContextGraphModel;
  spaceKey: string | null;
}) {
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilter>('all');
  const [showAllWorkItems, setShowAllWorkItems] = useState<boolean>(false);
  const [showAllTeams, setShowAllTeams] = useState<boolean>(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(() => {
    return (
      model.workItems.find((w) => w.matchedIncidentKey)?.id
        ? `wi:${model.workItems.find((w) => w.matchedIncidentKey)!.id}`
        : model.nodes.find((n) => n.kind === 'work-item')?.id ??
          model.spaceNode?.id ??
          model.userNode?.id ??
          null
    );
  });

  useEffect(() => {
    if (!selectedNodeId || !model.nodes.some((n) => n.id === selectedNodeId)) {
      const fallback =
        model.workItems.find((w) => w.matchedIncidentKey)?.id
          ? `wi:${model.workItems.find((w) => w.matchedIncidentKey)!.id}`
          : model.nodes.find((n) => n.kind === 'work-item')?.id ??
            model.spaceNode?.id ??
            model.userNode?.id ??
            null;
      setSelectedNodeId(fallback);
    }
  }, [model, selectedNodeId]);

  const visibleEdges = useMemo(() => {
    if (edgeFilter === 'all') return model.edges;
    return model.edges.filter((e) => e.edgeType === edgeFilter);
  }, [model.edges, edgeFilter]);

  const connectedTargetIds = useMemo(() => {
    const set = new Set<string>();
    for (const edge of visibleEdges) {
      set.add(edge.targetId);
      set.add(edge.sourceId);
    }
    return set;
  }, [visibleEdges]);

  const filteredWorkItemNodes = useMemo(
    () =>
      model.nodes.filter(
        (n) => n.kind === 'work-item' && (edgeFilter === 'all' || connectedTargetIds.has(n.id)),
      ),
    [model.nodes, edgeFilter, connectedTargetIds],
  );

  const visibleWorkItemNodes = useMemo(
    () =>
      showAllWorkItems
        ? filteredWorkItemNodes
        : filteredWorkItemNodes.slice(0, DEFAULT_GRAPH_WORK_ITEMS_LIMIT),
    [filteredWorkItemNodes, showAllWorkItems],
  );

  const filteredTeamNodes = useMemo(
    () =>
      model.nodes.filter(
        (n) => n.kind === 'team' && (edgeFilter === 'all' || connectedTargetIds.has(n.id)),
      ),
    [model.nodes, edgeFilter, connectedTargetIds],
  );

  const visibleTeamNodes = useMemo(
    () => (showAllTeams ? filteredTeamNodes : filteredTeamNodes.slice(0, DEFAULT_GRAPH_TEAMS_LIMIT)),
    [filteredTeamNodes, showAllTeams],
  );

  const hiddenWorkItemsCount = Math.max(0, filteredWorkItemNodes.length - visibleWorkItemNodes.length);
  const hiddenTeamsCount = Math.max(0, filteredTeamNodes.length - visibleTeamNodes.length);

  const selectedNode: ConnectedContextNode | null = useMemo(
    () => model.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [model.nodes, selectedNodeId],
  );

  const selectedNodeEdges: ConnectedContextEdge[] = useMemo(() => {
    if (!selectedNode) return [];
    return model.edges.filter(
      (e) => e.sourceId === selectedNode.id || e.targetId === selectedNode.id,
    );
  }, [model.edges, selectedNode]);

  // Measure DOM anchors to draw clean Bezier connectors between left anchors & right entities
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const [lines, setLines] = useState<MeasuredLine[]>([]);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;

    const recompute = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const nextLines: MeasuredLine[] = [];
      const visibleIds = new Set<string>([
        ...(model.spaceNode ? [model.spaceNode.id] : []),
        ...(model.userNode ? [model.userNode.id] : []),
        ...visibleWorkItemNodes.map((n) => n.id),
        ...visibleTeamNodes.map((n) => n.id),
      ]);

      for (const edge of visibleEdges) {
        if (!visibleIds.has(edge.sourceId) || !visibleIds.has(edge.targetId)) continue;
        const srcEl = nodeRefs.current[edge.sourceId];
        const dstEl = nodeRefs.current[edge.targetId];
        if (!srcEl || !dstEl) continue;

        const srcRect = srcEl.getBoundingClientRect();
        const dstRect = dstEl.getBoundingClientRect();
        const x1 = srcRect.right - rect.left;
        const y1 = srcRect.top + srcRect.height / 2 - rect.top;
        const x2 = dstRect.left - rect.left;
        const y2 = dstRect.top + dstRect.height / 2 - rect.top;
        const active =
          !selectedNodeId ||
          edge.sourceId === selectedNodeId ||
          edge.targetId === selectedNodeId;

        nextLines.push({
          id: edge.id,
          edgeType: edge.edgeType,
          label: edge.label,
          x1,
          y1,
          x2,
          y2,
          active,
        });
      }

      setCanvasSize({ width: rect.width, height: rect.height });
      setLines(nextLines);
    };

    recompute();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => recompute()) : null;
    ro?.observe(canvas);
    window.addEventListener('resize', recompute);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', recompute);
    };
  }, [model.spaceNode, model.userNode, visibleEdges, visibleWorkItemNodes, visibleTeamNodes, selectedNodeId]);

  const setNodeRef = (id: string) => (el: HTMLElement | null) => {
    nodeRefs.current[id] = el;
  };

  const anyHasMore =
    model.counts.spaceWorkItemsHasMore ||
    model.counts.assignedWorkItemsHasMore ||
    model.counts.reportedWorkItemsHasMore ||
    model.counts.userTeamsHasMore;

  const availableFilters: Array<{
    key: EdgeFilter;
    label: string;
    count: number;
    hasMore: boolean;
  }> = [
    {
      key: 'all',
      label: 'All loaded relationships',
      count: model.edges.length,
      hasMore: anyHasMore,
    },
    {
      key: 'SPACE_HAS_WORK_ITEM',
      label: 'Space → Work items',
      count: model.edges.filter((e) => e.edgeType === 'SPACE_HAS_WORK_ITEM').length,
      hasMore: model.counts.spaceWorkItemsHasMore,
    },
    {
      key: 'USER_ASSIGNED_WORK_ITEM',
      label: 'User → Assigned',
      count: model.edges.filter((e) => e.edgeType === 'USER_ASSIGNED_WORK_ITEM').length,
      hasMore: model.counts.assignedWorkItemsHasMore,
    },
    {
      key: 'USER_REPORTED_WORK_ITEM',
      label: 'User → Reported',
      count: model.edges.filter((e) => e.edgeType === 'USER_REPORTED_WORK_ITEM').length,
      hasMore: model.counts.reportedWorkItemsHasMore,
    },
    {
      key: 'USER_IN_TEAM',
      label: 'User → Teams',
      count: model.edges.filter((e) => e.edgeType === 'USER_IN_TEAM').length,
      hasMore: model.counts.userTeamsHasMore,
    },
  ];

  return (
    <section aria-labelledby="relationship-explorer-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="relationship-explorer-heading" className="text-base font-semibold text-ink">
            Relationship explorer
          </h2>
          <p className="text-xs text-inkMuted">
            Interactive graph of loaded Teamwork Graph edges ({model.edges.length}
            {anyHasMore ? '+ loaded · more pages available below' : ' loaded'}). Only edges
            returned by live GraphQL connections are drawn; click any entity to inspect metadata
            and links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-inkSubtle">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-inkMuted" aria-hidden="true" />
            Space → Work item
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-accent" aria-hidden="true" />
            User → Assigned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-warnText" aria-hidden="true" />
            User → Reported
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-okText" aria-hidden="true" />
            User → Team
          </span>
        </div>
      </div>

      {/* Edge filter bar */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Filter graph relationships"
      >
        {availableFilters.map((f) => (
          <button
            key={f.key}
            type="button"
            data-testid={`graph-filter-${f.key}`}
            onClick={() => setEdgeFilter(f.key)}
            aria-pressed={edgeFilter === f.key}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              edgeFilter === f.key
                ? 'border-accent bg-accentSoft text-accent'
                : 'border-borderHairline bg-surface text-inkMuted hover:text-ink'
            }`}
          >
            {f.label} ({f.count}
            {f.hasMore ? '+' : ''})
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(290px,0.9fr)] lg:items-start">
        {/* Interactive Graph Stage */}
        <div
          ref={canvasRef}
          data-testid="connected-context-graph"
          className="relative overflow-hidden rounded-md border border-borderHairline bg-surface p-4"
        >
          {/* SVG Bezier Edge Overlay (hidden on very narrow stacks where connectors run vertically) */}
          {canvasSize.width > 540 && lines.length > 0 && (
            <svg
              aria-hidden="true"
              width={canvasSize.width}
              height={canvasSize.height}
              className="pointer-events-none absolute inset-0 hidden sm:block"
            >
              {lines.map((line) => {
                const dx = Math.max(36, (line.x2 - line.x1) * 0.45);
                const d = `M ${line.x1} ${line.y1} C ${line.x1 + dx} ${line.y1}, ${line.x2 - dx} ${line.y2}, ${line.x2} ${line.y2}`;
                return (
                  <path
                    key={line.id}
                    d={d}
                    fill="none"
                    strokeWidth={line.active ? 1.75 : 1}
                    strokeDasharray={
                      line.edgeType === 'USER_REPORTED_WORK_ITEM' ? '4 3' : undefined
                    }
                    className={edgeStrokeClass(line.edgeType, line.active)}
                  />
                );
              })}
            </svg>
          )}

          <div className="relative z-10 grid grid-cols-1 gap-6 sm:grid-cols-[210px_minmax(0,1fr)] sm:gap-10">
            {/* Left Anchor Column: Jira Space + Current User */}
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-inkSubtle">
                  Graph anchors
                </div>
                <div className="space-y-2.5">
                  {model.spaceNode && (
                    <button
                      ref={setNodeRef(model.spaceNode.id)}
                      type="button"
                      data-testid="graph-node-space"
                      onClick={() => setSelectedNodeId(model.spaceNode!.id)}
                      aria-pressed={selectedNodeId === model.spaceNode.id}
                      className={`w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        selectedNodeId === model.spaceNode.id
                          ? 'border-accent bg-accentSoft/60'
                          : 'border-borderStrong bg-surfaceSubtle hover:border-inkSubtle'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <FolderKanban className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        <span className="font-mono">{model.spaceNode.label}</span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-inkMuted">
                        {model.spaceNode.subtitle ?? 'Jira space'}
                      </div>
                      <div className="mt-1.5 text-[11px] text-inkSubtle tabular-nums">
                        {model.counts.spaceWorkItemsRetrieved}
                        {model.counts.spaceWorkItemsHasMore ? '+' : ''} space items loaded
                      </div>
                    </button>
                  )}

                  {model.userNode && (
                    <button
                      ref={setNodeRef(model.userNode.id)}
                      type="button"
                      data-testid="graph-node-user"
                      onClick={() => setSelectedNodeId(model.userNode!.id)}
                      aria-pressed={selectedNodeId === model.userNode.id}
                      className={`w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        selectedNodeId === model.userNode.id
                          ? 'border-accent bg-accentSoft/60'
                          : 'border-borderStrong bg-surfaceSubtle hover:border-inkSubtle'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <User className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        <span>Current user</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-inkMuted">
                        {model.userNode.subtitle ?? 'Authenticated caller'}
                      </div>
                      <div className="mt-1.5 text-[11px] text-inkSubtle tabular-nums">
                        {model.counts.assignedWorkItemsRetrieved}
                        {model.counts.assignedWorkItemsHasMore ? '+' : ''} assigned ·{' '}
                        {model.counts.reportedWorkItemsRetrieved}
                        {model.counts.reportedWorkItemsHasMore ? '+' : ''} reported ·{' '}
                        {model.counts.userTeamsRetrieved}
                        {model.counts.userTeamsHasMore ? '+' : ''} teams
                      </div>
                    </button>
                  )}
                </div>
              </div>

              {model.spaceTeamsUnavailable && (
                <div
                  data-testid="graph-no-space-team-edge"
                  className="rounded-md border border-dashed border-borderStrong bg-surfaceSubtle/70 p-2.5 text-[11px] leading-relaxed text-inkMuted"
                >
                  <div className="flex items-center gap-1 font-medium text-ink">
                    <ShieldAlert className="h-3.5 w-3.5 text-inkSubtle" aria-hidden="true" />
                    No Space → Team link
                  </div>
                  <p className="mt-1">
                    <span className="font-mono">atlassianTeamsBySpace</span> returned 0 teams for{' '}
                    {spaceKey ?? 'this space'}. User team memberships below are personal only.
                  </p>
                </div>
              )}
            </div>

            {/* Right Connected Nodes Column */}
            <div className="space-y-4">
              {/* Connected Work Items */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-inkSubtle tabular-nums">
                    Jira work items ({visibleWorkItemNodes.length}
                    {hiddenWorkItemsCount > 0 || showAllWorkItems
                      ? ` of ${filteredWorkItemNodes.length} loaded`
                      : ''}
                    )
                  </span>
                  <div className="flex items-center gap-2">
                    {filteredWorkItemNodes.length > DEFAULT_GRAPH_WORK_ITEMS_LIMIT && (
                      <button
                        type="button"
                        data-testid="toggle-graph-work-items"
                        onClick={() => setShowAllWorkItems((prev) => !prev)}
                        className="text-[11px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {showAllWorkItems
                          ? `Show top ${DEFAULT_GRAPH_WORK_ITEMS_LIMIT}`
                          : `Show all ${filteredWorkItemNodes.length} loaded`}
                      </button>
                    )}
                    <span className="text-[11px] text-inkSubtle">
                      Click node to inspect
                    </span>
                  </div>
                </div>

                {visibleWorkItemNodes.length === 0 ? (
                  <div className="rounded border border-borderHairline bg-surfaceSubtle px-3 py-2 text-xs text-inkMuted">
                    No work items match the selected relationship filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5">
                    {visibleWorkItemNodes.map((node) => {
                      const isSelected = selectedNodeId === node.id;
                      return (
                        <button
                          key={node.id}
                          ref={setNodeRef(node.id)}
                          type="button"
                          data-testid={`graph-node-${node.label}`}
                          onClick={() => setSelectedNodeId(node.id)}
                          aria-pressed={isSelected}
                          className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                            isSelected
                              ? 'border-accent bg-accentSoft/60'
                              : 'border-borderHairline bg-surface hover:border-borderStrong hover:bg-surfaceSubtle'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-ink">
                                {node.label}
                              </span>
                              {node.issueTypeName && (
                                <span className="text-[11px] text-inkMuted">
                                  {node.issueTypeName}
                                </span>
                              )}
                              {node.statusName && (
                                <Badge variant="neutral">{node.statusName}</Badge>
                              )}
                              {node.matchedIncidentKey && (
                                <Badge variant="accent">Incident match</Badge>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-inkMuted">
                              {node.subtitle ?? 'No summary returned'}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap justify-end gap-1">
                            {node.relations.map((rel) => (
                              <span
                                key={rel}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  rel === 'assigned'
                                    ? 'border-accentBorder bg-accentSoft text-accent'
                                    : rel === 'reported'
                                      ? 'border-warnBorder bg-warnBg text-warnText'
                                      : 'border-borderHairline bg-surfaceSubtle text-inkMuted'
                                }`}
                              >
                                {relationLabel(rel)}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {hiddenWorkItemsCount > 0 && (
                  <p className="mt-1.5 text-[11px] text-inkSubtle">
                    +{hiddenWorkItemsCount} more retrieved work items listed in Work-item context below.
                  </p>
                )}
              </div>

              {/* Connected Atlassian Teams */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-inkSubtle tabular-nums">
                    Atlassian teams ({visibleTeamNodes.length}
                    {hiddenTeamsCount > 0 || showAllTeams
                      ? ` of ${filteredTeamNodes.length} loaded`
                      : ''}
                    )
                  </span>
                  {filteredTeamNodes.length > DEFAULT_GRAPH_TEAMS_LIMIT && (
                    <button
                      type="button"
                      data-testid="toggle-graph-teams"
                      onClick={() => setShowAllTeams((prev) => !prev)}
                      className="text-[11px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {showAllTeams
                        ? `Show top ${DEFAULT_GRAPH_TEAMS_LIMIT}`
                        : `Show all ${filteredTeamNodes.length} loaded`}
                    </button>
                  )}
                </div>

                {visibleTeamNodes.length === 0 ? (
                  <div className="rounded border border-borderHairline bg-surfaceSubtle px-3 py-2 text-xs text-inkMuted">
                    No Atlassian teams connected under the active relationship filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5">
                    {visibleTeamNodes.map((node) => {
                      const isSelected = selectedNodeId === node.id;
                      return (
                        <button
                          key={node.id}
                          ref={setNodeRef(node.id)}
                          type="button"
                          data-testid={`graph-team-node-${node.label}`}
                          onClick={() => setSelectedNodeId(node.id)}
                          aria-pressed={isSelected}
                          className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                            isSelected
                              ? 'border-accent bg-accentSoft/60'
                              : 'border-borderHairline bg-surface hover:border-borderStrong hover:bg-surfaceSubtle'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-ink">
                            <Users className="h-3.5 w-3.5 shrink-0 text-okText" aria-hidden="true" />
                            <span className="truncate">{node.label}</span>
                            {node.subtitle && (
                              <span className="hidden truncate text-[11px] font-normal text-inkMuted md:inline">
                                · {node.subtitle}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 rounded border border-okBorder bg-okBg px-1.5 py-0.5 text-[10px] font-medium text-okText">
                            {node.relations.includes('space-linked') ? 'Space team' : 'User member'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {hiddenTeamsCount > 0 && (
                  <p className="mt-1.5 text-[11px] text-inkSubtle">
                    +{hiddenTeamsCount} additional user team memberships listed in Team context below.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Entity Inspector Panel */}
        <aside
          aria-label="Selected entity metadata"
          data-testid="connected-context-inspector"
          className="rounded-md border border-borderHairline bg-surface p-4 lg:sticky lg:top-6"
        >
          {!selectedNode ? (
            <div className="space-y-1.5 text-xs text-inkMuted">
              <div className="font-medium text-ink">Select a graph entity</div>
              <p>Click any space, user, Jira work item, or Atlassian team to inspect its verified API metadata.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-2.5">
                <div className="flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span className="text-sm font-semibold text-ink">{selectedNode.label}</span>
                </div>
                <Badge variant="neutral">{selectedNode.issueTypeName ?? selectedNode.kind}</Badge>
              </div>

              {selectedNode.subtitle && (
                <p className="text-sm font-medium leading-snug text-ink">{selectedNode.subtitle}</p>
              )}

              {selectedNode.description && (
                <p className="text-xs leading-relaxed text-inkMuted">{selectedNode.description}</p>
              )}

              {/* Verified Relationships */}
              <div className="space-y-1">
                <div className="text-[11px] font-medium uppercase tracking-wide text-inkSubtle">
                  Verified graph relationships
                </div>
                {selectedNodeEdges.length === 0 ? (
                  <p className="text-xs text-inkMuted">No connected edges in current result set.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-inkMuted">
                    {selectedNodeEdges.map((edge) => (
                      <li key={edge.id} className="flex items-center gap-1.5">
                        <GitBranch className="h-3 w-3 shrink-0 text-inkSubtle" aria-hidden="true" />
                        <span>{edge.label}</span>
                        <span className="font-mono text-[11px] text-inkSubtle">
                          ({edge.queryKey})
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Metadata Grid */}
              <dl className="grid grid-cols-1 gap-2 border-t border-borderHairline pt-2.5 text-xs">
                {selectedNode.statusName && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-inkSubtle">Status</dt>
                    <dd className="font-medium text-ink">{selectedNode.statusName}</dd>
                  </div>
                )}
                {selectedNode.createdAt && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-inkSubtle">Created</dt>
                    <dd className="font-mono text-ink tabular-nums">
                      {formatShortDate(selectedNode.createdAt)}
                    </dd>
                  </div>
                )}
                {selectedNode.dueAt && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-inkSubtle">Due</dt>
                    <dd className="font-mono text-ink tabular-nums">
                      {formatShortDate(selectedNode.dueAt)}
                    </dd>
                  </div>
                )}
                {selectedNode.organizationId && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-inkSubtle">Organization</dt>
                    <dd className="font-mono text-[11px] text-inkMuted">
                      {selectedNode.organizationId}
                    </dd>
                  </div>
                )}
                {selectedNode.ari && (
                  <div className="space-y-0.5">
                    <dt className="text-inkSubtle">Atlassian ARI</dt>
                    <dd className="break-all font-mono text-[11px] text-inkMuted">
                      {selectedNode.ari}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Cross-links */}
              <div className="flex flex-wrap items-center gap-2 border-t border-borderHairline pt-2.5">
                {selectedNode.kind === 'work-item' && selectedNode.webUrl && (
                  <JiraExternalLink
                    issueKey={selectedNode.label}
                    issueUrl={selectedNode.webUrl}
                    isSyntheticDemo={false}
                  />
                )}

                {selectedNode.kind === 'team' &&
                  selectedNode.webUrl &&
                  !selectedNode.webUrl.startsWith('#') && (
                    <a
                      href={selectedNode.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      Open Atlassian team profile
                    </a>
                  )}

                {selectedNode.matchedIncidentKey && (
                  <Link
                    to={`/incidents/${selectedNode.matchedIncidentKey}`}
                    className="inline-flex items-center gap-1 rounded border border-accentBorder bg-accentSoft px-2 py-0.5 text-xs font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Open incident analysis ({selectedNode.matchedIncidentKey})
                  </Link>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
