import fs from 'node:fs';
import path from 'node:path';
import {
  ADVERSARIAL_HOLDOUT_CASES,
  ADVERSARIAL_HOLDOUT_DATASET_NAME,
  ADVERSARIAL_HOLDOUT_FIXTURES,
  ADVERSARIAL_HOLDOUT_NOTICE,
  ADVERSARIAL_TRUE_RELATIONSHIPS,
  BM25_BASELINE_VERSION,
  DEFAULT_MATCHING_CONFIG,
  findSimilarIncidentsBm25Baseline,
  formatAdversarialHoldoutSummary,
  GOLDEN_DATASET_FIXTURES,
  runAdversarialHoldoutEvaluation,
  runIncidentIntelligenceEvaluation,
  toRuntimeHoldoutIncident,
} from '../src/core/incident-intelligence';

describe('independent adversarial hold-out evaluation & Okapi BM25 baseline', () => {
  it('maintains strict source and key independence from GOLDEN_DATASET_FIXTURES', () => {
    const holdoutSource = fs.readFileSync(
      path.resolve(__dirname, '../src/core/incident-intelligence/holdout-dataset.ts'),
      'utf8',
    );

    expect(holdoutSource).not.toMatch(/\bfrom\s+['"][^'"]*(?:dataset|sample-data-loader|demo-workspace)['"]/);
    expect(holdoutSource).not.toMatch(/\brequire\s*\(\s*['"][^'"]*(?:dataset|sample-data-loader|demo-workspace)['"]/);
    expect(holdoutSource).not.toMatch(/\bimport\s+[\s\S]*GOLDEN_DATASET_FIXTURES/);

    const goldenKeys = new Set(GOLDEN_DATASET_FIXTURES.map((f) => f.incident.key));
    for (const fixture of ADVERSARIAL_HOLDOUT_FIXTURES) {
      expect(goldenKeys.has(fixture.incident.key)).toBe(false);
      expect(fixture.fixtureNotice).toBe(ADVERSARIAL_HOLDOUT_NOTICE);
      expect(fixture.inclusionRationale.trim().length).toBeGreaterThan(10);
      expect(fixture.incident.summary).not.toMatch(/\[HOLDOUT\]|HOLDOUT-\d+/i);
      expect(fixture.incident.description ?? '').not.toMatch(/\[HOLDOUT\]|HOLDOUT-\d+/i);
    }
  });

  it('contains at least 30 adversarial cases spanning all 8 positive and negative categories', () => {
    expect(ADVERSARIAL_HOLDOUT_DATASET_NAME).toBe('remedytrace-adversarial-holdout-v1');
    expect(ADVERSARIAL_HOLDOUT_CASES.length).toBeGreaterThanOrEqual(30);

    const positiveCases = ADVERSARIAL_HOLDOUT_CASES.filter((c) => !c.expectedNoMatch);
    const negativeCases = ADVERSARIAL_HOLDOUT_CASES.filter((c) => c.expectedNoMatch);
    expect(positiveCases.length).toBeGreaterThanOrEqual(12);
    expect(negativeCases.length).toBeGreaterThanOrEqual(12);

    const categories = new Set(ADVERSARIAL_HOLDOUT_CASES.map((c) => c.category));
    expect(categories).toEqual(
      new Set([
        'semantic-paraphrase',
        'vocabulary-variation',
        'missing-metadata',
        'cross-service-false-friend',
        'same-service-unrelated',
        'sparse-description',
        'non-incident',
        'novel-incident',
      ]),
    );

    const fixtureKeys = new Set(ADVERSARIAL_HOLDOUT_FIXTURES.map((f) => f.incident.key));
    for (const rel of ADVERSARIAL_TRUE_RELATIONSHIPS) {
      expect(fixtureKeys.has(rel.earlierKey)).toBe(true);
      expect(fixtureKeys.has(rel.laterKey)).toBe(true);
    }

    const stripped = toRuntimeHoldoutIncident(ADVERSARIAL_HOLDOUT_FIXTURES[0]);
    expect('adversarialCategory' in stripped).toBe(false);
    expect('inclusionRationale' in stripped).toBe(false);
    expect('fixtureNotice' in stripped).toBe(false);
  });

  it('keeps production matching weights and thresholds completely unmodified', () => {
    expect(DEFAULT_MATCHING_CONFIG.thresholds.possible).toBe(0.36);
    expect(DEFAULT_MATCHING_CONFIG.thresholds.strong).toBe(0.54);
    expect(DEFAULT_MATCHING_CONFIG.weights).toEqual({
      summarySimilarity: 0.23,
      descriptionSimilarity: 0.21,
      componentOverlap: 0.2,
      technicalTermOverlap: 0.18,
      labelOverlap: 0.08,
      symptomOverlap: 0.1,
      issueLinkBonus: 0.12,
      issueTypeMatchBonus: 0.02,
      issueTypeMismatchPenalty: 0.1,
    });
  });

  it('produces reproducible Okapi BM25 baseline scores and preserves golden compatibility', () => {
    const runtimePool = ADVERSARIAL_HOLDOUT_FIXTURES.slice(0, 24).map(toRuntimeHoldoutIncident);
    const query = toRuntimeHoldoutIncident(
      ADVERSARIAL_HOLDOUT_FIXTURES.find((f) => f.incident.key === 'HOLDOUT-37')!,
    );

    const bm25Run1 = findSimilarIncidentsBm25Baseline(query, runtimePool);
    const bm25Run2 = findSimilarIncidentsBm25Baseline(query, runtimePool);
    expect(bm25Run1).toEqual(bm25Run2);
    expect(bm25Run1.algorithmVersion).toBe(BM25_BASELINE_VERSION);
    expect(bm25Run1.matches.length).toBeGreaterThan(0);
    expect(bm25Run1.matches[0].historicalIncidentKey).toBe('HOLDOUT-03');

    const golden = runIncidentIntelligenceEvaluation();
    expect(golden.engineMetrics.precisionAt1).toBe(1);
    expect(golden.engineMetrics.recall).toBe(1);
    expect(golden.bm25BaselineVersion).toBe(BM25_BASELINE_VERSION);
    expect(golden.bm25BaselineMetrics).toBeDefined();
    expect(golden.bm25BaselineMetrics!.recall).toBeGreaterThan(golden.baselineMetrics.recall);
  });

  it('computes reproducible hold-out metrics, per-category breakdowns, and honest failure reports', () => {
    const run1 = runAdversarialHoldoutEvaluation();
    const run2 = runAdversarialHoldoutEvaluation();
    expect(run1).toEqual(run2);

    expect(run1.caseCount).toBe(ADVERSARIAL_HOLDOUT_CASES.length);
    expect(run1.positiveCaseCount + run1.negativeCaseCount).toBe(run1.caseCount);
    expect(run1.categoryBreakdown).toHaveLength(8);
    expect(run1.caseComparisons).toHaveLength(run1.caseCount);

    // Non-incidents and decoys must be rejected by RemedyTrace (0 false positives across hold-out negative cases)
    expect(run1.remedyTraceMetrics.falsePositiveRate).toBe(0);
    expect(run1.remedyTraceMetrics.noMatchAccuracy).toBe(1);
    expect(run1.remedyTraceMetrics.decoyFalsePositiveCount).toBe(0);

    const nonIncidentCat = run1.categoryBreakdown.find((c) => c.category === 'non-incident');
    expect(nonIncidentCat?.remedyTraceNoMatchAccuracy).toBe(1);
    expect(nonIncidentCat?.bm25NoMatchAccuracy).toBeLessThan(1);

    // Eligible-incident no-match accuracy is separated cleanly from non-incident issue-type gating
    expect(run1.eligibilitySplit.eligibleIncidentNegativeCount).toBe(16);
    expect(run1.eligibilitySplit.nonIncidentNegativeCount).toBe(4);
    expect(run1.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy).toBe(1);
    expect(run1.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy).toBe(1);
    expect(run1.eligibilitySplit.bm25EligibleNoMatchAccuracy).toBeCloseTo(0.875, 4);
    expect(run1.eligibilitySplit.bm25NonIncidentRejectionAccuracy).toBe(0);
    expect(run1.eligibilitySplit.jaccardEligibleNoMatchAccuracy).toBe(1);

    // Failure examples and baseline-outperformed cases are tracked transparently
    expect(run1.errorExamples.every((e) => !e.remedyTracePassed)).toBe(true);
    expect(run1.baselineOutperformedExamples.every((e) => e.baselineOutperformedRemedyTrace)).toBe(
      true,
    );

    const summary = formatAdversarialHoldoutSummary(run1);
    expect(summary).toContain(ADVERSARIAL_HOLDOUT_DATASET_NAME);
    expect(summary).toContain(BM25_BASELINE_VERSION);
  });
});
