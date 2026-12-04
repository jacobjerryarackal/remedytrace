import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  TierBadge,
  formatShortDate,
} from '@/components/shared';

export function OverviewPage({
  snapshot,
  onModeChange,
}: {
  snapshot: WorkspaceSnapshot;
  onModeChange: (nextMode: WorkspaceMode) => void;
}) {
  const matchedIncidents = snapshot.incidents.filter((i) => i.analysis.matches.length > 0);
  const unfinishedActions = snapshot.remediationActions.filter((a) => a.isUnfinished);
  const recentActivity = snapshot.incidents.slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-borderHairline pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Incident intelligence overview
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-inkMuted">{snapshot.dataScopeNote}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/incidents"
            className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Browse all incidents
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Unified divided summary strip — crisp tabular numbers, no card soup */}
      <section
        aria-label="Summary metrics"
        className="grid grid-cols-1 divide-y divide-borderHairline rounded-md border border-borderHairline bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4"
      >
        <div className="p-4">
          <p className="text-xs font-medium text-inkMuted">Eligible incidents</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {snapshot.summary.eligibleIncidentCount}
          </p>
          <p className="mt-1 text-xs text-inkSubtle">
            {snapshot.limitReached
              ? `Cap reached (${snapshot.retrievalLimit} max)`
              : snapshot.windowLabel}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-inkMuted">Recurring matches</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {snapshot.summary.incidentsWithMatchesCount}
          </p>
          <p className="mt-1 text-xs text-inkSubtle">Strong or Possible evidence tier</p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-inkMuted">Open corrective actions</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {snapshot.summary.openCorrectiveActionsCount}
          </p>
          <p className="mt-1 text-xs text-inkSubtle">
            {snapshot.summary.completedCorrectiveActionsCount} completed linked actions
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-inkMuted">Overdue actions</p>
          <p
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              snapshot.summary.overdueCorrectiveActionsCount > 0 ? 'text-critText' : 'text-ink'
            }`}
          >
            {snapshot.summary.overdueCorrectiveActionsCount}
          </p>
          <p className="mt-1 text-xs text-inkSubtle">Unfinished with past Jira due date</p>
        </div>
      </section>

      {snapshot.emptyStateReason && matchedIncidents.length === 0 ? (
        <EmptyStatePanel
          title={
            snapshot.summary.eligibleIncidentCount === 1
              ? 'Insufficient history for cross-incident matching'
              : 'No recurring incident matches in the current window'
          }
          description={snapshot.emptyStateReason}
          actionLabel={snapshot.mode === 'live' ? 'Inspect Safe Demo Mode (25 incidents)' : undefined}
          onAction={snapshot.mode === 'live' ? () => onModeChange('demo') : undefined}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Recurring Incident Matches */}
        <section className="xl:col-span-7">
          <div className="rounded-md border border-borderHairline bg-surface">
            <div className="flex items-center justify-between border-b border-borderHairline px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">Recurring incident matches</h2>
              <span className="font-mono text-xs text-inkSubtle">
                {matchedIncidents.length} matched
              </span>
            </div>

            {matchedIncidents.length === 0 ? (
              <div className="px-4 py-6 text-sm text-inkMuted">
                No historical incident pairs exceeded confidence thresholds in {snapshot.windowLabel}.
              </div>
            ) : (
              <div className="divide-y divide-borderHairline">
                {matchedIncidents.map((item) => {
                  const topMatch = item.analysis.matches[0];
                  const openCount = topMatch.correctiveActions.filter((a) => a.isUnfinished).length;
                  return (
                    <div
                      key={item.key}
                      className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-canvas sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/incidents/${encodeURIComponent(item.key)}`}
                            className="font-mono text-xs font-medium text-accent hover:underline"
                          >
                            {item.key}
                          </Link>
                          <TierBadge tier={topMatch.tier} />
                          <span className="font-mono text-xs tabular-nums text-inkMuted">
                            {topMatch.score.toFixed(2)}
                          </span>
                          <span className="text-xs text-inkSubtle">
                            resembles{' '}
                            <Link
                              to={`/incidents/${encodeURIComponent(topMatch.historicalIssueKey)}`}
                              className="font-mono font-medium text-ink hover:underline"
                            >
                              {topMatch.historicalIssueKey}
                            </Link>
                          </span>
                        </div>
                        <p className="truncate text-sm text-ink">{item.summary}</p>
                        <p className="text-xs text-inkMuted">
                          {topMatch.explanation.reasons[0]}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {openCount > 0 ? (
                          <Badge variant="warning">{openCount} unfinished fix</Badge>
                        ) : topMatch.correctiveActions.length > 0 ? (
                          <Badge variant="success">Linked fix done</Badge>
                        ) : (
                          <Badge variant="neutral">No linked fix</Badge>
                        )}
                        <Button variant="ghost" size="sm" asChild>
                          <Link to={`/incidents/${encodeURIComponent(item.key)}`}>Inspect</Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Unfinished Linked Corrective Actions */}
        <section className="xl:col-span-5">
          <div className="rounded-md border border-borderHairline bg-surface">
            <div className="flex items-center justify-between border-b border-borderHairline px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">Unfinished linked actions</h2>
              <Link
                to="/remediation"
                className="text-xs font-medium text-accent hover:underline"
              >
                View all
              </Link>
            </div>

            {unfinishedActions.length === 0 ? (
              <div className="px-4 py-6 text-sm text-inkMuted">
                No linked corrective actions are currently open in this dataset.
              </div>
            ) : (
              <div className="divide-y divide-borderHairline">
                {unfinishedActions.slice(0, 6).map((action) => (
                  <div key={`${action.linkedHistoricalIncidentKey}-${action.issueKey}`} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <JiraExternalLink
                        issueKey={action.issueKey}
                        issueUrl={action.issueUrl}
                        isSyntheticDemo={action.isSyntheticDemo}
                      />
                      <ActionStatusBadge
                        classification={action.classification}
                        isOverdue={action.isOverdue}
                      />
                    </div>
                    <p className="mt-1.5 text-sm text-ink">{action.summary}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-inkMuted">
                      <span>Owner: {action.assignee ?? 'Unassigned'}</span>
                      <span>
                        Source:{' '}
                        <Link
                          to={`/incidents/${encodeURIComponent(action.linkedHistoricalIncidentKey)}`}
                          className="font-mono text-ink hover:underline"
                        >
                          {action.linkedHistoricalIncidentKey}
                        </Link>
                      </span>
                      {action.ageDays !== null && (
                        <span className="font-mono tabular-nums">{action.ageDays}d open</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Recent Incident Activity */}
      <section className="rounded-md border border-borderHairline bg-surface">
        <div className="flex items-center justify-between border-b border-borderHairline px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Recent incident activity</h2>
          <span className="text-xs text-inkSubtle">
            Showing {recentActivity.length} of {snapshot.incidents.length} eligible incidents
          </span>
        </div>

        {recentActivity.length === 0 ? (
          <div className="px-4 py-6 text-sm text-inkMuted">
            No eligible incidents retrieved in {snapshot.windowLabel}.
          </div>
        ) : (
          <>
            {/* Mobile stacked rows (<768px) to avoid horizontal table truncation */}
            <div className="divide-y divide-borderHairline md:hidden">
              {recentActivity.map((inc) => {
                const top = inc.analysis.matches[0];
                return (
                  <div key={inc.key} className="space-y-1.5 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/incidents/${encodeURIComponent(inc.key)}`}
                        className="font-mono text-xs font-medium text-accent hover:underline"
                      >
                        {inc.key}
                      </Link>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="neutral">{inc.status ?? 'Unknown'}</Badge>
                        <span className="font-mono text-xs tabular-nums text-inkMuted">
                          {formatShortDate(inc.created)}
                        </span>
                      </div>
                    </div>
                    <p className="text-sm text-ink">{inc.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-inkMuted">
                      <span className="font-mono">
                        {inc.components[0] ?? inc.issueType ?? 'Unassigned'}
                      </span>
                      {top ? (
                        <div className="flex items-center gap-1.5">
                          <TierBadge tier={top.tier} />
                          <span className="font-mono text-xs text-ink">{top.historicalIssueKey}</span>
                        </div>
                      ) : (
                        <span className="text-inkSubtle">No strong match</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Structured desktop/tablet table (>=768px) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-borderHairline bg-surfaceSubtle text-xs font-medium text-inkMuted">
                    <th className="px-3 py-2.5 lg:px-4">Key</th>
                    <th className="px-3 py-2.5 lg:px-4">Summary</th>
                    <th className="hidden px-3 py-2.5 lg:table-cell lg:px-4">Service</th>
                    <th className="px-3 py-2.5 lg:px-4">Status</th>
                    <th className="hidden px-3 py-2.5 lg:table-cell lg:px-4">Created</th>
                    <th className="px-3 py-2.5 lg:px-4">Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderHairline">
                  {recentActivity.map((inc) => {
                    const top = inc.analysis.matches[0];
                    return (
                      <tr key={inc.key} className="hover:bg-canvas">
                        <td className="whitespace-nowrap px-3 py-2.5 lg:px-4">
                          <Link
                            to={`/incidents/${encodeURIComponent(inc.key)}`}
                            className="font-mono text-xs font-medium text-accent hover:underline"
                          >
                            {inc.key}
                          </Link>
                        </td>
                        <td className="max-w-[240px] truncate px-3 py-2.5 text-ink lg:max-w-md lg:px-4">
                          {inc.summary}
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs text-inkMuted lg:table-cell lg:px-4">
                          {inc.components[0] ?? inc.issueType ?? 'Unassigned'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 lg:px-4">
                          <Badge variant="neutral">{inc.status ?? 'Unknown'}</Badge>
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-inkMuted lg:table-cell lg:px-4">
                          {formatShortDate(inc.created)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 lg:px-4">
                          {top ? (
                            <div className="flex items-center gap-1.5">
                              <TierBadge tier={top.tier} />
                              <span className="font-mono text-xs text-inkMuted">
                                {top.historicalIssueKey}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-inkSubtle">No strong match</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
