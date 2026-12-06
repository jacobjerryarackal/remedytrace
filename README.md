# RemedyTrace

**Deterministic incident memory for Jira:** When a new incident appears in Jira, RemedyTrace identifies the earlier historical incident it resembles, explains the weighted evidence behind that resemblance, and surfaces any explicitly linked corrective actions that remain unfinished.

---

## Core Value Proposition

Recurring outages often happen not because teams failed to write postmortem action items, but because those corrective actions stalled in backlog queues. Instead of relying on opaque LLM guesses or manual JQL searches, RemedyTrace applies deterministic multi-signal scoring (`0.00–1.00`) across Jira components, technical identifiers, symptom patterns, labels, and descriptions, then inspects **explicit Jira issue links and subtasks** (`issuelinks` / `subtasks`) to highlight unfinished or unassigned remediation before a failure repeats.

---

## Main Features

- **Focused Overview (`jira:globalPage`):** Leads with a 3-stage focal progression (**Current incident → Matched earlier incident → Linked corrective action** showing owner/`Unassigned`, status, days open, and weighted signals), backed by a compact list of remaining matches.
- **Side-by-Side Comparison & Highlighting:** Displays current and historical incidents side by side with shared evidence terms highlighted in summaries and descriptions, alongside raw score, exact feature weights, and weighted contributions.
- **Unified Remediation View:** Combines corrective-action filtering (status, overdue, text search, service dropdown) with transparent sorting by **Recurrence evidence** (linked later matches), **Age open**, and **Status**, responsive across desktop, tablet, and mobile.
- **Native Jira Issue Panel (`jira:issuePanel`):** Built with Forge UI Kit (`@forge/react`), showing matched precedent, signal weights, days open on linked corrective actions, unfinished warnings, confirm-first **Add comment** and **Create escalation issue** actions (with persistent discovery of existing escalations), permission-denied / no-match states, and an **Open full view** deep link.
- **Read-Only Rovo Assistant (`rovo:agent`):** Exposes **5** strictly read-only (`actionVerb: GET`) actions (`get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`) with structured lookup failure reporting (`ISSUE_NOT_FOUND`, `INVALID_ISSUE_KEY`, `PERMISSION_DENIED`) separate from confirmation-gated Jira UI writes.
- **Atlassian Rovo MCP Server (`rovo:mcp`):** Declares `RemedyTrace MCP` (`app.rovo.tag: remtrace`) exposing **4** strictly read-only (`actionVerb: GET`) tools (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`), excluding `get_foundation_status` and all Jira write operations. See [docs/MCP_SETUP.md](docs/MCP_SETUP.md).
- **Isolated Demo Mode & Resumable Jira Sample Loader:** Switch offline anytime into **Demo Mode** (`DEMO DATA` banner, zero Jira calls), or load/remove the 25-incident + 7-action dataset into a chosen Jira project across 5 confirmation-gated, idempotent, bulk-API batches (`POST /rest/api/3/issue/bulk`) with HTTP 429 backoff.

---

## Architecture

```mermaid
flowchart TB
  subgraph JiraUI["Jira Cloud Surfaces & Integrations"]
    GP["Custom UI Global Page (Vite + React + Tailwind)"]
    IP["Native UI Kit Issue Panel (@forge/react, Confirm-First Writes)"]
    ROVO["Ask Rovo (RemedyTrace Assistant)"]
    MCP["RemedyTrace MCP (rovo:mcp — 4 GET Tools)"]
  end

  subgraph ForgeBackend["Atlassian Forge Runtime (nodejs24.x)"]
    RES["health-resolver (Workspace, Analysis, Confirm-First Writes, Sample Steps)"]
    ACT["5 Read-Only Rovo Actions (actionVerb: GET)"]
    CORE["Deterministic Core Engine (src/core/ — Pure TypeScript)"]
    JCLIENT["Jira REST v3 Clients (api.asUser + HTTP 429 Backoff)"]
  end

  subgraph JiraCloud["Atlassian Jira Cloud REST API v3"]
    READ["Search JQL, Issue/Link/Type Metadata, Issue Properties (read:jira-work)"]
    WRITE["Confirm-First Comments, Escalation Issues & Links, Sample Bulk Data (write:jira-work)"]
  end

  GP --> RES
  IP --> RES
  ROVO --> ACT
  MCP --> ACT
  RES --> CORE
  ACT --> CORE
  RES --> JCLIENT
  ACT --> JCLIENT
  JCLIENT --> READ
  JCLIENT --> WRITE
```

### Security & Permissions Guarantee
- **Declared Forge Scopes (`manifest.yml`):** Strictly `read:jira-work` and `write:jira-work`.
- **Zero External Egress / External DB:** No `permissions.external` declarations, no `@forge/kvs` / `@forge/storage` database copies, and zero outbound external `fetch` calls.
- **Confirmation-Gated Writes:** Live matching, Rovo Assistant (`rovo:agent`), and `RemedyTrace MCP` (`rovo:mcp`) strictly perform read-only `GET` Jira lookups via `api.asUser()`. Posting comments, creating escalation issues, or loading/removing `remedytrace-demo` sample records are restricted to Jira UI confirmation modals with server-side validation and duplicate guards.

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

### Prerequisites
- Node.js 24.x (matching Forge `nodejs24.x` runtime) and npm
- Atlassian Forge CLI (`npm install -g @forge/cli`, authenticated via `forge login`)
- A Jira Cloud test site where you are Site Administrator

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

## Considered and Deferred

- **Atlassian Teamwork Graph (`Phase 12`, `requestTeamworkGraph`):** Investigated during Stage 1 feasibility analysis (see [docs/TEAMWORK_GRAPH_FEASIBILITY.md](docs/TEAMWORK_GRAPH_FEASIBILITY.md)) and intentionally **deferred**. Declaring `read:graph:*` scopes requires **Organization Administrator** permissions to install or upgrade the app, creating an unnecessary installation constraint for external judges evaluating RemedyTrace via a Forge installation link. Existing Jira REST API v3 `issuelinks`, subtasks, and explicit metadata already provide the authoritative incident and corrective-action relationships RemedyTrace requires. RemedyTrace does not claim Teamwork Graph integration or Teamwork Graph bonus eligibility.

---

## Privacy Policy

See [PRIVACY.md](PRIVACY.md) for RemedyTrace's public privacy policy covering Jira REST API data access (`api.asUser()`), zero app database/browser storage, confirmation-gated writes, Rovo/MCP data handling, Forge operational logging, and developer contact details.

---

## Attribution

- UI engineering principles, antipattern detection, and multi-viewport craft reviews used **Impeccable** (formerly **unslop**, Apache 2.0 License, by Paul Bakaus): [impeccable.style](https://impeccable.style) · [github.com/pbakaus/impeccable](https://github.com/pbakaus/impeccable)
- Accessible button, badge, input, and tab primitives follow the **shadcn/ui** component architecture (MIT License): [ui.shadcn.com](https://ui.shadcn.com)
