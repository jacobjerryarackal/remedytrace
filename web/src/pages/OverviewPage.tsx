import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { JiraProjectOption } from '@core/sample-data-loader';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import {
  cleanDisplayTitle,
  selectTopRecurringShowcase,
} from '@core/workspace-view-helpers';
import { SampleDataPickerControls } from '@/components/SampleDataControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ActionStatusBadge,
  JiraExternalLink,
  TierBadge,
  formatDisplayDate,
} from '@/components/shared';

export function OverviewPage({
  snapshot,
  onModeChange,
  projects = [],
  selectedProjectKey = '',
  onSelectProject = () => undefined,
  onLoadSample = () => undefined,
  onRemoveSample = () => undefined,
  loadingProjects = false,
  sampleMutating = false,
}: {
  snapshot: WorkspaceSnapshot;
  onModeChange: (nextMode: WorkspaceMode) => void;
  projects?: JiraProjectOption[];
  selectedProjectKey?: string;
  onSelectProject?: (key: string) => void;
  onLoadSample?: () => void;
  onRemoveSample?: () => void;
  loadingProjects?: boolean;
  sampleMutating?: boolean;
}) {
  const showcase = selectTopRecurringShowcase(
    snapshot.incidents,
    snapshot.remediationActions,
    snapshot.generatedAtIso,
  );

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Incident intelligence overview
          </h1>
          <Link
            to="/incidents"
            className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            All incidents
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {/* Single factual summary line replacing four KPI cards */}
        <p
          aria-label="Summary counts"
          className="text-sm leading-relaxed text-inkMuted tabular-nums"
        >
          <span className="font-semibold text-ink">{snapshot.summary.eligibleIncidentCount}</span>{' '}
          {snapshot.summary.eligibleIncidentCount === 1 ? 'eligible incident' : 'eligible incidents'}
          {' · '}
          <span className="font-semibold text-ink">{snapshot.summary.incidentsWithMatchesCount}</span>{' '}
          {snapshot.summary.incidentsWithMatchesCount === 1 ? 'recurring match' : 'recurring matches'}
          {' · '}
          <span className="font-semibold text-ink">
            {snapshot.summary.openCorrectiveActionsCount}
          </span>{' '}
          unfinished{' '}
          {snapshot.summary.openCorrectiveActionsCount === 1
            ? 'corrective action'
            : 'corrective actions'}
          {snapshot.summary.overdueCorrectiveActionsCount > 0 && (
            <>
              {' '}
              (
              <span className="font-medium text-critText">
                {snapshot.summary.overdueCorrectiveActionsCount} overdue
              </span>
              )
            </>
          )}
          {' · '}
          <span>{snapshot.summary.completedCorrectiveActionsCount} completed</span>
          {snapshot.limitReached && (
            <span className="font-mono text-xs text-inkSubtle">
              {' · '}
              Cap reached ({snapshot.retrievalLimit} max)
            </span>
          )}
        </p>
      </div>

      {!showcase ? (
        <section
          data-testid="overview-empty-state"
          className="rounded-md border border-borderHairline bg-surface px-6 py-7"
        >
          <div className="max-w-2xl space-y-2">
            <h2 className="text-base font-semibold text-ink">
              {snapshot.summary.eligibleIncidentCount <= 1
                ? 'Not enough incident history in Jira yet to detect recurrence'
                : 'No recurring incident matches found in this window'}
            </h2>
            <p className="text-sm leading-relaxed text-inkMuted">
              {snapshot.emptyStateReason ??
                'RemedyTrace requires at least two incidents with matching component or symptom evidence in the bounded retrieval window.'}
            </p>
            <div className="flex flex-col gap-3 pt-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="default" size="sm" onClick={() => onModeChange('demo')}>
                  Preview demo data
                </Button>
                {!snapshot.isDemoData && snapshot.sampleDataCount > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onRemoveSample}
                    disabled={sampleMutating}
                  >
                    Remove sample data
                  </Button>
                )}
              </div>

              {!snapshot.isDemoData && (
                <div className="rounded border border-borderHairline bg-canvas px-3.5 py-3">
                  <p className="mb-2 text-xs font-medium text-ink">
                    Load deterministic sample incidents into Jira
                  </p>
                  <SampleDataPickerControls
                    projects={projects}
                    selectedProjectKey={selectedProjectKey}
                    onSelectProject={onSelectProject}
                    onLoadSample={onLoadSample}
                    onRemoveSample={onRemoveSample}
                    sampleDataCount={snapshot.sampleDataCount}
                    loadingProjects={loadingProjects}
                    mutating={sampleMutating}
                  />
                </div>
              )}
            </div>
            <p className="pt-1 text-xs text-inkSubtle">
              Demo Mode uses offline fixtures. Loading sample incidents creates labeled{' '}
              <code className="font-mono">remedytrace-demo</code> issues in the selected Jira
              project idempotently.
            </p>
          </div>
        </section>
      ) : (
        <>
          {/* Signature Moment Panel: Current -> Earlier -> Unfinished Corrective Action -> Evidence */}
          <section
            aria-label="Top recurring incident match"
            data-testid="signature-match-panel"
            className="overflow-hidden rounded-md border border-borderStrong bg-surface"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline bg-surfaceSubtle px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-inkMuted">
                  Top recurring match
                </span>
                <TierBadge tier={showcase.topMatch.tier} />
                <span className="font-mono text-xs font-medium tabular-nums text-inkMuted">
                  Score {showcase.topMatch.score.toFixed(4)}
                </span>
              </div>
              <Link
                to={`/incidents/${encodeURIComponent(showcase.incident.key)}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Compare side-by-side
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {/* 3-Step Narrative Flow */}
            <div className="grid grid-cols-1 gap-3 p-5 lg:grid-cols-[1fr_auto_1fr_auto_1.15fr] lg:items-stretch">
              {/* 1. Current incident */}
              <div className="flex flex-col justify-between rounded border border-borderHairline bg-canvas p-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                      1 · Current incident
                    </span>
                    <Badge variant="neutral">{showcase.incident.status ?? 'Open'}</Badge>
                  </div>
                  <div className="mt-2">
                    <JiraExternalLink
                      issueKey={showcase.incident.key}
                      issueUrl={showcase.incident.issueUrl}
                      isSyntheticDemo={showcase.incident.isSyntheticDemo}
                    />
                  </div>
                  <p className="mt-2 text-sm font-medium leading-snug text-ink">
                    <Link
                      to={`/incidents/${encodeURIComponent(showcase.incident.key)}`}
                      className="hover:text-accent hover:underline"
                    >
                      {cleanDisplayTitle(showcase.incident.summary)}
                    </Link>
                  </p>
                </div>
                <p className="mt-3 font-mono text-xs text-inkSubtle">
                  {showcase.incident.components.join(', ') || 'No component'} ·{' '}
                  {formatDisplayDate(showcase.incident.created, showcase.incident.simulatedOccurredAt)}
                </p>
              </div>

              <div
                aria-hidden="true"
                className="flex items-center justify-center text-inkSubtle lg:px-0.5"
              >
                <ArrowRight className="h-4 w-4 rotate-90 lg:rotate-0" />
              </div>

              {/* 2. Matched earlier incident */}
              <div className="flex flex-col justify-between rounded border border-borderHairline bg-canvas p-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                      2 · Matched earlier incident
                    </span>
                    <Badge variant="neutral">{showcase.topMatch.status ?? 'Closed'}</Badge>
                  </div>
                  <div className="mt-2">
                    <JiraExternalLink
                      issueKey={showcase.topMatch.historicalIssueKey}
                      issueUrl={showcase.topMatch.historicalIssueUrl}
                      isSyntheticDemo={showcase.incident.isSyntheticDemo}
                    />
                  </div>
                  <p className="mt-2 text-sm font-medium leading-snug text-ink">
                    <Link
                      to={`/incidents/${encodeURIComponent(showcase.topMatch.historicalIssueKey)}`}
                      className="hover:text-accent hover:underline"
                    >
                      {cleanDisplayTitle(showcase.topMatch.summary)}
                    </Link>
                  </p>
                </div>
                <p className="mt-3 font-mono text-xs text-inkSubtle">
                  Occurred {formatDisplayDate(showcase.topMatch.created, showcase.topMatch.simulatedOccurredAt)}
                </p>
              </div>

              <div
                aria-hidden="true"
                className="flex items-center justify-center text-inkSubtle lg:px-0.5"
              >
                <ArrowRight className="h-4 w-4 rotate-90 lg:rotate-0" />
              </div>

              {/* 3. Unfinished corrective action */}
              <div
                className={`flex flex-col justify-between rounded border p-4 ${
                  showcase.primaryAction?.isOverdue
                    ? 'border-critBorder bg-critBg'
                    : showcase.primaryAction?.isUnfinished
                      ? 'border-warnBorder bg-warnBg'
                      : 'border-borderHairline bg-canvas'
                }`}
              >
                {showcase.primaryAction ? (
                  <>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                          3 · Linked corrective action
                        </span>
                        <ActionStatusBadge
                          classification={showcase.primaryAction.classification}
                          isOverdue={showcase.primaryAction.isOverdue}
                        />
                      </div>
                      <div className="mt-2">
                        <JiraExternalLink
                          issueKey={showcase.primaryAction.issueKey}
                          issueUrl={showcase.primaryAction.issueUrl}
                          isSyntheticDemo={showcase.incident.isSyntheticDemo}
                        />
                      </div>
                      <p className="mt-2 text-sm font-medium leading-snug text-ink">
                        {cleanDisplayTitle(showcase.primaryAction.summary)}
                      </p>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-borderHairline/70 pt-2.5 text-xs">
                      <div>
                        <dt className="text-inkSubtle">Owner</dt>
                        <dd className="font-medium text-ink">
                          {showcase.primaryAction.assignee ?? 'Unassigned'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-inkSubtle">Days open</dt>
                        <dd className="font-mono tabular-nums font-medium text-ink">
                          {showcase.primaryAction.ageDays !== null
                            ? `${showcase.primaryAction.ageDays}d open${showcase.primaryAction.isSimulatedChronology ? ' (simulated)' : ''}`
                            : 'N/A'}
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <div className="flex h-full flex-col justify-between">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                        3 · Linked corrective action
                      </span>
                      <p className="mt-2 text-sm font-medium text-ink">
                        No linked corrective action recorded on{' '}
                        {showcase.topMatch.historicalIssueKey}.
                      </p>
                    </div>
                    <p className="mt-3 text-xs text-inkMuted">
                      {showcase.topMatch.correctiveActionsMessage}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Evidence list */}
            <div className="border-t border-borderHairline px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                  Matching evidence ({showcase.topMatch.evidence.signals.length} signals)
                </h2>
                <span className="text-xs text-inkSubtle">
                  {showcase.incident.analysis.assessment.nonCausationNote}
                </span>
              </div>
              <ul className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
                {showcase.topMatch.evidence.signals.map((sig, idx) => (
                  <li
                    key={`${sig.kind}-${idx}`}
                    className="flex items-baseline justify-between gap-3 rounded border border-borderHairline bg-canvas px-3 py-2 text-xs"
                  >
                    <span className="text-inkMuted">
                      <strong className="font-medium text-ink">{sig.label}:</strong> {sig.detail}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-inkSubtle">
                      +{sig.weightedContribution.toFixed(4)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Compact List of Other Recurring Matches */}
          <section className="overflow-hidden rounded-md border border-borderHairline bg-surface">
            <div className="flex items-center justify-between border-b border-borderHairline px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">Other recurring matches</h2>
              <Link
                to="/remediation"
                className="text-xs font-medium text-accent hover:underline"
              >
                All remediation actions
              </Link>
            </div>

            {showcase.remainingMatches.length === 0 ? (
              <div className="px-4 py-5 text-sm text-inkMuted">
                No additional recurring matches in this window.
              </div>
            ) : (
              <div className="divide-y divide-borderHairline">
                {showcase.remainingMatches.map((item) => {
                  const topMatch = item.analysis.matches[0];
                  const openCount = topMatch.correctiveActions.filter(
                    (c) => c.isUnfinished,
                  ).length;

                  return (
                    <div
                      key={item.key}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/incidents/${encodeURIComponent(item.key)}`}
                            className="font-mono text-xs font-semibold text-ink hover:text-accent hover:underline"
                          >
                            {item.key}
                          </Link>
                          <TierBadge tier={topMatch.tier} />
                          <span className="font-mono text-xs tabular-nums text-inkSubtle">
                            {topMatch.score.toFixed(4)}
                          </span>
                          <span className="text-xs text-inkMuted">
                            → matched{' '}
                            <Link
                              to={`/incidents/${encodeURIComponent(topMatch.historicalIssueKey)}`}
                              className="font-mono font-medium text-ink hover:underline"
                            >
                              {topMatch.historicalIssueKey}
                            </Link>
                          </span>
                        </div>
                        <p className="truncate text-sm text-ink">
                          {cleanDisplayTitle(item.summary)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {openCount > 0 ? (
                          <Badge variant="warning">{openCount} unfinished</Badge>
                        ) : topMatch.correctiveActions.length > 0 ? (
                          <Badge variant="success">Fix completed</Badge>
                        ) : (
                          <Badge variant="neutral">No linked fix</Badge>
                        )}
                        <Button variant="ghost" size="sm" asChild>
                          <Link to={`/incidents/${encodeURIComponent(item.key)}`}>Compare</Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Compact Judge Orientation & Data Boundary Guide */}
      <section
        aria-label="Workspace orientation and data boundaries"
        data-testid="judge-orientation-card"
        className="rounded-md border border-borderHairline bg-surface px-5 py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
            How RemedyTrace works · Quick orientation
          </h2>
          <Badge variant={snapshot.isDemoData ? 'warning' : 'neutral'}>
            {snapshot.isDemoData ? 'Synthetic Demo Mode' : 'Live Jira REST + Teamwork Graph'}
          </Badge>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs text-inkMuted sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <p className="font-semibold text-ink">1 · Deterministic triage</p>
            <p className="leading-relaxed">
              Matches active incidents against bounded Jira history (
              <code className="font-mono">100</code> issues / <code className="font-mono">365d</code>
              ) using multi-signal weights and explicit <code className="font-mono">svc-*</code> vs
              component provenance.
            </p>
            <Link to="/incidents" className="inline-block font-medium text-accent hover:underline">
              Explore Incidents →
            </Link>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-ink">2 · Remediation tracking</p>
            <p className="leading-relaxed">
              Inspects explicit Jira <code className="font-mono">issuelinks</code> and subtasks for
              unfinished actions; comments & escalations require confirmation modals.
            </p>
            <Link to="/remediation" className="inline-block font-medium text-accent hover:underline">
              View Remediation →
            </Link>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-ink">3 · Teamwork Graph context</p>
            <p className="leading-relaxed">
              Adds non-causal space, assigned/reported, and returned team context inside Incident
              Detail and Connected Context (zero fabricated edges when empty).
            </p>
            <Link
              to="/connected-context"
              className="inline-block font-medium text-accent hover:underline"
            >
              Open Connected Context →
            </Link>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-ink">4 · Rovo, MCP & Benchmarks</p>
            <p className="leading-relaxed">
              Inspect 5 GET + 1 confirm-gated CREATE Rovo action, 4 read-only OAuth 2.1 MCP tools,
              and separated synthetic regression/hold-out suites.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/rovo" className="font-medium text-accent hover:underline">
                Assistant & MCP →
              </Link>
              <Link to="/evaluation" className="font-medium text-accent hover:underline">
                Evaluation →
              </Link>
            </div>
          </div>
        </div>
        <p className="mt-3 border-t border-borderHairline pt-2.5 text-xs text-inkSubtle">
          Data boundary: <strong className="font-medium text-ink">Live Jira</strong> reads your
          real workspace; <strong className="font-medium text-ink">Sample Data</strong> adds
          labeled <code className="font-mono">remedytrace-demo</code> issues only after confirmation;{' '}
          <strong className="font-medium text-ink">Demo Mode</strong> &{' '}
          <strong className="font-medium text-ink">Evaluation</strong> remain isolated in memory.
        </p>
      </section>

      {!snapshot.isDemoData && showcase && (
        <section
          aria-label="Jira sample data management"
          className="flex flex-col gap-2.5 rounded-md border border-borderHairline bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="text-xs text-inkMuted">
            <strong className="font-semibold text-ink">Jira sample data:</strong>{' '}
            {snapshot.sampleDataCount > 0
              ? `${snapshot.sampleDataCount} labeled remedytrace-demo issues active.`
              : 'Create 25 sample incidents and 7 corrective actions in a selected project.'}
          </div>
          <SampleDataPickerControls
            projects={projects}
            selectedProjectKey={selectedProjectKey}
            onSelectProject={onSelectProject}
            onLoadSample={onLoadSample}
            onRemoveSample={onRemoveSample}
            sampleDataCount={snapshot.sampleDataCount}
            loadingProjects={loadingProjects}
            mutating={sampleMutating}
          />
        </section>
      )}
    </div>
  );
}
