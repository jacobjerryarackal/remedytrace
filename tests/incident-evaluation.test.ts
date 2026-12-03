import {
  EVALUATION_CASES,
  FIXTURE_NOTICE,
  formatEvaluationSummary,
  GOLDEN_DATASET_FIXTURES,
  GOLDEN_DATASET_NAME,
  METRIC_DEFINITIONS,
  runIncidentIntelligenceEvaluation,
  toRuntimeIncident,
  TRUE_REPEAT_RELATIONSHIPS,
} from '../src/core/incident-intelligence';

describe('incident intelligence golden dataset and evaluation framework', () => {
  it('contains 25 explicitly marked synthetic fixtures with 6 true repeat pairs and 5 decoys', () => {
    expect(GOLDEN_DATASET_NAME).toBe('remedytrace-synthetic-golden-v1');
    expect(GOLDEN_DATASET_FIXTURES).toHaveLength(25);
    expect(TRUE_REPEAT_RELATIONSHIPS).toHaveLength(6);

    const decoys = GOLDEN_DATASET_FIXTURES.filter((f) => f.fixtureRole === 'lookalike-decoy');
    const earlierRepeats = GOLDEN_DATASET_FIXTURES.filter((f) => f.fixtureRole === 'repeat-earlier');
    const laterRepeats = GOLDEN_DATASET_FIXTURES.filter((f) => f.fixtureRole === 'repeat-later');

    expect(decoys).toHaveLength(5);
    expect(earlierRepeats).toHaveLength(6);
    expect(laterRepeats).toHaveLength(6);

    const uniqueKeys = new Set(GOLDEN_DATASET_FIXTURES.map((f) => f.incident.key));
    expect(uniqueKeys.size).toBe(25);

    for (const fixture of GOLDEN_DATASET_FIXTURES) {
      expect(fixture.fixtureNotice).toBe(FIXTURE_NOTICE);
      expect(fixture.incident.summary).toContain('[FIXTURE]');
      expect(fixture.incident.metadata?.isSyntheticFixture).toBe(true);
      expect(fixture.incident.metadata?.source).toBe('evaluation-fixture');
    }

    for (const pair of TRUE_REPEAT_RELATIONSHIPS) {
      expect(uniqueKeys.has(pair.earlierKey)).toBe(true);
      expect(uniqueKeys.has(pair.laterKey)).toBe(true);
    }
  });

  it('strips fixture ground truth before runtime matching', () => {
    const runtime = toRuntimeIncident(GOLDEN_DATASET_FIXTURES[0]);

    expect(runtime.key).toBe('FIXTURE-01');
    expect('fixtureRole' in runtime).toBe(false);
    expect('scenarioCategory' in runtime).toBe(false);
    expect('failureMechanism' in runtime).toBe(false);
    expect('fixtureNotice' in runtime).toBe(false);
  });

  it('runs deterministic evaluation metrics with clear baseline comparison and zero decoy FPs', () => {
    const run1 = runIncidentIntelligenceEvaluation();
    const run2 = runIncidentIntelligenceEvaluation();

    expect(run1).toEqual(run2);
    expect(run1.fixtureCount).toBe(25);
    expect(run1.trueRepeatPairCount).toBe(6);
    expect(run1.decoyCount).toBe(5);
    expect(run1.metricDefinitions).toEqual(METRIC_DEFINITIONS);

    const metrics = [
      run1.engineMetrics.precisionAt1,
      run1.engineMetrics.precisionAt3,
      run1.engineMetrics.precisionAt5,
      run1.engineMetrics.recall,
      run1.engineMetrics.recallAt1,
      run1.engineMetrics.recallAt2,
      run1.engineMetrics.falsePositiveRate,
      run1.engineMetrics.falseNegativeRate,
      run1.engineMetrics.top1RetrievalAccuracy,
      run1.engineMetrics.top2RetrievalAccuracy,
      run1.engineMetrics.noMatchAccuracy ?? 0,
    ];
    for (const value of metrics) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }

    expect(run1.engineMetrics.top1RetrievalAccuracy).toBe(1);
    expect(run1.engineMetrics.recall).toBe(1);
    expect(run1.engineMetrics.noMatchAccuracy).toBe(1);
    expect(run1.engineMetrics.decoyFalsePositiveCount).toBe(0);
    expect(run1.engineMetrics.decoyMarkedStrongCount).toBe(0);

    // The multi-signal engine must beat the naive keyword-overlap baseline on rephrased repeats.
    expect(run1.comparison.recallDelta).toBeGreaterThan(0);
    expect(run1.comparison.precisionAt1Delta).toBeGreaterThan(0);

    const summary = formatEvaluationSummary(run1);
    expect(summary).toContain(GOLDEN_DATASET_NAME);
    expect(summary).toContain(run1.algorithmVersion);
    expect(summary).toContain(run1.baselineVersion);
    expect(summary).toContain('Precision@1');
    expect(summary).toContain('Decoy False Positives');
    expect(run1.caseOutcomes).toHaveLength(EVALUATION_CASES.length);
  });
});
