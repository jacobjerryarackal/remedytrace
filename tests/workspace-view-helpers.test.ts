import { buildDemoWorkspaceSnapshot } from '../src/core/demo-workspace';
import {
  cleanDisplayTitle,
  extractSharedEvidenceTerms,
  filterAndSortRemediation,
  selectTopRecurringShowcase,
  splitTextByHighlightTerms,
} from '../src/core/workspace-view-helpers';
import type { IncidentEvidenceSignal } from '../src/core/incident-intelligence';

describe('Phase 4.1 workspace view helpers', () => {
  test('selectTopRecurringShowcase picks highest-signal match with unfinished corrective action and separates others', () => {
    const demo = buildDemoWorkspaceSnapshot();
    const showcase = selectTopRecurringShowcase(
      demo.incidents,
      demo.remediationActions,
      demo.generatedAtIso,
    );

    expect(showcase).not.toBeNull();
    expect(showcase!.topMatch.tier).toBe('Strong');
    expect(showcase!.primaryAction).not.toBeNull();
    expect(showcase!.primaryAction!.isUnfinished).toBe(true);
    expect(showcase!.primaryAction!.ageDays).not.toBeNull();
    expect(showcase!.remainingMatches.some((i) => i.key === showcase!.incident.key)).toBe(false);
    expect(showcase!.remainingMatches.length).toBeGreaterThan(0);

    expect(selectTopRecurringShowcase([], [], demo.generatedAtIso)).toBeNull();
  });

  test('extractSharedEvidenceTerms skips issue-type-compatibility and dedupes longest-first', () => {
    const signals: IncidentEvidenceSignal[] = [
      {
        kind: 'issue-type-compatibility',
        label: 'Issue type',
        detail: 'Both are Incidents',
        rawScore: 1,
        weight: 0.05,
        weightedContribution: 0.05,
        matchedItems: ['Incident'],
      },
      {
        kind: 'technical-term-overlap',
        label: 'Technical terms',
        detail: 'Matched terms',
        rawScore: 0.8,
        weight: 0.25,
        weightedContribution: 0.2,
        matchedItems: ['redis', 'redis-cluster', 'timeout'],
      },
    ];

    const terms = extractSharedEvidenceTerms(signals);
    expect(terms).toEqual(['redis-cluster', 'timeout', 'redis']);
  });

  test('splitTextByHighlightTerms highlights exact word boundaries without partial mid-word hits', () => {
    const segments = splitTextByHighlightTerms(
      'Redis-cluster timeout in checkout redis pool; no redispatch.',
      ['redis-cluster', 'redis', 'timeout'],
    );

    const highlighted = segments.filter((s) => s.highlighted).map((s) => s.text.toLowerCase());
    expect(highlighted).toEqual(['redis-cluster', 'timeout', 'redis']);
    expect(segments.map((s) => s.text).join('')).toBe(
      'Redis-cluster timeout in checkout redis pool; no redispatch.',
    );
  });

  test('filterAndSortRemediation supports merged service, status, query, and recurrence/age sorting', () => {
    const demo = buildDemoWorkspaceSnapshot();
    const unfinishedByRecurrence = filterAndSortRemediation(demo.remediationActions, {
      query: '',
      statusFilter: 'unfinished',
      serviceFilter: 'all',
      sortBy: 'recurrence',
    });

    expect(unfinishedByRecurrence.length).toBeGreaterThan(0);
    expect(unfinishedByRecurrence.every((a) => a.isUnfinished)).toBe(true);
    for (let i = 1; i < unfinishedByRecurrence.length; i += 1) {
      expect(unfinishedByRecurrence[i - 1].laterRecurrenceCount).toBeGreaterThanOrEqual(
        unfinishedByRecurrence[i].laterRecurrenceCount,
      );
    }

    const byAge = filterAndSortRemediation(demo.remediationActions, {
      query: '',
      statusFilter: 'all',
      serviceFilter: 'all',
      sortBy: 'age',
    });
    for (let i = 1; i < byAge.length; i += 1) {
      expect(byAge[i - 1].ageDays ?? -1).toBeGreaterThanOrEqual(byAge[i].ageDays ?? -1);
    }
  });

  test('cleanDisplayTitle strips [FIXTURE] and [DEMO] UI prefixes while keeping real text', () => {
    expect(cleanDisplayTitle('[FIXTURE] Checkout timeout')).toBe('Checkout timeout');
    expect(cleanDisplayTitle('[DEMO] Enforce Postgres idle timeout')).toBe(
      'Enforce Postgres idle timeout',
    );
    expect(cleanDisplayTitle('Real Jira incident title')).toBe('Real Jira incident title');
  });
});
