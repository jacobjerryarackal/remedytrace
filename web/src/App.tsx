import React, { useCallback, useEffect, useState } from 'react';
import { MemoryRouter, Navigate, NavigationType, Route, Router, Routes } from 'react-router-dom';
import type { JiraProjectOption } from '@core/sample-data-loader';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { AppShell } from '@/components/AppShell';
import {
  SampleDataConfirmationDialog,
  type SampleDataPendingConfirmation,
} from '@/components/SampleDataControls';
import { Button } from '@/components/ui/button';
import {
  createForgeHistorySafe,
  enableForgeThemeSafe,
  type ForgeHistoryAdapter,
} from '@/lib/forge-bridge';
import {
  fetchSampleProjects,
  fetchWorkspaceSnapshot,
  triggerLoadSampleIncidents,
  triggerRemoveSampleData,
} from '@/lib/workspace-client';
import { EvaluationLabPage } from '@/pages/EvaluationLabPage';
import { IncidentDetailPage } from '@/pages/IncidentDetailPage';
import { IncidentsPage } from '@/pages/IncidentsPage';
import { OverviewPage } from '@/pages/OverviewPage';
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

  const [projects, setProjects] = useState<JiraProjectOption[]>([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string>('');
  const [loadingProjects, setLoadingProjects] = useState<boolean>(false);
  const [sampleMutating, setSampleMutating] = useState<boolean>(false);
  const [sampleNotice, setSampleNotice] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<SampleDataPendingConfirmation | null>(null);

  const [forgeNav, setForgeNav] = useState<{
    navigator: ForgeHistoryAdapter;
    action: NavigationType;
    location: { pathname: string; search: string; hash: string };
  } | null>(null);

  useEffect(() => {
    let cleanupTheme: (() => void) | undefined;
    void enableForgeThemeSafe().then((cleanup) => {
      cleanupTheme = cleanup;
    });
    return () => {
      if (cleanupTheme) cleanupTheme();
    };
  }, []);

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

  useEffect(() => {
    if (mode !== 'live') return;
    let active = true;
    setLoadingProjects(true);
    void fetchSampleProjects()
      .then((res) => {
        if (!active) return;
        setProjects(res.projects);
        setSelectedProjectKey((current) => {
          if (current && res.projects.some((p) => p.key === current)) return current;
          const mobl = res.projects.find((p) => p.key === 'MOBL');
          return mobl?.key ?? res.projects[0]?.key ?? '';
        });
      })
      .catch(() => {
        if (!active) return;
        setProjects([]);
      })
      .finally(() => {
        if (active) setLoadingProjects(false);
      });
    return () => {
      active = false;
    };
  }, [mode, refreshTick]);

  const handleModeChange = (nextMode: WorkspaceMode) => {
    setSampleError(null);
    setSampleNotice(null);
    setMode(nextMode);
  };

  const handleRefresh = () => {
    setRefreshTick((t) => t + 1);
  };

  const handleResetDemo = () => {
    setMode('demo');
    setRefreshTick((t) => t + 1);
  };

  const handleRequestLoadSample = () => {
    if (!selectedProjectKey) return;
    const projectObj = projects.find((p) => p.key === selectedProjectKey);
    setPendingConfirmation({
      kind: 'load',
      projectKey: selectedProjectKey,
      projectName: projectObj?.name ?? null,
    });
  };

  const handleRequestRemoveSample = () => {
    setPendingConfirmation({
      kind: 'remove',
      sampleDataCount: snapshot?.sampleDataCount ?? 0,
    });
  };

  const handleConfirmSampleAction = async () => {
    if (!pendingConfirmation) return;
    const activeConfirmation = pendingConfirmation;
    setSampleMutating(true);
    setSampleError(null);
    setSampleNotice(null);
    try {
      if (activeConfirmation.kind === 'load') {
        const result = await triggerLoadSampleIncidents(activeConfirmation.projectKey);
        setSampleNotice(result.message);
      } else {
        const result = await triggerRemoveSampleData();
        setSampleNotice(result.message);
      }
      setPendingConfirmation(null);
      await loadSnapshot('live');
    } catch (err) {
      setPendingConfirmation(null);
      setSampleError(
        err instanceof Error ? err.message : 'Unable to complete Jira sample data operation.',
      );
    } finally {
      setSampleMutating(false);
    }
  };

  const content = loading && !snapshot ? (
    <div className="space-y-4" aria-busy="true" aria-label="Loading workspace">
      <div className="h-6 w-64 animate-pulse rounded bg-borderHairline" />
      <div className="h-56 animate-pulse rounded-md border border-borderHairline bg-surface" />
      <div className="h-40 animate-pulse rounded-md border border-borderHairline bg-surface" />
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
        element={
          <OverviewPage
            snapshot={snapshot}
            onModeChange={handleModeChange}
            projects={projects}
            selectedProjectKey={selectedProjectKey}
            onSelectProject={setSelectedProjectKey}
            onLoadSample={handleRequestLoadSample}
            onRemoveSample={handleRequestRemoveSample}
            loadingProjects={loadingProjects}
            sampleMutating={sampleMutating}
          />
        }
      />
      <Route path="/incidents" element={<IncidentsPage snapshot={snapshot} />} />
      <Route path="/incidents/:issueKey" element={<IncidentDetailPage snapshot={snapshot} />} />
      <Route path="/remediation" element={<RemediationPage snapshot={snapshot} />} />
      <Route path="/debt" element={<Navigate to="/remediation" replace />} />
      <Route path="/rovo" element={<RovoAssistantPage snapshot={snapshot} />} />
      <Route path="/evaluation" element={<EvaluationLabPage snapshot={snapshot} />} />
      <Route
        path="*"
        element={
          <OverviewPage
            snapshot={snapshot}
            onModeChange={handleModeChange}
            projects={projects}
            selectedProjectKey={selectedProjectKey}
            onSelectProject={setSelectedProjectKey}
            onLoadSample={handleRequestLoadSample}
            onRemoveSample={handleRequestRemoveSample}
            loadingProjects={loadingProjects}
            sampleMutating={sampleMutating}
          />
        }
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
      onRemoveSample={handleRequestRemoveSample}
      sampleMutating={sampleMutating}
      sampleNotice={sampleNotice}
      sampleError={sampleError}
      onDismissSampleStatus={() => {
        setSampleNotice(null);
        setSampleError(null);
      }}
    >
      {content}
      <SampleDataConfirmationDialog
        confirmation={pendingConfirmation}
        mutating={sampleMutating}
        onConfirm={handleConfirmSampleAction}
        onCancel={() => setPendingConfirmation(null)}
      />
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
