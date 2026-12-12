# RemedyTrace

**Deterministic incident memory for Jira:** When a new incident appears in Jira, RemedyTrace identifies the earlier historical incident it resembles, explains the weighted evidence behind that resemblance, and surfaces any explicitly linked corrective actions that remain unfinished.

---

## Core Value Proposition

Recurring outages often happen not because teams failed to write postmortem action items, but because those corrective actions stalled in backlog queues. Instead of relying on opaque LLM guesses or manual JQL searches, RemedyTrace applies deterministic multi-signal scoring (`0.00–1.00`) across Jira components, technical identifiers, symptom patterns, labels, and descriptions, then inspects **explicit Jira issue links and subtasks** (`issuelinks` / `subtasks`) to highlight unfinished or unassigned remediation before a failure repeats.

---

## Main Features

- **Focused Overview (`jira:globalPage`):** Leads with a 3-stage focal progression (**Current incident → Matched earlier incident → Linked corrective action** showing owner/`Unassigned`, status, days open, and weighted signals), backed by a compact list of remaining matches.
- **Side-by-Side Comparison, Confirm-First Global Remediation & Evidence Highlighting:** Displays current and historical incidents side by side with shared evidence terms highlighted, raw score, feature weights, confirm-first **Notify owner** (Jira comment) and **Create escalation issue** modals, duplicate-escalation protection, Demo Mode read-only enforcement, and direct navigation to **Connected Context** (`/connected-context?space=...`).
- **Unified Remediation View:** Combines corrective-action filtering (status, overdue, text search, service dropdown) with transparent sorting by **Recurrence evidence** (linked later matches), **Age open**, and **Status**, responsive across desktop, tablet, and mobile.
- **Connected Context (`feat/teamwork-graph` — Development `5.7.0`):** Optional Teamwork Graph explorer (`jira:globalPage` `/connected-context?space=...`) executing strictly via `api.asUser().requestTeamworkGraph(...)` across curated queries (`jiraSpaceWorkItems`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserReportedJiraWorkItems`, `atlassianUserInTeams`, `atlassianTeamsBySpace`, `first <= 25` cursor pagination), featuring an interactive Relationship Explorer, node/team expansion, inline page-1 preservation + Retry on transient `403`/network failures, explicit separation from Jira REST incident matching, and zero fabricated `Space -> Team` edges when `atlassianTeamsBySpace` returns empty.
- **Native Jira Issue Panel (`jira:issuePanel`):** Built with Forge UI Kit (`@forge/react`), showing matched precedent, signal weights, days open on linked corrective actions, unfinished warnings, confirm-first **Add comment** and **Create escalation issue** actions (with persistent discovery of existing escalations), permission-denied / no-match states, and an **Open full view** deep link.
- **Rovo Assistant (`rovo:agent`) & Skill (`rovo:skill`):** Exposes **5** strictly read-only (`actionVerb: GET`) actions (`get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`) plus **1** confirmation-gated `CREATE` action (`create_escalation`, requiring `confirmed: true` after explicit user review and duplicate prevention), orchestrated by `remedytrace-triage-skill` (`rovo:skill`, Preview) with structured lookup failure reporting (`ISSUE_NOT_FOUND`, `INVALID_ISSUE_KEY`, `PERMISSION_DENIED`).
- **Atlassian Rovo MCP Server (`rovo:mcp`):** Declares `RemedyTrace MCP` (`app.rovo.tag: remtrace`) exposing **4** strictly read-only (`actionVerb: GET`) tools (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`), excluding `get_foundation_status` and all Jira write operations. See [docs/MCP_SETUP.md](docs/MCP_SETUP.md).
- **Isolated Demo Mode & Resumable Jira Sample Loader:** Switch offline anytime into **Demo Mode** (`DEMO DATA` banner, zero Jira calls), or load/remove the 25-incident + 7-action dataset into a chosen Jira project across 5 confirmation-gated, idempotent, bulk-API batches (`POST /rest/api/3/issue/bulk`) with HTTP 429 backoff.

---

## Architecture

```mermaid
flowchart TB
  subgraph JiraUI["Jira Cloud Surfaces & Integrations"]
    GP["Custom UI Global Page (Vite + React + Tailwind)"]
    IP["Native UI Kit Issue Panel (@forge/react, Confirm-First Writes)"]
    ROVO["Ask Rovo (RemedyTrace Assistant + remedytrace-triage-skill Preview)"]
    MCP["RemedyTrace MCP (rovo:mcp Preview — 4 GET Tools Only)"]
  end

  subgraph ForgeBackend["Atlassian Forge Runtime (nodejs24.x)"]
    RES["health-resolver (Workspace, Analysis, Connected Context, Confirm-First Writes, Sample Steps)"]
    ACT["Rovo Actions (5 Read-Only GET + Confirm-Gated create_escalation CREATE on Agent Only)"]
    CORE["Deterministic Core Engine (src/core/ — Pure TypeScript)"]
    JCLIENT["Jira REST v3 Clients (api.asUser + HTTP 429 Backoff)"]
  end

  subgraph JiraCloud["Atlassian Jira Cloud REST API v3 & Teamwork Graph"]
    READ["Search JQL, Issue/Link/Type Metadata, Issue Properties (read:jira-work)"]
    WRITE["Confirm-First Comments, Escalation Issues & Links, Sample Bulk Data (write:jira-work)"]
    TWG["Teamwork Graph Preview GraphQL (api.asUser, 5 read:graph:* scopes on feat/teamwork-graph)"]
  end

  GP --> RES
  IP --> RES
  ROVO --> ACT
  MCP --> ACT
  RES --> CORE
  ACT --> CORE
  RES --> JCLIENT
  RES --> TWG
  ACT --> JCLIENT
  JCLIENT --> READ
  JCLIENT --> WRITE
```

### Security & Permissions Guarantee
- **Declared Forge Scopes (`manifest.yml`):**
  - `main` / Production (`2.5.0`): strictly `read:jira-work` and `write:jira-work` (Jira Site Administrator consent).
  - `feat/teamwork-graph` / Development (`5.7.0`): adds 5 read-only Teamwork Graph scopes (`read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian`) via `api.asUser().requestTeamworkGraph(...)` (`write:graph:*` absent), which require **Organization Administrator** consent at installation or major-version upgrade.
- **Zero External Egress / External DB:** No `permissions.external` declarations, no `@forge/kvs` / `@forge/storage` database copies, and zero outbound external `fetch` calls.
- **Confirmation-Gated Writes & Demo Isolation:** Live matching, Connected Context, `RemedyTrace MCP` (`rovo:mcp`, 4 `GET` tools), and the 5 `GET` actions on Rovo Assistant (`rovo:agent`) strictly perform read-only lookups via `api.asUser()`. Demo Mode is strictly read-only on both UI and client bridges. Posting comments, loading/removing `remedytrace-demo` sample records, and creating escalation issues require explicit confirmation—via UI confirmation modals (Global Page Incident Detail and Jira Issue Panel) or explicit `confirmed: true` on Rovo's Agent-only `create_escalation` (`CREATE`) action—with server-side validation and duplicate guards.

---

## Technology Stack

- **Platform:** Atlassian Forge (`nodejs24.x` runtime, `@forge/api`, `@forge/resolver`, `@forge/bridge`, `@forge/react`)
- **Frontend (`jira:globalPage`):** Vite 5, React 18, TypeScript, Tailwind CSS (with Jira `data-color-mode` light/dark CSS token adaptation), Radix UI primitives, Lucide icons, bundled `@fontsource/geist-sans` and `@fontsource/ibm-plex-mono`
- **Issue Panel (`jira:issuePanel`):** Native Forge UI Kit (`@forge/react`)
- **Testing & QA:** Jest (`ts-jest`), Playwright (`playwright-core`), Forge CLI linter (`forge lint`), offline evaluation harness (`npm run eval`)

---

## Screenshots (Built Custom UI Preview)

> **Note:** Captures below were rendered by the Playwright verification suite against the built production `web/dist` Custom UI (`1440×900` desktop, `768×1024` tablet, `390×844` mobile, and dark theme emulation) with synthetic sample-workspace payloads. Live Atlassian Jira Cloud issue-panel usage is documented in [docs/JUDGE_TESTING.md](docs/JUDGE_TESTING.md).

| Overview (Sample Data Banner & Top Match) | Side-by-Side Comparison & Signal Weights |
|---|---|
| ![Overview](docs/screenshots/sample-unfinished-action-desktop.png) | ![Detail](docs/screenshots/sample-strong-match-desktop.png) |

| Remediation Desktop (`1440×900`) | Dark Mode (`data-color-mode="dark"`) |
|---|---|
| ![Remediation Desktop](docs/screenshots/remediation-desktop.png) | ![Overview Dark](docs/screenshots/overview-dark-desktop.png) |

| Tablet Remediation (`768×1024`) | Mobile Overview (`390×844`) |
|---|---|
| ![Remediation Tablet](docs/screenshots/remediation-tablet.png) | ![Mobile Overview](docs/screenshots/sample-overview-mobile.png) |

---

## Installation & Development

### Prerequisites & Administrator Consent
- Node.js 24.x (matching Forge `nodejs24.x` runtime) and npm
- Atlassian Forge CLI (`npm install -g @forge/cli`, authenticated via `forge login`)
- A Jira Cloud test site where you hold:
  - **Organization Administrator** consent (required on `feat/teamwork-graph` / Development `5.7.0` at install or upgrade time for the five `read:graph:*` Teamwork Graph scopes; a **Jira Site Administrator** alone suffices only for `read:jira-work` + `write:jira-work`, such as Production `2.5.0`).
  - **Project Jira permissions** for interactive user workflows (`api.asUser()`): **Browse Projects** to read issues, plus **Create Issues**, **Link Issues**, **Add Comments**, **Transition Issues**, and **Delete Issues** in the target project if testing confirm-first escalation writes or **Load sample incidents** / **Remove sample data**.
- **Optional Rovo & External MCP Setup (`rovo:mcp`, `rovo:skill` Preview):**
  - Rovo Agent (`remedytrace-assistant`) and `remedytrace-triage-skill` (`rovo:skill`, Preview) require Rovo to be enabled on your Jira Cloud tenant.
  - External MCP tool access (`rovo:mcp`, Preview) is disabled by default per site: a Site/Organization Administrator must opt in under **Atlassian Administration -> Apps -> Sites -> `<site>` -> Connected apps -> RemedyTrace** to enable the 4 read-only `GET` tools, and connecting users authorize via **OAuth 2.1** (after opening RemedyTrace once inside Jira to record `api.asUser()` user consent; see [docs/MCP_SETUP.md](docs/MCP_SETUP.md)).
- **Preview Feature Dependencies & Fallback:** `rovo:mcp`, `rovo:skill`, and Teamwork Graph (`read:graph:*`) rely on Atlassian Forge **Preview** features and admin/tenant opt-in. If any of those Preview features or Organization Admin graph consents are unavailable on a site, RemedyTrace's deterministic Jira REST incident matching, corrective-action detection, Global Page, and Jira Issue Panel remain fully operational.

### Local Commands

```bash
# Install backend and frontend dependencies
npm install
npm --prefix web install

# Type-check backend and frontend
npm run typecheck
npx tsc -p web/tsconfig.json --noEmit

# Run unit & integration test suites
npx jest --runInBand

# Run deterministic offline evaluation benchmark
npm run eval

# Build production Custom UI bundle + verify TypeScript emit
npm run build

# Validate Forge manifest
forge lint

# Run Playwright visual & responsive verification against web/dist
node scripts/playwright-verify.mjs
```

### Forge Deployment (Maintainers)

```bash
# Deploy to development or production
forge deploy -e production --non-interactive

# Upgrade installation if manifest scopes change
forge install --upgrade
```

For fresh Jira Cloud site judge setup, see **[docs/JUDGE_TESTING.md](docs/JUDGE_TESTING.md)**.

---

## Evaluation Methodology & Limitations

- **Benchmark Dataset:** `remedytrace-synthetic-golden-v1` — 25 curated synthetic incidents across 5 services containing **6 true repeat pairs**, **5 lookalike decoys** (shared service or generic terms with distinct root causes), and **4 negative edge cases** (sparse ticket, generic boilerplate, unrelated disk watermark, unrelated GraphQL error).
- **Leakage Guard:** `toRuntimeIncident()` strips ground-truth labels and roles before executing either RemedyTrace (`2.0.0`) or the keyword Jaccard baseline (`baseline-keyword-jaccard-1.0.0`).
- **Observed Synthetic Regression Results (`npm run eval`):**

| Metric | Engine (`2.0.0`) | Keyword Baseline | Delta |
|---|---|---|---|
| **Precision@1** (synthetic) | `100.0%` | `33.3%` | `+66.7pp` |
| **Recall** (synthetic) | `100.0%` | `33.3%` | `+66.7pp` |
| **False-Positive Rate** (synthetic) | `0.0%` | `0.0%` | `+0.0pp` |
| **Top-1 Retrieval Accuracy** (synthetic) | `100.0%` | `33.3%` | `+66.7pp` |
| **No-Match Accuracy** (synthetic) | `100.0%` | `100.0%` | `+0.0pp` |
| **Decoy False Positives** (synthetic) | `0` | `0` | `0` |

- **Evaluation Limitations:**
  - **Hold-out evaluation status:** **Pending.** No separate real-world or uncurated hold-out dataset exists yet; the metrics above measure regression stability on curated synthetic fixtures rather than production generalization.
  - **Bounded Jira window:** Live site searches are capped at 100 historical issues (`4 × 25`) over the last 365 days.

---

## Teamwork Graph Scope & Bonus Trade-Off Note

- **Branch / Environment Scope Split:** On `feat/teamwork-graph` (Development **`5.7.0`**, see [docs/TEAMWORK_GRAPH_FEASIBILITY.md](docs/TEAMWORK_GRAPH_FEASIBILITY.md)), RemedyTrace retains Teamwork Graph (`requestTeamworkGraph` + Connected Context with the five `read:graph:*` scopes requiring **Organization Administrator** consent), confirmation-gated `create_escalation` (`rovo:agent`), `remedytrace-triage-skill` (`rovo:skill` Preview), and the 4-tool read-only `RemedyTrace MCP` (`rovo:mcp` Preview). Existing Production (`main`, **`2.5.0`**) remains at the pre-promotion baseline (`read:jira-work` and `write:jira-work` only) until promoted.
- **Zero Substitution:** Even on `feat/teamwork-graph`, deterministic Jira REST v3 matching, Rovo actions, and MCP tools do not depend on Teamwork Graph and remain fully operational if Teamwork Graph scopes are ungranted or unavailable.

---

## Privacy Policy & Support

See [PRIVACY.md](PRIVACY.md) for RemedyTrace's public privacy policy covering Jira REST API and Teamwork Graph data access (`api.asUser()`), zero app database/browser storage, confirmation-gated writes, Rovo/MCP data handling, Forge operational logging, and developer support contact ([jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)).

---

## Attribution

- UI engineering principles, antipattern detection, and multi-viewport craft reviews used **Impeccable** (formerly **unslop**, Apache 2.0 License, by Paul Bakaus): [impeccable.style](https://impeccable.style) · [github.com/pbakaus/impeccable](https://github.com/pbakaus/impeccable)
- Accessible button, badge, input, and tab primitives follow the **shadcn/ui** component architecture (MIT License): [ui.shadcn.com](https://ui.shadcn.com)
