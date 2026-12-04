import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  TierBadge,
  formatShortDate,
} from '@/components/shared';

export function IncidentDetailPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const { issueKey } = useParams<{ issueKey: string }>();
  const navigate = useNavigate();

  const decodedKey = issueKey ? decodeURIComponent(issueKey) : '';
  const incident =
    snapshot.incidents.find((i) => i.key.toUpperCase() === decodedKey.toUpperCase()) ??
    snapshot.incidents[0];

  if (!incident) {
    return (
      <div className="space-y-4">
        <Link
          to="/incidents"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Incident Intelligence
        </Link>
        <EmptyStatePanel
          title="No incident selected"
          description={
            snapshot.emptyStateReason ?? 'No eligible incidents are loaded in the current mode.'
          }
        />
      </div>
    );
  }

  const { analysis } = incident;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderHairline pb-4">
        <div className="space-y-1.5">
          <Link
            to="/incidents"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Incident Intelligence
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <JiraExternalLink
              issueKey={incident.key}
              issueUrl={incident.issueUrl}
              isSyntheticDemo={incident.isSyntheticDemo}
            />
            <Badge variant={analysis.assessment.eligibility.eligible ? 'accent' : 'neutral'}>
              {analysis.assessment.eligibility.eligible ? 'Eligible incident' : 'Not incident'}
            </Badge>
            <Badge variant="neutral">{incident.status ?? 'Unknown status'}</Badge>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">{incident.summary}</h1>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="incident-switcher" className="text-xs font-medium text-inkMuted">
            Switch incident
          </label>
          <select
            id="incident-switcher"
            value={incident.key}
            onChange={(e) => navigate(`/incidents/${encodeURIComponent(e.target.value)}`)}
            className="h-9 rounded-md border border-borderStrong bg-surface px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {snapshot.incidents.map((item) => (
              <option key={item.key} value={item.key}>
                {item.key}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Context Metadata Grid */}
      <section className="rounded-md border border-borderHairline bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">Incident context</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-inkMuted">
          {incident.description ?? 'No description provided on this Jira issue.'}
        </p>

        <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-borderHairline pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-inkSubtle">Issue type</dt>
            <dd className="mt-0.5 font-medium text-ink">{incident.issueType ?? 'Not specified'}</dd>
          </div>
          <div>
            <dt className="text-inkSubtle">Service / Components</dt>
            <dd className="mt-0.5 font-mono text-ink">
              {incident.components.length > 0 ? incident.components.join(', ') : 'None assigned'}
            </dd>
          </div>
          <div>
            <dt className="text-inkSubtle">Labels</dt>
            <dd className="mt-0.5 font-mono text-ink">
              {incident.labels.length > 0 ? incident.labels.join(', ') : 'None'}
            </dd>
          </div>
          <div>
            <dt className="text-inkSubtle">Created / Evaluated</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-ink">
              {formatShortDate(incident.created)} · {analysis.assessment.evaluatedCandidateCount}{' '}
              candidates
            </dd>
          </div>
        </dl>

        {analysis.limitations.length > 0 && (
          <div className="mt-4 rounded border border-warnBorder bg-warnBg px-3 py-2 text-xs text-warnText">
            Missing-data notice: {analysis.limitations.join(' ')}
          </div>
        )}
      </section>

      {/* Historical Incident Comparison + Linked Corrective Actions */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Historical incident comparison</h2>
          <span className="text-xs text-inkSubtle">{analysis.assessment.nonCausationNote}</span>
        </div>

        {analysis.matches.length === 0 ? (
          <EmptyStatePanel
            title="No reliable historical match found"
            description={
              analysis.noMatchExplanation ??
              'No eligible historical incident exceeded confidence thresholds.'
            }
          />
        ) : (
          analysis.matches.map((match) => (
            <article
              key={match.historicalIssueKey}
              className="rounded-md border border-borderHairline bg-surface"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderHairline px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <JiraExternalLink
                    issueKey={match.historicalIssueKey}
                    issueUrl={match.historicalIssueUrl}
                    isSyntheticDemo={incident.isSyntheticDemo}
                  />
                  <TierBadge tier={match.tier} />
                  <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                    Score {match.score.toFixed(4)}
                  </span>
                  <Badge variant="neutral">{match.status ?? 'Unknown'}</Badge>
                  <span className="font-mono text-xs text-inkSubtle">
                    Created {formatShortDate(match.created)}
                  </span>
                </div>

                <Link
                  to={`/incidents/${encodeURIComponent(match.historicalIssueKey)}`}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Inspect historical record
                </Link>
              </div>

              <div className="space-y-4 p-5">
                <p className="text-sm font-medium text-ink">{match.summary}</p>

                {/* Evidence Signals */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                    Evidence supporting the match
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-sm text-inkMuted">
                    {match.evidence.signals.map((sig, idx) => (
                      <li
                        key={`${sig.kind}-${idx}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 rounded border border-borderHairline bg-canvas px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-ink">{sig.label}:</span> {sig.detail}
                        </div>
                        <span className="font-mono tabular-nums text-inkSubtle">
                          +{sig.weightedContribution.toFixed(4)} (w={sig.weight.toFixed(2)})
                        </span>
                      </li>
                    ))}
                  </ul>
                  {match.evidence.missingDataLimitations.length > 0 && (
                    <p className="mt-2 text-xs text-warnText">
                      Limitations: {match.evidence.missingDataLimitations.join(' ')}
                    </p>
                  )}
                </div>

                {/* Linked Corrective Actions */}
                <div className="border-t border-borderHairline pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                    Linked corrective actions ({match.historicalIssueKey})
                  </h3>

                  {match.correctiveActions.length === 0 ? (
                    <p className="mt-2 text-sm text-inkMuted">{match.correctiveActionsMessage}</p>
                  ) : (
                    <div className="mt-2 overflow-x-auto rounded border border-borderHairline">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                            <th className="px-3 py-2">Action</th>
                            <th className="px-3 py-2">Summary</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Assignee</th>
                            <th className="px-3 py-2">Due date</th>
                            <th className="px-3 py-2">Jira relationship</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-borderHairline">
                          {match.correctiveActions.map((act) => (
                            <tr key={act.issueKey}>
                              <td className="whitespace-nowrap px-3 py-2">
                                <JiraExternalLink
                                  issueKey={act.issueKey}
                                  issueUrl={act.issueUrl}
                                  isSyntheticDemo={incident.isSyntheticDemo}
                                />
                              </td>
                              <td className="px-3 py-2 text-ink">{act.summary}</td>
                              <td className="whitespace-nowrap px-3 py-2">
                                <ActionStatusBadge
                                  classification={act.classification}
                                  isOverdue={act.isOverdue}
                                />
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-inkMuted">
                                {act.assignee ?? 'Unassigned'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono tabular-nums text-inkMuted">
                                {formatShortDate(act.dueDate)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-inkMuted">
                                {act.relationshipType} → {act.linkedHistoricalIncidentKey}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
