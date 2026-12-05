import React from 'react';
import type { JiraProjectOption, SampleLoadStepId } from '@core/sample-data-loader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type SampleDataPendingConfirmation =
  | {
      kind: 'load';
      projectKey: string;
      projectName: string | null;
    }
  | {
      kind: 'remove';
      sampleDataCount: number;
    };

export interface SampleProgressStepView {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  createdCount: number;
  reusedCount: number;
  durationMs: number | null;
  detail: string | null;
  warnings?: string[];
}

export interface SampleOperationProgressState {
  kind: 'load' | 'remove';
  projectKey: string;
  running: boolean;
  steps: SampleProgressStepView[];
  failedStepIndex: number | null;
  errorMessage: string | null;
}

export const STEP_DISPLAY_LABELS: Record<SampleLoadStepId, string> = {
  'incident-batch-1': '1 · Incident batch 1 (origins & early pool)',
  'incident-batch-2': '2 · Incident batch 2 (repeat & edge incidents)',
  'corrective-actions': '3 · Corrective actions (7 tasks)',
  'issue-links': '4 · Explicit Jira issue links',
  'status-transitions': '5 · Incident & corrective-action status transitions',
};

export function SampleDataProgressPanel({
  progress,
  onResume,
  onDismiss,
}: {
  progress: SampleOperationProgressState | null;
  onResume: () => void;
  onDismiss: () => void;
}) {
  if (!progress) return null;

  const completedCount = progress.steps.filter((s) => s.status === 'done').length;

  return (
    <section
      aria-label="Sample data operation progress"
      data-testid="sample-progress-panel"
      className="mb-4 rounded-md border border-borderStrong bg-surface p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">
            {progress.kind === 'load'
              ? `Loading sample data into ${progress.projectKey}`
              : 'Removing sample data (remedytrace-demo only)'}
          </span>
          <Badge variant={progress.errorMessage ? 'critical' : progress.running ? 'accent' : 'success'}>
            {progress.errorMessage
              ? 'Paused on error'
              : progress.running
                ? 'Running step...'
                : 'Completed'}
          </Badge>
          <span className="font-mono tabular-nums text-inkSubtle">
            {completedCount}/{progress.steps.length} steps
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!progress.running && progress.errorMessage && (
            <Button variant="default" size="sm" onClick={onResume}>
              Resume from failed step
            </Button>
          )}
          {!progress.running && (
            <Button variant="ghost" size="sm" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      </div>

      <ul className="mt-3 space-y-1.5">
        {progress.steps.map((step) => (
          <li
            key={step.id}
            className="rounded border border-borderHairline bg-canvas px-3 py-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    step.status === 'done'
                      ? 'success'
                      : step.status === 'failed'
                        ? 'critical'
                        : step.status === 'running'
                          ? 'accent'
                          : 'neutral'
                  }
                >
                  {step.status}
                </Badge>
                <span className="font-medium text-ink">{step.label}</span>
              </div>
              <div className="font-mono tabular-nums text-inkMuted">
                {step.status === 'done'
                  ? `${step.createdCount} ${progress.kind === 'load' ? 'created' : 'deleted'}, ${step.reusedCount} reused · ${step.durationMs ?? 0}ms`
                  : step.detail ?? ''}
              </div>
            </div>
            {step.warnings && step.warnings.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 border-t border-borderHairline pt-1 text-[11px] text-warnText">
                {step.warnings.map((w, idx) => (
                  <li key={`${step.id}-warn-${idx}`}>Note: {w}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {progress.errorMessage && (
        <p role="alert" className="mt-2.5 font-medium text-critText">
          {progress.errorMessage}
        </p>
      )}
    </section>
  );
}

export function SampleDataConfirmationDialog({
  confirmation,
  mutating,
  onConfirm,
  onCancel,
}: {
  confirmation: SampleDataPendingConfirmation | null;
  mutating: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!confirmation) return null;

  const isLoad = confirmation.kind === 'load';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sample-confirm-title"
        data-testid="sample-confirmation-dialog"
        className="w-full max-w-lg rounded-md border border-borderStrong bg-surface p-5 shadow-lg"
      >
        <h2 id="sample-confirm-title" className="text-base font-semibold text-ink">
          {isLoad
            ? `Confirm sample data load into ${confirmation.projectKey}`
            : 'Confirm removal of Jira sample data'}
        </h2>

        {isLoad ? (
          <div className="mt-3 space-y-2 text-sm text-inkMuted">
            <p>
              Target Jira project:{' '}
              <strong className="font-mono font-semibold text-ink">
                {confirmation.projectKey}
                {confirmation.projectName ? ` — ${confirmation.projectName}` : ''}
              </strong>
            </p>
            <p>
              Loads 25 deterministic incidents and 7 corrective actions across 5 resumable steps,
              tagged <code className="font-mono text-ink">remedytrace-demo</code> with{' '}
              <code className="font-mono text-ink">[DEMO]</code> Jira summary prefixes. Already
              loaded sample issues and links are reused cleanly without creating duplicates, and
              unrelated Jira issues are never modified.
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-2 text-sm text-inkMuted">
            <p>
              Affected sample data:{' '}
              <strong className="font-semibold text-ink">
                {confirmation.sampleDataCount > 0
                  ? `${confirmation.sampleDataCount} active Jira issue(s) carrying the remedytrace-demo label (plus linked sample corrective actions)`
                  : 'Jira issues carrying the remedytrace-demo label'}
              </strong>
              .
            </p>
            <p>
              Only issues carrying the explicit{' '}
              <code className="font-mono text-ink">remedytrace-demo</code> label will be deleted in
              batches. Unlabeled Jira issues are never modified or deleted.
            </p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={mutating}>
            Cancel
          </Button>
          <Button variant="default" size="sm" onClick={onConfirm} disabled={mutating}>
            {mutating
              ? isLoad
                ? 'Loading sample data...'
                : 'Removing sample data...'
              : isLoad
                ? `Confirm load into ${confirmation.projectKey}`
                : 'Confirm remove sample data'}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SampleDataPickerControls({
  projects,
  selectedProjectKey,
  onSelectProject,
  onLoadSample,
  onRemoveSample,
  sampleDataCount,
  loadingProjects,
  mutating,
}: {
  projects: JiraProjectOption[];
  selectedProjectKey: string;
  onSelectProject: (key: string) => void;
  onLoadSample: () => void;
  onRemoveSample?: () => void;
  sampleDataCount: number;
  loadingProjects: boolean;
  mutating: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="sample-project-picker" className="text-xs font-medium text-inkMuted">
        Project
      </label>
      <select
        id="sample-project-picker"
        aria-label="Target Jira project"
        value={selectedProjectKey}
        onChange={(e) => onSelectProject(e.target.value)}
        disabled={loadingProjects || mutating || projects.length === 0}
        className="h-8 rounded-md border border-borderStrong bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
      >
        {projects.length === 0 ? (
          <option value="">
            {loadingProjects ? 'Loading projects...' : 'No Jira projects available'}
          </option>
        ) : (
          projects.map((p) => (
            <option key={p.key} value={p.key}>
              {p.key} — {p.name}
            </option>
          ))
        )}
      </select>

      <Button
        variant={sampleDataCount === 0 ? 'outline' : 'subtle'}
        size="sm"
        onClick={onLoadSample}
        disabled={mutating || !selectedProjectKey}
      >
        {mutating
          ? 'Updating Jira...'
          : sampleDataCount > 0
            ? 'Verify / reload sample incidents'
            : 'Load sample incidents'}
      </Button>

      {sampleDataCount > 0 && onRemoveSample && (
        <Button variant="outline" size="sm" onClick={onRemoveSample} disabled={mutating}>
          Remove sample data
        </Button>
      )}
    </div>
  );
}
