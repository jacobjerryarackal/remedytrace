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
  inputs: Array<{ name: string; type: string | null; required: string | null }>;
}

interface ParsedRovoAgentEntry {
  key: string;
  actions: string[];
  skills: string[];
}

interface ParsedRovoSkillEntry {
  key: string;
  sourceDir: string | null;
  dependencyTools: string[];
}

interface ParsedManifestSummary {
  appId: string | null;
  rovoTag: string | null;
  rovoDescription: string | null;
  rovoKeywords: string[];
  agentModules: ParsedRovoAgentEntry[];
  skillModules: ParsedRovoSkillEntry[];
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
  const agentModules: ParsedRovoAgentEntry[] = [];
  const skillModules: ParsedRovoSkillEntry[] = [];
  const mcpModules: ParsedRovoMcpEntry[] = [];
  const actions: ParsedActionEntry[] = [];
  const scopes: string[] = [];

  let currentAgent: ParsedRovoAgentEntry | null = null;
  let agentListField: '' | 'actions' | 'skills' = '';
  let currentSkill: ParsedRovoSkillEntry | null = null;
  let inSkillToolsList = false;
  let currentMcp: ParsedRovoMcpEntry | null = null;
  let inMcpToolsList = false;
  let currentAction: ParsedActionEntry | null = null;
  let inActionInputs = false;
  let currentInput: { name: string; type: string | null; required: string | null } | null = null;

  for (const rawLine of lines) {
    if (/^\s*$/.test(rawLine) || /^\s*#/.test(rawLine)) continue;

    const indentMatch = /^( *)/.exec(rawLine);
    const indent = indentMatch ? indentMatch[1].length : 0;
    const trimmed = rawLine.trim();

    if (indent === 0 && trimmed.endsWith(':')) {
      topSection = trimmed.slice(0, -1);
      subSection = '';
      nestedSubSection = '';
      currentAgent = null;
      agentListField = '';
      currentSkill = null;
      inSkillToolsList = false;
      currentMcp = null;
      inMcpToolsList = false;
      currentAction = null;
      inActionInputs = false;
      currentInput = null;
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
        currentAgent = null;
        agentListField = '';
        currentSkill = null;
        inSkillToolsList = false;
        currentMcp = null;
        inMcpToolsList = false;
        currentAction = null;
        inActionInputs = false;
        currentInput = null;
        continue;
      }

      if (subSection === 'rovo:agent') {
        if (indent === 4 && trimmed.startsWith('- key:')) {
          currentAgent = {
            key: unquoteYamlScalar(trimmed.slice(6)),
            actions: [],
            skills: [],
          };
          agentModules.push(currentAgent);
          agentListField = '';
        } else if (currentAgent) {
          if (indent === 6 && trimmed === 'actions:') {
            agentListField = 'actions';
          } else if (indent === 6 && trimmed === 'skills:') {
            agentListField = 'skills';
          } else if (indent === 8 && agentListField === 'actions' && trimmed.startsWith('- ')) {
            currentAgent.actions.push(unquoteYamlScalar(trimmed.slice(2)));
          } else if (indent === 8 && agentListField === 'skills' && trimmed.startsWith('- ')) {
            currentAgent.skills.push(unquoteYamlScalar(trimmed.slice(2)));
          } else if (indent <= 6) {
            agentListField = '';
          }
        }
      }

      if (subSection === 'rovo:skill') {
        if (indent === 4 && trimmed.startsWith('- key:')) {
          currentSkill = {
            key: unquoteYamlScalar(trimmed.slice(6)),
            sourceDir: null,
            dependencyTools: [],
          };
          skillModules.push(currentSkill);
          inSkillToolsList = false;
        } else if (currentSkill) {
          if (indent === 8 && trimmed.startsWith('dir:')) {
            currentSkill.sourceDir = unquoteYamlScalar(trimmed.slice(4));
          } else if (indent === 8 && trimmed === 'tools:') {
            inSkillToolsList = true;
          } else if (indent === 10 && inSkillToolsList && trimmed.startsWith('- ')) {
            currentSkill.dependencyTools.push(unquoteYamlScalar(trimmed.slice(2)));
          } else if (indent <= 8) {
            inSkillToolsList = false;
          }
        }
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
            inputs: [],
          };
          actions.push(currentAction);
          inActionInputs = false;
          currentInput = null;
        } else if (currentAction) {
          if (indent === 6 && trimmed.startsWith('actionVerb:')) {
            currentAction.actionVerb = unquoteYamlScalar(trimmed.slice(11));
            inActionInputs = false;
            currentInput = null;
          } else if (indent === 6 && trimmed === 'inputs:') {
            inActionInputs = true;
            currentInput = null;
          } else if (indent <= 6) {
            inActionInputs = false;
            currentInput = null;
          } else if (inActionInputs) {
            if (indent === 8 && trimmed.endsWith(':')) {
              currentInput = {
                name: trimmed.slice(0, -1),
                type: null,
                required: null,
              };
              currentAction.inputs.push(currentInput);
            } else if (currentInput && indent === 10) {
              if (trimmed.startsWith('type:')) {
                currentInput.type = unquoteYamlScalar(trimmed.slice(5));
              } else if (trimmed.startsWith('required:')) {
                currentInput.required = unquoteYamlScalar(trimmed.slice(9));
              }
            }
          }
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
    agentModules,
    skillModules,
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
    expect(mcp.tools).not.toContain('create_escalation');

    const actionByKey = new Map(parsed.actions.map((a) => [a.key, a]));
    for (const toolKey of mcp.tools) {
      expect(toolKey.length).toBeLessThan(64);
      const action = actionByKey.get(toolKey);
      expect(action).toBeDefined();
      expect(action!.actionVerb).toBe('GET');
    }

    // Ensure create_escalation is confirmation-gated CREATE and only attached to rovo:agent
    const createEscalation = actionByKey.get('create_escalation');
    expect(createEscalation).toBeDefined();
    expect(createEscalation!.actionVerb).toBe('CREATE');
    const confirmedInput = createEscalation!.inputs.find((i) => i.name === 'confirmed');
    expect(confirmedInput).toEqual({
      name: 'confirmed',
      type: 'boolean',
      required: 'true',
    });

    for (const action of parsed.actions) {
      if (action.key !== 'create_escalation') {
        expect(action.actionVerb).toBe('GET');
      }
    }
  });

  test('registers RemedyTrace Assistant with create_escalation and a valid rovo:skill bundle', () => {
    expect(parsed.agentModules).toHaveLength(1);
    const agent = parsed.agentModules[0];
    expect(agent.key).toBe('remedytrace-assistant');
    expect(agent.actions).toEqual([
      'get_foundation_status',
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
      'create_escalation',
    ]);
    expect(agent.skills).toEqual(['remedytrace-triage-skill']);

    expect(parsed.skillModules).toHaveLength(1);
    const skill = parsed.skillModules[0];
    expect(skill.key).toBe('remedytrace-triage-skill');
    expect(skill.key.length).toBeLessThanOrEqual(55);
    expect(skill.sourceDir).toBe('skills/remedytrace-triage-skill');
    expect(skill.dependencyTools).toEqual([
      'find_similar_incidents',
      'get_linked_corrective_actions',
      'summarize_remediation_evidence',
      'draft_escalation',
      'create_escalation',
    ]);

    const skillMdPath = path.resolve(__dirname, '..', skill.sourceDir!, 'SKILL.md');
    expect(fs.existsSync(skillMdPath)).toBe(true);
    const skillMd = fs.readFileSync(skillMdPath, 'utf8');
    expect(skillMd.split(/\r?\n/).length).toBeLessThanOrEqual(500);
    expect(skillMd).toMatch(/^---\r?\nname:\s*remedytrace-triage-skill\r?\n/);
    const descMatch = skillMd.match(/description:\s*(.+)/);
    expect(descMatch).toBeTruthy();
    expect(descMatch![1].trim().length).toBeGreaterThanOrEqual(50);
    expect(descMatch![1].trim().length).toBeLessThanOrEqual(1024);
    for (const tool of skill.dependencyTools) {
      expect(skillMd).toContain(tool);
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
