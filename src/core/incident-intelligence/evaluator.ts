import {
  BM25_BASELINE_VERSION,
  findSimilarIncidentsBaseline,
  findSimilarIncidentsBm25Baseline,
  KEYWORD_BASELINE_VERSION,
} from './baseline';
import { classifyIncidentEligibility } from '../incident-eligibility';
import { INCIDENT_ENGINE_VERSION } from './config';
import {
  EVALUATION_CASES,
  GOLDEN_DATASET_FIXTURES,
  GOLDEN_DATASET_NAME,
  toRuntimeIncident,
  TRUE_REPEAT_RELATIONSHIPS,
} from './dataset';
import {
  ADVERSARIAL_HOLDOUT_CASES,
  ADVERSARIAL_HOLDOUT_DATASET_NAME,
  ADVERSARIAL_HOLDOUT_FIXTURES,
  ADVERSARIAL_TRUE_RELATIONSHIPS,
  toRuntimeHoldoutIncident,
  type HoldoutIncidentFixture,
} from './holdout-dataset';
import { findSimilarIncidents } from './matcher';
import type {
  AdversarialCaseComparison,
  AdversarialCategory,
  AdversarialCategoryMetrics,
  AdversarialEligibilitySplit,
  AdversarialHoldoutCase,
  AdversarialHoldoutEvaluationResult,
  DatasetIncidentFixture,
  EvaluationCase,
  EvaluationCaseOutcome,
  EvaluationComparisonDelta,
  EvaluationMetricDefinitions,
  EvaluationResult,
  Incident,
  MatchQueryResponse,
  RetrievalMetrics,
} from './types';

export type IncidentMatcherFn = (
  current: Incident,
  historicalCandidates: readonly Incident[],
) => MatchQueryResponse;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export const METRIC_DEFINITIONS: EvaluationMetricDefinitions = {
  precisionAtK:
    'Mean across positive cases of |returned[0..K-1] ∩ expected| / min(K, returned.length) (0 if no results returned).',
  recall:
    'Total true positives retrieved across all positive cases divided by total expected matches across positive cases.',
  recallAtK:
    'Mean across positive cases of |returned[0..K-1] ∩ expected| / |expected|.',
  falsePositiveRate:
    'Total non-matching historical candidates erroneously returned across all cases divided by total non-matching (case, candidate) pairs.',
  falseNegativeRate:
    '1 - Recall across positive cases (fraction of expected true repeats missed).',
  top1AndTop2Accuracy:
    'Fraction of positive cases whose rank-1 match (Top-1) or top-2 matches (Top-2) contain at least one expected repeat key.',
  noMatchAccuracy:
    'Fraction of negative (expectedNoMatch=true) cases where the matcher returns zero qualifying matches.',
};

function evaluateCase(
  evalCase: EvaluationCase,
  runtimeIncidentsByKey: ReadonlyMap<string, Incident>,
  matcherFn: IncidentMatcherFn,
): { outcome: EvaluationCaseOutcome; totalNegativePairs: number } {
  const queryIncident = runtimeIncidentsByKey.get(evalCase.queryIncidentKey);
  if (!queryIncident) {
    throw new Error(`Missing query incident fixture: ${evalCase.queryIncidentKey}`);
  }

  const candidates = evalCase.candidateIncidentKeys.map((key) => {
    const item = runtimeIncidentsByKey.get(key);
    if (!item) {
      throw new Error(`Missing candidate incident fixture: ${key}`);
    }
    return item;
  });

  const response = matcherFn(queryIncident, candidates);
  const returnedKeys = response.matches.map((m) => m.historicalIncidentKey);
  const expectedSet = new Set(evalCase.expectedMatchKeys);
  const decoySet = new Set(evalCase.decoyKeys);

  const truePositives = returnedKeys.filter((k) => expectedSet.has(k));
  const falsePositives = returnedKeys.filter((k) => !expectedSet.has(k));
  const falseNegatives = evalCase.expectedMatchKeys.filter((k) => !returnedKeys.includes(k));
  const decoyFalsePositives = returnedKeys.filter((k) => decoySet.has(k));
  const decoyMarkedStrong = response.matches
    .filter((m) => decoySet.has(m.historicalIncidentKey) && m.tier === 'Strong')
    .map((m) => m.historicalIncidentKey);

  const nonSelfCandidates = candidates.filter((c) => c.key !== queryIncident.key);
  const totalNegativePairs = nonSelfCandidates.filter((c) => !expectedSet.has(c.key)).length;

  return {
    outcome: {
      caseId: evalCase.caseId,
      queryIncidentKey: evalCase.queryIncidentKey,
      expectedMatchKeys: [...evalCase.expectedMatchKeys],
      expectedNoMatch: evalCase.expectedNoMatch,
      returnedKeys,
      returnedTiers: response.matches.map((m) => ({
        key: m.historicalIncidentKey,
        tier: m.tier,
        score: m.score,
      })),
      top1Hit: returnedKeys.length > 0 && expectedSet.has(returnedKeys[0]),
      top2Hit: returnedKeys.slice(0, 2).some((k) => expectedSet.has(k)),
      truePositives,
      falsePositives,
      falseNegatives,
      decoyFalsePositives,
      decoyMarkedStrong,
      noMatchCorrect: evalCase.expectedNoMatch ? returnedKeys.length === 0 : null,
    },
    totalNegativePairs,
  };
}

function computeMetrics(
  evaluated: ReadonlyArray<{ outcome: EvaluationCaseOutcome; totalNegativePairs: number }>,
): RetrievalMetrics {
  const positive = evaluated.filter((e) => !e.outcome.expectedNoMatch);
  const negative = evaluated.filter((e) => e.outcome.expectedNoMatch);

  const precisionAtK = (k: number): number => {
    if (positive.length === 0) return 0;
    const sum = positive.reduce((acc, { outcome }) => {
      const topK = outcome.returnedKeys.slice(0, k);
      if (topK.length === 0) return acc;
      const expectedSet = new Set(outcome.expectedMatchKeys);
      const hits = topK.filter((key) => expectedSet.has(key)).length;
      return acc + hits / topK.length;
    }, 0);
    return round4(sum / positive.length);
  };

  const recallAtK = (k: number): number => {
    if (positive.length === 0) return 0;
    const sum = positive.reduce((acc, { outcome }) => {
      if (outcome.expectedMatchKeys.length === 0) return acc;
      const topK = outcome.returnedKeys.slice(0, k);
      const expectedSet = new Set(outcome.expectedMatchKeys);
      const hits = topK.filter((key) => expectedSet.has(key)).length;
      return acc + hits / outcome.expectedMatchKeys.length;
    }, 0);
    return round4(sum / positive.length);
  };

  const totalExpected = positive.reduce((acc, { outcome }) => acc + outcome.expectedMatchKeys.length, 0);
  const totalTp = positive.reduce((acc, { outcome }) => acc + outcome.truePositives.length, 0);
  const recall = totalExpected > 0 ? round4(totalTp / totalExpected) : 0;
  const falseNegativeRate = totalExpected > 0 ? round4(1 - recall) : 0;

  const totalFp = evaluated.reduce((acc, { outcome }) => acc + outcome.falsePositives.length, 0);
  const totalNegPairs = evaluated.reduce((acc, e) => acc + e.totalNegativePairs, 0);
  const falsePositiveRate = totalNegPairs > 0 ? round4(totalFp / totalNegPairs) : 0;

  const top1Hits = positive.filter((e) => e.outcome.top1Hit).length;
  const top2Hits = positive.filter((e) => e.outcome.top2Hit).length;
  const noMatchCorrectCount = negative.filter((e) => e.outcome.noMatchCorrect === true).length;

  return {
    precisionAt1: precisionAtK(1),
    precisionAt3: precisionAtK(3),
    precisionAt5: precisionAtK(5),
    recall,
    recallAt1: recallAtK(1),
    recallAt2: recallAtK(2),
    recallAt3: recallAtK(3),
    recallAt5: recallAtK(5),
    falsePositiveRate,
    falseNegativeRate,
    top1RetrievalAccuracy: positive.length > 0 ? round4(top1Hits / positive.length) : 0,
    top2RetrievalAccuracy: positive.length > 0 ? round4(top2Hits / positive.length) : 0,
    noMatchAccuracy:
      negative.length > 0 ? round4(noMatchCorrectCount / negative.length) : null,
    decoyFalsePositiveCount: evaluated.reduce(
      (acc, { outcome }) => acc + outcome.decoyFalsePositives.length,
      0,
    ),
    decoyMarkedStrongCount: evaluated.reduce(
      (acc, { outcome }) => acc + outcome.decoyMarkedStrong.length,
      0,
    ),
    positiveCaseCount: positive.length,
    negativeCaseCount: negative.length,
  };
}

function computeComparisonDelta(
  primary: RetrievalMetrics,
  reference: RetrievalMetrics,
): EvaluationComparisonDelta {
  return {
    precisionAt1Delta: round4(primary.precisionAt1 - reference.precisionAt1),
    recallDelta: round4(primary.recall - reference.recall),
    falsePositiveRateDelta: round4(primary.falsePositiveRate - reference.falsePositiveRate),
    top1AccuracyDelta: round4(primary.top1RetrievalAccuracy - reference.top1RetrievalAccuracy),
    top2AccuracyDelta: round4(primary.top2RetrievalAccuracy - reference.top2RetrievalAccuracy),
    noMatchAccuracyDelta:
      primary.noMatchAccuracy !== null && reference.noMatchAccuracy !== null
        ? round4(primary.noMatchAccuracy - reference.noMatchAccuracy)
        : null,
    decoyFalsePositiveDelta:
      primary.decoyFalsePositiveCount - reference.decoyFalsePositiveCount,
  };
}

/**
 * Production-faithful eligibility + deterministic matching wrapper.
 * Rejects non-incident Jira issue types and corrective-action tasks via classifyIncidentEligibility
 * before invoking findSimilarIncidents without altering production weights or thresholds.
 */
export function evaluateRemedyTracePipeline(
  current: Incident,
  historicalCandidates: readonly Incident[],
): MatchQueryResponse {
  const eligibility = classifyIncidentEligibility({
    key: current.key,
    issueType: current.issueType,
    labels: current.labels,
    projectKey: current.project?.key ?? null,
  });

  if (!eligibility.eligible) {
    return {
      currentIncidentKey: current.key,
      algorithmVersion: INCIDENT_ENGINE_VERSION,
      evaluatedCandidateCount: 0,
      excludedSelf: false,
      hasMatch: false,
      matches: [],
      noMatchReason: eligibility.reason,
    };
  }

  const eligibleCandidates = historicalCandidates.filter(
    (candidate) =>
      classifyIncidentEligibility({
        key: candidate.key,
        issueType: candidate.issueType,
        labels: candidate.labels,
        projectKey: candidate.project?.key ?? null,
      }).eligible,
  );

  return findSimilarIncidents(current, eligibleCandidates);
}

/**
 * Executes a reproducible evaluation comparing the RemedyTrace Incident Intelligence Engine
 * against both the keyword-overlap baseline and the Okapi BM25 lexical baseline over the synthetic golden dataset.
 */
export function runIncidentIntelligenceEvaluation(
  fixtures: readonly DatasetIncidentFixture[] = GOLDEN_DATASET_FIXTURES,
  cases: readonly EvaluationCase[] = EVALUATION_CASES,
  engineMatcher: IncidentMatcherFn = (current, candidates) => findSimilarIncidents(current, candidates),
  baselineMatcher: IncidentMatcherFn = (current, candidates) =>
    findSimilarIncidentsBaseline(current, candidates),
  bm25Matcher: IncidentMatcherFn = (current, candidates) =>
    findSimilarIncidentsBm25Baseline(current, candidates),
): EvaluationResult {
  const runtimeIncidentsByKey = new Map<string, Incident>();
  for (const fixture of fixtures) {
    runtimeIncidentsByKey.set(fixture.incident.key, toRuntimeIncident(fixture));
  }

  const engineEvaluated = cases.map((evalCase) =>
    evaluateCase(evalCase, runtimeIncidentsByKey, engineMatcher),
  );
  const baselineEvaluated = cases.map((evalCase) =>
    evaluateCase(evalCase, runtimeIncidentsByKey, baselineMatcher),
  );
  const bm25Evaluated = cases.map((evalCase) =>
    evaluateCase(evalCase, runtimeIncidentsByKey, bm25Matcher),
  );

  const engineMetrics = computeMetrics(engineEvaluated);
  const baselineMetrics = computeMetrics(baselineEvaluated);
  const bm25BaselineMetrics = computeMetrics(bm25Evaluated);

  const comparison = computeComparisonDelta(engineMetrics, baselineMetrics);
  const bm25Comparison = computeComparisonDelta(engineMetrics, bm25BaselineMetrics);

  return {
    datasetName: GOLDEN_DATASET_NAME,
    fixtureCount: fixtures.length,
    trueRepeatPairCount: TRUE_REPEAT_RELATIONSHIPS.length,
    decoyCount: fixtures.filter((f) => f.fixtureRole === 'lookalike-decoy').length,
    algorithmVersion: INCIDENT_ENGINE_VERSION,
    baselineVersion: KEYWORD_BASELINE_VERSION,
    bm25BaselineVersion: BM25_BASELINE_VERSION,
    metricDefinitions: METRIC_DEFINITIONS,
    engineMetrics,
    baselineMetrics,
    bm25BaselineMetrics,
    comparison,
    bm25Comparison,
    caseOutcomes: engineEvaluated.map((e) => e.outcome),
    baselineCaseOutcomes: baselineEvaluated.map((e) => e.outcome),
    bm25BaselineCaseOutcomes: bm25Evaluated.map((e) => e.outcome),
  };
}

const ADVERSARIAL_CATEGORY_ORDER: readonly AdversarialCategory[] = [
  'semantic-paraphrase',
  'vocabulary-variation',
  'missing-metadata',
  'cross-service-false-friend',
  'same-service-unrelated',
  'sparse-description',
  'non-incident',
  'novel-incident',
];

function isExactCasePass(outcome: EvaluationCaseOutcome): boolean {
  if (outcome.expectedNoMatch) {
    return outcome.returnedKeys.length === 0;
  }
  return outcome.top1Hit && outcome.falseNegatives.length === 0;
}

/**
 * Evaluates the unmodified RemedyTrace pipeline against Okapi BM25 and Keyword Jaccard baselines
 * over the independent adversarial hold-out suite (remedytrace-adversarial-holdout-v1).
 */
export function runAdversarialHoldoutEvaluation(
  fixtures: readonly HoldoutIncidentFixture[] = ADVERSARIAL_HOLDOUT_FIXTURES,
  cases: readonly AdversarialHoldoutCase[] = ADVERSARIAL_HOLDOUT_CASES,
  engineMatcher: IncidentMatcherFn = evaluateRemedyTracePipeline,
  bm25Matcher: IncidentMatcherFn = findSimilarIncidentsBm25Baseline,
  jaccardMatcher: IncidentMatcherFn = findSimilarIncidentsBaseline,
): AdversarialHoldoutEvaluationResult {
  const runtimeByKey = new Map<string, Incident>();
  for (const fixture of fixtures) {
    runtimeByKey.set(fixture.incident.key, toRuntimeHoldoutIncident(fixture));
  }

  const remedyEvaluated = cases.map((evalCase) => ({
    evalCase,
    ...evaluateCase(evalCase, runtimeByKey, engineMatcher),
  }));
  const bm25Evaluated = cases.map((evalCase) => ({
    evalCase,
    ...evaluateCase(evalCase, runtimeByKey, bm25Matcher),
  }));
  const jaccardEvaluated = cases.map((evalCase) => ({
    evalCase,
    ...evaluateCase(evalCase, runtimeByKey, jaccardMatcher),
  }));

  const remedyTraceMetrics = computeMetrics(remedyEvaluated);
  const bm25Metrics = computeMetrics(bm25Evaluated);
  const jaccardMetrics = computeMetrics(jaccardEvaluated);

  const eligibleNegIndices = cases
    .map((c, idx) => (c.expectedNoMatch && c.category !== 'non-incident' ? idx : -1))
    .filter((idx) => idx >= 0);
  const nonIncidentIndices = cases
    .map((c, idx) => (c.expectedNoMatch && c.category === 'non-incident' ? idx : -1))
    .filter((idx) => idx >= 0);

  const countNoMatchCorrect = (
    slice: ReadonlyArray<{ outcome: EvaluationCaseOutcome }>,
  ): number | null => {
    if (slice.length === 0) return null;
    const correct = slice.filter((e) => e.outcome.noMatchCorrect === true).length;
    return round4(correct / slice.length);
  };

  const eligibilitySplit: AdversarialEligibilitySplit = {
    eligibleIncidentNegativeCount: eligibleNegIndices.length,
    nonIncidentNegativeCount: nonIncidentIndices.length,
    remedyTraceEligibleNoMatchAccuracy: countNoMatchCorrect(
      eligibleNegIndices.map((idx) => remedyEvaluated[idx]),
    ),
    bm25EligibleNoMatchAccuracy: countNoMatchCorrect(
      eligibleNegIndices.map((idx) => bm25Evaluated[idx]),
    ),
    jaccardEligibleNoMatchAccuracy: countNoMatchCorrect(
      eligibleNegIndices.map((idx) => jaccardEvaluated[idx]),
    ),
    remedyTraceNonIncidentRejectionAccuracy: countNoMatchCorrect(
      nonIncidentIndices.map((idx) => remedyEvaluated[idx]),
    ),
    bm25NonIncidentRejectionAccuracy: countNoMatchCorrect(
      nonIncidentIndices.map((idx) => bm25Evaluated[idx]),
    ),
    jaccardNonIncidentRejectionAccuracy: countNoMatchCorrect(
      nonIncidentIndices.map((idx) => jaccardEvaluated[idx]),
    ),
  };

  const categoryBreakdown: AdversarialCategoryMetrics[] = ADVERSARIAL_CATEGORY_ORDER.map(
    (category) => {
      const idxList = cases
        .map((c, idx) => (c.category === category ? idx : -1))
        .filter((idx) => idx >= 0);

      const remSlice = idxList.map((idx) => remedyEvaluated[idx]);
      const bm25Slice = idxList.map((idx) => bm25Evaluated[idx]);
      const jacSlice = idxList.map((idx) => jaccardEvaluated[idx]);

      const remMetrics = computeMetrics(remSlice);
      const bmMetrics = computeMetrics(bm25Slice);
      const jaMetrics = computeMetrics(jacSlice);

      const hasPositive = remMetrics.positiveCaseCount > 0;
      const hasNegative = remMetrics.negativeCaseCount > 0;

      return {
        category,
        totalCases: idxList.length,
        positiveCases: remMetrics.positiveCaseCount,
        negativeCases: remMetrics.negativeCaseCount,
        remedyTracePrecisionAt1: hasPositive ? remMetrics.precisionAt1 : null,
        remedyTraceRecall: hasPositive ? remMetrics.recall : null,
        remedyTraceNoMatchAccuracy: hasNegative ? remMetrics.noMatchAccuracy : null,
        bm25PrecisionAt1: hasPositive ? bmMetrics.precisionAt1 : null,
        bm25Recall: hasPositive ? bmMetrics.recall : null,
        bm25NoMatchAccuracy: hasNegative ? bmMetrics.noMatchAccuracy : null,
        jaccardPrecisionAt1: hasPositive ? jaMetrics.precisionAt1 : null,
        jaccardRecall: hasPositive ? jaMetrics.recall : null,
        jaccardNoMatchAccuracy: hasNegative ? jaMetrics.noMatchAccuracy : null,
      };
    },
  );

  const caseComparisons: AdversarialCaseComparison[] = cases.map((evalCase, idx) => {
    const remOutcome = remedyEvaluated[idx].outcome;
    const bmOutcome = bm25Evaluated[idx].outcome;
    const jacOutcome = jaccardEvaluated[idx].outcome;

    const remedyTracePassed = isExactCasePass(remOutcome);
    const bm25Passed = isExactCasePass(bmOutcome);
    const jaccardPassed = isExactCasePass(jacOutcome);

    const baselineOutperformedRemedyTrace =
      (!remedyTracePassed && (bm25Passed || jaccardPassed)) ||
      (!evalCase.expectedNoMatch &&
        !remOutcome.top1Hit &&
        (bmOutcome.top1Hit || jacOutcome.top1Hit));

    return {
      caseId: evalCase.caseId,
      category: evalCase.category,
      queryIncidentKey: evalCase.queryIncidentKey,
      expectedMatchKeys: [...evalCase.expectedMatchKeys],
      expectedNoMatch: evalCase.expectedNoMatch,
      inclusionRationale: evalCase.inclusionRationale,
      remedyTraceReturned: remOutcome.returnedTiers,
      remedyTracePassed,
      bm25Returned: bmOutcome.returnedTiers,
      bm25Passed,
      jaccardReturned: jacOutcome.returnedTiers,
      jaccardPassed,
      baselineOutperformedRemedyTrace,
    };
  });

  const errorExamples = caseComparisons.filter((c) => !c.remedyTracePassed);
  const baselineOutperformedExamples = caseComparisons.filter(
    (c) => c.baselineOutperformedRemedyTrace,
  );

  const historicalPoolCount = fixtures.filter(
    (f) => f.adversarialCategory === 'historical-origin' || f.adversarialCategory === 'historical-decoy',
  ).length;

  return {
    datasetName: ADVERSARIAL_HOLDOUT_DATASET_NAME,
    fixtureCount: fixtures.length,
    historicalPoolCount,
    caseCount: cases.length,
    positiveCaseCount: remedyTraceMetrics.positiveCaseCount,
    negativeCaseCount: remedyTraceMetrics.negativeCaseCount,
    trueRepeatPairCount: ADVERSARIAL_TRUE_RELATIONSHIPS.length,
    decoyCount: fixtures.filter((f) => f.fixtureRole === 'lookalike-decoy').length,
    algorithmVersion: INCIDENT_ENGINE_VERSION,
    bm25BaselineVersion: BM25_BASELINE_VERSION,
    jaccardBaselineVersion: KEYWORD_BASELINE_VERSION,
    limitationsNotice:
      'Author-created offline synthetic adversarial hold-out suite separately constructed from GOLDEN_DATASET_FIXTURES and Jira sample fixtures (not externally collected production logs). Exposes failure modes on unseen paraphrases, stripped metadata, and false friends without altering production weights.',
    metricDefinitions: METRIC_DEFINITIONS,
    remedyTraceMetrics,
    bm25Metrics,
    jaccardMetrics,
    eligibilitySplit,
    remedyTraceVsBm25: computeComparisonDelta(remedyTraceMetrics, bm25Metrics),
    remedyTraceVsJaccard: computeComparisonDelta(remedyTraceMetrics, jaccardMetrics),
    categoryBreakdown,
    caseComparisons,
    errorExamples,
    baselineOutperformedExamples,
  };
}

export function formatAdversarialHoldoutSummary(
  result: AdversarialHoldoutEvaluationResult,
): string {
  const pct = (value: number | null): string =>
    value === null ? 'N/A' : `${(value * 100).toFixed(1)}%`;

  const lines = [
    `RemedyTrace Independent Adversarial Hold-Out Report (${result.datasetName})`,
    `Items: ${result.fixtureCount} (${result.historicalPoolCount} historical pool) | Cases: ${result.caseCount} (${result.positiveCaseCount} positive / ${result.negativeCaseCount} negative)`,
    `RemedyTrace: ${result.algorithmVersion} | BM25: ${result.bm25BaselineVersion} | Jaccard: ${result.jaccardBaselineVersion}`,
    '',
    'Metric                    | RemedyTrace | Okapi BM25 | Jaccard',
    '--------------------------|-------------|------------|--------',
    `Precision@1               | ${pct(result.remedyTraceMetrics.precisionAt1).padEnd(11)} | ${pct(result.bm25Metrics.precisionAt1).padEnd(10)} | ${pct(result.jaccardMetrics.precisionAt1)}`,
    `Recall                    | ${pct(result.remedyTraceMetrics.recall).padEnd(11)} | ${pct(result.bm25Metrics.recall).padEnd(10)} | ${pct(result.jaccardMetrics.recall)}`,
    `False-Positive Rate       | ${pct(result.remedyTraceMetrics.falsePositiveRate).padEnd(11)} | ${pct(result.bm25Metrics.falsePositiveRate).padEnd(10)} | ${pct(result.jaccardMetrics.falsePositiveRate)}`,
    `No-Match Accuracy (All)   | ${pct(result.remedyTraceMetrics.noMatchAccuracy).padEnd(11)} | ${pct(result.bm25Metrics.noMatchAccuracy).padEnd(10)} | ${pct(result.jaccardMetrics.noMatchAccuracy)}`,
    `Eligible-Incident NoMatch | ${pct(result.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy).padEnd(11)} | ${pct(result.eligibilitySplit.bm25EligibleNoMatchAccuracy).padEnd(10)} | ${pct(result.eligibilitySplit.jaccardEligibleNoMatchAccuracy)}`,
    `Non-Incident Gate         | ${pct(result.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy).padEnd(11)} | ${pct(result.eligibilitySplit.bm25NonIncidentRejectionAccuracy).padEnd(10)} | ${pct(result.eligibilitySplit.jaccardNonIncidentRejectionAccuracy)}`,
    `Decoy False Positives     | ${String(result.remedyTraceMetrics.decoyFalsePositiveCount).padEnd(11)} | ${String(result.bm25Metrics.decoyFalsePositiveCount).padEnd(10)} | ${String(result.jaccardMetrics.decoyFalsePositiveCount)}`,
    '',
    `RemedyTrace Errors: ${result.errorExamples.length}/${result.caseCount} | Baseline Outperformed RemedyTrace: ${result.baselineOutperformedExamples.length}`,
  ];

  return lines.join('\n');
}

export function formatEvaluationSummary(result: EvaluationResult): string {
  const pct = (value: number | null): string =>
    value === null ? 'N/A' : `${(value * 100).toFixed(1)}%`;

  const lines = [
    `RemedyTrace Evaluation Report (${result.datasetName})`,
    `Fixtures: ${result.fixtureCount} | True Repeat Pairs: ${result.trueRepeatPairCount} | Lookalike Decoys: ${result.decoyCount}`,
    `Engine: ${result.algorithmVersion} vs Baseline: ${result.baselineVersion}`,
    '',
    'Metric                    | Engine    | Baseline  | Delta',
    '--------------------------|-----------|-----------|--------',
    `Precision@1               | ${pct(result.engineMetrics.precisionAt1).padEnd(9)} | ${pct(result.baselineMetrics.precisionAt1).padEnd(9)} | ${result.comparison.precisionAt1Delta >= 0 ? '+' : ''}${(result.comparison.precisionAt1Delta * 100).toFixed(1)}pp`,
    `Precision@3               | ${pct(result.engineMetrics.precisionAt3).padEnd(9)} | ${pct(result.baselineMetrics.precisionAt3).padEnd(9)} | -`,
    `Precision@5               | ${pct(result.engineMetrics.precisionAt5).padEnd(9)} | ${pct(result.baselineMetrics.precisionAt5).padEnd(9)} | -`,
    `Recall                    | ${pct(result.engineMetrics.recall).padEnd(9)} | ${pct(result.baselineMetrics.recall).padEnd(9)} | ${result.comparison.recallDelta >= 0 ? '+' : ''}${(result.comparison.recallDelta * 100).toFixed(1)}pp`,
    `Recall@1                  | ${pct(result.engineMetrics.recallAt1).padEnd(9)} | ${pct(result.baselineMetrics.recallAt1).padEnd(9)} | -`,
    `Recall@2                  | ${pct(result.engineMetrics.recallAt2).padEnd(9)} | ${pct(result.baselineMetrics.recallAt2).padEnd(9)} | -`,
    `False-Positive Rate       | ${pct(result.engineMetrics.falsePositiveRate).padEnd(9)} | ${pct(result.baselineMetrics.falsePositiveRate).padEnd(9)} | ${result.comparison.falsePositiveRateDelta >= 0 ? '+' : ''}${(result.comparison.falsePositiveRateDelta * 100).toFixed(1)}pp`,
    `False-Negative Rate       | ${pct(result.engineMetrics.falseNegativeRate).padEnd(9)} | ${pct(result.baselineMetrics.falseNegativeRate).padEnd(9)} | -`,
    `Top-1 Retrieval Accuracy  | ${pct(result.engineMetrics.top1RetrievalAccuracy).padEnd(9)} | ${pct(result.baselineMetrics.top1RetrievalAccuracy).padEnd(9)} | ${result.comparison.top1AccuracyDelta >= 0 ? '+' : ''}${(result.comparison.top1AccuracyDelta * 100).toFixed(1)}pp`,
    `Top-2 Retrieval Accuracy  | ${pct(result.engineMetrics.top2RetrievalAccuracy).padEnd(9)} | ${pct(result.baselineMetrics.top2RetrievalAccuracy).padEnd(9)} | ${result.comparison.top2AccuracyDelta >= 0 ? '+' : ''}${(result.comparison.top2AccuracyDelta * 100).toFixed(1)}pp`,
    `No-Match Accuracy         | ${pct(result.engineMetrics.noMatchAccuracy).padEnd(9)} | ${pct(result.baselineMetrics.noMatchAccuracy).padEnd(9)} | ${result.comparison.noMatchAccuracyDelta === null ? 'N/A' : `${result.comparison.noMatchAccuracyDelta >= 0 ? '+' : ''}${(result.comparison.noMatchAccuracyDelta * 100).toFixed(1)}pp`}`,
    `Decoy False Positives     | ${String(result.engineMetrics.decoyFalsePositiveCount).padEnd(9)} | ${String(result.baselineMetrics.decoyFalsePositiveCount).padEnd(9)} | ${result.comparison.decoyFalsePositiveDelta}`,
    `Decoys Marked Strong      | ${String(result.engineMetrics.decoyMarkedStrongCount).padEnd(9)} | ${String(result.baselineMetrics.decoyMarkedStrongCount).padEnd(9)} | -`,
  ];

  return lines.join('\n');
}
