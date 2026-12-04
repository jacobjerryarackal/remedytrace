import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  formatShortDate,
} from '@/components/shared';

type DebtSortKey = 'recurrence' | 'age' | 'status';

export function ReliabilityDebtPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const [sortBy, setSortBy] = useState<DebtSortKey>('recurrence');
  const [serviceFilter, setServiceFilter] = useState<string>('all');

  const unfinished = useMemo(
    () => snapshot.remediationActions.filter((a) => a.isUnfinished),
    [snapshot.remediationActions],
  );

  const services = useMemo(() => {
    const unique = Array.from(new Set(unfinished.map((a) => a.service))).sort();
    return unique;
  }, [unfinished]);

  const sortedAndFiltered = useMemo(() => {
    const list =
      serviceFilter === 'all'
        ? unfinished
        : unfinished.filter((a) => a.service === serviceFilter);

    return [...list].sort((a, b) => {
      if (sortBy === 'recurrence') {
        return (
          b.laterRecurrenceCount - a.laterRecurrenceCount ||
          (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
          a.issueKey.localeCompare(b.issueKey)
        );
      }
      if (sortBy === 'age') {
        return (
          (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
          b.laterRecurrenceCount - a.laterRecurrenceCount ||
          a.issueKey.localeCompare(b.issueKey)
        );
      }
      return (
        a.classification.localeCompare(b.classification) ||
        b.laterRecurrenceCount - a.laterRecurrenceCount
      );
    });
  }, [unfinished, serviceFilter, sortBy]);

  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Reliability debt</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          Unfinished corrective actions ranked transparently by verified later-incident recurrence
          count and issue age. No synthetic risk percentages or hidden scores.
        </p>
      </div>

      {/* Transparent Sorting & Service Filtering */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="debt-service" className="text-xs font-medium text-inkMuted">
            Service
          </label>
          <select
            id="debt-service"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="h-9 rounded-md border border-borderStrong bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="all">All services ({unfinished.length})</option>
            {services.map((svc) => (
              <option key={svc} value={svc}>
                {svc}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Sort reliability debt">
          <span className="text-xs text-inkMuted">Sort by:</span>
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

      {sortedAndFiltered.length === 0 ? (
        <EmptyStatePanel
          title="No outstanding reliability debt in current dataset"
          description={
            snapshot.mode === 'live'
              ? 'No unfinished linked corrective actions were discovered on eligible incidents in Jira.'
              : 'No unfinished actions match the selected service filter.'
          }
          actionLabel={serviceFilter !== 'all' ? 'Show all services' : undefined}
          onAction={serviceFilter !== 'all' ? () => setServiceFilter('all') : undefined}
        />
      ) : (
        <div className="space-y-3">
          {sortedAndFiltered.map((item) => (
            <article
              key={`${item.linkedHistoricalIncidentKey}-${item.issueKey}`}
              className="rounded-md border border-borderHairline bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <JiraExternalLink
                      issueKey={item.issueKey}
                      issueUrl={item.issueUrl}
                      isSyntheticDemo={item.isSyntheticDemo}
                    />
                    <ActionStatusBadge
                      classification={item.classification}
                      isOverdue={item.isOverdue}
                    />
                    <Badge variant="neutral" className="font-mono">
                      {item.service}
                    </Badge>
                  </div>
                  <h2 className="text-sm font-semibold text-ink">{item.summary}</h2>
                </div>

                <div className="text-left font-mono text-xs tabular-nums sm:text-right">
                  <div className="font-semibold text-ink">
                    {item.laterRecurrenceCount} later recurrence
                    {item.laterRecurrenceCount === 1 ? '' : 's'}
                  </div>
                  <div className="text-inkSubtle">
                    {item.ageDays !== null ? `${item.ageDays}d open` : 'Age N/A'} · Due{' '}
                    {formatShortDate(item.dueDate)}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-borderHairline pt-3 text-xs text-inkMuted">
                <div>
                  Linked to{' '}
                  <Link
                    to={`/incidents/${encodeURIComponent(item.linkedHistoricalIncidentKey)}`}
                    className="font-mono font-medium text-accent hover:underline"
                  >
                    {item.linkedHistoricalIncidentKey}
                  </Link>{' '}
                  ({item.relationshipType}) · Owner:{' '}
                  <span className="font-medium text-ink">{item.assignee ?? 'Unassigned'}</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-inkSubtle">Later evidence:</span>
                  {item.laterRecurrenceKeys.length > 0 ? (
                    item.laterRecurrenceKeys.map((recKey) => (
                      <Link
                        key={recKey}
                        to={`/incidents/${encodeURIComponent(recKey)}`}
                        className="rounded border border-borderHairline bg-surfaceSubtle px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink hover:border-blue-300 hover:text-accent"
                      >
                        {recKey}
                      </Link>
                    ))
                  ) : (
                    <span className="text-inkSubtle">No later repeat recorded yet</span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
