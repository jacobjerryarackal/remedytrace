# Incident Intelligence Matching Algorithm (`2.0.0`)

RemedyTrace uses a deterministic, explainable, multi-signal retrieval and scoring engine (`src/core/incident-intelligence/`) with zero external LLM, embedding, or network calls.

## 1. Text Normalization & Feature Extraction (`text.ts`)

1. **Normalization (`normalizeText`)**: Strips `http(s)://` URLs and collapses whitespace while preserving original casing briefly for identifier parsing.
2. **Symptom Pattern Extraction (`SYMPTOM_PATTERNS`)**: Matches 11 deterministic failure-mechanism regex families (`db-connection-pool`, `auth-jwks-rotation`, `auth-saml-clock-skew`, `cache-invalidation-eviction`, `queue-consumer-rebalance`, `deploy-missing-env-config`, `dns-coredns-conntrack`, `tls-certificate-expiry`, `rate-limit-circuit-breaker`, `container-oom-memory`, `k8s-readiness-probe`).
3. **Distinctive Technical Terms (`COMPOUND_TECH_REGEX`)**: Preserves compound identifiers (`HikariPool-1`, `facet-index-v2`, `max.poll.interval.ms`), CamelCase class/exception names (`TokenVerifier`, `ClusterBlockException`), `UPPER_SNAKE` environment variables (`SETTLEMENT_SIGNING_SECRET`), `snake_case` schema names (`inventory_reservations`), and HTTP `4xx`/`5xx` status codes (`401`, `403`, `503`, `504`).
4. **Stop-Word & Generic Vocabulary Filtering**: Removes standard English stop words (`STOP_WORDS`) and common operational boilerplate (`GENERIC_INCIDENT_VOCABULARY` such as `error`, `issue`, `production`, `service`, `failed`, `timeout`-neutral noise like `request`, `customer`, `investigating`) so generic prose cannot manufacture false similarity.
5. **Corpus IDF (`computeIdfMap`)**: Computes smooth IDF weights `ln((N + 1) / (df + 1)) + 1` across the combined `(summary + description)` token streams of the query incident and all historical candidates.

## 2. Weighted Multi-Signal Scoring (`matcher.ts` & `config.ts`)

Each candidate produces signals mapped directly to `ContributingField` sources:

| Signal | Weight | Computation |
| --- | ---: | --- |
| `summarySimilarity` | `0.23` | Sublinear TF-IDF cosine similarity over summary tokens |
| `descriptionSimilarity` | `0.21` | Sublinear TF-IDF cosine similarity over description tokens (`0` if either missing) |
| `componentOverlap` | `0.20` | Jaccard over normalized Jira `components` plus `svc-*` fallback labels |
| `technicalTermOverlap` | `0.18` | IDF-weighted Jaccard over combined distinctive technical identifiers |
| `symptomOverlap` | `0.10` | Jaccard over detected `SYMPTOM_PATTERNS` IDs |
| `labelOverlap` | `0.08` | Weighted Jaccard over non-ignored labels (generic labels weighted `0.15`, suppressed unless ≥1 non-generic label matches) |

Adjustments & Guards:

- **Explicit Jira Issue Link (`issueLinkBonus: +0.12`)**: Added when `linkedIssueKeys` explicitly connects the two issues.
- **Issue Type Compatibility**: Exact issue-type match adds `+0.02`; compatible operational types (`Incident`, `Bug`, `Service Request`, `Problem`) incur `0`; incompatible types (e.g., `Incident` vs `Epic`) subtract `issueTypeMismatchPenalty: -0.10` and record a limitation.
- **Mechanism Divergence Penalty (`-0.12`)**: When *both* incidents exhibit concrete detected failure-symptom mechanisms with `symptomOverlap === 0`, no shared non-generic labels, and no explicit issue link, `-0.12` is subtracted and recorded in `limitations`. This prevents lookalike decoys on the same service (e.g. Stripe `429` vs `HikariPool-1`, or SAML clock skew `401` vs JWKS rotation `401`) from crossing `Possible`.
- **Generic-Only & Ignored Label Rules**: `remedytrace-demo` (`IGNORED_INCIDENT_LABELS`) is stripped before comparison; generic workflow labels (`incident`, `prod`, `sev1`, etc.) never emit a standalone `label-overlap` signal.

Final score is clamped to `[0, 1]` and rounded to 4 decimal places (`round4`).

## 3. Tiering & Safety Guards

A candidate cannot qualify via component or generic metadata alone:

- **`Strong`**: `score >= 0.54`, at least `2` substantive signals (excluding generic-only labels and issue-type match), text/symptom/link corroboration present, and `nonComponentContentEvidence >= 0.12`.
- **`Possible`**: `score >= 0.36`, at least `1` substantive signal, and `nonComponentContentEvidence >= 0.08`.
- **`No strong match`**: Otherwise excluded from `matches` (with explicit `noMatchReason` returned when zero candidates qualify).

## 4. Deterministic Ranking & Tie-Breaking

Candidates passing `Possible` or `Strong` are truncated to `maxResults = 5` after sorting strictly by:
1. `score` descending
2. `evidence.signals.length` descending
3. `created` timestamp descending (newer historical incident first; missing timestamp sorted last)
4. `historicalIncidentKey` lexicographically ascending (`en-US` / code-unit order)

Self-comparisons (matching normalized `key`) are always excluded and flagged via `excludedSelf`.
