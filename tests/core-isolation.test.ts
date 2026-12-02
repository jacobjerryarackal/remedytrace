import fs from 'node:fs';
import path from 'node:path';
import { createFoundationStatus } from '../src/core/health';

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

  it('does not import any @forge/* packages inside src/core', () => {
    const coreDir = path.resolve(__dirname, '../src/core');
    const files = fs.readdirSync(coreDir).filter((file) => file.endsWith('.ts'));

    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = fs.readFileSync(path.join(coreDir, file), 'utf8');
      expect(content).not.toMatch(/@forge\//);
    }
  });
});
