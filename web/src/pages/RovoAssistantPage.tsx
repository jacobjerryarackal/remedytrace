import React, { useEffect, useState } from 'react';
import { Lock, Play } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invokeRovoActionPreview } from '@/lib/workspace-client';

export function RovoAssistantPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const defaultKey = snapshot.incidents[0]?.key ?? 'ITS-6258';
  const [selectedAction, setSelectedAction] = useState<string>('find_similar_incidents');
  const [issueKey, setIssueKey] = useState<string>(defaultKey);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<unknown>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    setIssueKey(snapshot.incidents[0]?.key ?? (snapshot.mode === 'demo' ? 'FIXTURE-13' : 'ITS-6258'));
    setOutput(null);
    setErrorText(null);
  }, [snapshot.mode, snapshot.incidents]);

  const handleRun = async () => {
    setRunning(true);
    setErrorText(null);
    try {
      const res = await invokeRovoActionPreview({
        mode: snapshot.mode,
        actionKey: selectedAction,
        issueKey,
      });
      setOutput(res);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Action preview failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Rovo Assistant</h1>
        <p className="mt-1 max-w-2xl text-sm text-inkMuted">
          {snapshot.rovoCapabilities.agentName} ({snapshot.rovoCapabilities.agentKey}) exposes
          read-only Forge actions bound to factual Jira or isolated Demo Mode outputs.
        </p>
      </div>

      {/* Read-Only vs Write Operations Policy */}
      <section className="rounded-md border border-borderHairline bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">Read-only vs write policy</h2>
          </div>
          <Badge variant="accent">Write actions: Disabled (0 active)</Badge>
        </div>
        <p className="mt-2 text-sm text-inkMuted">{snapshot.rovoCapabilities.note}</p>
      </section>

      {/* Capabilities Table */}
      <section className="rounded-md border border-borderHairline bg-surface">
        <div className="border-b border-borderHairline px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Registered Rovo actions</h2>
        </div>
        <div className="divide-y divide-borderHairline">
          {snapshot.rovoCapabilities.actions.map((action) => (
            <div
              key={action.key}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-ink">{action.key}</span>
                  <Badge variant="success">Read-only ({action.actionVerb})</Badge>
                  {action.requiredInput && (
                    <span className="font-mono text-xs text-inkSubtle">
                      input: {action.requiredInput}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-inkMuted">{action.description}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedAction(action.key)}
              >
                Select
              </Button>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Factual Action Inspector */}
      <section className="rounded-md border border-borderHairline bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">
          Run deterministic Rovo action ({snapshot.mode === 'demo' ? 'Demo Mode' : 'Live Jira Mode'})
        </h2>
        <p className="mt-1 text-xs text-inkMuted">
          Executes the exact action function exposed in manifest.yml and prints raw returned facts
          and cited keys.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="rovo-action-select" className="block text-xs font-medium text-inkMuted">
              Action
            </label>
            <select
              id="rovo-action-select"
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-borderStrong bg-surface px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {snapshot.rovoCapabilities.actions.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.key}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rovo-issue-key" className="block text-xs font-medium text-inkMuted">
              Issue key
            </label>
            <Input
              id="rovo-issue-key"
              value={issueKey}
              onChange={(e) => setIssueKey(e.target.value)}
              disabled={selectedAction === 'get_foundation_status'}
              placeholder={snapshot.mode === 'demo' ? 'FIXTURE-13' : 'ITS-6258'}
              className="mt-1 font-mono text-xs"
            />
          </div>

          <div className="flex items-end">
            <Button onClick={handleRun} disabled={running} className="w-full sm:w-auto">
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {running ? 'Running...' : 'Execute read-only action'}
            </Button>
          </div>
        </div>

        {errorText && (
          <div className="mt-4 rounded border border-critBorder bg-critBg px-3 py-2 text-xs text-critText">
            {errorText}
          </div>
        )}

        {output !== null && (
          <div className="mt-4 space-y-3">
            <div className="rounded border border-borderHairline bg-surfaceSubtle px-3.5 py-2.5 text-xs text-ink">
              <span className="font-semibold">Action summary:</span>{' '}
              {(() => {
                const rec = output as Record<string, unknown>;
                if (rec.ok === false) {
                  return String(rec.error ?? 'Action returned an error.');
                }
                if (Array.isArray(rec.matches)) {
                  const first = rec.matches[0] as Record<string, unknown> | undefined;
                  return first
                    ? `Matched ${rec.matches.length} historical incident(s) for ${String(rec.issueKey)}: top match ${String(first.historicalIssueKey)} (${String(first.tier)}, score ${Number(first.similarityScore).toFixed(2)}).`
                    : String(rec.noMatchExplanation ?? 'No historical match found.');
                }
                if (Array.isArray(rec.linkedActions)) {
                  return String(rec.message ?? `${rec.linkedActions.length} linked corrective action(s).`);
                }
                if (Array.isArray(rec.matchedIncidentsWithActions)) {
                  return `Analyzed ${String(rec.issueKey)}: ${rec.matchedIncidentsWithActions.length} matched incident(s) evaluated for remediation evidence.`;
                }
                if (rec.status) {
                  return `Foundation status: ${String(rec.status)} (${String(rec.runtime ?? '')}).`;
                }
                return 'Completed read-only action.';
              })()}
            </div>
            <pre
              aria-label="Rovo action output JSON"
              className="max-h-96 overflow-auto rounded-md border border-borderHairline bg-canvas p-4 font-mono text-xs leading-relaxed text-ink"
            >
              {JSON.stringify(output, null, 2)}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
