import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryRouter, Navigate, NavigationType, Route, Router, Routes } from 'react-router-dom';
import {
  ConnectedContextCacheStore,
  type ConnectedContextCacheEntry,
} from '@core/incident-graph-context';
import type { ConnectedContextPageResult } from '@core/teamwork-graph';
import { SAMPLE_LOAD_STEPS, type JiraProjectOption, type SampleLoadStepId } from '@core/sample-data-loader';
import type { WorkspaceMode, WorkspaceSnapshot } from '@core/workspace-types';
import { AppShell } from '@/components/AppShell';
import {
  SampleDataConfirmationDialog,
  SampleDataProgressPanel,
  STEP_DISPLAY_LABELS,
  type SampleDataPendingConfirmation,
  type SampleOperationProgressState,
  type SampleProgressStepView,
} from '@/components/SampleDataControls';
import { Button } from '@/components/ui/button';
import {
  createForgeHistorySafe,
  enableForgeThemeSafe,
  type ForgeHistoryAdapter,
} from '@/lib/forge-bridge';
import {
  fetchConnectedContext,
  fetchSampleProjects,
  fetchWorkspaceSnapshot,
  triggerLoadSampleStep,
  triggerRemoveSampleStep,
} from '@/lib/workspace-client';

export interface SharedConnectedContextController {
  cacheVersion: number;
  getEntry: (targetMode: WorkspaceMode, projectKey?: string | null) => ConnectedContextCacheEntry;
  ensureLoaded: (
    targetMode: WorkspaceMode,
    projectKey?: string | null,
    options?: { forceRefresh?: boolean },
  ) => Promise<void>;
  mergePage: (
    targetMode: WorkspaceMode,
    projectKey: string | null | undefined,
    page: ConnectedContextPageResult,
  ) => void;
}
import { ConnectedContextPage } from '@/pages/ConnectedContextPage';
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
  const [sampleProgress, setSampleProgress] = useState<SampleOperationProgressState | null>(null);
  const connectedContextCacheRef = useRef<ConnectedContextCacheStore>(
    new ConnectedContextCacheStore(),
  );
  const [connectedContextCacheVersion, setConnectedContextCacheVersion] = useState<number>(0);

  const bumpConnectedContextCache = useCallback(() => {
    setConnectedContextCacheVersion((v) => v + 1);
  }, []);

  const connectedContextController = useMemo<SharedConnectedContextController>(
    () => ({
      cacheVersion: connectedContextCacheVersion,
      getEntry: (targetMode, projectKey) =>
        connectedContextCacheRef.current.get(targetMode, projectKey),
      ensureLoaded: async (targetMode, projectKey, options) => {
        const current = connectedContextCacheRef.current.get(targetMode, projectKey);
        if (!options?.forceRefresh && current.status !== 'idle') {
          return;
        }
        try {
          await connectedContextCacheRef.current.ensureLoaded({
            mode: targetMode,
            projectKey,
            forceRefresh: options?.forceRefresh,
            fetcher: fetchConnectedContext,
            onStateChange: bumpConnectedContextCache,
          });
        } catch {
          // Error is stored on the cache entry and exposed cleanly via getEntry().
        }
      },
      mergePage: (targetMode, projectKey, page) => {
        connectedContextCacheRef.current.mergePage(targetMode, projectKey, page);
        bumpConnectedContextCache();
      },
    }),
    [connectedContextCacheVersion, bumpConnectedContextCache],
  );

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

  const latestRequestIdRef = useRef<number>(0);

  const loadSnapshot = useCallback(async (targetMode: WorkspaceMode) => {
    const requestId = ++latestRequestIdRef.current;
    setLoading(true);
    setErrorMessage(null);
    try {
      const next = await fetchWorkspaceSnapshot(targetMode);
      if (latestRequestIdRef.current !== requestId) {
        return;
      }
      setSnapshot(next);
    } catch (err) {
      if (latestRequestIdRef.current !== requestId) {
        return;
      }
      setSnapshot(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load RemedyTrace workspace.',
      );
    } finally {
      if (latestRequestIdRef.current === requestId) {
        setLoading(false);
      }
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
    setSampleProgress(null);
    if (nextMode !== mode) {
      setSnapshot(null);
    }
    setMode(nextMode);
  };

  const handleRefresh = () => {
    connectedContextCacheRef.current.clear();
    bumpConnectedContextCache();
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

  const executeLoadStepsFromIndex = async (
    projectKey: string,
    startIndex: number,
    initialSteps: SampleProgressStepView[],
  ) => {
    let steps = [...initialSteps];
    setSampleMutating(true);
    setSampleError(null);
    setSampleNotice(null);

    try {
      for (let i = startIndex; i < SAMPLE_LOAD_STEPS.length; i += 1) {
        const stepId = SAMPLE_LOAD_STEPS[i] as SampleLoadStepId;
        steps = steps.map((s, idx) =>
          idx === i ? { ...s, status: 'running', detail: null } : s,
        );
        setSampleProgress({
          kind: 'load',
          projectKey,
          running: true,
          steps,
          failedStepIndex: null,
          errorMessage: null,
        });

        try {
          const res = await triggerLoadSampleStep(projectKey, stepId);
          steps = steps.map((s, idx) =>
            idx === i
              ? {
                  ...s,
                  status: 'done',
                  createdCount: res.createdCount,
                  reusedCount: res.reusedCount,
                  durationMs: res.durationMs,
                  detail: res.message,
                  warnings: res.warnings ?? [],
                }
              : s,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : `Step ${stepId} failed.`;
          steps = steps.map((s, idx) =>
            idx === i ? { ...s, status: 'failed', detail: msg } : s,
          );
          setSampleProgress({
            kind: 'load',
            projectKey,
            running: false,
            steps,
            failedStepIndex: i,
            errorMessage: msg,
          });
          setSampleError(msg);
          return;
        }
      }

      const totalCreated = steps.reduce((sum, s) => sum + s.createdCount, 0);
      const totalReused = steps.reduce((sum, s) => sum + s.reusedCount, 0);
      setSampleProgress({
        kind: 'load',
        projectKey,
        running: false,
        steps,
        failedStepIndex: null,
        errorMessage: null,
      });
      setSampleNotice(
        `Sample data steps finished in ${projectKey}: ${totalCreated} created/linked/transitioned, ${totalReused} reused.`,
      );
      await loadSnapshot('live');
    } finally {
      setSampleMutating(false);
    }
  };

  const executeRemovalBatches = async () => {
    setSampleMutating(true);
    setSampleError(null);
    setSampleNotice(null);
    const steps: SampleProgressStepView[] = [];

    try {
      for (let batchNum = 1; batchNum <= 10; batchNum += 1) {
        const currentIdx = batchNum - 1;
        steps.push({
          id: `remove-batch-${batchNum}`,
          label: `Delete remedytrace-demo batch ${batchNum}`,
          status: 'running',
          createdCount: 0,
          reusedCount: 0,
          durationMs: null,
          detail: null,
        });
        setSampleProgress({
          kind: 'remove',
          projectKey: selectedProjectKey || 'ALL',
          running: true,
          steps: [...steps],
          failedStepIndex: null,
          errorMessage: null,
        });

        try {
          const res = await triggerRemoveSampleStep();
          steps[currentIdx] = {
            ...steps[currentIdx],
            status: 'done',
            createdCount: res.deletedCount,
            reusedCount: res.skippedNonDemoKeys.length,
            durationMs: res.durationMs,
            detail: res.message,
          };
          if (!res.hasMore) break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sample removal batch failed.';
          steps[currentIdx] = { ...steps[currentIdx], status: 'failed', detail: msg };
          setSampleProgress({
            kind: 'remove',
            projectKey: selectedProjectKey || 'ALL',
            running: false,
            steps: [...steps],
            failedStepIndex: currentIdx,
            errorMessage: msg,
          });
          setSampleError(msg);
          return;
        }
      }

      const deletedTotal = steps.reduce((sum, s) => sum + s.createdCount, 0);
      setSampleProgress({
        kind: 'remove',
        projectKey: selectedProjectKey || 'ALL',
        running: false,
        steps: [...steps],
        failedStepIndex: null,
        errorMessage: null,
      });
      setSampleNotice(
        deletedTotal === 0
          ? 'No issues labeled remedytrace-demo were found to remove.'
          : `Removed ${deletedTotal} sample issues labeled remedytrace-demo across ${steps.length} batch(es).`,
      );
      await loadSnapshot('live');
    } finally {
      setSampleMutating(false);
    }
  };

  const handleConfirmSampleAction = async () => {
    if (!pendingConfirmation) return;
    const activeConfirmation = pendingConfirmation;
    setPendingConfirmation(null);

    if (activeConfirmation.kind === 'load') {
      const initialSteps: SampleProgressStepView[] = SAMPLE_LOAD_STEPS.map((id) => ({
        id,
        label: STEP_DISPLAY_LABELS[id],
        status: 'pending',
        createdCount: 0,
        reusedCount: 0,
        durationMs: null,
        detail: null,
      }));
      await executeLoadStepsFromIndex(activeConfirmation.projectKey, 0, initialSteps);
    } else {
      await executeRemovalBatches();
    }
  };

  const handleResumeProgress = async () => {
    if (!sampleProgress || sampleProgress.failedStepIndex === null) return;
    if (sampleProgress.kind === 'load') {
      await executeLoadStepsFromIndex(
        sampleProgress.projectKey,
        sampleProgress.failedStepIndex,
        sampleProgress.steps,
      );
    } else {
      await executeRemovalBatches();
    }
  };

  const activeSnapshot = snapshot && snapshot.mode === mode ? snapshot : null;

  const content = loading && !activeSnapshot ? (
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
  ) : activeSnapshot ? (
    <Routes>
      <Route
        path="/"
        element={
          <OverviewPage
            snapshot={activeSnapshot}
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
      <Route path="/incidents" element={<IncidentsPage snapshot={activeSnapshot} />} />
      <Route
        path="/incidents/:issueKey"
        element={
          <IncidentDetailPage
            snapshot={activeSnapshot}
            mode={mode}
            selectedProjectKey={selectedProjectKey}
            onRefreshWorkspace={handleRefresh}
            connectedContextController={connectedContextController}
          />
        }
      />
      <Route path="/remediation" element={<RemediationPage snapshot={activeSnapshot} />} />
      <Route
        path="/connected-context"
        element={
          <ConnectedContextPage
            mode={mode}
            snapshot={activeSnapshot}
            selectedProjectKey={selectedProjectKey}
            onSelectProject={setSelectedProjectKey}
            connectedContextController={connectedContextController}
          />
        }
      />
      <Route path="/debt" element={<Navigate to="/remediation" replace />} />
      <Route path="/rovo" element={<RovoAssistantPage snapshot={activeSnapshot} mode={mode} />} />
      <Route path="/evaluation" element={<EvaluationLabPage snapshot={activeSnapshot} />} />
      <Route
        path="*"
        element={
          <OverviewPage
            snapshot={activeSnapshot}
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
      snapshot={activeSnapshot}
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
      <SampleDataProgressPanel
        progress={sampleProgress}
        onResume={() => {
          void handleResumeProgress();
        }}
        onDismiss={() => setSampleProgress(null)}
      />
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
