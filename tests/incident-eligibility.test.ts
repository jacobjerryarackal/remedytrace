import {
  buildBoundedIncidentSearchJql,
  classifyIncidentEligibility,
  resolveAvailableIncidentTypeNames,
} from '../src/core/incident-eligibility';

describe('incident eligibility and site-safe bounded JQL', () => {
  it('accepts [System] Incident, Incident, Security Incident, and explicit incident label', () => {
    const systemIncident = classifyIncidentEligibility({
      key: 'ITS-6258',
      issueType: '[System] Incident',
      labels: [],
      projectKey: 'ITS',
    });
    expect(systemIncident.eligible).toBe(true);
    expect(systemIncident.matchedBy).toBe('issue-type');

    const labeledBug = classifyIncidentEligibility({
      key: 'MOBL-90',
      issueType: 'Bug',
      labels: ['incident', 'svc-checkout-api'],
      projectKey: 'MOBL',
    });
    expect(labeledBug.eligible).toBe(true);
    expect(labeledBug.matchedBy).toBe('label');
    expect(labeledBug.matchedLabels).toEqual(['incident']);
  });

  it('never classifies ordinary Tasks, Bugs, Epics, or Service Requests as incidents', () => {
    for (const [key, issueType] of [
      ['MOBL-57', 'Task'],
      ['MOBL-52', 'Epic'],
      ['MOBL-10', 'Bug'],
      ['MPLAT-16', 'Solutions'],
      ['ITS-100', '[System] Service request'],
    ]) {
      const result = classifyIncidentEligibility({
        key,
        issueType,
        labels: ['VIP'],
      });
      expect(result.eligible).toBe(false);
      expect(result.matchedBy).toBe('none');
    }
  });

  it('supports documented project-specific rules when configured explicitly', () => {
    const custom = classifyIncidentEligibility(
      {
        key: 'OPS-42',
        issueType: 'Bug',
        labels: ['sev1'],
        projectKey: 'OPS',
      },
      {
        incidentIssueTypes: ['Incident'],
        incidentLabels: ['incident'],
        projectRules: [
          { projectKey: 'OPS', issueTypes: ['Bug'], requiredLabels: ['sev1', 'sev0'] },
        ],
        lookbackDays: 365,
      },
    );

    expect(custom.eligible).toBe(true);
    expect(custom.matchedBy).toBe('project-rule');
  });

  it('builds valid bounded JQL adapted to actual Jira site issue types', () => {
    const withJsmTypes = resolveAvailableIncidentTypeNames([
      { id: '1', name: 'Task', subtask: false },
      { id: '2', name: '[System] Incident', subtask: false },
      { id: '3', name: 'Security Incident', subtask: false },
    ]);
    expect(withJsmTypes).toEqual(['Security Incident', '[System] Incident']);

    expect(buildBoundedIncidentSearchJql({ availableIncidentTypeNames: withJsmTypes })).toBe(
      '(issuetype in ("Security Incident", "[System] Incident") OR labels = "incident") AND created >= -365d ORDER BY created DESC',
    );

    // On an empty Jira Software site without Incident issue types, omits issuetype clause to avoid HTTP 400
    expect(buildBoundedIncidentSearchJql({ availableIncidentTypeNames: [] })).toBe(
      'labels = "incident" AND created >= -365d ORDER BY created DESC',
    );
  });

  it('never classifies corrective-action Tasks as incidents even if mistakenly labeled incident', () => {
    const pureAction = classifyIncidentEligibility({
      key: 'MOBL-198',
      issueType: 'Task',
      labels: ['corrective-action', 'remedytrace-demo'],
      projectKey: 'MOBL',
    });
    expect(pureAction.eligible).toBe(false);
    expect(pureAction.matchedBy).toBe('none');

    const doublyLabeledTask = classifyIncidentEligibility({
      key: 'MOBL-199',
      issueType: 'Task',
      labels: ['corrective-action', 'incident', 'remedytrace-demo'],
      projectKey: 'MOBL',
    });
    expect(doublyLabeledTask.eligible).toBe(false);
    expect(doublyLabeledTask.matchedBy).toBe('none');
    expect(doublyLabeledTask.reason).toContain('corrective-action');

    const labeledTaskIncident = classifyIncidentEligibility({
      key: 'MOBL-174',
      issueType: 'Task',
      labels: ['incident', 'remedytrace-demo', 'svc-checkout-api'],
      projectKey: 'MOBL',
    });
    expect(labeledTaskIncident.eligible).toBe(true);
    expect(labeledTaskIncident.matchedBy).toBe('label');
    expect(labeledTaskIncident.reason).toContain('Task');
  });
});
