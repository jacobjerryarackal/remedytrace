import React from 'react';
import { Bot, Lock } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';

export function RovoAssistantPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Assistant</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          Read-only capability manifest for{' '}
          <span className="font-medium text-ink">{snapshot.rovoCapabilities.agentName}</span> (
          <code className="font-mono text-xs">{snapshot.rovoCapabilities.agentKey}</code>) in Ask
          Rovo.
        </p>
      </div>

      <section
        aria-label="RemedyTrace Assistant capabilities"
        className="max-w-4xl overflow-hidden rounded-md border border-borderHairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline bg-surfaceSubtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              {snapshot.rovoCapabilities.agentName}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="success">Rovo actions: Read-only (GET)</Badge>
            <Badge variant="neutral">
              <Lock className="h-3 w-3" aria-hidden="true" />0 Rovo write actions
            </Badge>
          </div>
        </div>

        <div className="border-b border-borderHairline px-5 py-3.5 text-sm text-inkMuted">
          {snapshot.rovoCapabilities.note} Incident intelligence reads Jira using the current
          user&apos;s permissions; sample-data loading and removal are triggered separately from the
          workspace controls with explicit user confirmation.
        </div>

        <div className="divide-y divide-borderHairline">
          {snapshot.rovoCapabilities.actions.map((action) => (
            <div key={action.key} className="px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-ink">{action.key}</span>
                <Badge variant="neutral">{action.actionVerb}</Badge>
                {action.requiredInput && (
                  <span className="font-mono text-xs text-inkSubtle">
                    input: {action.requiredInput}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-inkMuted">{action.description}</p>
            </div>
          ))}
        </div>

        <div className="border-t border-borderHairline bg-canvas px-5 py-4 text-xs text-inkMuted">
          <p className="font-semibold text-ink">Open in Jira Ask Rovo</p>
          <p className="mt-1 leading-relaxed">
            Open <strong className="font-medium text-ink">Ask Rovo</strong> from Jira top
            navigation or a Jira issue view, choose{' '}
            <strong className="font-medium text-ink">{snapshot.rovoCapabilities.agentName}</strong>,
            and ask e.g. &ldquo;Check if MOBL-57 resembles any earlier incident or has unfinished
            corrective actions.&rdquo;
          </p>
        </div>
      </section>
    </div>
  );
}
