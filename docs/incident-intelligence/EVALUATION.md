# Incident Intelligence Evaluation Report (`remedytrace-synthetic-golden-v1`)

> Evaluated deterministically offline via `npm run eval` (`node scripts/run-eval.cjs`) on the 25 synthetic fixtures in `src/core/incident-intelligence/dataset.ts`. No Jira network calls are performed.

## Benchmark Comparison (`Engine 2.0.0` vs `baseline-keyword-jaccard-1.0.0`)

| Metric | Engine (`2.0.0`) | Baseline (`1.0.0`) | Delta |
| --- | ---: | ---: | ---: |
| Precision@1 | `100.0%` | `33.3%` | `+66.7pp` |
| Precision@3 | `100.0%` | `33.3%` | `-` |
| Precision@5 | `100.0%` | `33.3%` | `-` |
| Recall | `100.0%` | `33.3%` | `+66.7pp` |
| Recall@1 | `100.0%` | `33.3%` | `-` |
| Recall@2 | `100.0%` | `33.3%` | `-` |
| False-Positive Rate | `0.0%` | `0.0%` | `+0.0pp` |
| False-Negative Rate | `0.0%` | `66.7%` | `-` |
| Top-1 Retrieval Accuracy | `100.0%` | `33.3%` | `+66.7pp` |
| Top-2 Retrieval Accuracy | `100.0%` | `33.3%` | `+66.7pp` |
| No-Match Accuracy | `100.0%` | `100.0%` | `+0.0pp` |
| Decoy False Positives | `0` | `0` | `0` |
| Decoys Marked Strong | `0` | `0` | `-` |

## Per-Case Engine Outcomes

| Case | Query | Expected Match / Mode | Engine Returned (`Tier`, `Score`) | Baseline Returned | Status |
| --- | --- | --- | --- | --- | --- |
| `CASE-01` | `FIXTURE-13` | `FIXTURE-01` | `FIXTURE-01` (`Possible`, `0.4962`) | None (FN) | Pass |
| `CASE-02` | `FIXTURE-14` | `FIXTURE-02` | `FIXTURE-02` (`Strong`, `0.6184`) | None (FN) | Pass |
| `CASE-03` | `FIXTURE-15` | `FIXTURE-03` | `FIXTURE-03` (`Strong`, `0.5968`) | None (FN) | Pass |
| `CASE-04` | `FIXTURE-16` | `FIXTURE-04` | `FIXTURE-04` (`Strong`, `0.6535`) | None (FN) | Pass |
| `CASE-05` | `FIXTURE-17` | `FIXTURE-05` | `FIXTURE-05` (`Strong`, `0.6608`) | `FIXTURE-05` (`0.2174`) | Pass |
| `CASE-06` | `FIXTURE-18` | `FIXTURE-06` | `FIXTURE-06` (`Strong`, `0.7057`) | `FIXTURE-06` (`0.3333`) | Pass |
| `CASE-07` | `FIXTURE-21` | No match (sparse) | None | None | Pass |
| `CASE-08` | `FIXTURE-22` | No match (generic vocab) | None | None | Pass |
| `CASE-09` | `FIXTURE-24` | No match (diff mechanism) | None | None | Pass |
| `CASE-10` | `FIXTURE-25` | No match (unrelated) | None | None | Pass |

## Metric Definitions (`METRIC_DEFINITIONS`)

- **Precision@K**: Mean across positive cases of `|returned[0..K-1] ∩ expected| / min(K, returned.length)` (`0` when no results returned).
- **Recall**: Total true positives retrieved across all positive cases divided by total expected matches across positive cases.
- **Recall@K**: Mean across positive cases of `|returned[0..K-1] ∩ expected| / |expected|`.
- **False-Positive Rate**: Total non-matching historical candidates erroneously returned across all cases divided by total non-matching `(case, candidate)` pairs.
- **False-Negative Rate**: `1 - Recall` across positive cases.
- **Top-1 / Top-2 Retrieval Accuracy**: Fraction of positive cases whose rank-1 or top-2 matches contain at least one expected repeat key.
- **No-Match Accuracy**: Fraction of negative (`expectedNoMatch = true`) cases returning zero qualifying matches.

## Interpretation & Known Limitations

- The baseline keyword Jaccard matcher misses 4 out of 6 positive cases (`CASE-01`..`CASE-04`) when repeat incidents are filed with rephrased summaries and descriptions instead of verbatim phrasing (`Recall = 33.3%`), whereas the multi-signal engine recovers all 6 (`Recall = 100.0%`, `Top-1 = 100.0%`).
- `CASE-01` (`FIXTURE-13 -> FIXTURE-01`) scores `0.4962` (`Possible`) rather than `Strong` (`>= 0.54`) because the query summary is concisely rephrased (`"Orders timing out in checkout during peak surge"`), keeping summary lexical overlap conservative while description technical anchors (`HikariPool-1`, `inventory_reservations`, `Postgres`) and `checkout-api` rank it #1 above decoy `FIXTURE-07`.
- Ground truth (`fixtureRole`, `scenarioCategory`, `failureMechanism`) is stripped via `toRuntimeIncident()` before matching, though all metrics remain scoped to synthetic fixtures rather than production Jira customer corpora.
