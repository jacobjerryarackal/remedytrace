import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronRight,
  Database,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  buildConnectedContextGraphModel,
  formatPaginationCapNote,
  mergeConnectedContextPage,
  type ConnectedContextWorkItemView,
} from '@core/connected-context-view';
import { resolveConnectedContextSpaceParam } from '@core/incident-remediation-view';
import type {
  ConnectedContextResult,
  TeamworkGraphPaginatedQueryKey,
  TeamworkGraphProbeEntry,
} from '@core/teamwork-graph';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import type { SharedConnectedContextController } from '@/App';
import {
  fetchConnectedContext,
  fetchConnectedContextPageClient,
} from '@/lib/workspace-client';
import { ConnectedContextGraph } from '@/components/ConnectedContextGraph';
import { EmptyStatePanel, JiraExternalLink, formatShortDate } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type WorkItemViewTab = 'split' | 'assigned' | 'reported' | 'space';

function QueryStatusBadge({
  status,
}: {
  status: TeamworkGraphProbeEntry['status'];
}) {
  if (status === 'available') return <Badge variant="success">Available</Badge>;
  if (status === 'empty') return <Badge variant="neutral">0 returned</Badge>;
  if (status === 'permission-or-scope-unavailable') {
    return <Badge variant="warning">Permission / scope</Badge>;
  }
  if (status === 'unsupported') return <Badge variant="warning">Unsupported</Badge>;
  if (status === 'skipped') return <Badge variant="neutral">Skipped</Badge>;
  return <Badge variant="critical">Error</Badge>;
}

function formatUtcTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function WorkItemTableSection({
  title,
  subtitle,
  queryKey,
  entry,
  items,
  pageSizeLimit,
  relationBadgeLabel,
  relationBadgeVariant,
  pagingQueryKey,
  pageError,
  onLoadNextPage,
  testId,
}: {
  title: string;
  subtitle: string;
  queryKey: TeamworkGraphPaginatedQueryKey;
  entry: TeamworkGraphProbeEntry<unknown>;
  items: ConnectedContextWorkItemView[];
  pageSizeLimit: number;
  relationBadgeLabel: string;
  relationBadgeVariant: 'accent' | 'warning' | 'neutral';
  pagingQueryKey: TeamworkGraphPaginatedQueryKey | null;
  pageError: string | null;
  onLoadNextPage: (queryKey: TeamworkGraphPaginatedQueryKey) => void;
  testId: string;
}) {
  const hasNext = Boolean(entry.pageInfo?.hasNextPage && entry.pageInfo?.endCursor);
  const isLoadingPage = pagingQueryKey === queryKey;
  const activePageError = pageError ?? entry.paginationError ?? null;
  const hasExistingRows = items.length > 0;
  const isInitialFailure =
    !hasExistingRows &&
    (entry.status === 'permission-or-scope-unavailable' ||
      entry.status === 'unsupported' ||
      entry.status === 'error');

  return (
    <div
      data-testid={testId}
      className="rounded-md border border-borderHairline bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
            <Badge variant={relationBadgeVariant}>{relationBadgeLabel}</Badge>
            <QueryStatusBadge status={entry.status} />
          </div>
          <p className="text-xs text-inkMuted">
            {subtitle} ·{' '}
            <span className="font-mono text-[11px] tabular-nums">
              {formatPaginationCapNote(entry, pageSizeLimit)}
            </span>
          </p>
        </div>

        {hasNext && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagingQueryKey !== null}
            onClick={() => onLoadNextPage(queryKey)}
            data-testid={`paginate-${queryKey}`}
          >
            {isLoadingPage
              ? 'Loading next 25…'
              : activePageError
                ? `Retry next ${pageSizeLimit}`
                : `Load next ${pageSizeLimit}`}
          </Button>
        )}
      </div>

      {activePageError && (
        <div
          role="alert"
          data-testid={`pagination-error-${queryKey}`}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-warnBorder bg-warnBg px-4 py-2.5 text-xs text-warnText"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Additional results could not be loaded ({activePageError}).
              {hasExistingRows
                ? ` ${items.length} previously retrieved item${items.length === 1 ? '' : 's'} remain visible below.`
                : ''}
            </span>
          </div>
          {hasNext && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pagingQueryKey !== null}
              onClick={() => onLoadNextPage(queryKey)}
              data-testid={`retry-paginate-${queryKey}`}
            >
              {isLoadingPage ? 'Retrying…' : 'Retry'}
            </Button>
          )}
        </div>
      )}

      {isInitialFailure ? (
        <div className="px-4 py-4 text-xs text-warnText" role="status">
          <div className="font-medium">
            {entry.status === 'permission-or-scope-unavailable'
              ? 'Permission or Teamwork Graph scope unavailable for this query'
              : entry.status === 'unsupported'
                ? 'Query unsupported in live Teamwork Graph schema'
                : 'Teamwork Graph query failed'}
          </div>
          {entry.note && <p className="mt-1 text-inkMuted">{entry.note}</p>}
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-4 text-xs text-inkMuted">
          Query succeeded with 0 work items returned.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-borderHairline bg-surfaceSubtle text-[11px] font-medium uppercase tracking-wide text-inkMuted">
                <th className="px-3 py-2">Key</th>
                <th className="px-3 py-2">Summary</th>
                <th className="hidden px-3 py-2 lg:table-cell">Type</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Incident intelligence</th>
                <th className="hidden px-3 py-2 md:table-cell">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHairline">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-surfaceSubtle/60">
                  <td className="whitespace-nowrap px-3 py-2.5 align-top font-mono font-medium text-ink">
                    {item.key ? (
                      <JiraExternalLink
                        issueKey={item.key}
                        issueUrl={item.webUrl}
                        isSyntheticDemo={false}
                      />
                    ) : (
                      <span>{item.issueId ?? item.id}</span>
                    )}
                  </td>
                  <td className="max-w-md px-3 py-2.5 align-top text-ink">
                    <div className="font-medium leading-snug">
                      {item.summary ?? 'No summary returned by Teamwork Graph'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-inkMuted lg:hidden">
                      {item.issueTypeName ?? 'Unknown'}
                    </div>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 align-top text-inkMuted lg:table-cell">
                    {item.issueTypeName ?? 'Unknown'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-top">
                    {item.statusName ? (
                      <Badge variant="neutral">{item.statusName}</Badge>
                    ) : (
                      <span className="text-inkMuted">Not returned</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-top">
                    {item.matchedIncidentKey ? (
                      <Link
                        to={`/incidents/${item.matchedIncidentKey}`}
                        className="inline-flex items-center gap-1 font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <span>Analyze {item.matchedIncidentKey}</span>
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    ) : (
                      <span className="text-inkMuted">Not in active window</span>
                    )}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 align-top font-mono text-inkMuted tabular-nums md:table-cell">
                    {formatShortDate(item.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ConnectedContextPage({
  mode,
  snapshot,
  selectedProjectKey = '',
  onSelectProject = () => undefined,
  connectedContextController,
}: {
  mode: WorkspaceMode;
  snapshot: WorkspaceSnapshot;
  selectedProjectKey?: string;
  onSelectProject?: (key: string) => void;
  connectedContextController?: SharedConnectedContextController;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlSpaceParam = searchParams.get('space');
  const activeSpaceKey = resolveConnectedContextSpaceParam({
    urlSpaceParam,
    selectedProjectKey,
  });

  useEffect(() => {
    const cleanUrlSpace = urlSpaceParam?.trim() ?? '';
    if (cleanUrlSpace && cleanUrlSpace !== selectedProjectKey) {
      onSelectProject(cleanUrlSpace);
    }
  }, [urlSpaceParam, selectedProjectKey, onSelectProject]);

  const handleSpaceChange = (nextSpaceKey: string) => {
    onSelectProject(nextSpaceKey);
    const nextParams = new URLSearchParams(searchParams);
    if (nextSpaceKey.trim()) {
      nextParams.set('space', nextSpaceKey.trim());
    } else {
      nextParams.delete('space');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const [localContextData, setLocalContextData] = useState<ConnectedContextResult | null>(null);
  const [localLoading, setLocalLoading] = useState<boolean>(true);
  const [localErrorMessage, setLocalErrorMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [workItemTab, setWorkItemTab] = useState<WorkItemViewTab>('split');
  const [pagingQueryKey, setPagingQueryKey] = useState<TeamworkGraphPaginatedQueryKey | null>(null);
  const [pageErrors, setPageErrors] = useState<
    Partial<Record<TeamworkGraphPaginatedQueryKey, string>>
  >({});

  const sharedEntry = connectedContextController
    ? connectedContextController.getEntry(mode, activeSpaceKey || undefined)
    : null;

  const contextData = connectedContextController
    ? sharedEntry?.status === 'ready'
      ? sharedEntry.data
      : null
    : localContextData;
  const loading = connectedContextController
    ? sharedEntry?.status === 'loading' || sharedEntry?.status === 'idle'
    : localLoading;
  const errorMessage = connectedContextController
    ? sharedEntry?.status === 'error'
      ? sharedEntry.error
      : null
    : localErrorMessage;

  const loadGraph = useCallback(async () => {
    if (connectedContextController) {
      setPageErrors({});
      const current = connectedContextController.getEntry(mode, activeSpaceKey || undefined);
      if (current.status === 'idle') {
        await connectedContextController.ensureLoaded(mode, activeSpaceKey || undefined);
      }
      return;
    }

    setLocalLoading(true);
    setLocalErrorMessage(null);
    setPageErrors({});
    try {
      const result = await fetchConnectedContext({
        mode,
        projectKey: activeSpaceKey || undefined,
      });
      setLocalContextData(result);
    } catch (err) {
      setLocalContextData(null);
      setLocalErrorMessage(
        err instanceof Error ? err.message : 'Unable to load Teamwork Graph connected context.',
      );
    } finally {
      setLocalLoading(false);
    }
  }, [connectedContextController, mode, activeSpaceKey]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (refreshTick === 0) return;
    setPageErrors({});
    if (connectedContextController) {
      void connectedContextController.ensureLoaded(mode, activeSpaceKey || undefined, {
        forceRefresh: true,
      });
      return;
    }
    void loadGraph();
  }, [refreshTick]);

  const handleLoadNextPage = async (queryKey: TeamworkGraphPaginatedQueryKey) => {
    if (!contextData) return;
    const entry = contextData.probe[queryKey];
    const cursor = entry.pageInfo?.endCursor;
    if (!cursor) return;

    setPagingQueryKey(queryKey);
    setPageErrors((prev) => ({ ...prev, [queryKey]: undefined }));
    try {
      const page = await fetchConnectedContextPageClient({
        queryKey,
        projectId: contextData.selectedSpace?.id ?? null,
        after: cursor,
      });
      if (connectedContextController) {
        connectedContextController.mergePage(
          mode,
          activeSpaceKey || contextData.selectedSpace?.key,
          page,
        );
      } else {
        setLocalContextData((prev) => (prev ? mergeConnectedContextPage(prev, page) : prev));
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Failed to load next page for ${queryKey}.`;
      setPageErrors((prev) => ({ ...prev, [queryKey]: msg }));
    } finally {
      setPagingQueryKey(null);
    }
  };

  const graphModel = useMemo(
    () => (contextData ? buildConnectedContextGraphModel(contextData, snapshot.incidents) : null),
    [contextData, snapshot.incidents],
  );

  const queryEntries = useMemo(() => {
    if (!contextData) return [];
    const p = contextData.probe;
    return [
      { label: 'Space work items', queryKey: 'jiraSpaceWorkItems', entry: p.jiraSpaceWorkItems },
      {
        label: 'Assigned to user',
        queryKey: 'atlassianUserAssignedJiraWorkItems',
        entry: p.atlassianUserAssignedJiraWorkItems,
      },
      {
        label: 'Reported by user',
        queryKey: 'atlassianUserReportedJiraWorkItems',
        entry: p.atlassianUserReportedJiraWorkItems,
      },
      {
        label: 'User team memberships',
        queryKey: 'atlassianUserInTeams',
        entry: p.atlassianUserInTeams,
      },
      { label: 'Space teams', queryKey: 'atlassianTeamsBySpace', entry: p.atlassianTeamsBySpace },
    ] as const;
  }, [contextData]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-borderHairline pb-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-ink">Connected context</h1>
          <p className="max-w-3xl text-sm text-inkMuted">
            Verified Jira space, user assignment, reporting, and Atlassian Team relationships from
            the Atlassian Teamwork Graph preview API. Separate from Jira REST incident matching.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {contextData && contextData.availableSpaces.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-inkMuted">
              <span>Jira space</span>
              <select
                aria-label="Select Jira space"
                data-testid="connected-context-space-select"
                value={contextData.selectedSpace?.key ?? activeSpaceKey}
                onChange={(e) => handleSpaceChange(e.target.value)}
                className="h-8 rounded-md border border-borderStrong bg-surface px-2.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {contextData.availableSpaces.map((space) => (
                  <option key={space.id} value={space.key}>
                    {space.key} — {space.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh graph
          </Button>
        </div>
      </div>

      {/* Loading */}
      {loading && !contextData && (
        <div className="space-y-4" aria-busy="true" aria-label="Loading Connected Context">
          <div className="h-20 animate-pulse rounded-md border border-borderHairline bg-surface" />
          <div className="h-72 animate-pulse rounded-md border border-borderHairline bg-surface" />
          <div className="h-44 animate-pulse rounded-md border border-borderHairline bg-surface" />
        </div>
      )}

      {/* Top-level Error or Demo Mode notice */}
      {errorMessage && (
        <div
          role="alert"
          data-testid="connected-context-error"
          className="rounded-md border border-critBorder bg-critBg p-5 text-sm text-critText"
        >
          <h2 className="font-semibold">
            {mode === 'demo'
              ? 'Teamwork Graph requires Live Jira mode'
              : 'Unable to load Teamwork Graph Connected Context'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed">{errorMessage}</p>
          <p className="mt-2 text-xs text-inkMuted">
            Deterministic Jira REST incident intelligence in{' '}
            <Link to="/incidents" className="font-medium text-accent hover:underline">
              Incidents
            </Link>{' '}
            and{' '}
            <Link to="/remediation" className="font-medium text-accent hover:underline">
              Remediation
            </Link>{' '}
            remains unaffected.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* Overall scope-or-permission-unavailable or empty states */}
      {contextData &&
        graphModel &&
        (contextData.probe.overallStatus === 'scope-or-permission-unavailable' ||
          contextData.probe.overallStatus === 'error') && (
          <div
            role="alert"
            data-testid="connected-context-permission-error"
            className="rounded-md border border-warnBorder bg-warnBg p-5 text-sm text-warnText"
          >
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Teamwork Graph access is unavailable or failed</span>
            </div>
            <p className="mt-1 text-xs text-inkMuted">
              All curated graph queries failed or returned permission errors. An{' '}
              <strong className="font-medium text-ink">Organization Administrator</strong> must
              approve RemedyTrace&apos;s five <code className="font-mono">read:graph:*</code> scopes
              for this site during installation or upgrade. Jira REST incident analysis remains
              available across the rest of RemedyTrace.
            </p>
            {contextData.limitations.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-inkMuted">
                {contextData.limitations.slice(0, 4).map((lim) => (
                  <li key={lim}>{lim}</li>
                ))}
              </ul>
            )}
            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRefreshTick((t) => t + 1)}
              >
                Retry Teamwork Graph
              </Button>
            </div>
          </div>
        )}

      {contextData && graphModel && contextData.probe.overallStatus === 'empty' && (
        <div data-testid="connected-context-empty">
          <EmptyStatePanel
            title="No Teamwork Graph relationships returned"
            description={`All curated Teamwork Graph queries succeeded for ${contextData.selectedSpace?.key ?? 'this workspace'}, returning 0 linked work items or team memberships.`}
          />
        </div>
      )}

      {/* Main Content (Available or Partial) */}
      {contextData &&
        graphModel &&
        (contextData.probe.overallStatus === 'available' ||
          contextData.probe.overallStatus === 'partial') && (
          <>
            {/* Partial failure warning banner */}
            {contextData.probe.overallStatus === 'partial' && (
              <div
                role="status"
                data-testid="connected-context-partial-banner"
                className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-warnBorder bg-warnBg px-4 py-3 text-xs text-warnText"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">Partial Teamwork Graph results</div>
                    <p className="mt-0.5 text-inkMuted">
                      Some curated queries succeeded while others lacked scopes or failed. Failed
                      sections are labeled individually below.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Section A: Workspace overview */}
            <section
              aria-labelledby="workspace-overview-heading"
              data-testid="connected-context-overview"
              className="rounded-md border border-borderHairline bg-surface p-4 space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="space-y-0.5">
                  <h2 id="workspace-overview-heading" className="text-base font-semibold text-ink">
                    Workspace overview
                  </h2>
                  <p className="text-sm text-inkMuted tabular-nums">
                    Space{' '}
                    <span className="font-mono font-semibold text-ink">
                      {contextData.selectedSpace?.key ?? 'None'}
                    </span>
                    {contextData.selectedSpace?.name ? ` (${contextData.selectedSpace.name})` : ''}
                    {' · '}
                    <span className="font-semibold text-ink">
                      {graphModel.counts.spaceWorkItemsRetrieved}
                    </span>{' '}
                    space work items retrieved
                    {graphModel.counts.spaceWorkItemsHasMore ? '+' : ''}
                    {' · '}
                    <span className="font-semibold text-ink">
                      {graphModel.counts.assignedWorkItemsRetrieved}
                    </span>{' '}
                    assigned
                    {' · '}
                    <span className="font-semibold text-ink">
                      {graphModel.counts.reportedWorkItemsRetrieved}
                    </span>{' '}
                    reported
                    {graphModel.counts.reportedWorkItemsHasMore ? '+' : ''}
                    {' · '}
                    <span className="font-semibold text-ink">
                      {graphModel.counts.userTeamsRetrieved}
                    </span>{' '}
                    user team memberships
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-inkSubtle">
                  <span className="inline-flex items-center gap-1 rounded border border-borderHairline bg-surfaceSubtle px-2 py-0.5 font-mono text-[11px]">
                    <Database className="h-3 w-3" aria-hidden="true" />
                    Retrieved at {formatUtcTimestamp(contextData.generatedAtIso)}
                  </span>
                </div>
              </div>

              {/* Query Cap & Freshness Ledger */}
              <div className="grid grid-cols-1 divide-y divide-borderHairline rounded border border-borderHairline bg-surfaceSubtle/40 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
                {queryEntries.map(({ label, queryKey, entry }) => (
                  <div key={queryKey} className="px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-medium text-ink">{label}</span>
                      <QueryStatusBadge status={entry.status} />
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-inkMuted tabular-nums">
                      {formatPaginationCapNote(entry, contextData.pageSizeLimit)}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-inkMuted">
                      {entry.operationName}
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-[11px] text-inkMuted">
                API cap notice: each curated Teamwork Graph query returns up to{' '}
                <span className="font-mono font-medium text-ink">
                  first: {contextData.pageSizeLimit}
                </span>{' '}
                nodes per page. Retrieved counts show loaded pages only, not total workspace counts.
              </p>
            </section>

            {/* Section B: Relationship explorer */}
            <ConnectedContextGraph
              model={graphModel}
              spaceKey={contextData.selectedSpace?.key ?? null}
            />

            {/* Section C: Team context */}
            <section
              aria-labelledby="team-context-heading"
              data-testid="team-context-section"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 id="team-context-heading" className="text-base font-semibold text-ink">
                    Team context
                  </h2>
                  <p className="text-xs text-inkMuted">
                    Separates direct Jira space-to-team links from the signed-in user&apos;s personal
                    Atlassian Team memberships.
                  </p>
                </div>

                {contextData.probe.atlassianUserInTeams.pageInfo?.hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pagingQueryKey !== null}
                    onClick={() => void handleLoadNextPage('atlassianUserInTeams')}
                    data-testid="paginate-atlassianUserInTeams"
                  >
                    {pagingQueryKey === 'atlassianUserInTeams'
                      ? 'Loading next teams…'
                      : `Load next ${contextData.pageSizeLimit} teams`}
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.65fr)] lg:items-start">
                {/* Direct Space -> Teams */}
                <div
                  data-testid="space-teams-panel"
                  className="rounded-md border border-borderHairline bg-surface p-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-borderHairline pb-2.5">
                    <h3 className="text-sm font-semibold text-ink">
                      Space-linked teams ({contextData.selectedSpace?.key ?? 'Space'})
                    </h3>
                    <QueryStatusBadge status={contextData.probe.atlassianTeamsBySpace.status} />
                  </div>

                  {graphModel.spaceTeams.length === 0 ? (
                    <div className="mt-3 space-y-1.5 text-xs text-inkMuted">
                      <div className="font-medium text-ink">
                        Direct space-team relationship unavailable
                      </div>
                      <p className="leading-relaxed">
                        <span className="font-mono">atlassianTeamsBySpace</span> returned 0 teams
                        linked to space{' '}
                        <span className="font-mono font-medium text-ink">
                          {contextData.selectedSpace?.key ?? 'selected project'}
                        </span>
                        . User team memberships shown alongside are personal context and are not
                        claimed as owning this space.
                      </p>
                    </div>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {graphModel.spaceTeams.map((team) => (
                        <li
                          key={team.id}
                          className="rounded border border-borderHairline bg-surfaceSubtle px-3 py-2 text-xs"
                        >
                          <div className="font-medium text-ink">{team.displayName ?? team.id}</div>
                          {team.description && (
                            <p className="mt-0.5 text-inkMuted">{team.description}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* User's Atlassian Team memberships */}
                <div
                  data-testid="user-teams-panel"
                  className="rounded-md border border-borderHairline bg-surface p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        Current user&apos;s team memberships ({graphModel.userTeams.length}{' '}
                        retrieved)
                      </h3>
                      <p className="text-[11px] text-inkMuted">
                        Returned by <span className="font-mono">atlassianUserInTeams</span> ·
                        personal memberships only
                      </p>
                    </div>
                    <QueryStatusBadge status={contextData.probe.atlassianUserInTeams.status} />
                  </div>

                  {(pageErrors.atlassianUserInTeams ??
                    contextData.probe.atlassianUserInTeams.paginationError) && (
                    <div
                      role="alert"
                      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-warnBorder bg-warnBg px-3 py-2 text-xs text-warnText"
                    >
                      <span>
                        Additional teams could not be loaded (
                        {pageErrors.atlassianUserInTeams ??
                          contextData.probe.atlassianUserInTeams.paginationError}
                        ).
                      </span>
                      {contextData.probe.atlassianUserInTeams.pageInfo?.endCursor && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pagingQueryKey !== null}
                          onClick={() => void handleLoadNextPage('atlassianUserInTeams')}
                        >
                          Retry
                        </Button>
                      )}
                    </div>
                  )}

                  {graphModel.userTeams.length === 0 ? (
                    <p className="mt-3 text-xs text-inkMuted">
                      No Atlassian team memberships were returned for the current user.
                    </p>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {graphModel.userTeams.map((team) => {
                        const shortTeamId = team.id.split('/').pop() ?? team.id;
                        return (
                          <div
                            key={team.id}
                            data-testid="user-team-item"
                            title={team.id}
                            className="rounded border border-borderHairline bg-surfaceSubtle/50 px-3 py-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5 font-medium text-ink">
                                <Users className="h-3.5 w-3.5 shrink-0 text-okText" aria-hidden="true" />
                                <span className="truncate">{team.displayName ?? team.id}</span>
                              </div>
                              {team.profileUrl && !team.profileUrl.startsWith('#') && (
                                <a
                                  href={team.profileUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`Open ${team.displayName ?? 'team'} profile`}
                                  className="shrink-0 text-accent hover:underline"
                                >
                                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                            {team.description ? (
                              <p className="mt-1 line-clamp-2 text-[11px] text-inkMuted">
                                {team.description}
                              </p>
                            ) : (
                              <div className="mt-1 truncate font-mono text-[10px] text-inkMuted">
                                ID {shortTeamId}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Section D: Work-item context */}
            <section
              aria-labelledby="work-item-context-heading"
              data-testid="work-item-context-section"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 id="work-item-context-heading" className="text-base font-semibold text-ink">
                    Work-item context
                  </h2>
                  <p className="text-xs text-inkMuted">
                    Assigned, reported, and space-linked Jira work items returned by Teamwork Graph.
                    Items present in RemedyTrace&apos;s Jira REST incident workspace include direct
                    analysis links.
                  </p>
                </div>

                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Filter work-item context view"
                >
                  {(
                    [
                      ['split', 'All relationships (separate)'],
                      ['assigned', `Assigned (${graphModel.assignedWorkItems.length})`],
                      ['reported', `Reported (${graphModel.reportedWorkItems.length})`],
                      ['space', `Space (${graphModel.spaceWorkItems.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setWorkItemTab(key)}
                      aria-pressed={workItemTab === key}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        workItemTab === key
                          ? 'border-accent bg-accentSoft text-accent'
                          : 'border-borderHairline bg-surface text-inkMuted hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                {(workItemTab === 'split' || workItemTab === 'assigned') && (
                  <WorkItemTableSection
                    testId="work-items-assigned-section"
                    title="Assigned to current user"
                    subtitle="atlassianUserAssignedJiraWorkItems"
                    queryKey="atlassianUserAssignedJiraWorkItems"
                    entry={contextData.probe.atlassianUserAssignedJiraWorkItems}
                    items={graphModel.assignedWorkItems}
                    pageSizeLimit={contextData.pageSizeLimit}
                    relationBadgeLabel="Assigned"
                    relationBadgeVariant="accent"
                    pagingQueryKey={pagingQueryKey}
                    pageError={pageErrors.atlassianUserAssignedJiraWorkItems ?? null}
                    onLoadNextPage={(qk) => void handleLoadNextPage(qk)}
                  />
                )}

                {(workItemTab === 'split' || workItemTab === 'reported') && (
                  <WorkItemTableSection
                    testId="work-items-reported-section"
                    title="Reported by current user"
                    subtitle="atlassianUserReportedJiraWorkItems"
                    queryKey="atlassianUserReportedJiraWorkItems"
                    entry={contextData.probe.atlassianUserReportedJiraWorkItems}
                    items={graphModel.reportedWorkItems}
                    pageSizeLimit={contextData.pageSizeLimit}
                    relationBadgeLabel="Reported"
                    relationBadgeVariant="warning"
                    pagingQueryKey={pagingQueryKey}
                    pageError={pageErrors.atlassianUserReportedJiraWorkItems ?? null}
                    onLoadNextPage={(qk) => void handleLoadNextPage(qk)}
                  />
                )}

                {(workItemTab === 'split' || workItemTab === 'space') && (
                  <WorkItemTableSection
                    testId="work-items-space-section"
                    title={`Jira space work items (${contextData.selectedSpace?.key ?? 'Space'})`}
                    subtitle="jiraSpaceWorkItems"
                    queryKey="jiraSpaceWorkItems"
                    entry={contextData.probe.jiraSpaceWorkItems}
                    items={graphModel.spaceWorkItems}
                    pageSizeLimit={contextData.pageSizeLimit}
                    relationBadgeLabel="Space"
                    relationBadgeVariant="neutral"
                    pagingQueryKey={pagingQueryKey}
                    pageError={pageErrors.jiraSpaceWorkItems ?? null}
                    onLoadNextPage={(qk) => void handleLoadNextPage(qk)}
                  />
                )}
              </div>
            </section>
          </>
        )}
    </div>
  );
}
