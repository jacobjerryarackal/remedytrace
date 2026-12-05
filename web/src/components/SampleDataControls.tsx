import React from 'react';
import type { JiraProjectOption } from '@core/sample-data-loader';
import { Button } from '@/components/ui/button';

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
