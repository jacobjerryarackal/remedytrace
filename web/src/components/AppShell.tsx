import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { RefreshCw, RotateCcw } from 'lucide-react';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface NavTab {
  to: string;
  label: string;
}

const NAV_TABS: NavTab[] = [
  { to: '/', label: 'Overview' },
  { to: '/incidents', label: 'Incidents' },
  { to: '/remediation', label: 'Remediation' },
  { to: '/rovo', label: 'Assistant' },
  { to: '/evaluation', label: 'Evaluation' },
];

export function AppShell({
  mode,
  snapshot,
  loading,
  onModeChange,
  onRefresh,
  onResetDemo,
  children,
}: {
  mode: WorkspaceMode;
  snapshot: WorkspaceSnapshot | null;
  loading: boolean;
  onModeChange: (nextMode: WorkspaceMode) => void;
  onRefresh: () => void;
  onResetDemo: () => void;
  children: React.ReactNode;
}) {
  const location = useLocation();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* Horizontal Top Tab Bar (no duplicate Jira app title/header) */}
      <header className="border-b border-borderHairline bg-surface">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <nav
            aria-label="Primary sections"
            className="flex flex-wrap items-center gap-1 sm:gap-2"
          >
            {NAV_TABS.map((tab) => {
              const active =
                tab.to === '/'
                  ? location.pathname === '/'
                  : location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`);

              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  className={cn(
                    'border-b-2 px-2.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-3',
                    active
                      ? 'border-accent text-ink'
                      : 'border-transparent text-inkMuted hover:border-borderStrong hover:text-ink',
                  )}
                >
                  {tab.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 text-xs text-inkSubtle md:flex">
            <Badge variant="neutral">Read-only</Badge>
            {snapshot && (
              <span className="font-mono tabular-nums">
                {snapshot.windowLabel} · Cap {snapshot.retrievalLimit}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Prominent DEMO DATA isolation banner whenever Demo Mode is active */}
      {mode === 'demo' && (
        <div
          role="status"
          data-testid="demo-data-banner"
          className="border-b border-warnBorder bg-warnBg px-4 py-2 text-xs text-warnText sm:px-6"
        >
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="warning" className="font-mono uppercase tracking-wider">
                DEMO DATA
              </Badge>
              <span>
                Synthetic evaluation corpus active (25 incidents, 6 repeat pairs, 5 decoys, 4
                unfinished and 3 completed actions). Isolated from Jira.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onModeChange('live')}
              className="font-medium underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Switch to Live Jira
            </button>
          </div>
        </div>
      )}

      {/* Main Content Workspace with Content-Header Controls */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6">
        <div
          data-testid="content-header-controls"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-borderHairline pb-3.5"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-inkMuted">
            <span className="font-medium text-ink">
              {mode === 'demo' ? 'Synthetic Demo Sandbox' : 'Live Jira Workspace'}
            </span>
            <span className="text-inkSubtle">
              {mode === 'demo'
                ? 'Offline fixtures only (zero Jira writes)'
                : 'asUser read:jira-work only'}
            </span>
            {snapshot && (
              <span className="font-mono text-inkSubtle md:hidden">
                {snapshot.windowLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div
              role="group"
              aria-label="Data source mode"
              className="inline-flex rounded-md border border-borderStrong bg-surfaceSubtle p-0.5"
            >
              <button
                type="button"
                onClick={() => onModeChange('live')}
                aria-pressed={mode === 'live'}
                className={cn(
                  'rounded px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-2.5',
                  mode === 'live'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-inkMuted hover:text-ink',
                )}
              >
                Live Jira
              </button>
              <button
                type="button"
                onClick={() => onModeChange('demo')}
                aria-pressed={mode === 'demo'}
                className={cn(
                  'rounded px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-2.5',
                  mode === 'demo'
                    ? 'bg-warnBg text-warnText shadow-sm ring-1 ring-warnBorder'
                    : 'text-inkMuted hover:text-ink',
                )}
              >
                Demo Mode
              </button>
            </div>

            {mode === 'demo' && (
              <Button variant="outline" size="sm" onClick={onResetDemo} disabled={loading}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reset Demo</span>
                <span className="sm:hidden">Reset</span>
              </Button>
            )}

            <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
              <RefreshCw
                className={cn('h-3.5 w-3.5', loading && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {children}
      </main>
    </div>
  );
}
