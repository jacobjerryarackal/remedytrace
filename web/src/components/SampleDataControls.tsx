import React from 'react';
import type { JiraProjectOption } from '@core/sample-data-loader';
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
              This action creates up to 25 incident fixtures and 7 corrective actions tagged{' '}
              <code className="font-mono text-ink">remedytrace-demo</code> with{' '}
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
              <code className="font-mono text-ink">remedytrace-demo</code> label will be deleted.
              Unlabeled Jira issues are never modified or deleted.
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
