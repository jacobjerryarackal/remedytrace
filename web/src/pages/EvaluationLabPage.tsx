import React from 'react';
import type { WorkspaceSnapshot } from '@core/workspace-types';
import { Badge } from '@/components/ui/badge';

function fmtPct(val: number | null): string {
  if (val === null) return 'N/A';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtDelta(val: number | null): string {
  if (val === null) return '-';
  const sign = val >= 0 ? '+' : '';
  return `${sign}${(val * 100).toFixed(1)}pp`;
}

export function EvaluationLabPage({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const ev = snapshot.evaluation;

  const rows: Array<{
    metric: string;
    engine: string;
    baseline: string;
    delta: string;
  }> = [
    {
      metric: 'Precision@1',
      engine: fmtPct(ev.engineMetrics.precisionAt1),
      baseline: fmtPct(ev.baselineMetrics.precisionAt1),
      delta: fmtDelta(ev.comparison.precisionAt1Delta),
    },
    {
      metric: 'Precision@3',
      engine: fmtPct(ev.engineMetrics.precisionAt3),
      baseline: fmtPct(ev.baselineMetrics.precisionAt3),
      delta: '-',
    },
    {
      metric: 'Precision@5',
      engine: fmtPct(ev.engineMetrics.precisionAt5),
      baseline: fmtPct(ev.baselineMetrics.precisionAt5),
      delta: '-',
    },
    {
      metric: 'Recall',
      engine: fmtPct(ev.engineMetrics.recall),
      baseline: fmtPct(ev.baselineMetrics.recall),
      delta: fmtDelta(ev.comparison.recallDelta),
    },
    {
      metric: 'False-Positive Rate',
      engine: fmtPct(ev.engineMetrics.falsePositiveRate),
      baseline: fmtPct(ev.baselineMetrics.falsePositiveRate),
      delta: fmtDelta(ev.comparison.falsePositiveRateDelta),
    },
    {
      metric: 'False-Negative Rate',
      engine: fmtPct(ev.engineMetrics.falseNegativeRate),
      baseline: fmtPct(ev.baselineMetrics.falseNegativeRate),
      delta: '-',
    },
    {
      metric: 'Top-1 Match Rate (Regression)',
      engine: fmtPct(ev.engineMetrics.top1RetrievalAccuracy),
      baseline: fmtPct(ev.baselineMetrics.top1RetrievalAccuracy),
      delta: fmtDelta(ev.comparison.top1AccuracyDelta),
    },
    {
      metric: 'Top-2 Match Rate (Regression)',
      engine: fmtPct(ev.engineMetrics.top2RetrievalAccuracy),
      baseline: fmtPct(ev.baselineMetrics.top2RetrievalAccuracy),
      delta: fmtDelta(ev.comparison.top2AccuracyDelta),
    },
    {
      metric: 'No-Match Specificity (Regression)',
      engine: fmtPct(ev.engineMetrics.noMatchAccuracy),
      baseline: fmtPct(ev.baselineMetrics.noMatchAccuracy),
      delta: fmtDelta(ev.comparison.noMatchAccuracyDelta),
    },
    {
      metric: 'Decoy False Positives',
      engine: String(ev.engineMetrics.decoyFalsePositiveCount),
      baseline: String(ev.baselineMetrics.decoyFalsePositiveCount),
      delta: String(ev.comparison.decoyFalsePositiveDelta),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borderHairline pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Evaluation</h1>
          <p className="mt-1 max-w-2xl text-sm text-inkMuted">
            Regression suite on synthetic data (<code className="font-mono text-ink">{ev.datasetName}</code>
            ). Measures deterministic behavior on curated fixtures, not general production accuracy.
          </p>
        </div>
        <Badge variant="warning">Regression suite on synthetic data</Badge>
      </div>

      {/* Explicit Hold-Out Boundary Notice */}
      <div
        role="note"
        className="rounded-md border border-warnBorder bg-warnBg px-4 py-3 text-xs leading-relaxed text-warnText"
      >
        <strong className="font-semibold">Scope boundary:</strong> No separate hold-out dataset
        exists yet. All metrics below are regression suite results on synthetic data ({ev.fixtureCount}{' '}
        fixtures, {ev.trueRepeatPairCount} repeat pairs, {ev.decoyCount} decoys) and do not
        establish real-world accuracy outside these test fixtures.
      </div>

      {/* Corpus & Methodology Strip */}
      <section className="grid grid-cols-1 divide-y divide-borderHairline rounded-md border border-borderHairline bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-4">
          <p className="text-xs text-inkMuted">Synthetic fixtures</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {ev.fixtureCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-inkMuted">True repeat pairs</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {ev.trueRepeatPairCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-inkMuted">Lookalike decoys</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {ev.decoyCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-inkMuted">Engine vs Baseline</p>
          <p className="mt-1 font-mono text-xs font-medium text-ink">
            v{ev.algorithmVersion} vs {ev.baselineVersion}
          </p>
        </div>
      </section>

      {/* Engine vs Baseline Comparison */}
      <section className="overflow-hidden rounded-md border border-borderHairline bg-surface">
        <div className="border-b border-borderHairline px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">
            Regression suite on synthetic data — Engine vs keyword baseline
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-borderHairline bg-surfaceSubtle text-xs font-medium text-inkMuted">
                <th className="px-4 py-2.5">Metric</th>
                <th className="px-4 py-2.5">Engine v{ev.algorithmVersion}</th>
                <th className="px-4 py-2.5">Keyword Baseline</th>
                <th className="px-4 py-2.5">Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHairline">
              {rows.map((r) => (
                <tr key={r.metric}>
                  <td className="px-4 py-2.5 font-medium text-ink">{r.metric}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold tabular-nums text-ink">
                    {r.engine}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-inkMuted">
                    {r.baseline}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-accent">
                    {r.delta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Per-Case Outcomes */}
      <section className="overflow-hidden rounded-md border border-borderHairline bg-surface">
        <div className="border-b border-borderHairline px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Per-case regression matrix</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-borderHairline bg-surfaceSubtle font-medium text-inkMuted">
                <th className="px-4 py-2.5">Case</th>
                <th className="px-4 py-2.5">Query fixture</th>
                <th className="px-4 py-2.5">Expected</th>
                <th className="px-4 py-2.5">Engine returned</th>
                <th className="px-4 py-2.5">Baseline returned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHairline">
              {ev.caseOutcomes.map((outcome, idx) => {
                const baselineOutcome = ev.baselineCaseOutcomes[idx];
                const engineTop = outcome.returnedTiers[0];
                const baseTop = baselineOutcome?.returnedTiers[0];

                return (
                  <tr key={outcome.caseId}>
                    <td className="px-4 py-2.5 font-mono font-medium text-ink">
                      {outcome.caseId}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-ink">{outcome.queryIncidentKey}</td>
                    <td className="px-4 py-2.5 font-mono text-inkMuted">
                      {outcome.expectedNoMatch
                        ? 'No match'
                        : outcome.expectedMatchKeys.join(', ')}
                    </td>
                    <td className="px-4 py-2.5 font-mono">
                      {engineTop ? (
                        <span className="text-okText">
                          {engineTop.key} ({engineTop.tier}, {engineTop.score.toFixed(4)})
                        </span>
                      ) : (
                        <span className="text-inkMuted">None</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-inkMuted">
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
      </section>

      {/* Methodology & Definitions */}
      <section className="rounded-md border border-borderHairline bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">Dataset and regression methodology</h2>
        <p className="mt-1.5 text-sm text-inkMuted">
          Ground-truth fixture labels are stripped via{' '}
          <code className="font-mono">toRuntimeIncident()</code> before running either matcher.
          Negative cases include a sparse ticket (FIXTURE-21), generic boilerplate (FIXTURE-22), and
          unrelated components/mechanisms (FIXTURE-24, FIXTURE-25). No separate hold-out dataset
          exists yet.
        </p>
        <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-borderHairline pt-4 text-xs sm:grid-cols-2">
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
