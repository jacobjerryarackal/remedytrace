import { findSimilarIncidentsBaseline, KEYWORD_BASELINE_VERSION } from './baseline';
import { INCIDENT_ENGINE_VERSION } from './config';
import {
  EVALUATION_CASES,
  GOLDEN_DATASET_FIXTURES,
  GOLDEN_DATASET_NAME,
  toRuntimeIncident,
  TRUE_REPEAT_RELATIONSHIPS,
} from './dataset';
import { findSimilarIncidents } from './matcher';
import type {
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

/**
 * Executes a reproducible evaluation comparing the RemedyTrace Incident Intelligence Engine
 * against the keyword-overlap baseline over the synthetic golden dataset.
 */
export function runIncidentIntelligenceEvaluation(
  fixtures: readonly DatasetIncidentFixture[] = GOLDEN_DATASET_FIXTURES,
  cases: readonly EvaluationCase[] = EVALUATION_CASES,
  engineMatcher: IncidentMatcherFn = (current, candidates) => findSimilarIncidents(current, candidates),
  baselineMatcher: IncidentMatcherFn = (current, candidates) =>
    findSimilarIncidentsBaseline(current, candidates),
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

  const engineMetrics = computeMetrics(engineEvaluated);
  const baselineMetrics = computeMetrics(baselineEvaluated);

  const comparison: EvaluationComparisonDelta = {
    precisionAt1Delta: round4(engineMetrics.precisionAt1 - baselineMetrics.precisionAt1),
    recallDelta: round4(engineMetrics.recall - baselineMetrics.recall),
    falsePositiveRateDelta: round4(
      engineMetrics.falsePositiveRate - baselineMetrics.falsePositiveRate,
    ),
    top1AccuracyDelta: round4(
      engineMetrics.top1RetrievalAccuracy - baselineMetrics.top1RetrievalAccuracy,
    ),
    top2AccuracyDelta: round4(
      engineMetrics.top2RetrievalAccuracy - baselineMetrics.top2RetrievalAccuracy,
    ),
    noMatchAccuracyDelta:
      engineMetrics.noMatchAccuracy !== null && baselineMetrics.noMatchAccuracy !== null
        ? round4(engineMetrics.noMatchAccuracy - baselineMetrics.noMatchAccuracy)
        : null,
    decoyFalsePositiveDelta:
      engineMetrics.decoyFalsePositiveCount - baselineMetrics.decoyFalsePositiveCount,
  };

  return {
    datasetName: GOLDEN_DATASET_NAME,
    fixtureCount: fixtures.length,
    trueRepeatPairCount: TRUE_REPEAT_RELATIONSHIPS.length,
    decoyCount: fixtures.filter((f) => f.fixtureRole === 'lookalike-decoy').length,
    algorithmVersion: INCIDENT_ENGINE_VERSION,
    baselineVersion: KEYWORD_BASELINE_VERSION,
    metricDefinitions: METRIC_DEFINITIONS,
    engineMetrics,
    baselineMetrics,
    comparison,
    caseOutcomes: engineEvaluated.map((e) => e.outcome),
    baselineCaseOutcomes: baselineEvaluated.map((e) => e.outcome),
  };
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
