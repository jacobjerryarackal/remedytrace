import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Bot,
  CheckSquare,
  FlaskConical,
  Layers,
  LayoutDashboard,
  Menu,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/incidents', label: 'Incident Intelligence', icon: Activity },
  { to: '/remediation', label: 'Remediation Tracking', icon: CheckSquare },
  { to: '/debt', label: 'Reliability Debt', icon: ShieldAlert },
  { to: '/rovo', label: 'Rovo Assistant', icon: Bot },
  { to: '/evaluation', label: 'Evaluation Laboratory', icon: FlaskConical },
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  const navContent = (
    <nav aria-label="Primary sections" className="flex flex-col gap-0.5 px-3 py-3">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          item.to === '/'
            ? location.pathname === '/'
            : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);

        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setMobileMenuOpen(false)}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              active
                ? 'bg-surface text-ink shadow-sm ring-1 ring-borderHairline'
                : 'text-inkMuted hover:bg-surface/60 hover:text-ink',
            )}
          >
            <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-inkSubtle')} />
            <span className="truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink lg:flex-row">
      {/* Desktop Left Rail */}
      <aside className="hidden w-60 shrink-0 border-r border-borderHairline bg-surfaceSubtle lg:flex lg:flex-col lg:justify-between">
        <div>
          <div className="flex items-center justify-between border-b border-borderHairline px-4 py-3.5">
            <div className="flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-accent text-white">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-ink">RemedyTrace</span>
            </div>
            <span className="font-mono text-[11px] text-inkSubtle">
              v{snapshot?.algorithmVersion ?? '2.0.0'}
            </span>
          </div>
          {navContent}
        </div>

        <div className="border-t border-borderHairline p-3 text-xs text-inkMuted">
          <div className="flex items-center justify-between">
            <span className="font-medium text-ink">Access policy</span>
            <Badge variant="neutral">Read-only</Badge>
          </div>
          <p className="mt-1.5 leading-relaxed">
            {mode === 'demo'
              ? 'Demo sandbox runs offline on synthetic fixtures. Zero Jira records created.'
              : 'Live mode reads Jira via asUser permissions with read:jira-work only.'}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Header Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-borderHairline bg-surface px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </Button>

            <div className="flex items-center gap-2 lg:hidden">
              <span className="text-sm font-semibold tracking-tight text-ink">RemedyTrace</span>
            </div>

            {snapshot && (
              <span className="hidden text-xs text-inkMuted sm:inline-block">
                {snapshot.windowLabel} · Limit {snapshot.retrievalLimit}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Explicit Live Jira vs Safe Demo Mode Toggle */}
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
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </header>

        {/* Mobile/Tablet Collapsible Nav Drawer */}
        {mobileMenuOpen && (
          <div className="border-b border-borderHairline bg-surfaceSubtle lg:hidden">
            {navContent}
          </div>
        )}

        {/* Prominent DEMO DATA isolation banner whenever Demo Mode is active */}
        {mode === 'demo' && (
          <div
            role="status"
            data-testid="demo-data-banner"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-warnBorder bg-warnBg px-4 py-2 text-xs text-warnText sm:px-6"
          >
            <div className="flex items-center gap-2">
              <Badge variant="warning" className="font-mono uppercase tracking-wider">
                DEMO DATA
              </Badge>
              <span>
                Synthetic evaluation corpus active (25 incidents, 6 repeat pairs, 5 decoys, 4
                unfinished and 3 completed corrective actions). Separate from Jira.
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
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
