import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import {
  cleanDisplayTitle,
  filterAndSortRemediation,
  type RemediationSortKey,
  type RemediationStatusFilter,
} from '@core/workspace-view-helpers';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  formatShortDate,
} from '@/components/shared';

export function RemediationPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RemediationStatusFilter>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<RemediationSortKey>('recurrence');

  const services = useMemo(() => {
    return Array.from(new Set(snapshot.remediationActions.map((a) => a.service))).sort();
  }, [snapshot.remediationActions]);

  const filteredAndSorted = useMemo(
    () =>
      filterAndSortRemediation(snapshot.remediationActions, {
        query,
        statusFilter,
        serviceFilter,
        sortBy,
      }),
    [snapshot.remediationActions, query, statusFilter, serviceFilter, sortBy],
  );

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('all');
    setServiceFilter('all');
    setSortBy('recurrence');
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Remediation</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          Explicitly linked corrective actions associated with historical incidents, ranked by
          verified later-incident recurrence evidence and issue age.
        </p>
      </div>

      {/* Unified Filter + Service + Sort Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-inkSubtle"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by action key, owner, source..."
                aria-label="Filter corrective actions"
                className="pl-9"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="remediation-service" className="text-xs font-medium text-inkMuted">
                Service
              </label>
              <select
                id="remediation-service"
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="h-9 rounded-md border border-borderStrong bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="all">All services ({snapshot.remediationActions.length})</option>
                {services.map((svc) => (
                  <option key={svc} value={svc}>
                    {svc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Sort remediation"
          >
            <span className="text-xs font-medium text-inkMuted">Sort by:</span>
            {(
              [
                ['recurrence', 'Recurrence evidence'],
                ['age', 'Age open'],
                ['status', 'Status'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSortBy(key)}
                aria-pressed={sortBy === key}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  sortBy === key
                    ? 'border-accent bg-accentSoft text-accent'
                    : 'border-borderHairline bg-surface text-inkMuted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Status filter">
          {(
            [
              ['all', 'All'],
              ['unfinished', 'Unfinished'],
              ['overdue', 'Overdue'],
              ['Open', 'Open'],
              ['In progress', 'In progress'],
              ['Blocked', 'Blocked'],
              ['Completed', 'Completed'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              aria-pressed={statusFilter === val}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                statusFilter === val
                  ? 'border-accent bg-accentSoft text-accent'
                  : 'border-borderHairline bg-surface text-inkMuted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredAndSorted.length === 0 ? (
        <EmptyStatePanel
          title="No linked corrective actions match this view"
          description={
            snapshot.remediationActions.length === 0
              ? 'No explicit Jira issue links or subtasks to corrective actions exist for the incidents retrieved in the current mode.'
              : 'No corrective actions match your active filter criteria.'
          }
          actionLabel={
            query || statusFilter !== 'all' || serviceFilter !== 'all' ? 'Reset filters' : undefined
          }
          onAction={
            query || statusFilter !== 'all' || serviceFilter !== 'all' ? resetFilters : undefined
          }
        />
      ) : (
        <>
          {/* Mobile & Tablet Cards (< 1024px) — preserves Recurrence evidence without clipping */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
            {filteredAndSorted.map((act) => (
              <div
                key={`${act.linkedHistoricalIncidentKey}-${act.issueKey}-m`}
                data-testid="remediation-card"
                className="rounded-md border border-borderHairline bg-surface p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <JiraExternalLink
                    issueKey={act.issueKey}
                    issueUrl={act.issueUrl}
                    isSyntheticDemo={act.isSyntheticDemo}
                  />
                  <ActionStatusBadge
                    classification={act.classification}
                    isOverdue={act.isOverdue}
                  />
                </div>
                <p className="mt-2 text-sm font-medium text-ink">
                  {cleanDisplayTitle(act.summary)}
                </p>
                <p className="mt-1 font-mono text-inkSubtle">{act.service}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-borderHairline pt-2.5">
                  <div>
                    <dt className="text-inkSubtle">Assignee</dt>
                    <dd className="text-ink">{act.assignee ?? 'Unassigned'}</dd>
                  </div>
                  <div>
                    <dt className="text-inkSubtle">Age / Due</dt>
                    <dd className="font-mono tabular-nums text-ink">
                      {act.ageDays !== null
                        ? `${act.ageDays}d${act.isSimulatedChronology ? ' (simulated)' : ''}`
                        : 'N/A'}{' '}
                      · {formatShortDate(act.dueDate)}
                      {act.dueDate && act.isDueDateSimulated ? ' (simulated)' : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-inkSubtle">Source incident</dt>
                    <dd>
                      <Link
                        to={`/incidents/${encodeURIComponent(act.linkedHistoricalIncidentKey)}`}
                        className="font-mono font-medium text-accent hover:underline"
                      >
                        {act.linkedHistoricalIncidentKey}
                      </Link>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-inkSubtle">Recurrence evidence</dt>
                    <dd className="mt-0.5">
                      {act.laterRecurrenceCount > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={act.isUnfinished ? 'warning' : 'neutral'}>
                            {act.laterRecurrenceCount} later
                          </Badge>
                          {act.laterRecurrenceKeys.map((recKey) => (
                            <Link
                              key={recKey}
                              to={`/incidents/${encodeURIComponent(recKey)}`}
                              className="font-mono font-medium text-accent hover:underline"
                            >
                              {recKey}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span className="text-inkSubtle">0 recurrences</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>

          {/* Desktop Table (>= 1024px) */}
          <div className="hidden overflow-hidden rounded-md border border-borderHairline bg-surface lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-borderHairline bg-surfaceSubtle text-xs font-medium text-inkMuted">
                  <th className="px-3.5 py-2.5">Action</th>
                  <th className="px-3.5 py-2.5">Summary &amp; Service</th>
                  <th className="px-3.5 py-2.5">Jira Status</th>
                  <th className="px-3.5 py-2.5">Assignee</th>
                  <th className="px-3.5 py-2.5">Age / Due</th>
                  <th className="px-3.5 py-2.5">Source</th>
                  <th className="px-3.5 py-2.5">Recurrence evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {filteredAndSorted.map((act) => (
                  <tr
                    key={`${act.linkedHistoricalIncidentKey}-${act.issueKey}`}
                    className="hover:bg-canvas"
                  >
                    <td className="whitespace-nowrap px-3.5 py-3">
                      <JiraExternalLink
                        issueKey={act.issueKey}
                        issueUrl={act.issueUrl}
                        isSyntheticDemo={act.isSyntheticDemo}
                      />
                    </td>
                    <td className="max-w-sm px-3.5 py-3">
                      <p className="font-medium text-ink">{cleanDisplayTitle(act.summary)}</p>
                      <p className="mt-0.5 font-mono text-xs text-inkSubtle">{act.service}</p>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3">
                      <ActionStatusBadge
                        classification={act.classification}
                        isOverdue={act.isOverdue}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-xs text-inkMuted">
                      {act.assignee ?? 'Unassigned'}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 font-mono text-xs tabular-nums text-inkMuted">
                      <div>
                        {act.ageDays !== null
                          ? `${act.ageDays}d old${act.isSimulatedChronology ? ' (simulated)' : ''}`
                          : 'Age N/A'}
                      </div>
                      <div className="text-inkSubtle">
                        Due: {formatShortDate(act.dueDate)}
                        {act.dueDate && act.isDueDateSimulated ? ' (simulated)' : ''}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-xs">
                      <Link
                        to={`/incidents/${encodeURIComponent(act.linkedHistoricalIncidentKey)}`}
                        className="font-mono font-medium text-accent hover:underline"
                      >
                        {act.linkedHistoricalIncidentKey}
                      </Link>
                      <p className="text-inkSubtle">{act.relationshipType}</p>
                    </td>
                    <td className="px-3.5 py-3 text-xs">
                      {act.laterRecurrenceCount > 0 ? (
                        <div className="space-y-1">
                          <Badge variant={act.isUnfinished ? 'warning' : 'neutral'}>
                            {act.laterRecurrenceCount} later{' '}
                            {act.laterRecurrenceCount === 1 ? 'incident' : 'incidents'}
                          </Badge>
                          <div className="flex flex-wrap gap-1.5 font-mono">
                            {act.laterRecurrenceKeys.map((recKey) => (
                              <Link
                                key={recKey}
                                to={`/incidents/${encodeURIComponent(recKey)}`}
                                className="text-accent hover:underline"
                              >
                                {recKey}
                              </Link>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span className="text-inkSubtle">0 recurrences</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
