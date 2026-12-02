# RemedyTrace — Implementation Roadmap (Phase 1 to Submission)

**Target Deadline:** December 22, 2026, 12:00 PM PST (~1:30 AM IST Dec 23)  
**Freeze & Judge-Test Target:** December 18, 2026  
**Judging Window:** January 5 – February 3, 2027

> **Rule:** Phase 1 begins **only after** the user approves the Phase 0 decisions in `docs/ARCHITECTURE_DECISIONS.md` (specifically ADR-001 UI stack, Node.js 24 LTS alignment, and dashboard module scope).

---

## Phase 1: Day-1 Platform Spikes & Skeleton (Target: Dec 2–3, 2026)

**Goal:** Prove every Forge runtime, Rovo, and Jira API assumption on a real demo site before writing product features.

1. **Environment Alignment:**
   - Install/switch local Node.js to **Node 24.x LTS** (matching Forge `nodejs24.x` runtime and Forge CLI `16.0.0`).
   - Run `forge site provision` to spin up a clean Atlassian developer demo site and confirm Rovo Chat availability.
2. **Hello-World Forge App + Rovo Spike:**
   - Scaffold Forge project in `d:\AI\remedytrace` (`manifest.yml` with `runtime: name: nodejs24.x`, UI Kit or approved frontend, `jira:issuePanel`, `jira:projectPage`, `rovo:agent`, `action`).
   - Deploy (`forge deploy`) and install (`forge install --demo-site`).
   - Verify:
     - `jira:issuePanel` renders on an issue.
     - `POST /rest/api/3/search/jql` works `asUser()` with `read:jira-work`.
     - Hello-world `rovo:agent` appears in **Browse agents** inside Rovo Chat.
   - Generate Developer Console `Sharing` install link and test installing on a second clean site/account.
3. **Exit Criteria:** Working deployed skeleton, verified manifest (`forge lint` zero errors), verified `asUser()` Jira query, and verified Rovo Agent visibility.

---

## Phase 2: Deterministic Matching Core, Sample Data & Evaluation Harness (Target: Dec 4–7, 2026)

**Goal:** Build and test all domain logic before building final UI (`SPEC.md` §16.2).

1. **Configuration & Types (`src/config.ts`, `src/domain/types.ts`):**
   - Centralize issue type names, fallback labels (`incident`, `corrective-action`, `svc-<name>`), feature weights, confidence tier thresholds (`Strong`, `Possible`, `No strong match`), and overdue threshold (e.g., 30 days).
2. **Pure Matching & Remediation Engine (`src/domain/`):**
   - Text normalization, stopword removal, error-code/exception token boosting (`src/domain/text.ts`).
   - Weighted similarity scoring: service/component match, shared labels, BM25/TF-IDF cosine similarity, and existing `issuelinks` (`src/domain/matcher.ts`).
   - Plain-English evidence generator + corrective action status/overdue/owner correlator (`src/domain/remediation.ts`).
   - Comprehensive unit test suite (all 6 repeat pairs rank top-2; 5 decoys never marked `Strong`; edge cases for empty/unassigned/completed fixes).
3. **Deterministic Sample Corpus & Evaluation (`npm run eval`):**
   - Build canonical 25-incident dataset (5 realistic services: `checkout-api`, `auth-service`, `payments-gateway`, `search-indexer`, `notifications`; 6 true repeat pairs; 5 lookalike decoys; 4 unfinished corrective actions incl. 1 unassigned and 1 aged 90+ days; 3 completed fixes).
   - Implement `npm run eval` comparing keyword-only baseline vs RemedyTrace matcher (precision, recall, top-2 accuracy) and recording timed retrieval benchmarks.
4. **Exit Criteria:** 100% unit tests passing + `npm run eval` producing verified real baseline vs RemedyTrace metrics.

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
