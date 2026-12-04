import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Input } from '@/components/ui/input';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  formatShortDate,
} from '@/components/shared';

type RemediationFilter =
  | 'all'
  | 'unfinished'
  | 'Open'
  | 'In progress'
  | 'Blocked'
  | 'Completed'
  | 'overdue';

export function RemediationPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RemediationFilter>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.remediationActions.filter((act) => {
      if (statusFilter === 'unfinished' && !act.isUnfinished) return false;
      if (statusFilter === 'overdue' && !act.isOverdue) return false;
      if (
        (statusFilter === 'Open' ||
          statusFilter === 'In progress' ||
          statusFilter === 'Blocked' ||
          statusFilter === 'Completed') &&
        act.classification !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        act.issueKey.toLowerCase().includes(q) ||
        act.summary.toLowerCase().includes(q) ||
        (act.assignee ?? 'unassigned').toLowerCase().includes(q) ||
        act.linkedHistoricalIncidentKey.toLowerCase().includes(q)
      );
    });
  }, [snapshot.remediationActions, query, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Remediation tracking</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          Explicitly linked corrective-action issues associated with historical incidents, with live
          Jira status, assignees, age, and due dates where set.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-inkSubtle"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by action key, owner, source incident..."
            aria-label="Filter corrective actions"
            className="pl-9"
          />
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

      {filtered.length === 0 ? (
        <EmptyStatePanel
          title="No linked corrective actions match this view"
          description={
            snapshot.remediationActions.length === 0
              ? 'No explicit Jira issue links or subtasks to corrective actions exist for the incidents retrieved in the current mode.'
              : 'No corrective actions match your current filter.'
          }
          actionLabel={query || statusFilter !== 'all' ? 'Reset filters' : undefined}
          onAction={
            query || statusFilter !== 'all'
              ? () => {
                  setQuery('');
                  setStatusFilter('all');
                }
              : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-md border border-borderHairline bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-borderHairline bg-surfaceSubtle text-xs font-medium text-inkMuted">
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Summary & Service</th>
                  <th className="px-4 py-2.5">Jira Status</th>
                  <th className="px-4 py-2.5">Assignee</th>
                  <th className="px-4 py-2.5">Age / Due</th>
                  <th className="px-4 py-2.5">Source incident</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {filtered.map((act) => (
                  <tr key={`${act.linkedHistoricalIncidentKey}-${act.issueKey}`} className="hover:bg-canvas">
                    <td className="whitespace-nowrap px-4 py-3">
                      <JiraExternalLink
                        issueKey={act.issueKey}
                        issueUrl={act.issueUrl}
                        isSyntheticDemo={act.isSyntheticDemo}
                      />
                    </td>
                    <td className="max-w-md px-4 py-3">
                      <p className="font-medium text-ink">{act.summary}</p>
                      <p className="mt-0.5 font-mono text-xs text-inkSubtle">{act.service}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <ActionStatusBadge
                        classification={act.classification}
                        isOverdue={act.isOverdue}
                      />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-inkMuted">
                      {act.assignee ?? 'Unassigned'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-inkMuted">
                      <div>{act.ageDays !== null ? `${act.ageDays}d old` : 'Age N/A'}</div>
                      <div className="text-inkSubtle">Due: {formatShortDate(act.dueDate)}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">
                      <Link
                        to={`/incidents/${encodeURIComponent(act.linkedHistoricalIncidentKey)}`}
                        className="font-mono font-medium text-accent hover:underline"
                      >
                        {act.linkedHistoricalIncidentKey}
                      </Link>
                      <p className="text-inkSubtle">{act.relationshipType}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
