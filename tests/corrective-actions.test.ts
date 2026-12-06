import {
  classifyCorrectiveActionStatus,
  extractExplicitIssueRelationships,
  resolveLinkedCorrectiveActions,
} from '../src/core/corrective-actions';

describe('corrective action discovery and classification', () => {
  it('extracts explicit issuelinks and subtasks without inventing relationships', () => {
    const rels = extractExplicitIssueRelationships({
      key: 'ITS-100',
      fields: {
        issuelinks: [
          {
            type: { name: 'Follow-up', inward: 'is followed up by', outward: 'follows up' },
            inwardIssue: { key: 'MOBL-101' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            outwardIssue: { key: 'ITS-99' },
          },
        ],
        subtasks: [{ key: 'ITS-102' }],
      },
    });

    expect(rels.map((r) => `${r.key}:${r.relationshipDirection}`)).toEqual([
      'MOBL-101:inward',
      'ITS-99:outward',
      'ITS-102:subtask',
    ]);
  });

  it('classifies Open, In progress, Completed, Blocked, and Unknown accurately without falsely marking unfinished as overdue', () => {
    expect(classifyCorrectiveActionStatus('To Do', 'To Do', 'new')).toBe('Open');
    expect(classifyCorrectiveActionStatus('In Progress', 'In Progress', 'indeterminate')).toBe(
      'In progress',
    );
    expect(classifyCorrectiveActionStatus('Done', 'Done', 'done')).toBe('Completed');
    expect(classifyCorrectiveActionStatus('Blocked', 'In Progress', 'indeterminate')).toBe(
      'Blocked',
    );
    expect(classifyCorrectiveActionStatus(null, null, null)).toBe('Unknown');
  });

  it('resolves explicit corrective actions, excludes peer incidents, handles missing permissions, and computes overdue strictly from duedate', () => {
    const rels = extractExplicitIssueRelationships({
      key: 'ITS-100',
      fields: {
        issuelinks: [
          {
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            inwardIssue: { key: 'REM-201' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            outwardIssue: { key: 'ITS-050' }, // Peer incident, NOT a corrective action
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            outwardIssue: { key: 'REM-202' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            outwardIssue: { key: 'SEC-999' }, // Restricted / unreadable by current user
          },
        ],
        subtasks: [{ key: 'REM-203' }],
      },
    });

    const issuesByKey = new Map<string, unknown>([
      [
        'REM-201',
        {
          key: 'REM-201',
          fields: {
            summary: 'Add Hikari maxLifetime guardrail',
            status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['corrective-action'],
            assignee: null,
            duedate: null, // Unfinished with no due date -> NOT overdue
            created: '2026-09-15T10:00:00.000Z',
          },
        },
      ],
      [
        'ITS-050',
        {
          key: 'ITS-050',
          fields: {
            summary: 'Earlier checkout outage',
            status: { name: 'Resolved', statusCategory: { key: 'done', name: 'Done' } },
            issuetype: { name: '[System] Incident' },
            labels: [],
          },
        },
      ],
      [
        'REM-202',
        {
          key: 'REM-202',
          fields: {
            summary: 'Patch JWKS cache max-age parser',
            status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
            issuetype: { name: 'Corrective Action' },
            labels: [],
            assignee: { displayName: 'Alex SRE' },
            duedate: '2026-10-01',
            created: '2026-09-20T10:00:00.000Z',
          },
        },
      ],
      [
        'REM-203',
        {
          key: 'REM-203',
          fields: {
            summary: 'Provision DB replica failover alert',
            status: { name: 'Blocked', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
            issuetype: { name: 'Sub-task' },
            labels: [],
            assignee: { displayName: 'Priya OnCall' },
            duedate: '2026-10-15',
            created: '2026-09-22T10:00:00.000Z',
          },
        },
      ],
    ]);

    const resolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: 'ITS-100',
      relationships: rels,
      issuesByKey,
      nowIso: '2026-12-04T00:00:00.000Z',
    });

    expect(resolved.emptyMessage).toBeNull();
    expect(resolved.inaccessibleLinkedKeys).toEqual(['SEC-999']);
    expect(resolved.actions.map((a) => a.issueKey)).toEqual(['REM-201', 'REM-202', 'REM-203']);

    // Unfinished without duedate -> NOT overdue
    expect(resolved.actions[0]).toMatchObject({
      issueKey: 'REM-201',
      classification: 'Open',
      isUnfinished: true,
      isOverdue: false,
      assignee: null,
      classificationBasis: 'explicit-label',
    });

    // Completed even with past duedate -> NOT overdue
    expect(resolved.actions[1]).toMatchObject({
      issueKey: 'REM-202',
      classification: 'Completed',
      isUnfinished: false,
      isOverdue: false,
      assignee: 'Alex SRE',
      classificationBasis: 'explicit-issue-type',
    });

    // Blocked and past duedate -> overdue
    expect(resolved.actions[2]).toMatchObject({
      issueKey: 'REM-203',
      classification: 'Blocked',
      isUnfinished: true,
      isOverdue: true,
      relationshipType: 'Sub-task',
    });
  });

  it('returns explicit empty message when no linked corrective action exists', () => {
    const resolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: 'ITS-6258',
      relationships: [],
      issuesByKey: new Map(),
    });

    expect(resolved.actions).toEqual([]);
    expect(resolved.emptyMessage).toBe('No linked corrective action found.');
  });

  it('excludes RemedyTrace escalation Tasks and plain unrelated linked Tasks while keeping corrective-action Tasks', () => {
    const rels = extractExplicitIssueRelationships({
      key: 'MOBL-286',
      fields: {
        issuelinks: [
          {
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            inwardIssue: { key: 'MOBL-310' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            inwardIssue: { key: 'MOBL-314' },
          },
          {
            type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
            outwardIssue: { key: 'MOBL-399' },
          },
        ],
      },
    });

    const issuesByKey = new Map<string, unknown>([
      [
        'MOBL-310',
        {
          key: 'MOBL-310',
          fields: {
            summary: '[DEMO] Enforce payment webhook replay guard',
            status: { name: 'Open', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['corrective-action', 'remedytrace-demo'],
            created: '2026-12-05T07:00:00.000Z',
            project: { key: 'MOBL' },
          },
        },
      ],
      [
        'MOBL-314',
        {
          key: 'MOBL-314',
          fields: {
            summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
            description:
              '[SIMULATED SAMPLE DATA]\nCurrent Incident: MOBL-305\nMatched Earlier Incident: MOBL-286\n[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
            status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: ['remedytrace-escalation', 'remedytrace-simulated-sample'],
            created: '2026-12-06T07:14:36.000Z',
            project: { key: 'MOBL' },
          },
        },
      ],
      [
        'MOBL-399',
        {
          key: 'MOBL-399',
          fields: {
            summary: 'General sprint planning Task linked for reference',
            status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
            issuetype: { name: 'Task' },
            labels: [],
            created: '2026-12-01T00:00:00.000Z',
            project: { key: 'MOBL' },
          },
        },
      ],
    ]);

    const resolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: 'MOBL-286',
      relationships: rels,
      issuesByKey,
    });

    expect(resolved.actions.map((a) => a.issueKey)).toEqual(['MOBL-310']);
    expect(resolved.actions[0].isUnfinished).toBe(true);
    expect(resolved.actions[0].classificationBasis).toBe('explicit-label');
  });
});
