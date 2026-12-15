import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Phase 6 documentation parity across PRIVACY.md, JUDGE_TESTING.md, and manifest.yml', () => {
  const rootDir = path.resolve(__dirname, '..');
  const manifestText = fs.readFileSync(path.join(rootDir, 'manifest.yml'), 'utf8');
  const privacyText = fs.readFileSync(path.join(rootDir, 'PRIVACY.md'), 'utf8');
  const judgeText = fs.readFileSync(path.join(rootDir, 'docs/JUDGE_TESTING.md'), 'utf8');
  const readmeText = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  const mcpText = fs.readFileSync(path.join(rootDir, 'docs/MCP_SETUP.md'), 'utf8');
  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };

  test('PRIVACY.md accurately lists every OAuth scope in manifest.yml without claiming zero Teamwork Graph scopes', () => {
    const scopeMatches = manifestText.match(/-\s+([a-z]+:[a-z0-9:-]+)/g) ?? [];
    const declaredScopes = scopeMatches
      .map((line) => line.replace(/^-\s+/, '').trim())
      .filter((s) => s.startsWith('read:') || s.startsWith('write:'));

    expect(declaredScopes).toEqual([
      'read:jira-work',
      'write:jira-work',
      'read:graph:issue:jira',
      'read:graph:issue-status:jira',
      'read:graph:project:jira',
      'read:graph:user:atlassian',
      'read:graph:team:atlassian',
    ]);

    for (const scope of declaredScopes) {
      expect(privacyText).toContain(scope);
    }
    expect(privacyText).not.toContain('declares zero `read:graph:*` scopes');
    expect(privacyText).not.toContain('declares strictly `read:jira-work` and `write:jira-work`');
  });

  test('PRIVACY.md and JUDGE_TESTING.md accurately distinguish 4-tool read-only MCP, create_escalation confirmation, and remedytrace-triage-skill', () => {
    for (const docText of [privacyText, judgeText]) {
      expect(docText).toContain('create_escalation');
      expect(docText).toContain('remedytrace-triage-skill');
      expect(docText).toContain('rovo:mcp');
      expect(docText).toContain('confirmed: true');
      expect(docText).toContain('read:graph:*');
    }
    expect(judgeText).not.toContain('All Rovo actions only read Jira');
    expect(judgeText).toContain('Developer Console external sharing is enabled without Marketplace publication');
    expect(judgeText).toContain('external clean-site installation outside maintainer test sites has not yet been independently executed');
    expect(judgeText).toContain('remedytrace-adversarial-holdout-v1');
    expect(judgeText).not.toContain('No hold-out evaluation dataset yet');
    expect(judgeText).not.toContain('Not yet shared externally');
    expect(judgeText).not.toContain('or **Jira Site Administrator** if testing without Teamwork Graph');
    expect(judgeText).toContain('Organization Administrator');
    expect(judgeText).toContain('Connected apps');
    expect(judgeText).toContain('OAuth 2.1');
    expect(readmeText).not.toContain('Rovo Assistant (`rovo:agent`), and `RemedyTrace MCP` (`rovo:mcp`) strictly perform read-only lookups');
    expect(readmeText).not.toContain('Hold-out evaluation status:** **Pending.');
    expect(readmeText).not.toContain('5 read:graph:* scopes on feat/teamwork-graph');
    expect(readmeText).not.toContain('each method emits at most 1 top-1 prediction above threshold');
    expect(readmeText).toContain('remedytrace-adversarial-holdout-v1');
    expect(readmeText).toContain('`create_escalation`');
    expect(mcpText).toContain('Production `3.0.0`');
    expect(privacyText).toContain('December 15, 2026');
    expect(privacyText).not.toContain('v2.5.0');
    expect(privacyText).toContain('does not claim external security certifications');
    expect(privacyText).toContain('does not claim any security certification or Atlassian Marketplace listing approval');
  });

  test('PRIVACY.md storage and external-service claims match package.json and manifest.yml', () => {
    const deps = Object.keys(rootPkg.dependencies ?? {});
    expect(deps).not.toContain('@forge/kvs');
    expect(deps).not.toContain('@forge/storage');
    expect(deps).not.toContain('@forge/sql');
    expect(manifestText).not.toMatch(/^\s*external:/m);

    expect(privacyText).toContain('jacobjerryarackal123@gmail.com');
    expect(privacyText).toContain('`api.asUser().requestTeamworkGraph(...)`');
    expect(privacyText).toContain('remedytrace_jiraSpaceWorkItems');
    expect(privacyText).toContain('remedytrace_atlassianTeamsBySpace');
    expect(privacyText).toContain('remedytrace_atlassianUserInTeams');
    expect(privacyText).toContain('remedytrace_userAssignedWorkItems');
    expect(privacyText).toContain('remedytrace_userReportedWorkItems');
  });
});
