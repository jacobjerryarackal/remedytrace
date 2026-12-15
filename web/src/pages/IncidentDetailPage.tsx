import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Lock } from 'lucide-react';
import type { CreateEscalationIssueOutcome, EscalationIssueDraftPreview } from '@core/escalation-issue';
import type { DiscoveredEscalationIssue } from '@core/escalation-signature';
import {
  buildConnectedContextPath,
  buildGlobalCommentConfirmationPreview,
  evaluateGlobalEscalationEligibility,
  isDemoModeWriteBlocked,
  type GlobalCommentConfirmationPreview,
} from '@core/incident-remediation-view';
import {
  buildIncidentTeamworkGraphContext,
  type ConnectedContextCacheEntry,
} from '@core/incident-graph-context';
import type { LiveCorrectiveActionView, LiveMatchedHistoricalIncident } from '@core/live-incident-service';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import type { SharedConnectedContextController } from '@/App';
import {
  cleanDisplayTitle,
  extractSharedEvidenceTerms,
  splitTextByHighlightTerms,
} from '@core/workspace-view-helpers';
import {
  triggerAddCorrectiveActionComment,
  triggerCreateEscalationIssue,
  triggerPrepareEscalationIssueDraft,
} from '@/lib/workspace-client';
import {
  IncidentCommentConfirmationModal,
  IncidentEscalationConfirmationModal,
} from '@/components/IncidentActionModals';
import { IncidentTeamworkGraphCard } from '@/components/IncidentTeamworkGraphCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ActionStatusBadge,
  EmptyStatePanel,
  JiraExternalLink,
  TierBadge,
  formatDisplayDate,
  formatShortDate,
} from '@/components/shared';

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  const segments = useMemo(() => splitTextByHighlightTerms(text, terms), [text, terms]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="rounded-sm border border-markBorder bg-markBg px-0.5 font-medium text-markText"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        ),
      )}
    </>
  );
}

export function IncidentDetailPage({
  snapshot,
  mode = 'live',
  selectedProjectKey = '',
  onRefreshWorkspace = () => undefined,
  connectedContextController,
}: {
  snapshot: WorkspaceSnapshot;
  mode?: WorkspaceMode;
  selectedProjectKey?: string;
  onRefreshWorkspace?: () => void;
  connectedContextController?: SharedConnectedContextController;
}) {
  const { issueKey } = useParams<{ issueKey: string }>();
  const navigate = useNavigate();

  const decodedKey = issueKey ? decodeURIComponent(issueKey) : '';
  const incident =
    snapshot.incidents.find((i) => i.key.toUpperCase() === decodedKey.toUpperCase()) ??
    snapshot.incidents[0];

  const [selectedMatchIdx, setSelectedMatchIdx] = useState(0);

  const [pendingComment, setPendingComment] = useState<GlobalCommentConfirmationPreview | null>(
    null,
  );
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentModalError, setCommentModalError] = useState<string | null>(null);
  const [commentedKeys, setCommentedKeys] = useState<Record<string, boolean>>({});
  const [actionNotice, setActionNotice] = useState<{
    kind: 'success' | 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const inFlightCommentKeysRef = useRef<Set<string>>(new Set());

  const [preparingEscalation, setPreparingEscalation] = useState(false);
  const [pendingEscalation, setPendingEscalation] = useState<EscalationIssueDraftPreview | null>(
    null,
  );
  const [escalationSubmitting, setEscalationSubmitting] = useState(false);
  const [escalationModalError, setEscalationModalError] = useState<string | null>(null);
  const [sessionCreatedEscalation, setSessionCreatedEscalation] =
    useState<CreateEscalationIssueOutcome | null>(null);
  const [sessionDiscoveredEscalation, setSessionDiscoveredEscalation] =
    useState<DiscoveredEscalationIssue | null>(null);
  const [escalationNotice, setEscalationNotice] = useState<{
    kind: 'success' | 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const inFlightEscalationKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setSelectedMatchIdx(0);
    setPendingComment(null);
    setCommentModalError(null);
    setActionNotice(null);
    setPendingEscalation(null);
    setEscalationModalError(null);
    setSessionCreatedEscalation(null);
    setSessionDiscoveredEscalation(null);
    setEscalationNotice(null);
  }, [incident?.key]);

  const effectiveProjectKey = incident?.projectKey ?? (selectedProjectKey || null);
  const graphCacheEntry: ConnectedContextCacheEntry = connectedContextController
    ? connectedContextController.getEntry(mode, effectiveProjectKey)
    : { status: 'idle', data: null, error: null };

  useEffect(() => {
    if (!connectedContextController || !incident || mode !== 'live') {
      return;
    }
    const currentEntry = connectedContextController.getEntry(mode, effectiveProjectKey);
    if (currentEntry.status === 'idle') {
      void connectedContextController.ensureLoaded(mode, effectiveProjectKey);
    }
  }, [
    connectedContextController,
    incident?.key,
    mode,
    effectiveProjectKey,
    connectedContextController?.cacheVersion,
  ]);

  if (!incident) {
    return (
      <div className="space-y-4">
        <Link
          to="/incidents"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Incidents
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
  const activeMatch = analysis.matches[selectedMatchIdx] ?? analysis.matches[0] ?? null;
  const historicalRecord = activeMatch
    ? snapshot.incidents.find(
        (item) => item.key.toUpperCase() === activeMatch.historicalIssueKey.toUpperCase(),
      ) ?? null
    : null;

  const sharedTerms = useMemo(
    () => (activeMatch ? extractSharedEvidenceTerms(activeMatch.evidence.signals) : []),
    [activeMatch],
  );

  const writesBlockedByDemo = isDemoModeWriteBlocked(mode, incident.isSyntheticDemo);
  const escalationView = useMemo(
    () =>
      evaluateGlobalEscalationEligibility({
        mode,
        isSyntheticDemo: incident.isSyntheticDemo,
        analysis,
        sessionCreatedEscalation,
        sessionDiscoveredEscalation,
      }),
    [mode, incident.isSyntheticDemo, analysis, sessionCreatedEscalation, sessionDiscoveredEscalation],
  );

  const incidentGraphContext = useMemo(() => {
    if (!graphCacheEntry.data) return null;
    return buildIncidentTeamworkGraphContext({
      incidentKey: analysis.assessment.issueKey,
      projectKey: effectiveProjectKey,
      analysis,
      connectedContext: graphCacheEntry.data,
      existingEscalations: escalationView.existingEscalations,
    });
  }, [
    graphCacheEntry.data,
    analysis,
    effectiveProjectKey,
    escalationView.existingEscalations,
  ]);

  const handleOpenCommentModal = useCallback(
    (match: LiveMatchedHistoricalIncident, action: LiveCorrectiveActionView) => {
      if (writesBlockedByDemo) {
        setActionNotice({
          kind: 'info',
          text: 'Demo Mode is read-only. Switch to Live Jira inside Jira to comment on corrective actions.',
        });
        return;
      }
      setCommentModalError(null);
      setPendingComment(
        buildGlobalCommentConfirmationPreview({
          analysis,
          match,
          action,
          isSyntheticDemo: incident.isSyntheticDemo,
        }),
      );
    },
    [writesBlockedByDemo, analysis, incident.isSyntheticDemo],
  );

  const handleConfirmComment = useCallback(async () => {
    if (!pendingComment) return;
    const lockKey = `${pendingComment.incidentIssueKey}::${pendingComment.targetActionIssueKey}`;
    if (inFlightCommentKeysRef.current.has(lockKey)) {
      return;
    }
    inFlightCommentKeysRef.current.add(lockKey);
    setCommentSubmitting(true);
    setCommentModalError(null);

    try {
      const outcome = await triggerAddCorrectiveActionComment({
        mode,
        isSyntheticDemo: incident.isSyntheticDemo,
        incidentIssueKey: pendingComment.incidentIssueKey,
        targetActionIssueKey: pendingComment.targetActionIssueKey,
      });
      setCommentedKeys((prev) => ({ ...prev, [pendingComment.targetActionIssueKey]: true }));
      setActionNotice({
        kind: outcome.duplicatePrevented ? 'info' : 'success',
        text: outcome.message,
      });
      setPendingComment(null);
      onRefreshWorkspace();
    } catch (err) {
      setCommentModalError(
        err instanceof Error ? err.message : 'Unable to post comment to Jira.',
      );
    } finally {
      inFlightCommentKeysRef.current.delete(lockKey);
      setCommentSubmitting(false);
    }
  }, [pendingComment, mode, incident.isSyntheticDemo, onRefreshWorkspace]);

  const handleOpenEscalationModal = useCallback(async () => {
    if (writesBlockedByDemo) {
      setEscalationNotice({
        kind: 'info',
        text: 'Demo Mode is read-only. Switch to Live Jira inside Jira to create escalation issues.',
      });
      return;
    }
    if (escalationView.hasExistingEscalation) {
      setEscalationNotice({
        kind: 'info',
        text:
          escalationView.blockedReason ??
          'An existing RemedyTrace escalation already covers this incident pair.',
      });
      return;
    }
    if (preparingEscalation) return;

    setPreparingEscalation(true);
    setEscalationModalError(null);
    setEscalationNotice(null);

    try {
      const prep = await triggerPrepareEscalationIssueDraft({
        mode,
        isSyntheticDemo: incident.isSyntheticDemo,
        incidentIssueKey: analysis.assessment.issueKey,
        requestedProjectKey: effectiveProjectKey,
      });

      if (prep.existingEscalation) {
        setSessionDiscoveredEscalation(prep.existingEscalation);
        setEscalationNotice({
          kind: 'info',
          text: `Existing RemedyTrace escalation ${prep.existingEscalation.issueKey} already covers this incident pair; duplicate creation prevented.`,
        });
        return;
      }

      if (!prep.draft) {
        setEscalationNotice({
          kind: 'error',
          text: 'Unable to prepare escalation preview: empty draft returned.',
        });
        return;
      }

      setPendingEscalation(prep.draft);
    } catch (err) {
      setEscalationNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to prepare escalation issue draft.',
      });
    } finally {
      setPreparingEscalation(false);
    }
  }, [
    writesBlockedByDemo,
    escalationView.hasExistingEscalation,
    escalationView.blockedReason,
    preparingEscalation,
    mode,
    incident.isSyntheticDemo,
    analysis.assessment.issueKey,
    effectiveProjectKey,
  ]);

  const handleConfirmCreateEscalation = useCallback(async () => {
    if (!pendingEscalation) return;
    const lockKey = `${analysis.assessment.issueKey}::${pendingEscalation.projectKey}`;
    if (inFlightEscalationKeysRef.current.has(lockKey)) {
      return;
    }
    inFlightEscalationKeysRef.current.add(lockKey);
    setEscalationSubmitting(true);
    setEscalationModalError(null);

    try {
      const outcome = await triggerCreateEscalationIssue({
        mode,
        isSyntheticDemo: incident.isSyntheticDemo,
        incidentIssueKey: analysis.assessment.issueKey,
        requestedProjectKey: pendingEscalation.projectKey,
      });

      setSessionCreatedEscalation(outcome);
      const hasLinkFailures = outcome.linkFailures.length > 0;
      setEscalationNotice({
        kind: hasLinkFailures ? 'warning' : outcome.duplicatePrevented ? 'info' : 'success',
        text: outcome.message,
      });
      setPendingEscalation(null);
      onRefreshWorkspace();
    } catch (err) {
      setEscalationModalError(
        err instanceof Error ? err.message : 'Unable to create escalation issue in Jira.',
      );
    } finally {
      inFlightEscalationKeysRef.current.delete(lockKey);
      setEscalationSubmitting(false);
    }
  }, [pendingEscalation, analysis.assessment.issueKey, mode, incident.isSyntheticDemo, onRefreshWorkspace]);

  return (
    <div className="space-y-6">
      {/* Header & Incident Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderHairline pb-4">
        <div className="space-y-1.5">
          <Link
            to="/incidents"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Incidents
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <JiraExternalLink
              issueKey={incident.key}
              issueUrl={incident.issueUrl}
              isSyntheticDemo={incident.isSyntheticDemo}
            />
            <Badge variant={analysis.assessment.eligibility.eligible ? 'accent' : 'neutral'}>
              {analysis.assessment.eligibility.eligible
                ? analysis.assessment.eligibility.matchedBy === 'label'
                  ? `Incident via label (${incident.issueType ?? 'Jira issue'})`
                  : `Incident (${incident.issueType ?? 'Eligible'})`
                : 'Not incident'}
            </Badge>
            <Badge variant="neutral">{incident.status ?? 'Unknown status'}</Badge>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            {sharedTerms.length > 0 ? (
              <HighlightedText text={cleanDisplayTitle(incident.summary)} terms={sharedTerms} />
            ) : (
              cleanDisplayTitle(incident.summary)
            )}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to={buildConnectedContextPath(effectiveProjectKey)}
            data-testid="inspect-connected-context-link"
            className="inline-flex h-9 items-center gap-1 rounded-md border border-borderStrong bg-surface px-3 text-xs font-medium text-accent transition-colors hover:bg-surfaceSubtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span>
              Inspect {effectiveProjectKey ?? 'workspace'} in Connected Context
            </span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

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
      </div>

      {analysis.limitations.length > 0 && (
        <div className="rounded border border-warnBorder bg-warnBg px-3.5 py-2.5 text-xs text-warnText">
          Missing-data notice: {analysis.limitations.join(' ')}
        </div>
      )}

      {!activeMatch ? (
        <div className="space-y-4">
          <section className="rounded-md border border-borderHairline bg-surface p-5">
            <h2 className="text-sm font-semibold text-ink">Incident context</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-inkMuted">
              {incident.description ?? 'No description provided on this Jira issue.'}
            </p>
            <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-borderHairline pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-inkSubtle">Issue type</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {incident.issueType ?? 'Not specified'}
                </dd>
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
                <dt className="text-inkSubtle">
                  {incident.simulatedOccurredAt ? 'Occurred / Jira created' : 'Created / Evaluated'}
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-ink">
                  {formatDisplayDate(incident.created, incident.simulatedOccurredAt)}
                  {incident.simulatedOccurredAt ? ` (Jira ${formatShortDate(incident.created)})` : ''} ·{' '}
                  {analysis.assessment.evaluatedCandidateCount} candidates
                </dd>
              </div>
            </dl>
          </section>

          <EmptyStatePanel
            title="No reliable historical match found"
            description={
              analysis.noMatchExplanation ??
              'No eligible historical incident exceeded confidence thresholds.'
            }
          />
        </div>
      ) : (
        <section aria-label="Historical incident comparison" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-ink">Historical incident comparison</h2>
              {analysis.matches.length > 1 && (
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Matched candidates">
                  {analysis.matches.map((candidate, idx) => (
                    <button
                      key={candidate.historicalIssueKey}
                      type="button"
                      onClick={() => setSelectedMatchIdx(idx)}
                      aria-pressed={idx === selectedMatchIdx}
                      className={`rounded border px-2 py-1 font-mono text-xs font-medium transition-colors ${
                        idx === selectedMatchIdx
                          ? 'border-accent bg-accentSoft text-accent'
                          : 'border-borderHairline bg-surface text-inkMuted hover:text-ink'
                      }`}
                    >
                      {candidate.historicalIssueKey} ({candidate.score.toFixed(2)})
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span className="text-xs text-inkSubtle">{analysis.assessment.nonCausationNote}</span>
          </div>

          {sharedTerms.length > 0 && (
            <p className="text-xs text-inkMuted">
              Highlighted shared terms:{' '}
              <span className="font-mono text-ink">{sharedTerms.slice(0, 10).join(', ')}</span>
            </p>
          )}

          {/* Side-by-Side Comparison */}
          <div
            data-testid="side-by-side-comparison"
            className="grid grid-cols-1 gap-4 lg:grid-cols-2"
          >
            {/* Current Incident Column */}
            <article className="flex flex-col justify-between rounded-md border border-borderHairline bg-surface p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                      Current incident
                    </span>
                    <JiraExternalLink
                      issueKey={incident.key}
                      issueUrl={incident.issueUrl}
                      isSyntheticDemo={incident.isSyntheticDemo}
                    />
                  </div>
                  <Badge variant="neutral">{incident.status ?? 'Unknown'}</Badge>
                </div>

                <h3 className="mt-3 text-sm font-semibold text-ink">
                  <HighlightedText text={cleanDisplayTitle(incident.summary)} terms={sharedTerms} />
                </h3>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-inkMuted">
                  {incident.description ? (
                    <HighlightedText text={incident.description} terms={sharedTerms} />
                  ) : (
                    'No description provided on this Jira issue.'
                  )}
                </p>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-borderHairline pt-3 text-xs">
                <div>
                  <dt className="text-inkSubtle">Service / Components</dt>
                  <dd className="mt-0.5 font-mono text-ink">
                    {incident.components.length > 0 ? incident.components.join(', ') : 'None'}
                  </dd>
                </div>
                <div>
                  <dt className="text-inkSubtle">
                    {incident.simulatedOccurredAt ? 'Occurred · Jira created' : 'Created'}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-ink">
                    {formatDisplayDate(incident.created, incident.simulatedOccurredAt)}
                    {incident.simulatedOccurredAt ? ` · Jira ${formatShortDate(incident.created)}` : ''}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-inkSubtle">Labels</dt>
                  <dd className="mt-0.5 font-mono text-ink">
                    {incident.labels.length > 0 ? incident.labels.join(', ') : 'None'}
                  </dd>
                </div>
              </dl>
            </article>

            {/* Matched Historical Incident Column */}
            <article className="flex flex-col justify-between rounded-md border border-borderStrong bg-surface p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-inkSubtle">
                      Matched earlier incident
                    </span>
                    <JiraExternalLink
                      issueKey={activeMatch.historicalIssueKey}
                      issueUrl={activeMatch.historicalIssueUrl}
                      isSyntheticDemo={incident.isSyntheticDemo}
                    />
                    <TierBadge tier={activeMatch.tier} />
                  </div>
                  <Link
                    to={`/incidents/${encodeURIComponent(activeMatch.historicalIssueKey)}`}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Open record
                  </Link>
                </div>

                <h3 className="mt-3 text-sm font-semibold text-ink">
                  <HighlightedText
                    text={cleanDisplayTitle(activeMatch.summary)}
                    terms={sharedTerms}
                  />
                </h3>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-inkMuted">
                  {historicalRecord?.description ? (
                    <HighlightedText text={historicalRecord.description} terms={sharedTerms} />
                  ) : (
                    'Historical incident description unavailable outside current retrieval summary.'
                  )}
                </p>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-borderHairline pt-3 text-xs">
                <div>
                  <dt className="text-inkSubtle">Service / Components</dt>
                  <dd className="mt-0.5 font-mono text-ink">
                    {historicalRecord && historicalRecord.components.length > 0
                      ? historicalRecord.components.join(', ')
                      : 'See evidence'}
                  </dd>
                </div>
                <div>
                  <dt className="text-inkSubtle">
                    {activeMatch.simulatedOccurredAt ? 'Occurred · Score' : 'Created · Score'}
                  </dt>
                  <dd
                    className="mt-0.5 font-mono tabular-nums text-ink"
                    title={
                      activeMatch.simulatedOccurredAt
                        ? `Jira created: ${formatShortDate(activeMatch.created)}`
                        : undefined
                    }
                  >
                    {formatDisplayDate(activeMatch.created, activeMatch.simulatedOccurredAt)} ·{' '}
                    {activeMatch.score.toFixed(4)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-inkSubtle">Labels</dt>
                  <dd className="mt-0.5 font-mono text-ink">
                    {historicalRecord && historicalRecord.labels.length > 0
                      ? historicalRecord.labels.join(', ')
                      : 'None'}
                  </dd>
                </div>
              </dl>
            </article>
          </div>

          {/* Evidence Signals with Exact Weights */}
          <div className="rounded-md border border-borderHairline bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                Evidence signals and exact weights
              </h3>
              <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                Total score: {activeMatch.score.toFixed(4)}
              </span>
            </div>

            {/* Mobile Signal Cards */}
            <div className="mt-3 space-y-2 md:hidden">
              {activeMatch.evidence.signals.map((sig, idx) => (
                <div
                  key={`${sig.kind}-m-${idx}`}
                  className="rounded border border-borderHairline bg-canvas p-3 text-xs"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-ink">{sig.label}</span>
                    <span className="font-mono font-semibold tabular-nums text-accent">
                      +{sig.weightedContribution.toFixed(4)}
                    </span>
                  </div>
                  <p className="mt-1 text-inkMuted">{sig.detail}</p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-inkSubtle">
                    Raw {sig.rawScore.toFixed(2)} · Weight {sig.weight.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop Signal Table */}
            <div className="mt-3 hidden overflow-x-auto rounded border border-borderHairline md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                    <th className="px-3 py-2">Signal</th>
                    <th className="px-3 py-2">Observed evidence</th>
                    <th className="px-3 py-2 text-right">Raw score</th>
                    <th className="px-3 py-2 text-right">Weight</th>
                    <th className="px-3 py-2 text-right">Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderHairline">
                  {activeMatch.evidence.signals.map((sig, idx) => (
                    <tr key={`${sig.kind}-${idx}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-ink">
                        {sig.label}
                      </td>
                      <td className="px-3 py-2 text-inkMuted">{sig.detail}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-inkMuted">
                        {sig.rawScore.toFixed(2)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-ink">
                        {sig.weight.toFixed(2)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-semibold tabular-nums text-accent">
                        +{sig.weightedContribution.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {activeMatch.evidence.missingDataLimitations.length > 0 && (
              <p className="mt-2.5 text-xs text-warnText">
                Limitations: {activeMatch.evidence.missingDataLimitations.join(' ')}
              </p>
            )}
          </div>

          {/* Linked Corrective Actions */}
          <div className="rounded-md border border-borderHairline bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                Linked corrective actions ({activeMatch.historicalIssueKey})
              </h3>

              {!escalationView.hasExistingEscalation &&
                activeMatch.correctiveActions.some((a) => a.isUnfinished) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="create-escalation-button"
                    disabled={
                      writesBlockedByDemo ||
                      !escalationView.canCreateEscalation ||
                      preparingEscalation ||
                      escalationSubmitting
                    }
                    onClick={() => void handleOpenEscalationModal()}
                  >
                    {preparingEscalation ? 'Preparing draft...' : 'Create escalation issue'}
                  </Button>
                )}
            </div>

            {writesBlockedByDemo &&
              activeMatch.correctiveActions.some((a) => a.isUnfinished) && (
                <div
                  data-testid="demo-read-only-write-notice"
                  className="mt-3 flex items-center gap-2 rounded border border-borderHairline bg-surfaceSubtle px-3 py-2 text-xs text-inkMuted"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0 text-inkSubtle" aria-hidden="true" />
                  <span>
                    Demo Mode is strictly read-only. Jira comment and escalation writes are disabled
                    for simulated records.
                  </span>
                </div>
              )}

            {actionNotice && (
              <div
                role="status"
                data-testid="comment-action-notice"
                className={`mt-3 rounded border px-3 py-2 text-xs ${
                  actionNotice.kind === 'error'
                    ? 'border-critBorder bg-critBg text-critText'
                    : actionNotice.kind === 'warning'
                      ? 'border-warnBorder bg-warnBg text-warnText'
                      : actionNotice.kind === 'success'
                        ? 'border-okBorder bg-okBg text-okText'
                        : 'border-accentBorder bg-accentSoft text-accent'
                }`}
              >
                {actionNotice.text}
              </div>
            )}

            {escalationNotice && (
              <div
                role="status"
                data-testid="escalation-action-notice"
                className={`mt-3 rounded border px-3 py-2 text-xs ${
                  escalationNotice.kind === 'error'
                    ? 'border-critBorder bg-critBg text-critText'
                    : escalationNotice.kind === 'warning'
                      ? 'border-warnBorder bg-warnBg text-warnText'
                      : escalationNotice.kind === 'success'
                        ? 'border-okBorder bg-okBg text-okText'
                        : 'border-accentBorder bg-accentSoft text-accent'
                }`}
              >
                {escalationNotice.text}
              </div>
            )}

            {activeMatch.correctiveActions.length === 0 ? (
              <p className="mt-2 text-sm text-inkMuted">{activeMatch.correctiveActionsMessage}</p>
            ) : (
              <>
                <div className="mt-3 space-y-2.5 md:hidden">
                {activeMatch.correctiveActions.map((act) => (
                  <div
                    key={`${act.issueKey}-m`}
                    className="rounded border border-borderHairline bg-canvas p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <JiraExternalLink
                        issueKey={act.issueKey}
                        issueUrl={act.issueUrl}
                        isSyntheticDemo={incident.isSyntheticDemo}
                      />
                      <ActionStatusBadge
                        classification={act.classification}
                        isOverdue={act.isOverdue}
                      />
                    </div>
                    <p className="mt-2 font-medium text-ink">{cleanDisplayTitle(act.summary)}</p>
                    <p className="mt-1.5 text-inkMuted">
                      Owner: {act.assignee ?? 'Unassigned'}
                      {act.ageDays !== null && act.ageDays !== undefined
                        ? ` · ${act.ageDays}d open${act.isSimulatedChronology ? ' (simulated)' : ''}`
                        : ''}{' '}
                      · Due: {formatShortDate(act.dueDate)}
                      {act.dueDate && act.isDueDateSimulated ? ' (simulated)' : ''}
                    </p>
                    <p className="mt-0.5 text-inkSubtle">
                      {act.relationshipType} → {act.linkedHistoricalIncidentKey}
                    </p>
                    {act.isUnfinished && (
                      <div className="mt-2 border-t border-borderHairline pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            writesBlockedByDemo ||
                            Boolean(commentedKeys[act.issueKey]) ||
                            commentSubmitting
                          }
                          onClick={() => handleOpenCommentModal(activeMatch, act)}
                        >
                          {commentedKeys[act.issueKey] ? 'Comment posted' : 'Notify owner'}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="mt-3 hidden overflow-x-auto rounded border border-borderHairline md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Summary</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Assignee</th>
                      <th className="px-3 py-2">Age / Due date</th>
                      <th className="px-3 py-2">Jira relationship</th>
                      <th className="px-3 py-2 text-right">Follow-up</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borderHairline">
                    {activeMatch.correctiveActions.map((act) => (
                      <tr key={act.issueKey}>
                        <td className="whitespace-nowrap px-3 py-2">
                          <JiraExternalLink
                            issueKey={act.issueKey}
                            issueUrl={act.issueUrl}
                            isSyntheticDemo={incident.isSyntheticDemo}
                          />
                        </td>
                        <td className="px-3 py-2 text-ink">{cleanDisplayTitle(act.summary)}</td>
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
                          {act.ageDays !== null && act.ageDays !== undefined
                            ? `${act.ageDays}d${act.isSimulatedChronology ? ' (sim)' : ''} · `
                            : ''}
                          {formatShortDate(act.dueDate)}
                          {act.dueDate && act.isDueDateSimulated ? ' (simulated)' : ''}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-inkMuted">
                          {act.relationshipType} → {act.linkedHistoricalIncidentKey}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {act.isUnfinished ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-testid={`notify-action-${act.issueKey}`}
                              disabled={
                                writesBlockedByDemo ||
                                Boolean(commentedKeys[act.issueKey]) ||
                                commentSubmitting
                              }
                              onClick={() => handleOpenCommentModal(activeMatch, act)}
                            >
                              {commentedKeys[act.issueKey] ? 'Comment posted' : 'Notify owner'}
                            </Button>
                          ) : (
                            <span className="text-inkSubtle">Completed</span>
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

          {escalationView.existingEscalations.length > 0 && (
            <div
              data-testid="existing-escalations-panel"
              className="rounded-md border border-borderHairline bg-surface p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
                  Existing RemedyTrace escalations
                </h3>
                <Badge variant="neutral">Duplicate creation prevented</Badge>
              </div>
              <div className="mt-3 space-y-2.5">
                {escalationView.existingEscalations.map((esc) => (
                  <div
                    key={esc.issueKey}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-borderHairline bg-canvas p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <JiraExternalLink
                          issueKey={esc.issueKey}
                          issueUrl={esc.issueUrl}
                          isSyntheticDemo={esc.isSampleDemoIssue}
                        />
                        <Badge variant="neutral">{esc.status ?? 'Open'}</Badge>
                        {esc.isSampleDemoIssue && <Badge variant="warning">Simulated sample</Badge>}
                      </div>
                      <p className="font-medium text-ink">{cleanDisplayTitle(esc.summary)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Non-blocking contextual Teamwork Graph signals (below deterministic incident triage) */}
      <IncidentTeamworkGraphCard
        mode={mode}
        projectKey={effectiveProjectKey}
        status={graphCacheEntry.status}
        graphContext={incidentGraphContext}
        errorMessage={graphCacheEntry.error}
        isSyntheticDemo={incident.isSyntheticDemo}
        onRetry={() => {
          if (connectedContextController && mode === 'live') {
            void connectedContextController.ensureLoaded(mode, effectiveProjectKey, {
              forceRefresh: true,
            });
          }
        }}
        onRefresh={() => {
          if (connectedContextController && mode === 'live') {
            void connectedContextController.ensureLoaded(mode, effectiveProjectKey, {
              forceRefresh: true,
            });
          }
        }}
      />

      <IncidentCommentConfirmationModal
        preview={pendingComment}
        submitting={commentSubmitting}
        errorMessage={commentModalError}
        alreadyCommented={
          pendingComment ? Boolean(commentedKeys[pendingComment.targetActionIssueKey]) : false
        }
        onConfirm={() => void handleConfirmComment()}
        onCancel={() => {
          if (!commentSubmitting) {
            setPendingComment(null);
            setCommentModalError(null);
          }
        }}
      />

      <IncidentEscalationConfirmationModal
        preview={pendingEscalation}
        submitting={escalationSubmitting}
        errorMessage={escalationModalError}
        duplicateExists={escalationView.hasExistingEscalation}
        onConfirm={() => void handleConfirmCreateEscalation()}
        onCancel={() => {
          if (!escalationSubmitting) {
            setPendingEscalation(null);
            setEscalationModalError(null);
          }
        }}
      />
    </div>
  );
}
