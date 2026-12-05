import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { cleanDisplayTitle } from '@core/workspace-view-helpers';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { EmptyStatePanel, TierBadge, formatDisplayDate, formatShortDate } from '@/components/shared';

type IncidentFilter = 'all' | 'matched' | 'unmatched' | 'incomplete';

export function IncidentsPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<IncidentFilter>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.incidents.filter((inc) => {
      if (filter === 'matched' && inc.analysis.matches.length === 0) return false;
      if (filter === 'unmatched' && inc.analysis.matches.length > 0) return false;
      if (filter === 'incomplete' && inc.missingFields.length === 0) return false;

      if (!q) return true;
      return (
        inc.key.toLowerCase().includes(q) ||
        inc.summary.toLowerCase().includes(q) ||
        inc.components.some((c) => c.toLowerCase().includes(q)) ||
        inc.labels.some((l) => l.toLowerCase().includes(q))
      );
    });
  }, [snapshot.incidents, query, filter]);

  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Incident intelligence</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          Inspect historical matches, deterministic evidence signals, confidence tiers, and metadata
          limitations. Similarity reflects shared evidence, not causation.
        </p>
      </div>

      {/* Filter & Search Bar */}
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
            placeholder="Filter by key, summary, component, label..."
            aria-label="Filter incidents"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Incident filter">
          {(
            [
              ['all', 'All'],
              ['matched', 'Matched'],
              ['unmatched', 'No strong match'],
              ['incomplete', 'Missing metadata'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                filter === value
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
          title="No matching incidents found"
          description={
            snapshot.incidents.length === 0
              ? snapshot.emptyStateReason ?? 'No eligible incidents are present in this dataset.'
              : 'No incidents match the active text or status filter.'
          }
          actionLabel={query || filter !== 'all' ? 'Clear filters' : undefined}
          onAction={
            query || filter !== 'all'
              ? () => {
                  setQuery('');
                  setFilter('all');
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
                  <th className="px-4 py-2.5">Incident</th>
                  <th className="px-4 py-2.5">Service</th>
                  <th className="px-4 py-2.5">Top historical match</th>
                  <th className="px-4 py-2.5">Why it matched / Limitations</th>
                  <th className="px-4 py-2.5">Linked actions</th>
                  <th className="px-4 py-2.5">Occurred</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {filtered.map((inc) => {
                  const topMatch = inc.analysis.matches[0];
                  const actionCount = topMatch?.correctiveActions.length ?? 0;
                  const openCount =
                    topMatch?.correctiveActions.filter((a) => a.isUnfinished).length ?? 0;

                  return (
                    <tr key={inc.key} className="align-top hover:bg-canvas">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/incidents/${encodeURIComponent(inc.key)}`}
                            className="font-mono text-xs font-medium text-accent hover:underline"
                          >
                            {inc.key}
                          </Link>
                          <Badge variant="neutral">{inc.status ?? 'Unknown'}</Badge>
                        </div>
                        <p className="mt-1 max-w-sm font-medium text-ink">
                          {cleanDisplayTitle(inc.summary)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-inkMuted">
                        <span className="font-mono">
                          {inc.components[0] ??
                            inc.labels
                              .find((l) => l.toLowerCase().startsWith('svc-') && l.length > 4)
                              ?.slice(4)
                              .toLowerCase() ??
                            inc.issueType ??
                            'Unassigned'}
                        </span>
                        {inc.analysis.assessment.eligibility.matchedBy === 'label' && (
                          <div className="mt-0.5 text-[11px] text-inkSubtle">
                            {inc.issueType ?? 'Issue'} · incident label
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {topMatch ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <TierBadge tier={topMatch.tier} />
                              <span className="font-mono text-xs tabular-nums text-ink">
                                {topMatch.score.toFixed(2)}
                              </span>
                            </div>
                            <Link
                              to={`/incidents/${encodeURIComponent(topMatch.historicalIssueKey)}`}
                              className="inline-block font-mono text-xs text-accent hover:underline"
                            >
                              {topMatch.historicalIssueKey}
                            </Link>
                          </div>
                        ) : (
                          <TierBadge tier="No strong match" />
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 text-xs text-inkMuted">
                        {topMatch ? (
                          <div className="space-y-1">
                            <p className="text-ink">{topMatch.explanation.reasons[0]}</p>
                            {topMatch.explanation.limitations.length > 0 && (
                              <p className="text-warnText">
                                Note: {topMatch.explanation.limitations[0]}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p>{inc.analysis.noMatchExplanation ?? 'Insufficient evidence.'}</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {!topMatch ? (
                          <span className="text-inkSubtle">-</span>
                        ) : openCount > 0 ? (
                          <Badge variant="warning">{openCount} open</Badge>
                        ) : actionCount > 0 ? (
                          <Badge variant="success">{actionCount} completed</Badge>
                        ) : (
                          <span className="text-inkSubtle">None linked</span>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-inkMuted"
                        title={
                          inc.simulatedOccurredAt
                            ? `Jira created: ${formatShortDate(inc.created)}`
                            : undefined
                        }
                      >
                        {formatDisplayDate(inc.created, inc.simulatedOccurredAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
