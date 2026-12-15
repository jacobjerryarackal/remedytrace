import React from 'react';
import {
  BM25_B,
  BM25_K1,
  BM25_MATCH_THRESHOLD,
  DEFAULT_MATCHING_CONFIG,
  type AdversarialCaseComparison,
} from '@core/incident-intelligence';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';

function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtDelta(val: number | null | undefined): string {
  if (val === null || val === undefined) return '-';
  const sign = val >= 0 ? '+' : '';
  return `${sign}${(val * 100).toFixed(1)}pp`;
}

function formatReturnedSummary(
  returned: AdversarialCaseComparison['remedyTraceReturned'],
  expectedNoMatch: boolean,
): string {
  if (returned.length === 0) {
    return expectedNoMatch ? 'None (Rejected)' : 'None (Missed)';
  }
  const top = returned[0];
  return `${top.key} (${top.tier}, ${top.score.toFixed(4)})`;
}

const CATEGORY_LABELS: Record<string, string> = {
  'semantic-paraphrase': 'Semantic paraphrase (+)',
  'vocabulary-variation': 'Vocabulary variation (+)',
  'missing-metadata': 'Missing Components & svc-* (+)',
  'cross-service-false-friend': 'Cross-service false friend (-)',
  'same-service-unrelated': 'Same-service unrelated (-)',
  'sparse-description': 'Sparse description (-)',
  'non-incident': 'Non-incident ticket (-)',
  'novel-incident': 'Novel incident (-)',
};

export function EvaluationLabPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const ev = snapshot.evaluation;
  const holdout = snapshot.holdoutEvaluation;

  const goldenRows: Array<{
    metric: string;
    engine: string;
    bm25: string;
    jaccard: string;
    deltaVsJaccard: string;
  }> = [
    {
      metric: 'Precision@1',
      engine: fmtPct(ev.engineMetrics.precisionAt1),
      bm25: fmtPct(ev.bm25BaselineMetrics?.precisionAt1),
      jaccard: fmtPct(ev.baselineMetrics.precisionAt1),
      deltaVsJaccard: fmtDelta(ev.comparison.precisionAt1Delta),
    },
    {
      metric: 'Recall',
      engine: fmtPct(ev.engineMetrics.recall),
      bm25: fmtPct(ev.bm25BaselineMetrics?.recall),
      jaccard: fmtPct(ev.baselineMetrics.recall),
      deltaVsJaccard: fmtDelta(ev.comparison.recallDelta),
    },
    {
      metric: 'False-Positive Rate',
      engine: fmtPct(ev.engineMetrics.falsePositiveRate),
      bm25: fmtPct(ev.bm25BaselineMetrics?.falsePositiveRate),
      jaccard: fmtPct(ev.baselineMetrics.falsePositiveRate),
      deltaVsJaccard: fmtDelta(ev.comparison.falsePositiveRateDelta),
    },
    {
      metric: 'No-Match Specificity',
      engine: fmtPct(ev.engineMetrics.noMatchAccuracy),
      bm25: fmtPct(ev.bm25BaselineMetrics?.noMatchAccuracy),
      jaccard: fmtPct(ev.baselineMetrics.noMatchAccuracy),
      deltaVsJaccard: fmtDelta(ev.comparison.noMatchAccuracyDelta),
    },
    {
      metric: 'Decoy False Positives',
      engine: String(ev.engineMetrics.decoyFalsePositiveCount),
      bm25:
        ev.bm25BaselineMetrics !== undefined
          ? String(ev.bm25BaselineMetrics.decoyFalsePositiveCount)
          : '-',
      jaccard: String(ev.baselineMetrics.decoyFalsePositiveCount),
      deltaVsJaccard: String(ev.comparison.decoyFalsePositiveDelta),
    },
  ];

  const lexicalRows = holdout
    ? [
        {
          metric: 'Precision@1 (Hold-Out)',
          remedyTrace: fmtPct(holdout.remedyTraceMetrics.precisionAt1),
          bm25: fmtPct(holdout.bm25Metrics.precisionAt1),
          jaccard: fmtPct(holdout.jaccardMetrics.precisionAt1),
          deltaVsBm25: fmtDelta(holdout.remedyTraceVsBm25.precisionAt1Delta),
        },
        {
          metric: 'Recall (Hold-Out)',
          remedyTrace: fmtPct(holdout.remedyTraceMetrics.recall),
          bm25: fmtPct(holdout.bm25Metrics.recall),
          jaccard: fmtPct(holdout.jaccardMetrics.recall),
          deltaVsBm25: fmtDelta(holdout.remedyTraceVsBm25.recallDelta),
        },
        {
          metric: 'False-Positive Rate (Hold-Out)',
          remedyTrace: fmtPct(holdout.remedyTraceMetrics.falsePositiveRate),
          bm25: fmtPct(holdout.bm25Metrics.falsePositiveRate),
          jaccard: fmtPct(holdout.jaccardMetrics.falsePositiveRate),
          deltaVsBm25: fmtDelta(holdout.remedyTraceVsBm25.falsePositiveRateDelta),
        },
        {
          metric: 'No-Match Accuracy (All Negatives)',
          remedyTrace: fmtPct(holdout.remedyTraceMetrics.noMatchAccuracy),
          bm25: fmtPct(holdout.bm25Metrics.noMatchAccuracy),
          jaccard: fmtPct(holdout.jaccardMetrics.noMatchAccuracy),
          deltaVsBm25: fmtDelta(holdout.remedyTraceVsBm25.noMatchAccuracyDelta),
        },
        {
          metric: `Eligible-Incident No-Match (${holdout.eligibilitySplit.eligibleIncidentNegativeCount} Incident cases)`,
          remedyTrace: fmtPct(holdout.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy),
          bm25: fmtPct(holdout.eligibilitySplit.bm25EligibleNoMatchAccuracy),
          jaccard: fmtPct(holdout.eligibilitySplit.jaccardEligibleNoMatchAccuracy),
          deltaVsBm25:
            holdout.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy !== null &&
            holdout.eligibilitySplit.bm25EligibleNoMatchAccuracy !== null
              ? fmtDelta(
                  holdout.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy -
                    holdout.eligibilitySplit.bm25EligibleNoMatchAccuracy,
                )
              : '-',
        },
        {
          metric: `Non-Incident Gate Rejection (${holdout.eligibilitySplit.nonIncidentNegativeCount} non-Incident cases)`,
          remedyTrace: fmtPct(holdout.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy),
          bm25: fmtPct(holdout.eligibilitySplit.bm25NonIncidentRejectionAccuracy),
          jaccard: fmtPct(holdout.eligibilitySplit.jaccardNonIncidentRejectionAccuracy),
          deltaVsBm25:
            holdout.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy !== null &&
            holdout.eligibilitySplit.bm25NonIncidentRejectionAccuracy !== null
              ? fmtDelta(
                  holdout.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy -
                    holdout.eligibilitySplit.bm25NonIncidentRejectionAccuracy,
                )
              : '-',
        },
        {
          metric: 'Decoy False Positives (Hold-Out)',
          remedyTrace: String(holdout.remedyTraceMetrics.decoyFalsePositiveCount),
          bm25: String(holdout.bm25Metrics.decoyFalsePositiveCount),
          jaccard: String(holdout.jaccardMetrics.decoyFalsePositiveCount),
          deltaVsBm25: String(holdout.remedyTraceVsBm25.decoyFalsePositiveDelta),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borderHairline pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Evaluation</h1>
          <p className="mt-1 max-w-3xl text-sm text-inkMuted">
            Separates the internal golden sanity suite (<code className="font-mono text-ink">{ev.datasetName}</code>)
            from an author-created, offline synthetic adversarial hold-out suite (
            <code className="font-mono text-ink">
              {holdout?.datasetName ?? 'remedytrace-adversarial-holdout-v1'}
            </code>
            ), separately constructed from the golden fixtures. Neither suite contains externally collected production data or establishes real-world accuracy.
          </p>
        </div>
        <Badge variant="warning">Author-created offline synthetic suites</Badge>
      </div>

      {/* Explicit Scope Boundary Notice */}
      <div
        role="note"
        data-testid="evaluation-scope-notice"
        className="rounded-md border border-warnBorder bg-warnBg px-4 py-3 text-xs leading-relaxed text-warnText"
      >
        <strong className="font-semibold">Evaluation boundary:</strong> Production weights and
        thresholds (<code className="font-mono">possible: {DEFAULT_MATCHING_CONFIG.thresholds.possible}</code>,{' '}
        <code className="font-mono">strong: {DEFAULT_MATCHING_CONFIG.thresholds.strong}</code>) were
        evaluated without retuning against this author-created, offline synthetic hold-out suite
        (not third-party or live production logs). Golden scores reflect regression coverage on
        in-repo sample scenarios, whereas the hold-out suite isolates unseen-domain paraphrases,
        missing metadata, and non-incident Jira gating.
      </div>

      {/* SECTION A: Existing Synthetic Golden Benchmark */}
      <section
        data-testid="eval-section-golden"
        className="space-y-3 rounded-md border border-borderHairline bg-surface p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borderHairline pb-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              A · Existing synthetic golden benchmark ({ev.datasetName})
            </h2>
            <p className="mt-0.5 text-xs text-inkMuted">
              Internal regression check ({ev.fixtureCount} fixtures, {ev.trueRepeatPairCount}{' '}
              repeat pairs, {ev.decoyCount} decoys). Shares scenarios with seeded Jira sample data;
              use only as a non-regression baseline, not proof of production accuracy.
            </p>
          </div>
          <Badge variant="neutral">In-repo regression</Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                <th className="px-3 py-2">Metric</th>
                <th className="px-3 py-2">Engine v{ev.algorithmVersion}</th>
                <th className="px-3 py-2">Okapi BM25</th>
                <th className="px-3 py-2">Keyword Jaccard</th>
                <th className="px-3 py-2">Engine vs Jaccard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHairline">
              {goldenRows.map((r) => (
                <tr key={r.metric}>
                  <td className="px-3 py-2 font-medium text-ink">{r.metric}</td>
                  <td className="px-3 py-2 font-mono font-semibold tabular-nums text-ink">
                    {r.engine}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">{r.bm25}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">{r.jaccard}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-accent">
                    {r.deltaVsJaccard}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <details className="rounded border border-borderHairline bg-canvas px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-ink">
            Per-case golden regression matrix ({ev.caseOutcomes.length} cases)
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Query</th>
                  <th className="px-3 py-2">Expected</th>
                  <th className="px-3 py-2">Engine returned</th>
                  <th className="px-3 py-2">Jaccard baseline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {ev.caseOutcomes.map((outcome, idx) => {
                  const baselineOutcome = ev.baselineCaseOutcomes[idx];
                  const engineTop = outcome.returnedTiers[0];
                  const baseTop = baselineOutcome?.returnedTiers[0];
                  return (
                    <tr key={outcome.caseId}>
                      <td className="px-3 py-2 font-mono font-medium text-ink">{outcome.caseId}</td>
                      <td className="px-3 py-2 font-mono text-ink">{outcome.queryIncidentKey}</td>
                      <td className="px-3 py-2 font-mono text-inkMuted">
                        {outcome.expectedNoMatch ? 'No match' : outcome.expectedMatchKeys.join(', ')}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {engineTop ? (
                          <span className="text-okText">
                            {engineTop.key} ({engineTop.tier}, {engineTop.score.toFixed(4)})
                          </span>
                        ) : (
                          <span className="text-inkMuted">None</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-inkMuted">
                        {baseTop
                          ? `${baseTop.key} (${baseTop.score.toFixed(4)})`
                          : outcome.expectedNoMatch
                            ? 'None'
                            : 'Missed (FN)'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      {/* SECTION B: Independent Adversarial Hold-Out Benchmark */}
      {holdout && (
        <section
          data-testid="eval-section-holdout"
          className="space-y-4 rounded-md border border-borderHairline bg-surface p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borderHairline pb-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                B · Author-created adversarial hold-out benchmark ({holdout.datasetName})
              </h2>
              <p className="mt-0.5 text-xs text-inkMuted">
                {holdout.caseCount} author-created offline synthetic cases ({holdout.positiveCaseCount} positive /{' '}
                {holdout.negativeCaseCount} negative across {holdout.fixtureCount} items), separately
                constructed from golden fixtures and Jira sample data with zero synthetic title prefixes.
              </p>
            </div>
            <Badge variant="accent">Author-created hold-out</Badge>
          </div>

          <div className="grid grid-cols-1 divide-y divide-borderHairline rounded border border-borderHairline bg-canvas sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-3.5">
              <p className="text-xs text-inkMuted">RemedyTrace Recall / P@1</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {fmtPct(holdout.remedyTraceMetrics.recall)}
              </p>
              <p className="text-[11px] text-inkSubtle">
                vs BM25 {fmtPct(holdout.bm25Metrics.recall)} · Jaccard {fmtPct(holdout.jaccardMetrics.recall)}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-inkMuted">Eligible-Incident No-Match</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-okText">
                {fmtPct(holdout.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy)}
              </p>
              <p className="text-[11px] text-inkSubtle">
                BM25 {fmtPct(holdout.eligibilitySplit.bm25EligibleNoMatchAccuracy)} ({holdout.eligibilitySplit.eligibleIncidentNegativeCount} cases) · Non-incident gate:{' '}
                {fmtPct(holdout.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy)} vs BM25{' '}
                {fmtPct(holdout.eligibilitySplit.bm25NonIncidentRejectionAccuracy)}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-inkMuted">False-Positive Rate</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-okText">
                {fmtPct(holdout.remedyTraceMetrics.falsePositiveRate)}
              </p>
              <p className="text-[11px] text-inkSubtle">
                Decoy FPs: {holdout.remedyTraceMetrics.decoyFalsePositiveCount} vs BM25{' '}
                {holdout.bm25Metrics.decoyFalsePositiveCount}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-inkMuted">RemedyTrace Misses</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-warnText">
                {holdout.errorExamples.length} / {holdout.caseCount}
              </p>
              <p className="text-[11px] text-inkSubtle">
                Baseline beat RemedyTrace: {holdout.baselineOutperformedExamples.length} cases
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-inkMuted">
              Results by adversarial category
            </h3>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Cases</th>
                  <th className="px-3 py-2">RemedyTrace</th>
                  <th className="px-3 py-2">Okapi BM25</th>
                  <th className="px-3 py-2">Jaccard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {holdout.categoryBreakdown.map((cat) => {
                  const isPositive = cat.positiveCases > 0;
                  const metricLabel = isPositive ? 'Recall / P@1' : 'No-match';
                  const remVal = isPositive ? cat.remedyTraceRecall : cat.remedyTraceNoMatchAccuracy;
                  const bmVal = isPositive ? cat.bm25Recall : cat.bm25NoMatchAccuracy;
                  const jacVal = isPositive ? cat.jaccardRecall : cat.jaccardNoMatchAccuracy;
                  return (
                    <tr key={cat.category}>
                      <td className="px-3 py-2 font-medium text-ink">
                        {CATEGORY_LABELS[cat.category] ?? cat.category}
                        <span className="ml-1.5 text-[11px] font-normal text-inkSubtle">
                          ({metricLabel})
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">
                        {cat.totalCases}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold tabular-nums text-ink">
                        {fmtPct(remVal)}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">
                        {fmtPct(bmVal)}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">
                        {fmtPct(jacVal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {holdout.errorExamples.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-inkMuted">
                Honest failure & baseline-outperformance cases ({holdout.errorExamples.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                      <th className="px-3 py-2">Case</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Expected</th>
                      <th className="px-3 py-2">RemedyTrace</th>
                      <th className="px-3 py-2">Okapi BM25</th>
                      <th className="px-3 py-2">Outcome note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borderHairline">
                    {holdout.errorExamples.map((errCase) => (
                      <tr key={errCase.caseId}>
                        <td className="px-3 py-2 font-mono font-medium text-ink">
                          {errCase.caseId}
                        </td>
                        <td className="px-3 py-2 text-inkMuted">{errCase.category}</td>
                        <td className="px-3 py-2 font-mono text-ink">
                          {errCase.expectedMatchKeys.join(', ') || 'No match'}
                        </td>
                        <td className="px-3 py-2 font-mono text-warnText">
                          {formatReturnedSummary(errCase.remedyTraceReturned, errCase.expectedNoMatch)}
                        </td>
                        <td className="px-3 py-2 font-mono text-inkMuted">
                          {formatReturnedSummary(errCase.bm25Returned, errCase.expectedNoMatch)}
                        </td>
                        <td className="px-3 py-2 text-inkMuted">
                          {errCase.baselineOutperformedRemedyTrace ? (
                            <span className="font-medium text-warnText">
                              Baseline outperformed · {errCase.inclusionRationale}
                            </span>
                          ) : (
                            errCase.inclusionRationale
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION C: Lexical Baseline Comparison & Methodology */}
      <section
        data-testid="eval-section-baselines"
        className="space-y-4 rounded-md border border-borderHairline bg-surface p-5"
      >
        <div className="border-b border-borderHairline pb-3">
          <h2 className="text-sm font-semibold text-ink">
            C · Lexical baseline comparison & methodology
          </h2>
          <p className="mt-0.5 text-xs text-inkMuted">
            Compares production RemedyTrace v{ev.algorithmVersion} (eligibility gate + weighted
            multi-signal matching) against deterministic Okapi BM25 ({holdout?.bm25BaselineVersion ?? 'baseline-okapi-bm25-1.0.0'}) and
            Keyword Jaccard ({ev.baselineVersion}) on identical candidate pools.
          </p>
        </div>

        {holdout && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                  <th className="px-3 py-2">Hold-Out Metric</th>
                  <th className="px-3 py-2">RemedyTrace v{holdout.algorithmVersion}</th>
                  <th className="px-3 py-2">Okapi BM25</th>
                  <th className="px-3 py-2">Keyword Jaccard</th>
                  <th className="px-3 py-2">RemedyTrace vs BM25</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHairline">
                {lexicalRows.map((row) => (
                  <tr key={row.metric}>
                    <td className="px-3 py-2 font-medium text-ink">{row.metric}</td>
                    <td className="px-3 py-2 font-mono font-semibold tabular-nums text-ink">
                      {row.remedyTrace}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">{row.bm25}</td>
                    <td className="px-3 py-2 font-mono tabular-nums text-inkMuted">
                      {row.jaccard}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-accent">
                      {row.deltaVsBm25}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 border-t border-borderHairline pt-3 text-xs text-inkMuted sm:grid-cols-2">
          <div>
            <p className="font-semibold text-ink">Okapi BM25 baseline methodology & failure causes</p>
            <p className="mt-1 leading-relaxed">
              Deterministic <code className="font-mono">k1 = {BM25_K1}</code>,{' '}
              <code className="font-mono">b = {BM25_B}</code> with <code className="font-mono">2x</code>{' '}
              summary + <code className="font-mono">1x</code> description weighting, standard English
              stop words, Robertson-Sparck Jones positive IDF, and query self-ceiling normalization
              (<code className="font-mono">threshold = {BM25_MATCH_THRESHOLD}</code>). Three separate mechanisms drive its differences from RemedyTrace: (1) it scores raw text regardless of missing <code className="font-mono">components</code>/<code className="font-mono">svc-*</code> labels, retrieving metadata-stripped positives; (2) query self-ceiling normalization on short sparse alerts inflates rare-word hits; and (3) as an ungated lexical matcher, it ignores Jira issue-type / <code className="font-mono">corrective-action</code> eligibility filters on non-incident tickets.
            </p>
          </div>
          <div>
            <p className="font-semibold text-ink">RemedyTrace precision-safety trade-off & P@1/Recall identity</p>
            <p className="mt-1 leading-relaxed">
              RemedyTrace enforces explicit incident eligibility before scoring multi-signal evidence
              (<code className="font-mono">possible: {DEFAULT_MATCHING_CONFIG.thresholds.possible}</code>,{' '}
              <code className="font-mono">strong: {DEFAULT_MATCHING_CONFIG.thresholds.strong}</code>). On the hold-out suite this yields{' '}
              <code className="font-mono">{fmtPct(holdout?.remedyTraceMetrics.falsePositiveRate)}</code> false-positive rate,{' '}
              <code className="font-mono">{fmtPct(holdout?.eligibilitySplit.remedyTraceEligibleNoMatchAccuracy)}</code> eligible-incident no-match accuracy, and{' '}
              <code className="font-mono">{fmtPct(holdout?.eligibilitySplit.remedyTraceNonIncidentRejectionAccuracy)}</code> non-incident gate rejection, while reducing recall to{' '}
              <code className="font-mono">{fmtPct(holdout?.remedyTraceMetrics.recall)}</code> when metadata is stripped or unseen paraphrases lack literal tokens. Precision@1 equals Recall here because each positive case has exactly 1 expected match and every retrieved hit across all three matchers ranked first.
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 border-t border-borderHairline pt-4 text-xs sm:grid-cols-2">
          {Object.entries(ev.metricDefinitions).map(([name, definition]) => (
            <div key={name}>
              <dt className="font-mono font-semibold text-ink">{name}</dt>
              <dd className="mt-0.5 text-inkMuted">{definition}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
