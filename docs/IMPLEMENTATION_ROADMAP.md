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

## Phase 3: Live Jira Incident Intelligence (Read-Only) — COMPLETED

**Status:** Completed on `feat/phase-3-live-jira-intelligence` (strictly read-only using existing `read:jira-work` scope; no write permissions added).

1. **Authenticated Jira Discovery (`src/core/jira-discovery.ts`, `src/jira/jira-discovery-client.ts`):**
   - Verified `one-atlas-fgyy.atlassian.net` via `api.asUser()`: `[System] Incident` and `Security Incident` exist; `ITS-6258` (`[System] Incident`) is the sole explicit incident in the 365-day window; `MOBL` has 6 `Task`/`Epic` issues (`MOBL-57`..`MOBL-52`); 23 linked items exist in `MPLAT` (`Solutions`); `0` explicit corrective actions or incident-action links exist yet.
2. **Incident Eligibility, Corrective-Action Discovery & Live Orchestrator (`src/core/` & `src/jira/incident-client.ts`):**
   - Implemented explicit incident classification (`[System] Incident`, `Incident`, `Security Incident`, `incident` label, configurable project rules) — never classifying ordinary `Task`/`Bug` items as incidents.
   - Implemented bounded `POST /rest/api/3/search/jql` retrieval adapted to site issue types (`GET /rest/api/3/issuetype`), self-exclusion, deterministic matching, and explicit `issuelinks`/`subtasks` corrective-action discovery with conservative `Open`/`In progress`/`Completed`/`Blocked`/`Unknown` + due-date classification.
3. **Read-Only UI Kit Panels & Rovo Actions (`src/frontend/`, `src/actions/incident-actions.ts`, `manifest.yml`):**
   - Upgraded `jira:issuePanel` (Sections A–E: assessment, similar historical incidents, forgotten remediation table, evidence & limitations, honest no-match/not-eligible states) and `jira:globalPage` (bounded 365d overview + empty states).
   - Added 3 read-only (`actionVerb: GET`) Rovo actions on `remedytrace-assistant`: `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`.
4. **Tests & Remaining Limitations:**
   - Added mocked Jira integration, eligibility, corrective-action, discovery, and UI loader tests (`npx jest --runInBand`), plus `docs/live-jira/`.
   - *Remaining for Phase 4:* Live site currently contains 1 explicit incident (`ITS-6258`) and 0 corrective actions; confirmed Jira write actions (escalation creation / comment notification), sample-data seeding/cleanup, and full Reliability Debt Dashboard filters remain scoped for Phase 4+.

---

## Phase 4: Premium Product Experience & Safe Demo Mode — COMPLETED

**Status:** Completed on `feat/phase-4-premium-experience` (Vite + React + Tailwind CSS + shadcn/ui Custom UI on `jira:globalPage`; native `@forge/react` UI Kit preserved on `jira:issuePanel`; zero Jira write scopes added).

1. **Architecture Audit & ADR (`docs/ARCHITECTURE_DECISIONS.md` ADR-008):**
   - Verified Next.js `16.4.6` static export incompatibility with Forge Custom UI CSP (`7` inline scripts) and subpath/`view.createHistory()` routing; standardized Custom UI on Vite + React + TypeScript (`base: './'`) with bundled Latin Geist Sans & IBM Plex Mono fonts (`0` external requests, `0` inline scripts).
2. **7 Product Screens (`web/src/pages/`):**
   - Built Overview, Incident Intelligence, Incident Detail, Remediation Tracking, Reliability Debt, Rovo Assistant (read-only action runner), and Evaluation Laboratory (`npm run eval` synthetic metrics explicitly isolated from live site stats).
3. **Safe Demo Mode & Live Isolation (`src/core/demo-workspace.ts`, `src/core/live-workspace-service.ts`):**
   - Built deterministic, resettable Demo Mode (25 synthetic incidents, 6 repeat pairs, 5 decoys, 4 unfinished & 3 completed corrective actions) strictly isolated from `api.asUser()` Live Jira mode (`tests/demo-isolation.test.ts`).
4. **Impeccable (unslop) & Playwright Verification (`scripts/playwright-verify.mjs`, `docs/phase-4/DESIGN-AUDIT.md`):**
   - Audited desktop (`1440×900`), tablet (`768×1024`), and mobile (`390×844`) renders, fixing synthetic-prefix false matches (`fixture`/`demo` generic tokens), responsive table layouts, and `@forge/bridge` standalone isolation.
   - *Remaining for Phase 5+:* Confirmed Jira escalation/comment write actions (`write:jira-work` + confirmation `Modal`), Jira sample-data seeder/cleanup, external MCP (`rovo:mcp`), and final production Marketplace/Sharing checks.

---

## Phase 5: Bonus Layer — Rovo Agent Write Flows & Optional Rovo MCP (Target: Dec 14–16, 2026)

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
