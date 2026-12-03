import fs from 'node:fs';
import path from 'node:path';
import { createFoundationStatus } from '../src/core/health';

function listTsFilesRecursively(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listTsFilesRecursively(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('core layer isolation and foundation status', () => {
  it('returns expected foundation metadata', () => {
    const status = createFoundationStatus('RemedyTrace');

    expect(status).toEqual({
      appName: 'RemedyTrace',
      runtime: 'nodejs24.x',
      dashboardSurface: 'jira:globalPage',
      uiTechnology: 'ui-kit',
      coreIsolated: true,
      status: 'ready',
    });
  });

  it('does not import any @forge/* packages or network/LLM SDKs inside src/core', () => {
    const coreDir = path.resolve(__dirname, '../src/core');
    const files = listTsFilesRecursively(coreDir);

    expect(files.length).toBeGreaterThan(1);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/@forge\//);
      expect(content).not.toMatch(/\b(openai|anthropic|@google\/genai|fetch\()\b/);
    }
  });
});
