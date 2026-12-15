import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  GitBranch,
  Lock,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { IncidentTeamworkGraphContext } from '@core/incident-graph-context';
import { buildConnectedContextPath } from '@core/incident-remediation-view';
import type { WorkspaceMode } from '@core/workspace-types';
import { cleanDisplayTitle } from '@core/workspace-view-helpers';
import { JiraExternalLink, formatShortDate } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function IncidentTeamworkGraphCard({
  mode,
  projectKey,
  status,
  graphContext,
  errorMessage,
  isSyntheticDemo,
  onRetry,
  onRefresh,
}: {
  mode: WorkspaceMode;
  projectKey: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  graphContext: IncidentTeamworkGraphContext | null;
  errorMessage: string | null;
  isSyntheticDemo: boolean;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  const connectedContextHref = buildConnectedContextPath(projectKey);

  return (
    <section
      aria-label="Incident Teamwork Graph context"
      data-testid="incident-teamwork-graph-card"
      className="rounded-md border border-borderHairline bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borderHairline pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch className="h-4 w-4 text-inkSubtle" aria-hidden="true" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-inkSubtle">
              Teamwork Graph context — contextual workspace signals, not causal evidence.
            </h3>
          </div>
          <p className="text-xs text-inkMuted">
            Read-only workspace and caller signals from Atlassian Teamwork Graph (
            <code className="font-mono">requestTeamworkGraph</code>), strictly separate from
            deterministic incident similarity matches above.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'live' && (status === 'ready' || status === 'error') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="incident-twg-refresh"
              onClick={onRefresh}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh graph
            </Button>
          )}
          <Link
            to={connectedContextHref}
            data-testid="incident-twg-open-connected-context"
            className="inline-flex h-8 items-center gap-1 rounded border border-borderHairline bg-canvas px-2.5 text-xs font-medium text-accent hover:bg-surfaceSubtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span>Open Connected Context</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Demo Mode notice (no live graph calls) */}
      {mode !== 'live' && !graphContext && status !== 'loading' && (
        <div
          data-testid="incident-twg-demo-notice"
          className="mt-3 flex items-center gap-2 rounded border border-borderHairline bg-surfaceSubtle px-3 py-2.5 text-xs text-inkMuted"
        >
          <Lock className="h-3.5 w-3.5 shrink-0 text-inkSubtle" aria-hidden="true" />
          <span>
            Teamwork Graph queries require Live Jira mode (<code className="font-mono">api.asUser()</code>).
            Switch to Live Jira inside Jira to inspect real workspace and actor graph context.
          </span>
        </div>
      )}

      {/* Asynchronous non-blocking loading state */}
      {status === 'loading' && !graphContext && (
        <div
          data-testid="incident-twg-loading"
          aria-busy="true"
          className="mt-3 space-y-2 rounded border border-borderHairline bg-canvas p-3 text-xs text-inkMuted"
        >
          <p className="font-medium text-ink">Loading Teamwork Graph workspace signals...</p>
          <div className="h-3 w-2/3 animate-pulse rounded bg-borderHairline" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-borderHairline" />
        </div>
      )}

      {/* Resolver or network error */}
      {status === 'error' && errorMessage && (
        <div
          role="status"
          data-testid="incident-twg-error"
          className="mt-3 rounded border border-critBorder bg-critBg p-3 text-xs text-critText"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Unable to load Teamwork Graph context</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="incident-twg-retry"
              onClick={onRetry}
            >
              Retry
            </Button>
          </div>
          <p className="mt-1 text-inkMuted">{errorMessage}</p>
        </div>
      )}

      {/* Scope / Permission unavailable or probe error */}
      {graphContext &&
        (graphContext.overallStatus === 'scope-or-permission-unavailable' ||
          graphContext.overallStatus === 'error' ||
          graphContext.overallStatus === 'unavailable') && (
          <div
            role="status"
            data-testid="incident-twg-permission-error"
            className="mt-3 rounded border border-warnBorder bg-warnBg p-3 text-xs text-warnText"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Teamwork Graph permissions or schema unavailable
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="incident-twg-retry"
                onClick={onRetry}
              >
                Retry
              </Button>
            </div>
            <p className="mt-1 text-inkMuted">
              Organization Administrator approval of the five{' '}
              <code className="font-mono">read:graph:*</code> scopes may be required. Deterministic
              Jira REST matching and remediation actions above remain unaffected.
            </p>
          </div>
        )}

      {/* Valid empty graph response */}
      {graphContext &&
        (graphContext.overallStatus === 'empty' ||
          ((graphContext.overallStatus === 'available' ||
            graphContext.overallStatus === 'partial') &&
            !graphContext.hasAnyRecords)) && (
          <div
            data-testid="incident-twg-empty"
            className="mt-3 rounded border border-borderHairline bg-canvas px-3.5 py-3 text-xs text-inkMuted"
          >
            Teamwork Graph queries completed with <strong className="text-ink">0</strong> connected
            work items or team memberships for{' '}
            <code className="font-mono">{projectKey ?? 'this workspace'}</code>. No relationships
            were inferred.
          </div>
        )}

      {/* Available or Partial context */}
      {graphContext &&
        (graphContext.overallStatus === 'available' ||
          graphContext.overallStatus === 'partial') &&
        graphContext.hasAnyRecords && (
          <div data-testid="incident-twg-available" className="mt-4 space-y-4">
            {graphContext.overallStatus === 'partial' && (
              <div
                role="status"
                data-testid="incident-twg-partial-banner"
                className="flex items-start gap-2 rounded border border-warnBorder bg-warnBg px-3 py-2 text-xs text-warnText"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Partial Teamwork Graph results loaded; one or more underlying graph queries
                  were restricted or empty.
                </span>
              </div>
            )}

            {/* 1. Direct Graph Intersections (Actor & Space links to already-identified records) */}
            {graphContext.directInvolvements.length > 0 && (
              <div data-testid="incident-twg-direct-section" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-ink">
                    Verified graph links touching this incident chain
                  </h4>
                  <Badge variant="neutral">Key intersection provenance</Badge>
                </div>
                <ul className="space-y-2">
                  {graphContext.directInvolvements.map((item) => (
                    <li
                      key={`direct:${item.id}`}
                      data-testid={`incident-twg-direct-${item.key ?? item.id}`}
                      className="rounded border border-borderHairline bg-canvas px-3 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <JiraExternalLink
                            issueKey={item.key ?? item.issueId ?? item.id}
                            issueUrl={item.webUrl}
                            isSyntheticDemo={isSyntheticDemo}
                          />
                          <Badge variant={item.hasActorTie ? 'accent' : 'neutral'}>
                            {item.roleLabel}
                          </Badge>
                          {item.statusName && <Badge variant="neutral">{item.statusName}</Badge>}
                        </div>
                        <span className="font-mono text-[11px] text-inkSubtle">
                          {formatShortDate(item.createdAt)}
                        </span>
                      </div>
                      {item.summary && (
                        <p className="mt-1 font-medium text-ink">
                          {cleanDisplayTitle(item.summary)}
                        </p>
                      )}
                      <p className="mt-1 text-inkMuted">{item.relevanceNote}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {item.provenanceLabels.map((prov) => (
                          <Badge
                            key={prov}
                            variant={prov.includes('Assigned') || prov.includes('Reported') ? 'success' : 'neutral'}
                          >
                            {prov}
                          </Badge>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 2. Contextual Workspace Work Items (distinct from deterministic matches) */}
            {graphContext.contextualWorkItems.length > 0 && (
              <div data-testid="incident-twg-contextual-section" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-ink">
                    Contextual Jira workspace items ({graphContext.contextualWorkItems.length}
                    {graphContext.totalContextualAvailable >
                    graphContext.contextualWorkItems.length
                      ? ` of ${graphContext.totalContextualAvailable}`
                      : ''}
                    )
                  </h4>
                  <Badge variant="neutral">Not similarity matches</Badge>
                </div>
                <ul className="space-y-2">
                  {graphContext.contextualWorkItems.map((item) => (
                    <li
                      key={`ctx:${item.id}`}
                      data-testid={`incident-twg-contextual-${item.key ?? item.id}`}
                      className="rounded border border-borderHairline bg-canvas px-3 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <JiraExternalLink
                            issueKey={item.key ?? item.issueId ?? item.id}
                            issueUrl={item.webUrl}
                            isSyntheticDemo={false}
                          />
                          {item.issueTypeName && (
                            <Badge variant="neutral">{item.issueTypeName}</Badge>
                          )}
                          {item.statusName && <Badge variant="neutral">{item.statusName}</Badge>}
                        </div>
                        <span className="font-mono text-[11px] text-inkSubtle">
                          {formatShortDate(item.createdAt)}
                        </span>
                      </div>
                      {item.summary && (
                        <p className="mt-1 font-medium text-ink">
                          {cleanDisplayTitle(item.summary)}
                        </p>
                      )}
                      <p className="mt-1 text-inkMuted">{item.relevanceNote}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {item.provenanceLabels.map((prov) => (
                          <Badge key={prov} variant={item.hasActorTie ? 'accent' : 'neutral'}>
                            {prov}
                          </Badge>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 3. Team Context (Strictly rendered only when actual team records exist) */}
            {(graphContext.spaceTeams.length > 0 || graphContext.userTeams.length > 0) && (
              <div
                data-testid="incident-twg-teams-section"
                className="space-y-2 border-t border-borderHairline pt-3"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-inkSubtle" aria-hidden="true" />
                  <h4 className="text-xs font-semibold text-ink">
                    Atlassian team context (returned by Teamwork Graph)
                  </h4>
                </div>

                {graphContext.spaceTeams.length > 0 && (
                  <div className="space-y-1 text-xs">
                    <p className="text-inkMuted">
                      Linked to Jira space (<code className="font-mono">atlassianTeamsBySpace</code>):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {graphContext.spaceTeams.map((team) => (
                        <Badge key={`space-team:${team.id}`} variant="accent">
                          {team.displayName ?? team.id}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {graphContext.userTeams.length > 0 && (
                  <div className="space-y-1 text-xs">
                    <p className="text-inkMuted">
                      Caller team memberships (<code className="font-mono">atlassianUserInTeams</code>{' '}
                      — workspace user context, not verified incident/project ownership):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {graphContext.userTeams.slice(0, 8).map((team) => (
                        <Badge key={`user-team:${team.id}`} variant="neutral">
                          {team.displayName ?? team.id}
                        </Badge>
                      ))}
                      {graphContext.userTeams.length > 8 && (
                        <Badge variant="neutral">+{graphContext.userTeams.length - 8} more</Badge>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {graphContext.limitations.length > 0 && (
              <p className="border-t border-borderHairline pt-2 text-[11px] text-inkSubtle">
                {graphContext.limitations[0]}
              </p>
            )}
          </div>
        )}
    </section>
  );
}
