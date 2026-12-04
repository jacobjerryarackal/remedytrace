import {
  buildDemoWorkspaceSnapshot,
  createDemoReadDataSource,
  DEMO_CORRECTIVE_ACTION_SEEDS,
} from '../src/core/demo-workspace';
import { buildLiveWorkspaceSnapshot } from '../src/core/live-workspace-service';
import { createAsUserJiraDataSource } from '../src/jira/incident-client';
import {
  executeFindSimilarIncidents,
  executeGetLinkedCorrectiveActions,
} from '../src/core/rovo-actions-core';

function jsonRes(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('Phase 4 Demo Mode dataset & Live vs Demo strict isolation', () => {
  it('builds a deterministic, resettable Demo Mode workspace with exact required counts and 0 false matches', () => {
    const run1 = buildDemoWorkspaceSnapshot();
    const run2 = buildDemoWorkspaceSnapshot();

    expect(run1).toEqual(run2);
    expect(run1.mode).toBe('demo');
    expect(run1.isDemoData).toBe(true);
    expect(run1.bannerNotice).toContain('DEMO DATA');

    expect(DEMO_CORRECTIVE_ACTION_SEEDS).toHaveLength(7);
    expect(run1.summary.eligibleIncidentCount).toBe(25);
    expect(run1.summary.incidentsWithMatchesCount).toBe(6);
    expect(run1.summary.openCorrectiveActionsCount).toBe(4);
    expect(run1.summary.completedCorrectiveActionsCount).toBe(3);
    expect(run1.summary.overdueCorrectiveActionsCount).toBe(3);

    expect(run1.incidents.every((inc) => inc.isSyntheticDemo)).toBe(true);
    expect(run1.remediationActions.every((act) => act.isSyntheticDemo)).toBe(true);

    // Ensure every positive repeat pair FIXTURE-13..18 matched cleanly and decoys/generic FIXTURE-22 did not
    const matchedKeys = run1.incidents
      .filter((i) => i.analysis.matches.length > 0)
      .map((i) => i.key)
      .sort();
    expect(matchedKeys).toEqual([
      'FIXTURE-13',
      'FIXTURE-14',
      'FIXTURE-15',
      'FIXTURE-16',
      'FIXTURE-17',
      'FIXTURE-18',
    ]);
  });

  it('never mixes synthetic demo fixtures into Live Jira workspace on empty or single-incident sites', async () => {
    const emptyJira = createAsUserJiraDataSource(async (url) => {
      const path = String((url as { value?: string }).value ?? url);
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([{ id: '1', name: 'Task', subtask: false }]);
      }
      if (path === '/rest/api/3/search/jql') {
        return jsonRes({ isLast: true, issues: [] });
      }
      return jsonRes({}, 404);
    });

    const liveEmpty = await buildLiveWorkspaceSnapshot({ dataSource: emptyJira });
    expect(liveEmpty.mode).toBe('live');
    expect(liveEmpty.isDemoData).toBe(false);
    expect(liveEmpty.bannerNotice).toBeNull();
    expect(liveEmpty.summary.eligibleIncidentCount).toBe(0);
    expect(liveEmpty.incidents).toEqual([]);
    expect(liveEmpty.remediationActions).toEqual([]);
    expect(liveEmpty.emptyStateReason).toContain('No eligible incidents');

    const singleIncidentJira = createAsUserJiraDataSource(async (url) => {
      const path = String((url as { value?: string }).value ?? url);
      if (path === '/rest/api/3/issuetype') {
        return jsonRes([{ id: '10', name: '[System] Incident', subtask: false }]);
      }
      if (path === '/rest/api/3/search/jql') {
        return jsonRes({
          isLast: true,
          issues: [
            {
              key: 'ITS-6258',
              fields: {
                summary: 'Real live Jira incident',
                issuetype: { name: '[System] Incident' },
                status: { name: 'Open' },
                labels: [],
                components: [],
                created: '2026-12-01T10:00:00.000Z',
                project: { key: 'ITS' },
                issuelinks: [],
                subtasks: [],
              },
            },
          ],
        });
      }
      return jsonRes({}, 404);
    });

    const liveSingle = await buildLiveWorkspaceSnapshot({ dataSource: singleIncidentJira });
    expect(liveSingle.mode).toBe('live');
    expect(liveSingle.isDemoData).toBe(false);
    expect(liveSingle.summary.eligibleIncidentCount).toBe(1);
    expect(liveSingle.summary.incidentsWithMatchesCount).toBe(0);
    expect(liveSingle.incidents[0].key).toBe('ITS-6258');
    expect(liveSingle.incidents[0].isSyntheticDemo).toBe(false);
    expect(JSON.stringify(liveSingle.incidents)).not.toContain('FIXTURE-');
    expect(JSON.stringify(liveSingle.remediationActions)).not.toContain('DEMO-ACT-');
  });

  it('executes Rovo actions cleanly over isolated Demo Mode data source without touching Jira', async () => {
    const demoSource = createDemoReadDataSource();

    const similar = await executeFindSimilarIncidents({ issueKey: 'FIXTURE-13' }, demoSource);
    expect(similar.ok).toBe(true);
    expect(similar.matches?.[0].historicalIssueKey).toBe('FIXTURE-01');

    const actions = await executeGetLinkedCorrectiveActions({ issueKey: 'FIXTURE-13' }, demoSource);
    expect(actions.ok).toBe(true);
    expect(actions.linkedActions?.map((a) => a.actionKey)).toEqual([
      'DEMO-ACT-01',
      'DEMO-ACT-05',
    ]);
  });
});
