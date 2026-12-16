import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDemoWorkspaceSnapshot } from '../src/core/demo-workspace';
import { getRovoExampleIssueKey, ROVO_AGENT_CAPABILITIES } from '../src/core/workspace-types';

describe('Phase 6 Assistant View capability parity with manifest.yml', () => {
  const manifestPath = path.resolve(__dirname, '../manifest.yml');
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const pagePath = path.resolve(__dirname, '../web/src/pages/RovoAssistantPage.tsx');
  const pageText = fs.readFileSync(pagePath, 'utf8');
  const overviewPath = path.resolve(__dirname, '../web/src/pages/OverviewPage.tsx');
  const overviewText = fs.readFileSync(overviewPath, 'utf8');

  test('ROVO_AGENT_CAPABILITIES represents all 6 agent actions, create_escalation confirmation gate, skill, and 4-tool read-only MCP server', () => {
    expect(ROVO_AGENT_CAPABILITIES.agentKey).toBe('remedytrace-assistant');
    expect(ROVO_AGENT_CAPABILITIES.confirmationGatedWriteEnabled).toBe(true);
    expect(ROVO_AGENT_CAPABILITIES.actions.map((a) => a.key)).toEqual([
      'get_foundation_status',
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
      'create_escalation',
    ]);

    const createEscalation = ROVO_AGENT_CAPABILITIES.actions.find(
      (a) => a.key === 'create_escalation',
    );
    expect(createEscalation).toBeDefined();
    expect(createEscalation!.actionVerb).toBe('CREATE');
    expect(createEscalation!.readOnly).toBe(false);
    expect(createEscalation!.confirmationRequired).toBe(true);
    expect(createEscalation!.exposedViaMcp).toBe(false);

    const mcpExposed = ROVO_AGENT_CAPABILITIES.actions
      .filter((a) => a.exposedViaMcp)
      .map((a) => a.key);
    expect(mcpExposed).toEqual(ROVO_AGENT_CAPABILITIES.mcpServer.toolKeys);
    expect(ROVO_AGENT_CAPABILITIES.mcpServer.toolKeys).toEqual([
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
    ]);
    expect(ROVO_AGENT_CAPABILITIES.mcpServer.readOnlyOnly).toBe(true);
    expect(ROVO_AGENT_CAPABILITIES.mcpServer.excludedKeys).toContain('create_escalation');
    expect(ROVO_AGENT_CAPABILITIES.mcpServer.excludedKeys).toContain('get_foundation_status');

    expect(ROVO_AGENT_CAPABILITIES.skill.key).toBe('remedytrace-triage-skill');
    expect(ROVO_AGENT_CAPABILITIES.skill.toolKeys).toEqual([
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
      'create_escalation',
    ]);

    for (const action of ROVO_AGENT_CAPABILITIES.actions) {
      expect(manifestText).toContain(`key: ${action.key}`);
    }
    expect(manifestText).toContain(`key: ${ROVO_AGENT_CAPABILITIES.skill.key}`);
    expect(manifestText).toContain(`key: ${ROVO_AGENT_CAPABILITIES.mcpServer.key}`);
  });

  test('RovoAssistantPage never claims 0 Rovo write actions or that all Rovo capabilities are read-only', () => {
    expect(pageText).not.toContain('0 Rovo write actions');
    expect(pageText).not.toContain('Rovo actions: Read-only (GET)');
    expect(pageText).toContain('rovo-skill-section');
    expect(pageText).toContain('rovo-mcp-section');
    expect(pageText).toContain('rovo-example-prompts');
    expect(pageText).toContain('rovo-demo-mode-note');
    expect(pageText).toContain('rovo-copy-fallback-notice');
    expect(pageText).toContain('mcp-copy-fallback-notice');
    expect(pageText).toContain('mcp-setup-steps');
    expect(pageText).toContain('getRovoExampleIssueKey(snapshot, mode)');
    expect(pageText).toContain('clearTimeout(timeoutRef.current)');
    expect(pageText).toContain('tryExecCommandCopy');
    expect(pageText).toContain('aria-label={`Copy prompt: ${prompt.label}`}');
    expect(pageText).toContain('&lt;your Jira Cloud site&gt;');
    expect(pageText).toContain('skill.toolKeys');
    expect(pageText).toContain('mcpServer.toolKeys');
    expect(pageText).toContain('Excluded from MCP');
    expect(pageText).toContain('confirmed: true');
    expect(overviewText).toContain('judge-orientation-card');
  });

  test('getRovoExampleIssueKey returns live issue keys in Live Jira mode and strictly <ISSUE-KEY> in Demo Mode', () => {
    const appText = fs.readFileSync(path.resolve(__dirname, '../web/src/App.tsx'), 'utf8');
    expect(appText).toContain('snapshot.mode === mode');
    expect(appText).toContain('latestRequestIdRef');
    expect(appText).toContain('<RovoAssistantPage snapshot={activeSnapshot} mode={mode}');

    const demoSnapshot = buildDemoWorkspaceSnapshot();
    expect(demoSnapshot.isDemoData).toBe(true);
    expect(getRovoExampleIssueKey(demoSnapshot)).toBe('<ISSUE-KEY>');
    expect(getRovoExampleIssueKey(demoSnapshot, 'demo')).toBe('<ISSUE-KEY>');

    // Simulates a race where a live Jira snapshot containing MOBL-306 is passed while UI mode is demo.
    const liveSnapshot = {
      mode: 'live' as const,
      isDemoData: false,
      incidents: [
        {
          key: 'MOBL-306',
          isSyntheticDemo: false,
          analysis: { matches: [{ historicalIncidentKey: 'MOBL-286' }] },
        },
      ],
    };
    expect(getRovoExampleIssueKey(liveSnapshot, 'live')).toBe('MOBL-306');
    expect(getRovoExampleIssueKey(liveSnapshot, 'demo')).toBe('<ISSUE-KEY>');

    // Even if mode is live, incidents marked isSyntheticDemo must not be suggested for Jira Ask Rovo.
    const syntheticLeakSnapshot = {
      mode: 'live' as const,
      isDemoData: false,
      incidents: [
        {
          key: 'FIXTURE-17',
          isSyntheticDemo: true,
          analysis: { matches: [{ historicalIncidentKey: 'FIXTURE-01' }] },
        },
      ],
    };
    expect(getRovoExampleIssueKey(syntheticLeakSnapshot, 'live')).toBe('<ISSUE-KEY>');
  });
});
