import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, GitBranch, Layers, Lock } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function getRovoExampleIssueKey(
  snapshot: Pick<WorkspaceSnapshot, 'isDemoData' | 'incidents'>,
): string {
  if (snapshot.isDemoData) {
    return '<ISSUE-KEY>';
  }
  return (
    snapshot.incidents.find((inc) => inc.analysis.matches.length > 0)?.key ??
    snapshot.incidents[0]?.key ??
    '<ISSUE-KEY>'
  );
}

export function RovoAssistantPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const { rovoCapabilities } = snapshot;
  const { skill, mcpServer } = rovoCapabilities;
  const readOnlyAgentActions = rovoCapabilities.actions.filter((a) => a.readOnly);
  const confirmGatedActions = rovoCapabilities.actions.filter((a) => a.confirmationRequired);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    id: string;
    label: string;
    status: 'copied' | 'manual';
  } | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const exampleIssueKey = getRovoExampleIssueKey(snapshot);
  const hasLiveIssueKey = exampleIssueKey !== '<ISSUE-KEY>';

  const scheduleFeedbackReset = (id: string, durationMs = 2500) => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = setTimeout(() => {
      setCopyFeedback((prev) => (prev?.id === id ? null : prev));
      timeoutRef.current = null;
    }, durationMs);
  };

  const tryExecCommandCopy = (value: string): boolean => {
    if (typeof document === 'undefined' || !document.body) {
      return false;
    }
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let copied = false;
    try {
      copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch {
      copied = false;
    } finally {
      document.body.removeChild(textarea);
    }
    return copied;
  };

  const copyValue = async (id: string, label: string, value: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopyFeedback({ id, label, status: 'copied' });
        scheduleFeedbackReset(id);
        return;
      }
    } catch {
      // Clipboard API rejected (e.g. iframe permissions); attempt fallback copy below.
    }

    if (tryExecCommandCopy(value)) {
      setCopyFeedback({ id, label, status: 'copied' });
      scheduleFeedbackReset(id);
      return;
    }

    setCopyFeedback({ id, label, status: 'manual' });
    scheduleFeedbackReset(id, 4500);
  };

  const samplePrompts = [
    {
      id: 'prompt-similar',
      label: 'Find similar & thresholds (GET)',
      text: `Check ${exampleIssueKey} for similar earlier incidents, report exact thresholds (0.36/0.54) and any existing escalation without writing to Jira.`,
    },
    {
      id: 'prompt-actions',
      label: 'Inspect corrective actions (GET)',
      text: `What linked corrective actions remain unfinished for ${exampleIssueKey}, and what are their statuses and owners?`,
    },
    {
      id: 'prompt-draft',
      label: 'Read-only escalation draft (GET)',
      text: `Draft an escalation note for ${exampleIssueKey} without creating or modifying any Jira issue.`,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="border-b border-borderHairline pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Assistant</h1>
        <p className="mt-1 max-w-3xl text-sm text-inkMuted">
          Runtime manifest for{' '}
          <span className="font-medium text-ink">{rovoCapabilities.agentName}</span> (
          <code className="font-mono text-xs">{rovoCapabilities.agentKey}</code>), the bundled{' '}
          <code className="font-mono text-xs">{skill.key}</code> skill, and the strictly read-only{' '}
          <span className="font-medium text-ink">{mcpServer.name}</span> server.
        </p>
      </div>

      <section
        aria-label="RemedyTrace Assistant capabilities"
        data-testid="rovo-agent-section"
        className="max-w-4xl overflow-hidden rounded-md border border-borderHairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline bg-surfaceSubtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">{rovoCapabilities.agentName}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              {readOnlyAgentActions.length} Read-only (GET)
            </Badge>
            <Badge variant="warning">
              {confirmGatedActions.length} Confirm-gated write (CREATE)
            </Badge>
          </div>
        </div>

        <div className="border-b border-borderHairline px-5 py-3.5 text-sm text-inkMuted">
          {rovoCapabilities.note} Incident intelligence reads Jira using the current user&apos;s
          permissions.
        </div>

        <div className="divide-y divide-borderHairline">
          {rovoCapabilities.actions.map((action) => (
            <div key={action.key} className="px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-ink">{action.key}</span>
                <Badge variant={action.actionVerb === 'CREATE' ? 'warning' : 'neutral'}>
                  {action.actionVerb}
                </Badge>
                <Badge variant={action.confirmationRequired ? 'warning' : 'success'}>
                  {action.confirmationRequired ? 'Requires confirmed=true' : 'Read-only'}
                </Badge>
                <Badge variant="neutral">
                  {action.exposedViaMcp ? 'MCP tool' : 'Agent only'}
                </Badge>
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

        <div className="space-y-3 border-t border-borderHairline bg-canvas px-5 py-4 text-xs text-inkMuted">
          <div>
            <p className="font-semibold text-ink">How to test in Jira Ask Rovo</p>
            <p className="mt-1 leading-relaxed">
              Open <strong className="font-medium text-ink">Ask Rovo</strong> from Jira top
              navigation or any issue sidebar, choose{' '}
              <strong className="font-medium text-ink">{rovoCapabilities.agentName}</strong>, and run
              one of the read-only prompts below{' '}
              {hasLiveIssueKey ? (
                <>
                  using a Jira issue key on your site (currently{' '}
                  <code className="font-mono font-semibold text-ink">{exampleIssueKey}</code>)
                </>
              ) : (
                <>
                  by replacing <code className="font-mono font-semibold text-ink">&lt;ISSUE-KEY&gt;</code>{' '}
                  with a real Jira issue key from your site
                </>
              )}
              . Creating an escalation issue via{' '}
              <code className="font-mono">create_escalation</code> always requires explicit
              confirmation (<code className="font-mono">confirmed: true</code>) and checks existing
              escalations first. If Ask Rovo is not enabled by your administrator or Jira plan,
              Overview, Incidents, Remediation, Connected Context, and the Jira Issue Panel continue
              working deterministically without Rovo.
            </p>
            {snapshot.isDemoData && (
              <p
                role="note"
                data-testid="rovo-demo-mode-note"
                className="mt-2 rounded border border-warnBorder bg-warnBg px-3 py-2 text-warnText"
              >
                <strong className="font-semibold">Demo Mode active:</strong> Synthetic fixture
                keys (such as <code className="font-mono">FIXTURE-18</code>) exist only in
                in-memory Demo Mode and do not exist in your Jira site. Switch to{' '}
                <strong className="font-medium">Live Jira</strong> and use a real Jira issue key
                before querying Ask Rovo.
              </p>
            )}
          </div>

          <div data-testid="rovo-example-prompts" className="space-y-2">
            <p className="font-semibold text-ink">Ready-to-test prompts</p>
            <div className="space-y-1.5">
              {samplePrompts.map((prompt) => {
                const isCopied =
                  copyFeedback?.id === prompt.id && copyFeedback.status === 'copied';
                const isManual =
                  copyFeedback?.id === prompt.id && copyFeedback.status === 'manual';
                return (
                  <div
                    key={prompt.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-borderHairline bg-surface px-3 py-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <span className="font-medium text-ink">{prompt.label}: </span>
                      <span className="break-words text-inkMuted">&ldquo;{prompt.text}&rdquo;</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Copy prompt: ${prompt.label}`}
                      onClick={() => void copyValue(prompt.id, prompt.label, prompt.text)}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Copied
                        </>
                      ) : isManual ? (
                        <>Copy manually</>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
            <div aria-live="polite" className="min-h-[1rem] text-[11px] text-inkSubtle">
              {copyFeedback?.status === 'copied' &&
                copyFeedback.id !== 'mcp-url' &&
                `Copied "${copyFeedback.label}" to clipboard.`}
              {copyFeedback?.status === 'manual' && copyFeedback.id !== 'mcp-url' && (
                <span data-testid="rovo-copy-fallback-notice" className="text-warnText">
                  Clipboard access was blocked in this frame — highlight and copy the prompt text
                  above manually.
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="RemedyTrace Rovo Skill"
        data-testid="rovo-skill-section"
        className="max-w-4xl overflow-hidden rounded-md border border-borderHairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline bg-surfaceSubtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Bundled Rovo skill:{' '}
              <code className="font-mono text-xs font-semibold">{skill.key}</code>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">rovo:skill</Badge>
            <Badge variant="neutral">{skill.status}</Badge>
          </div>
        </div>

        <div className="space-y-3 px-5 py-4 text-sm text-inkMuted">
          <p>{skill.description}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-ink">Source:</span>
            <code className="font-mono text-inkSubtle">{skill.sourceDir}/SKILL.md</code>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-ink">Orchestrated actions:</span>
            {skill.toolKeys.map((toolKey) => (
              <Badge key={toolKey} variant="neutral" className="font-mono">
                {toolKey}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-label="RemedyTrace MCP server capabilities"
        data-testid="rovo-mcp-section"
        className="max-w-4xl overflow-hidden rounded-md border border-borderHairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderHairline bg-surfaceSubtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              {mcpServer.name} (<code className="font-mono text-xs">{mcpServer.key}</code>)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              Strictly Read-Only ({mcpServer.toolKeys.length} GET tools)
            </Badge>
            <Badge variant="neutral">
              <Lock className="h-3 w-3" aria-hidden="true" />
              tag: {mcpServer.rovoTag}
            </Badge>
          </div>
        </div>

        <div className="space-y-3 px-5 py-4 text-sm text-inkMuted">
          <p>{mcpServer.note}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-ink">Exposed read-only MCP tools:</span>
            {mcpServer.toolKeys.map((toolKey) => (
              <Badge key={toolKey} variant="success" className="font-mono">
                {toolKey}
              </Badge>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-ink">Excluded from MCP:</span>
            {mcpServer.excludedKeys.map((excludedKey) => (
              <Badge key={excludedKey} variant="neutral" className="font-mono">
                {excludedKey}
              </Badge>
            ))}
          </div>
          <div className="space-y-2.5 border-t border-borderHairline pt-3 text-xs text-inkMuted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-medium text-ink">MCP endpoint (OAuth 2.1): </span>
                <code className="break-all font-mono text-ink">{mcpServer.endpointUrl}</code>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Copy MCP endpoint URL"
                onClick={() => void copyValue('mcp-url', 'MCP endpoint URL', mcpServer.endpointUrl)}
              >
                {copyFeedback?.id === 'mcp-url' && copyFeedback.status === 'copied' ? (
                  <>
                    <Check className="h-3 w-3" aria-hidden="true" />
                    Copied URL
                  </>
                ) : copyFeedback?.id === 'mcp-url' && copyFeedback.status === 'manual' ? (
                  <>Copy URL manually</>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    Copy URL
                  </>
                )}
              </Button>
            </div>
            {copyFeedback?.id === 'mcp-url' && copyFeedback.status === 'manual' && (
              <p
                role="status"
                data-testid="mcp-copy-fallback-notice"
                className="text-[11px] text-warnText"
              >
                Clipboard access was blocked in this frame — highlight and copy the MCP endpoint
                URL above manually.
              </p>
            )}
            <div
              data-testid="mcp-setup-steps"
              className="rounded border border-borderHairline bg-canvas px-3 py-2.5 leading-relaxed"
            >
              <span className="font-semibold text-ink">Admin &amp; OAuth 2.1 opt-in (Preview): </span>
              1. Have a Site/Org Admin enable these 4 <code className="font-mono">GET</code> tools
              under{' '}
              <strong className="font-medium text-ink">
                admin.atlassian.com → Apps → Sites → &lt;your Jira Cloud site&gt; → Connected apps →
                RemedyTrace
              </strong>
              . 2. Open RemedyTrace inside Jira once as your user to record{' '}
              <code className="font-mono">api.asUser()</code> consent. 3. Connect{' '}
              <code className="font-mono">npx @modelcontextprotocol/inspector</code> (Streamable
              HTTP) or Claude Code (<code className="font-mono">claude mcp add --transport http remedytrace {mcpServer.endpointUrl}</code>).
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
