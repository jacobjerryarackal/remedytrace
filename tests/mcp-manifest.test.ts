import * as fs from 'node:fs';
import * as path from 'node:path';

interface ParsedRovoMcpEntry {
  key: string;
  name: string;
  tools: string[];
}

interface ParsedActionEntry {
  key: string;
  actionVerb: string | null;
}

interface ParsedManifestSummary {
  appId: string | null;
  rovoTag: string | null;
  rovoDescription: string | null;
  rovoKeywords: string[];
  mcpModules: ParsedRovoMcpEntry[];
  actions: ParsedActionEntry[];
  scopes: string[];
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseManifestForMcpValidation(text: string): ParsedManifestSummary {
  const lines = text.split(/\r?\n/);
  let topSection = '';
  let subSection = '';
  let nestedSubSection = '';

  let appId: string | null = null;
  let rovoTag: string | null = null;
  let rovoDescription: string | null = null;
  const rovoKeywords: string[] = [];
  const mcpModules: ParsedRovoMcpEntry[] = [];
  const actions: ParsedActionEntry[] = [];
  const scopes: string[] = [];

  let currentMcp: ParsedRovoMcpEntry | null = null;
  let inMcpToolsList = false;
  let currentAction: ParsedActionEntry | null = null;

  for (const rawLine of lines) {
    if (/^\s*$/.test(rawLine) || /^\s*#/.test(rawLine)) continue;

    const indentMatch = /^( *)/.exec(rawLine);
    const indent = indentMatch ? indentMatch[1].length : 0;
    const trimmed = rawLine.trim();

    if (indent === 0 && trimmed.endsWith(':')) {
      topSection = trimmed.slice(0, -1);
      subSection = '';
      nestedSubSection = '';
      currentMcp = null;
      inMcpToolsList = false;
      currentAction = null;
      continue;
    }

    if (topSection === 'app') {
      if (indent === 2 && trimmed.startsWith('id:')) {
        appId = unquoteYamlScalar(trimmed.slice(3));
      } else if (indent === 2 && trimmed === 'rovo:') {
        subSection = 'rovo';
        nestedSubSection = '';
      } else if (subSection === 'rovo') {
        if (indent === 4 && trimmed.startsWith('tag:')) {
          rovoTag = unquoteYamlScalar(trimmed.slice(4));
          nestedSubSection = '';
        } else if (indent === 4 && trimmed.startsWith('description:')) {
          rovoDescription = unquoteYamlScalar(trimmed.slice(12));
          nestedSubSection = '';
        } else if (indent === 4 && trimmed === 'keywords:') {
          nestedSubSection = 'keywords';
        } else if (indent === 6 && nestedSubSection === 'keywords' && trimmed.startsWith('- ')) {
          rovoKeywords.push(unquoteYamlScalar(trimmed.slice(2)));
        }
      }
      continue;
    }

    if (topSection === 'modules') {
      if (indent === 2 && trimmed.endsWith(':')) {
        subSection = trimmed.slice(0, -1);
        nestedSubSection = '';
        currentMcp = null;
        inMcpToolsList = false;
        currentAction = null;
        continue;
      }

      if (subSection === 'rovo:mcp') {
        if (indent === 4 && trimmed.startsWith('- key:')) {
          currentMcp = {
            key: unquoteYamlScalar(trimmed.slice(6)),
            name: '',
            tools: [],
          };
          mcpModules.push(currentMcp);
          inMcpToolsList = false;
        } else if (currentMcp) {
          if (indent === 6 && trimmed.startsWith('name:')) {
            currentMcp.name = unquoteYamlScalar(trimmed.slice(5));
            inMcpToolsList = false;
          } else if (indent === 6 && trimmed === 'tools:') {
            inMcpToolsList = true;
          } else if (indent === 8 && inMcpToolsList && trimmed.startsWith('- ')) {
            currentMcp.tools.push(unquoteYamlScalar(trimmed.slice(2)));
          } else if (indent <= 6) {
            inMcpToolsList = false;
          }
        }
      }

      if (subSection === 'action') {
        if (indent === 4 && trimmed.startsWith('- key:')) {
          currentAction = {
            key: unquoteYamlScalar(trimmed.slice(6)),
            actionVerb: null,
          };
          actions.push(currentAction);
        } else if (currentAction && indent === 6 && trimmed.startsWith('actionVerb:')) {
          currentAction.actionVerb = unquoteYamlScalar(trimmed.slice(11));
        }
      }
      continue;
    }

    if (topSection === 'permissions') {
      if (indent === 2 && trimmed === 'scopes:') {
        subSection = 'scopes';
      } else if (indent === 4 && subSection === 'scopes' && trimmed.startsWith('- ')) {
        scopes.push(unquoteYamlScalar(trimmed.slice(2)));
      }
    }
  }

  return {
    appId,
    rovoTag,
    rovoDescription,
    rovoKeywords,
    mcpModules,
    actions,
    scopes,
  };
}

describe('Phase 11 Rovo MCP manifest validation', () => {
  const manifestPath = path.resolve(__dirname, '../manifest.yml');
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const parsed = parseManifestForMcpValidation(manifestText);

  test('declares valid app.rovo metadata respecting all Atlassian Forge length limits', () => {
    expect(parsed.appId).toMatch(/^ari:cloud:ecosystem::app\/[0-9a-f-]+$/i);
    expect(parsed.rovoTag).toBe('remtrace');
    expect(parsed.rovoTag!.length).toBeLessThanOrEqual(8);

    expect(parsed.rovoDescription).toBeTruthy();
    expect(parsed.rovoDescription!.length).toBeLessThanOrEqual(100);

    expect(parsed.rovoKeywords.length).toBeGreaterThan(0);
    const totalKeywordsLength = parsed.rovoKeywords.reduce((sum, kw) => sum + kw.length, 0);
    expect(totalKeywordsLength).toBeLessThanOrEqual(50);
  });

  test('defines exactly one rovo:mcp module with valid key, name <= 30 chars, and <= 50 tools', () => {
    expect(parsed.mcpModules).toHaveLength(1);
    const mcp = parsed.mcpModules[0];
    expect(mcp.key).toBe('remedytrace-mcp');
    expect(mcp.key).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(mcp.name).toBe('RemedyTrace MCP');
    expect(mcp.name.length).toBeGreaterThan(0);
    expect(mcp.name.length).toBeLessThanOrEqual(30);
    expect(mcp.tools.length).toBeGreaterThan(0);
    expect(mcp.tools.length).toBeLessThanOrEqual(50);
  });

  test('exposes ONLY the 4 allowed read-only GET actions and excludes get_foundation_status and write paths', () => {
    const mcp = parsed.mcpModules[0];
    expect(mcp.tools).toEqual([
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
    ]);
    expect(mcp.tools).not.toContain('get_foundation_status');

    const actionByKey = new Map(parsed.actions.map((a) => [a.key, a]));
    for (const toolKey of mcp.tools) {
      expect(toolKey.length).toBeLessThan(64);
      const action = actionByKey.get(toolKey);
      expect(action).toBeDefined();
      expect(action!.actionVerb).toBe('GET');
    }

    // Ensure zero write actions exist in the entire manifest
    for (const action of parsed.actions) {
      expect(action.actionVerb).toBe('GET');
    }
  });

  test('declares only Jira work scopes and read-only Teamwork Graph scopes with zero external egress', () => {
    expect(parsed.scopes).toEqual([
      'read:jira-work',
      'write:jira-work',
      'read:graph:issue:jira',
      'read:graph:issue-status:jira',
      'read:graph:project:jira',
      'read:graph:user:atlassian',
      'read:graph:team:atlassian',
    ]);
    expect(parsed.scopes.some((s) => s.startsWith('write:graph:'))).toBe(false);
    expect(manifestText).not.toMatch(/^\s*external:/m);
  });
});
