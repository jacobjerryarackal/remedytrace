import React from 'react';
import { Bot, GitBranch, Layers, Lock } from 'lucide-react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';

export function RovoAssistantPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const { rovoCapabilities } = snapshot;
  const { skill, mcpServer } = rovoCapabilities;
  const readOnlyAgentActions = rovoCapabilities.actions.filter((a) => a.readOnly);
  const confirmGatedActions = rovoCapabilities.actions.filter((a) => a.confirmationRequired);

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

        <div className="border-t border-borderHairline bg-canvas px-5 py-4 text-xs text-inkMuted">
          <p className="font-semibold text-ink">Open in Jira Ask Rovo</p>
          <p className="mt-1 leading-relaxed">
            Open <strong className="font-medium text-ink">Ask Rovo</strong> from Jira top
            navigation or a Jira issue view, choose{' '}
            <strong className="font-medium text-ink">{rovoCapabilities.agentName}</strong>, and ask
            e.g. &ldquo;Check MOBL-305 for similar earlier incidents and unfinished corrective
            actions.&rdquo; Creating an escalation issue via{' '}
            <code className="font-mono">create_escalation</code> always requires explicit
            confirmation (<code className="font-mono">confirmed: true</code>) and checks existing
            escalations first. If Ask Rovo is not enabled by your administrator or Jira plan,
            Overview, Incidents, Remediation, Connected Context, and the Jira Issue Panel continue
            working deterministically without Rovo.
          </p>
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
          <div className="border-t border-borderHairline pt-3 text-xs text-inkMuted">
            <span className="font-medium text-ink">MCP endpoint: </span>
            <code className="break-all font-mono text-ink">{mcpServer.endpointUrl}</code>
          </div>
        </div>
      </section>
    </div>
  );
}
