# RemedyTrace — Final Codegeist 2026 Devpost Submission Checklist

Use this document to complete the Devpost / Codegeist 2026 submission form accurately without overstating capabilities, benchmarks, or external adoption.

---

## 1. Core Devpost Fields (Ready Copy)

### Project Name
**RemedyTrace**

### Tagline / Elevator Pitch (`<= 200 chars`)
Deterministic incident memory for Jira: matches recurring outages to earlier historical incidents, surfaces explainable evidence, and highlights unfinished postmortem corrective actions before escalation.

### Problem Statement
Engineering and SRE teams routinely write postmortem corrective actions in Jira after major outages, yet recurring incidents still strike weeks or months later because those follow-up tasks stall in backlogs or remain `Unassigned`. Manually hunting across historical Jira tickets under incident pressure is slow, and black-box LLM summaries risk hallucinating ticket keys, similarity evidence, or causes.

### Solution Overview
**RemedyTrace** runs natively inside Jira Cloud on **Atlassian Forge** (`nodejs24.x`) to give incident responders immediate, explainable incident memory:
1. **Deterministic Recurrence Matching:** Scores active Jira incidents against up to `100` eligible historical Jira issues over `365 days` using weighted multi-signal similarity (`summary`, `description`, `components` / `svc-*` label fallback, explicit technical identifiers, symptom patterns, and time decay) with transparent thresholds (`Possible: 0.36`, `Strong: 0.54`).
2. **Unfinished Corrective Action & Duplicate Escalation Protection:** Follows explicit Jira `issuelinks` and `subtasks` to expose open/unfinished or `Unassigned` remediation items, detects existing RemedyTrace escalation Tasks across page refreshes via issue links/properties/JQL, and separates escalations from remediation tracking.
3. **Confirm-First Writes Across UI & Rovo:** Commenting on unfinished corrective actions (`Notify owner` / `Add comment`) and creating duplicate-safe escalation issues require explicit user modal previews in UI (`Global Page` + `Issue Panel`) or `confirmed: true` on Rovo's Agent-only `create_escalation` action.
4. **Teamwork Graph Contextual Explorer (`Connected Context` & Incident Card):** Enriches investigation with read-only space work items, assigned/reported items, and user team memberships via `api.asUser().requestTeamworkGraph(...)` without altering matching scores or fabricating empty `Space → Team` edges.
5. **Rovo Agent, Bundled Skill & Strictly Read-Only OAuth 2.1 MCP:** Combines `remedytrace-assistant` (`5` `GET` + `1` confirm-gated `CREATE` action) and `remedytrace-triage-skill` with `RemedyTrace MCP` (`4` strictly read-only `GET` tools via OAuth 2.1).

---

## 2. Technical Implementation & Architecture

- **Platform & Runtime:** Atlassian Forge (`nodejs24.x`), `@forge/api` (`api.asUser()` only; zero `api.asApp()` calls), `@forge/resolver`, `@forge/bridge`, `@forge/react` (`jira:issuePanel`).
- **Custom UI (`jira:globalPage`):** Vite 5, React 18, TypeScript, Tailwind CSS with Jira light/dark theme adaptation (`data-color-mode`), Radix UI primitives, Lucide icons, and locally bundled fonts (`@fontsource/geist-sans`, `@fontsource/ibm-plex-mono`) producing zero inline `<script>` tags and zero external CDN calls.
- **Zero External Egress / Zero App Database:** Declares no `permissions.external` entries and zero `@forge/kvs`, `@forge/storage`, or `@forge/sql` dependencies. Confirmed eligible for Atlassian's **Runs on Atlassian** program on Forge `development` deployment (`5.10.0`).
- **Declared Forge Scopes (`manifest.yml` — `7` read/write scopes):**
  - `read:jira-work`, `write:jira-work`
  - `read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian` (zero `write:graph:*` scopes)
- **Built-in Demo & Evaluation Discipline:**
  - **Live Jira**, **Sample Data** (`remedytrace-demo` labeled fixtures with `(simulated)` chronology markers and resumable bulk load/removal), **Demo Mode** (isolated offline in-memory sandbox preventing Jira calls and substituting `<ISSUE-KEY>` in Rovo prompts), and **Evaluation** (`remedytrace-synthetic-golden-v1` + `remedytrace-adversarial-holdout-v1` vs Okapi BM25 & Keyword Jaccard).

---

## 3. Challenges & Honest Engineering Trade-Offs

1. **Precision-Safety vs. Paraphrase Recall on Adversarial Cases:** On our `60`-item / `36`-case offline adversarial hold-out suite (`remedytrace-adversarial-holdout-v1`), ungated Okapi BM25 scores higher positive recall (`75.0%` vs `56.3%`) because RemedyTrace rejects unseen paraphrases below `0.36` and loses its `0.20` service signal when `components` and `svc-*` labels are missing. RemedyTrace accepts that recall limit in exchange for `0.0%` false positives (`0` decoy FPs vs BM25 `1`, `100.0%` eligible-incident no-match accuracy vs `87.5%`) and `100.0%` non-incident eligibility gating (`classifyIncidentEligibility` vs ungated BM25 `0.0%`). *(Both benchmarks are author-created offline synthetic suites rather than uncurated customer production logs.)*
2. **Evidence Provenance Integrity (`svc-*` vs Jira `components`):** Jira Cloud sample/custom projects often use `svc-*` labels instead of native `components`. Early audits caught explanations referencing a "shared component" even when `components` was empty; we updated provenance tracking to cite `svc-*` labels explicitly alongside empty native `components`.
3. **Demo Chronology Without Backdating Jira System Fields:** Jira REST v3 assigns load-time `fields.created` timestamps. RemedyTrace appends validated `[remedytrace-demo-chronology ...]` markers strictly on `remedytrace-demo` issues, strips them before scoring, and labels simulated ages `(simulated)`.
4. **Teamwork Graph Schema & Empty Relationship Honesty:** Required `<company>_<operation>` GraphQL naming (`remedytrace_*`), verified schema fields (`jiraSpaceWorkItems`, `atlassianTeamsBySpace`, `atlassianUserInTeams`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserReportedJiraWorkItems`), recoverable page-1 preservation on transient errors, and zero fabricated `Space → Team` edges when `atlassianTeamsBySpace` returns empty.
5. **Custom UI Iframe Clipboard & Mode Switching:** Added `try/catch` + `document.execCommand('copy')` + manual-copy fallback notices for Jira Custom UI iframes, and stale-request sequence guards (`latestRequestIdRef` + `snapshot.mode === mode`) so switching to Demo Mode never flashes live `MOBL-*` keys into Ask Rovo prompt examples.

---

## 4. Links, Privacy & Installation References

- **GitHub Repository:** `https://github.com/jacobjerryarackal/remedytrace` (`main` at `4ef6e6f`)
- **Public Privacy Policy:** [`PRIVACY.md`](../PRIVACY.md) (`Last Updated: December 15, 2026`)
- **Support Contact:** `jacobjerryarackal123@gmail.com`
- **Judge Installation & Testing Guide:** [`docs/JUDGE_TESTING.md`](../docs/JUDGE_TESTING.md)
- **External MCP Client Setup Guide (`OAuth 2.1`):** [`docs/MCP_SETUP.md`](../docs/MCP_SETUP.md)

**Judge Consent & Preview Disclosures:**
- **Organization Administrator Consent:** Required at installation time for the `5` `read:graph:*` Teamwork Graph scopes alongside `read:jira-work` and `write:jira-work`.
- **Site/Org Admin Opt-In for MCP:** External `rovo:mcp` tools are disabled by default and enabled per site under `admin.atlassian.com → Apps → Sites → <your Jira Cloud site> → Connected apps → RemedyTrace`, followed by in-Jira user consent and OAuth 2.1 authorization.
- **Graceful Degradation:** Teamwork Graph, `rovo:skill`, and `rovo:mcp` are Atlassian **Preview** / tenant-dependent features. If unapproved or unavailable on a test site, RemedyTrace's deterministic Jira REST matching, remediation tracking, Global Page, and Issue Panel remain operational.
- **External Clean-Site Disclosure:** Verified cleanly on maintainer Jira Cloud tenants (`it-team-usiakl4c.atlassian.net` Prod `3.0.0` and `one-atlas-fgyy.atlassian.net` Dev `5.10.0`); independent clean-site third-party installation outside maintainer test sites has not yet been executed.
- **Secret Hygiene:** Do **not** paste signed Developer Console installation URLs, tokens, or credentials into public Git commits—enter the private Developer Console install URL only in Devpost's designated judge testing instructions field if requested.

---

## 5. Bonus-Track Alignment (Strictly Grounded)

- **Best Use of Teamwork Graph:** Uses `api.asUser().requestTeamworkGraph(...)` with all `5` read-only `read:graph:*` scopes across `5` schema-verified GraphQL queries, `$after` cursor pagination (`<= 25`), interactive graph exploration (`/connected-context?space=...`), Incident Detail Teamwork Graph context cards separated from matching scores, and zero fabricated edges.
- **Best Rovo / AI Apps:** Implements a dedicated `rovo:agent` (`remedytrace-assistant` with `5` `GET` actions + confirmation-gated `create_escalation` `CREATE` action), bundled `rovo:skill` (`remedytrace-triage-skill`), and OAuth 2.1 `rovo:mcp` server (`RemedyTrace MCP`, `4` strictly read-only `GET` tools with writes excluded).

---

## 6. Final Pre-Submission Sign-Off Checklist

- [ ] **Production Release Alignment:** Decide whether to promote `main` (`4ef6e6f`) from `production` (`v3.0.0`, `2026-12-12`) so judges using the Production sharing link see Phases 1–4 (`Evaluation` adversarial hold-out, `Incident Detail` Teamwork Graph context card, `Overview` orientation, and `Assistant` Demo Mode `<ISSUE-KEY>` isolation). *(Test Dev `5.10.0` in **Brave normal window** `https://one-atlas-fgyy.atlassian.net`; test/record Prod in **Chrome Incognito** `https://it-team-usiakl4c.atlassian.net`.)*
- [ ] **Record Demo Video (`4:00 – 4:30`):** Follow [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) strictly read-only (`SAM1-34` → `SAM1-15` → `SAM1-39` → `SAM1-43`) and upload to Devpost.
- [ ] **Capture Fresh Screenshots:** Capture crisp Desktop screenshots from Jira Global Page / Issue Panel (Overview, Side-by-Side Detail + Incident TWG card, Existing Escalation `SAM1-43`, Connected Context graph, Assistant + Ask Rovo response, Evaluation hold-out comparison) without exposing signed install links or personal browser bars.
- [ ] **Verify Developer Console Distribution:** Confirm App `687cc33d-db4b-4248-87f0-9b91191d3b62` → Distribution shows *Sharing with anyone*, Jira enabled, Privacy Policy URL pointing to `PRIVACY.md` on `main`, and support contact `jacobjerryarackal123@gmail.com`.
- [ ] **Complete Devpost Form Fields:** Enter title, tagline, narrative sections from Sections 1–4 above, Built With tags (`atlassian-forge`, `jira`, `rovo`, `mcp`, `teamwork-graph`, `react`, `typescript`), bonus-track selections, GitHub URL (`https://github.com/jacobjerryarackal/remedytrace`), video URL, screenshots, and private judge install instructions.
- [ ] **Final Automated Sanity Verification:** Confirm `npm run typecheck`, `npx jest --runInBand` (`33` suites / `163` tests), `npm run eval`, `npm run build`, `node scripts/playwright-verify.mjs`, `forge lint --non-interactive`, and `git diff --check` all pass on the submitted commit.
