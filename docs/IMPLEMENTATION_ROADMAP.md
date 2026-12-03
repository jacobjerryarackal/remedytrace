# RemedyTrace — Implementation Roadmap (Phase 1 to Submission)

**Target Deadline:** December 22, 2026, 12:00 PM PST (~1:30 AM IST Dec 23)  
**Freeze & Judge-Test Target:** December 18, 2026  
**Judging Window:** January 5 – February 3, 2027

> **Rule:** Phase 1 begins **only after** the user approves the Phase 0 decisions in `docs/ARCHITECTURE_DECISIONS.md` (specifically ADR-001 UI stack, Node.js 24 LTS alignment, and dashboard module scope).

---

## Phase 1: Day-1 Platform Spikes & Skeleton — COMPLETED

**Status:** Completed and verified on `feat/phase-1-foundation` (commit `fe3d16d`, development version `3.1.0` on `one-atlas-fgyy.atlassian.net`).

1. **Runtime & Environment Alignment:**
   - Verified Node.js `24.x` (`nodejs24.x`) Forge runtime, UI Kit `@forge/react` native rendering, and Forge CLI `forge lint`.
2. **Verified Forge Modules & Read-Only Jira Proof:**
   - Implemented `jira:globalPage` (`remedytrace-global-page`), `jira:issuePanel` (`remedytrace-issue-panel`), and `rovo:agent` (`remedytrace-assistant`) with read-only action `get_foundation_status`.
   - Verified `asUser()` pagination against `POST /rest/api/3/search/jql` with bounded JQL (`created >= -365d ORDER BY created DESC`), `read:jira-work` scope, and unit tests in `tests/jira-search.test.ts` and `tests/foundation-status.test.ts`.
   - Verified global page, issue panel (`MOBL-57`), Rovo agent action, and Forge logs in development.

---

## Phase 2: Deterministic Incident Intelligence Engine & Evaluation — COMPLETED

**Status:** Completed on `feat/phase-2-incident-engine` (pure TypeScript core isolated under `src/core/incident-intelligence/`, zero Forge imports or external network/LLM calls).

1. **Canonical Models, Configuration & Jira Adapter (`types.ts`, `config.ts`, `jira-adapter.ts`):**
   - Defined `Incident`, `IncidentMetadata`, `IncidentEvidence`, `SimilarityResult`, `SimilarityExplanation`, `MatchingConfig`, `EvaluationCase`, and `EvaluationResult`.
   - Built read-only `INCIDENT_JIRA_SEARCH_FIELDS` (adding `description` and `project` under existing `read:jira-work` scope) and recursive Atlassian Document Format (`extractAdfPlainText`) normalization.
2. **Deterministic Matching & Explainability (`text.ts`, `matcher.ts`):**
   - Implemented URL/whitespace normalization, generic operational boilerplate filtering, `COMPOUND_TECH_REGEX` identifier preservation, 11 `SYMPTOM_PATTERNS`, and corpus IDF + sublinear TF-IDF cosine scoring.
   - Added weighted multi-signal fusion (`summary`, `description`, `components` + `svc-*` fallback, `technicalTerms`, `symptoms`, specific `labels`, `linkedIssueKeys`, `issueType` compatibility, mechanism-divergence penalty, `nonComponentContentEvidence` safety guard, and deterministic 4-level tie-breaking).
3. **Golden Synthetic Dataset, Baseline & Evaluation CLI (`dataset.ts`, `baseline.ts`, `evaluator.ts`, `npm run eval`):**
   - Built `remedytrace-synthetic-golden-v1` (25 clearly marked synthetic fixtures: 6 true repeat pairs, 5 lookalike decoys, and 8 unrelated/sparse/generic-vocabulary controls) with `toRuntimeIncident()` ground-truth isolation.
   - Evaluated `Engine 2.0.0` vs `baseline-keyword-jaccard-1.0.0` (`Precision@1: 100.0% vs 33.3%`, `Recall: 100.0% vs 33.3%`, `FPR: 0.0%`, `Decoy False Positives: 0`).
4. **Tests & Documentation:**
   - Added Jest tests (`tests/core-isolation.test.ts`, `tests/incident-text.test.ts`, `tests/incident-jira-adapter.test.ts`, `tests/incident-matcher.test.ts`, `tests/incident-evaluation.test.ts`).
   - Documented architecture, algorithm, dataset, and evaluation results in `docs/incident-intelligence/`.
   - *Note:* Live Jira matching integration, corrective-action correlation, sample-data seeding, and UI wiring remain scoped for Phase 3.

---

## Phase 3: Jira Integration, Sample Data Loader & F1/F2 Issue Panel (Target: Dec 8–11, 2026)

**Goal:** Deliver the signature end-to-end Jira workflow (`SPEC.md` §8 F1 & F2).

1. **Jira Data Layer (`src/jira/`):**
   - Bounded `POST /rest/api/3/search/jql` pagination with explicit `fields`, ADF description text extraction, and `issuelinks` + corrective-action status resolution.
   - Confirmed write helpers (`POST /rest/api/3/issue/{key}/comment`, `POST /rest/api/3/issue`, `POST /rest/api/3/issueLink`).
   - Idempotent in-app **Load Sample Data** & **Clean Up Sample Data** backend functions (supporting both native `"Incident"`/`"Corrective Action"` issue types and label fallbacks on empty sites, and handling JQL index lag).
2. **F1 Incident Memory & F2 Forgotten Remediation UI (`jira:issuePanel`):**
   - Build per `DESIGN.md` §5.1: warning `SectionMessage` -> ranked matches with tier `Lozenge` & root-cause snippet -> "Why it matched" evidence list -> Corrective actions table -> confirmation `Modal` before any write.
   - Handle loading (`Spinner`), empty ("No strong match" + compared count/evidence), error (`SectionMessage` + Retry), and non-incident states cleanly.
3. **UI Review Loop (`DESIGN.md` §9):**
   - Screenshot empty, loading, populated, and error states inside live Jira; compare visually against native Jira; fix any `DESIGN.md` §2 violations.
4. **Exit Criteria:** Judges can open a seeded recurring incident, see the match + unfinished fix + evidence, and execute a confirmed escalation/comment written to Jira.

---

## Phase 4: F3 Reliability Debt Dashboard (Target: Dec 12–13, 2026)

**Goal:** Deliver the manager/SRE overview and judge demo controls (`SPEC.md` §8 F3).

1. **Dashboard Aggregator (`src/resolvers/dashboard.ts`):**
   - Reconcile open corrective actions, overdue counts, services with repeat incidents, and recurrence evidence counts across Jira issues (verifiable 1:1 against human-run JQL).
2. **Dashboard UI (`jira:projectPage` / `jira:globalPage`):**
   - Plain summary counts linking to filtered views, expandable `DynamicTable` sorted by later-incident recurrence evidence, optional single `BarChart` (open actions by service), and **Load Sample Data** / **Reset Sample Data** confirmation controls.
3. **UI Review Loop (`DESIGN.md` §9):** Verify JQL reconciliation and native Jira styling across all states.
4. **Exit Criteria:** Dashboard counts match manual JQL searches 1:1; sample data lifecycle works cleanly on an empty site.

---

## Phase 5: Bonus Layer — Rovo Agent & Optional Rovo MCP (Target: Dec 14–16, 2026)

**Goal:** Add the conversational and MCP layers without breaking non-Rovo sites (`SPEC.md` §5.3, §9, §10).

1. **Best Agents (`rovo:agent` + `action`):**
   - Implement the 5 actions (`find_similar_incidents`, `get_open_corrective_actions`, `get_remediation_summary`, `draft_escalation`, confirmed `create_escalation`).
   - Author strict factual prompt rules (`DESIGN.md` §5.3: one-sentence answer + issue keys + status, cite evidence, never invent incidents, say "no strong match" when true).
   - Verify agent behavior in Rovo Chat across all 5 actions.
2. **Best Atlassian MCP App (`rovo:mcp`, secondary bonus if green):**
   - Add `app.rovo` metadata (`tag`, `description`, `keywords`) for Jan 5, 2027 compliance.
   - Expose the 4 read-only actions via `rovo:mcp` (excluding write actions).
   - Test both inside Rovo Studio and via an external MCP client after enabling the app in Connected Apps.
3. **Exit Criteria:** Both Rovo Agent and `rovo:mcp` tools verified against live Jira data; core F1–F3 confirmed unaffected on sites without Rovo.

---

## Phase 6: Hardening, Judge Verification & Submission (Target: Dec 17–22, 2026)

**Goal:** Complete end-to-end verification and ship before the Dec 18 freeze and Dec 22 deadline.

1. **Production Deployment & Fresh-Account Test (By Dec 18):**
   - Run `forge lint`, `npm test`, `npm run eval`, `forge eligibility` (Runs on Atlassian check).
   - `forge deploy -e production` and enable **Sharing** in Developer Console (keep judge-link app unlicensed per ADR-006).
   - Fresh-account / empty-site install test via the public installation link (both with Rovo and without Rovo).
2. **Documentation & Demo Deliverables (Dec 19–21):**
   - Update `README.md` with install link, judge quickstart, sample-data loading/cleanup steps, Rovo/MCP admin toggle instructions, and JQL reconciliation queries.
   - Record <5-minute demo video following `SPEC.md` §15 storyboard using real `npm run eval` numbers.
   - Finalize Devpost submission text, category, and bonus explanations.
3. **Final Submission:** Submit well before **December 22, 2026, 12:00 PM PST**.
