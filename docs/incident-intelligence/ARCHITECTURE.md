# Incident Intelligence Architecture

## Isolation Boundary

All Phase 2 code lives under `src/core/incident-intelligence/` as pure TypeScript with **zero `@forge/*` dependencies** and **zero runtime package additions**:

- Enforced by `tests/core-isolation.test.ts` across all `.ts` files under `src/core/`.
- Reusable across Forge resolvers (`src/resolvers/`), UI components (`src/frontend/`), Rovo actions (`src/actions/`), and Node CLI scripts (`scripts/run-eval.cjs`).

## Module Layout (`src/core/incident-intelligence/`)

| Module | Responsibility |
| --- | --- |
| `types.ts` | Canonical domain models (`Incident`, `SimilarityResult`, `IncidentEvidence`, `MatchingConfig`, `EvaluationResult`) |
| `config.ts` | Version (`INCIDENT_ENGINE_VERSION = '2.0.0'`), stop/generic label lists, vocabulary lists, calibrated `DEFAULT_MATCHING_CONFIG` |
| `text.ts` | Text normalization, `COMPOUND_TECH_REGEX` identifier preservation, 11 `SYMPTOM_PATTERNS`, corpus IDF, sublinear TF-IDF cosine, weighted set Jaccard |
| `matcher.ts` | `compareIncidents`, `findSimilarIncidents`, self-exclusion, missing-data limitations, mechanism divergence & non-component evidence guards, deterministic tie-breakers |
| `jira-adapter.ts` | Jira REST API v3 read-only field list (`INCIDENT_JIRA_SEARCH_FIELDS`), recursive Atlassian Document Format (`extractAdfPlainText`) extractor, `mapJiraIssueToIncident` |
| `baseline.ts` | `findSimilarIncidentsBaseline` — naive summary+description keyword Jaccard baseline (`0.20` threshold) for benchmark comparison |
| `dataset.ts` | 25 clearly tagged synthetic evaluation fixtures (`GOLDEN_DATASET_FIXTURES`), 6 `TRUE_REPEAT_RELATIONSHIPS`, 10 `EVALUATION_CASES`, and `toRuntimeIncident` |
| `evaluator.ts` | Metric definitions (`METRIC_DEFINITIONS`), `runIncidentIntelligenceEvaluation`, `formatEvaluationSummary` |
| `index.ts` | Public barrel export |

## Jira API v3 Data Mapping (`jira-adapter.ts`)

`INCIDENT_JIRA_SEARCH_FIELDS` extends Phase 1's read-only Jira field selection (`summary`, `status`, `labels`, `components`, `issuetype`, `created`) with `description` and `project` (already covered by existing `read:jira-work` scope — no manifest or permission changes added in Phase 2). Nested ADF `description` JSON trees (`paragraph`, `codeBlock`, `hardBreak`, `mention`, `inlineCard`, etc.) and plain strings are normalized into bounded plain text without losing exception/error identifiers.

## Integration Readiness (Deferred to Phase 3)

Phase 2 deliberately performs no Forge resolver wiring, Jira API calls, UI updates, or Rovo matching actions. Phase 3 can invoke `mapJiraIssueToIncident` inside read-only Jira search/context resolvers and pass the resulting `Incident` records directly into `findSimilarIncidents`.
