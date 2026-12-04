import React, { useCallback, useEffect, useState } from 'react';
import { MemoryRouter, NavigationType, Route, Router, Routes } from 'react-router-dom';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import {
  createForgeHistorySafe,
  type ForgeHistoryAdapter,
} from '@/lib/forge-bridge';
import { fetchWorkspaceSnapshot } from '@/lib/workspace-client';
import { EvaluationLabPage } from '@/pages/EvaluationLabPage';
import { IncidentDetailPage } from '@/pages/IncidentDetailPage';
import { IncidentsPage } from '@/pages/IncidentsPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { ReliabilityDebtPage } from '@/pages/ReliabilityDebtPage';
import { RemediationPage } from '@/pages/RemediationPage';
import { RovoAssistantPage } from '@/pages/RovoAssistantPage';

function getInitialModeFromQuery(): WorkspaceMode {
  if (typeof window === 'undefined') return 'live';
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'demo' ? 'demo' : 'live';
}

function getInitialRouteFromQuery(): string {
  if (typeof window === 'undefined') return '/';
  const params = new URLSearchParams(window.location.search);
  const routeParam = params.get('route');
  return routeParam && routeParam.startsWith('/') ? routeParam : '/';
}

export default function App() {
  const [mode, setMode] = useState<WorkspaceMode>(getInitialModeFromQuery);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const [forgeNav, setForgeNav] = useState<{
    navigator: ForgeHistoryAdapter;
    action: NavigationType;
    location: { pathname: string; search: string; hash: string };
  } | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void createForgeHistorySafe().then(async (history) => {
      if (!history) return;
      setForgeNav({
        navigator: history,
        action: history.action as NavigationType,
        location: history.location,
      });
      unlisten = await history.listen((location, action) => {
        setForgeNav({
          navigator: history,
          action: action as NavigationType,
          location,
        });
      });
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const loadSnapshot = useCallback(async (targetMode: WorkspaceMode) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const next = await fetchWorkspaceSnapshot(targetMode);
      setSnapshot(next);
    } catch (err) {
      setSnapshot(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load RemedyTrace workspace.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(mode);
  }, [mode, refreshTick, loadSnapshot]);

  const handleModeChange = (nextMode: WorkspaceMode) => {
    setMode(nextMode);
  };

  const handleRefresh = () => {
    setRefreshTick((t) => t + 1);
  };

  const handleResetDemo = () => {
    setMode('demo');
    setRefreshTick((t) => t + 1);
  };

  const content = loading && !snapshot ? (
    <div className="space-y-4" aria-busy="true" aria-label="Loading workspace">
      <div className="h-7 w-64 animate-pulse rounded bg-borderHairline" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-24 animate-pulse rounded-md border border-borderHairline bg-surface" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-md border border-borderHairline bg-surface" />
    </div>
  ) : errorMessage ? (
    <div
      role="alert"
      className="rounded-md border border-critBorder bg-critBg p-5 text-sm text-critText"
    >
      <h2 className="font-semibold">Unable to load {mode === 'demo' ? 'Demo Mode' : 'Live Jira'} data</h2>
      <p className="mt-1">{errorMessage}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={handleRefresh}>
          Retry
        </Button>
        {mode === 'live' && (
          <Button variant="outline" size="sm" onClick={() => handleModeChange('demo')}>
            Open Safe Demo Mode
          </Button>
        )}
      </div>
    </div>
  ) : snapshot ? (
    <Routes>
      <Route
        path="/"
        element={<OverviewPage snapshot={snapshot} onModeChange={handleModeChange} />}
      />
      <Route path="/incidents" element={<IncidentsPage snapshot={snapshot} />} />
      <Route path="/incidents/:issueKey" element={<IncidentDetailPage snapshot={snapshot} />} />
      <Route path="/remediation" element={<RemediationPage snapshot={snapshot} />} />
      <Route path="/debt" element={<ReliabilityDebtPage snapshot={snapshot} />} />
      <Route path="/rovo" element={<RovoAssistantPage snapshot={snapshot} />} />
      <Route path="/evaluation" element={<EvaluationLabPage snapshot={snapshot} />} />
      <Route
        path="*"
        element={<OverviewPage snapshot={snapshot} onModeChange={handleModeChange} />}
      />
    </Routes>
  ) : null;

  const shell = (
    <AppShell
      mode={mode}
      snapshot={snapshot}
      loading={loading}
      onModeChange={handleModeChange}
      onRefresh={handleRefresh}
      onResetDemo={handleResetDemo}
    >
      {content}
    </AppShell>
  );

  if (forgeNav?.navigator) {
    return (
      <Router
        navigator={forgeNav.navigator}
        navigationType={forgeNav.action}
        location={forgeNav.location}
      >
        {shell}
      </Router>
    );
  }

  return <MemoryRouter initialEntries={[getInitialRouteFromQuery()]}>{shell}</MemoryRouter>;
}
