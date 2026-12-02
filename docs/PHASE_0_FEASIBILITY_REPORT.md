# RemedyTrace — Phase 0 Engineering Feasibility Report

**Date:** December 2, 2026  
**Status:** Phase 0 Complete — Awaiting User Approval for Phase 1  
**Repository:** `d:\AI\remedytrace` (branch `main`, clean working tree at commit `f189a8d`)

---

## Executive Summary

RemedyTrace is **technically feasible** as an Atlassian Forge application for Codegeist 2026, provided **two critical architectural conflicts** and **three platform constraints** are resolved before Phase 1 begins:

1. **Frontend Stack Conflict (Critical Decision Required):**
   - `DESIGN.md` mandates **Forge UI Kit (`@forge/react`)** ("Native first") and bans custom palettes, shadows, fonts, and card soup.
   - The Phase 0 evaluation stack proposes **Next.js (App Router) + Tailwind CSS + shadcn/ui + Forge Custom UI**.
   - **Empirical finding (tested against Next.js `16.4.6`):** Next.js App Router static export (`output: 'export'`) is a **poor, fragile fit** for Forge Custom UI. Even with `assetPrefix: './'`, Next.js injects **7+ inline `<script>` tags** (requiring `unsafe-inline` in Forge CSP), emits root-relative `/dashboard` links, breaks `./_next/...` relative resolution on sub-routes, cannot run SSR/Server Actions/Middleware/default `next/image`, and produces **28 files for just 2 minimal routes** against Forge's **250 files/week** production deployment quota.
   - **Recommendation:** Use **Forge UI Kit (`@forge/react`)** as specified in `DESIGN.md`, OR—if Custom UI with Tailwind + shadcn/ui is explicitly preferred—replace Next.js with **Vite + React + TypeScript** (`base: './'`).

2. **Node.js Version Mismatch (Environment Fix Required):**
   - Local environment runs **Node.js `v26.14.0`**, whereas **Forge CLI `16.0.0`** explicitly warns that only **Node.js `22.x` or `24.x`** are supported, and Forge's recommended FaaS runtime is `nodejs24.x`.

3. **Deprecated Jira Search API & Pagination Constraints (Verified):**
   - `GET /rest/api/3/search` is **deprecated and unavailable to new apps**. RemedyTrace must use `/rest/api/3/search/jql` (`nextPageToken` cursor pagination, bounded JQL required, explicit `fields` array required, and eventual consistency lag after issue creation).

4. **Bonus Prize Constraints (Verified):**
   - **Best Agents (`rovo:agent` + `action`):** GA, high feasibility, fits `SPEC.md` directly.
   - **Best Atlassian MCP App (`rovo:mcp`):** Preview; requires **`app.rovo` manifest metadata starting January 5, 2027** (the exact start of judging), and third-party MCP exposure is disabled by default until enabled by a site/org admin in Connected Apps.
   - **Best Teamwork Graph App (`requestTeamworkGraph` / `graph:connector`):** Preview; raw `cypherQuery` is **unavailable to new apps** (requires curated or pre-registered persisted Cypher queries), scopes are read-only and **fail silently** when ungranted, and installation requires **Organization Administrator** permissions (friction for standard site-admin judges).
   - **Best Marketplace App:** Submitting an app to Atlassian Marketplace or adding `licensing` to `manifest.yml` **disables installation links**—conflicting with `SPEC.md` §5.2 unless a separate unlicensed clone app ID is maintained for judges.

---

## 1. Repository & Environment Inspection

### 1.1 Repository State (Verified)
- **Workspace path:** `d:\AI\remedytrace`
- **Git status:** Clean working tree on branch `main`, tracking `origin/main` (`https://github.com/jacobjerryarackal/remedytrace.git`).
- **Commit history:**
  - `3e9afb6` — Initial commit
  - `f189a8d` — `docs: add design guidelines and technical specification for RemedyTrace`
- **Existing files:**
  - `SPEC.md` (133 lines) — Product spec, deterministic matching engine, F1–F3 acceptance criteria, Rovo/MCP plans, 25-incident sample corpus, `npm run eval`, milestones (Dec 1–22, 2026; judging Jan 5 – Feb 3, 2027).
  - `DESIGN.md` (73 lines) — Native-first Forge UI Kit design principles, component list, status lozenge rules, banned visual patterns, screen layouts.
  - `README.md` (2 lines) — Title and tagline.
  - `.gitignore` (157 lines) — Already ignores `node_modules/`, `.next`, `out`, `dist`, `.env`, `.env.*`, `coverage`, `*.tsbuildinfo`.
  - `LICENSE` (1,095 bytes).
- **Assessment:** Working directory is cleanly configured and ready for Phase 1 once decisions are locked. No `package.json`, `manifest.yml`, or `src/` exists yet.

### 1.2 Local Toolchain Verification (Verified)

| Tool / Runtime | Observed Value | Forge Compatibility / Notes |
| --- | --- | --- |
| **OS / Shell** | Windows / PowerShell | Validated |
| **Node.js** | `v26.14.0` (`C:\Program Files\nodejs\node.exe`) | **Warning:** Forge CLI supports `22.x` or `24.x`. Neither `nvm` nor `fnm` is installed locally. |
| **npm** | `11.18.0` | Working (tested via isolated proof install). |
| **Forge CLI** | `16.0.0` | Installed globally; supports `nodejs24.x`, `forge site provision`, and `forge install --demo-site`. |
| **Forge Auth** | Authenticated (`forge whoami` succeeded for `Jacob Jerry Arackal`) | Ready for `forge site provision` / `forge create` / `forge deploy`. |
| **Sandbox Note** | Forge CLI failed inside restricted sandbox (`EPERM` on `AppData\Roaming\@forge\cli-nodejs\Config\config.json`) | Expected because CLI stores auth/proxy config in user AppData outside workspace; works outside sandbox. |

---

## 2. MCP Server Verification

All three configured MCP servers were discovered and actually invoked during Phase 0. No server was assumed to work from config alone.

| MCP Server | Discovered Tools | Actual Invocations Tested | Observed Result |
| --- | --- | --- | --- |
| **Atlassian Forge (`atlassian-forge`)** | 15 tools (`list-forge-modules`, `forge-development-guide`, `forge-app-manifest-guide`, `forge-ui-kit-developer-guide`, `forge-backend-developer-guide`, `search-forge-docs`, `get-api-required-scopes`, `fetch-api-operation`, `list-ui-kit-components`, `get-ui-kit-component-reference`, `atlassian-design-tokens`, `diagnose-forge-error`, `confluence-macro-developer-guide`, `jira-service-management-assets-guide`) | Invoked `list-forge-modules`, `forge-development-guide`, `forge-app-manifest-guide`, `forge-ui-kit-developer-guide`, `forge-backend-developer-guide`, `list-ui-kit-components`, `atlassian-design-tokens`, `search-forge-docs` (9+ queries), and `get-api-required-scopes` (8 endpoints) with `appId: "none"` | **PASS.** Returned live Forge platform docs, 106 `@forge/react` components (`forgeReactTypesVersion: 2.15.3`), exact OpenAPI OAuth scopes, and deprecation notices. |
| **Context7 (`context7`)** | 2 tools (`resolve-library-id`, `query-docs`) | Invoked `resolve-library-id` (`Next.js`) and `query-docs` (`/vercel/next.js`) for static exports, `assetPrefix`, and unsupported features | **PASS.** Returned `/vercel/next.js` (8,316 snippets) and current App Router `output: 'export'` documentation. |
| **shadcn (`shadcn`)** | 7 tools (`get_project_registries`, `list_items_in_registries`, `search_items_in_registries`, `view_items_in_registries`, `get_item_examples_from_registries`, `get_add_command_for_items`, `get_audit_checklist`) | Invoked `get_project_registries` and `get_audit_checklist` | **PASS.** `get_project_registries` accurately reported no registries configured yet (no `components.json` in repo); `get_audit_checklist` returned the 6-step component verification checklist. |

---

## 3. Architecture & Technology Stack Feasibility

### 3.1 Component-by-Component Feasibility Matrix

| Proposed Layer | Status | Verified Facts & Constraints |
| --- | --- | --- |
| **Next.js (`16.4.6`) + App Router (`output: 'export'`) in Forge Custom UI** | **Not Recommended (Fragile)** | See §3.2 empirical proof. Works only if crippled into a single-page shell with `unsafe-inline` scripts and bypassed App Router navigation. |
| **Tailwind CSS + shadcn/ui in Forge Custom UI** | **Feasible with Vite (Conflicts with `DESIGN.md`)** | Can run cleanly via Vite (`base: './'`) + React + TypeScript, styled with Atlassian Design Tokens. However, `DESIGN.md` explicitly mandates UI Kit (`@forge/react`) first and bans custom palettes/shadows/fonts. |
| **Atlassian Forge UI Kit (`@forge/react`)** | **Recommended & Native** | Verified 106 components in `@forge/react` (`forgeReactTypesVersion: 2.15.3`), including `DynamicTable`, `SectionMessage`, `Lozenge`, `Tag`, `Badge`, `Button`, `Link`, `User`, `Modal`, `EmptyState`, `Spinner`, `Tooltip`, `BarChart`, `AdfRenderer`, and `Frame` (escape hatch). Zero CSP or asset-path friction. |
| **Forge Bridge (`@forge/bridge`)** | **Verified** | Supports `invoke`, `view.getContext`, `view.createHistory`, `requestJira`, `showFlag`, `rovo.isEnabled`, `rovo.open`, and `requestTeamworkGraph` (Preview). |
| **Forge Backend (`nodejs24.x`)** | **Verified** | Recommended runtime (`nodejs24.x`, 512 MB default). Limits: **25s** UI resolver timeout, **55s** `action` timeout, **5 MB** invocation payload (`500 KB` frontend `invoke` request limit), **1,200 invocations/min/user/install**. |
| **Jira Cloud REST APIs (`/rest/api/3/...`)** | **Verified with Changes** | Must use `GET/POST /rest/api/3/search/jql` (`read:jira-work`) instead of deprecated `GET /rest/api/3/search`. Requires bounded JQL, explicit `fields`, and `nextPageToken` pagination. Writes (`POST /issue`, `/comment`, `/issueLink`) require `write:jira-work`. Component creation requires `manage:jira-project`. |
| **Rovo Agent & Actions (`rovo:agent`, `action`)** | **Verified (GA)** | Supported on Jira; `action` functions execute up to 55s with 5 MB data limit; `actionVerb` (`GET`, `CREATE`, `UPDATE`, `DELETE`, `TRIGGER`) controls behavior. |
| **Atlassian MCP (`rovo:mcp`)** | **Verified (Preview)** | Max 1 `rovo:mcp` module per app, max 50 actions. Mandatory `app.rovo` metadata starting **Jan 5, 2027**. Third-party MCP endpoint (`https://mcp.atlassian.com/forge/<appId>`) is disabled by default until enabled by site/org admin. |
| **Teamwork Graph API (`requestTeamworkGraph`)** | **Verified (Preview, High Friction)** | Read-only GraphQL + persisted Cypher (raw `cypherQuery` unavailable to new apps). Runs `asUser` only. Missing scopes fail silently with empty results. Installation requires **Organization Admin** permissions. |

### 3.2 Empirical Next.js Static Export Compatibility Proof (Isolated)

An isolated proof was constructed outside the repository in the brain scratch directory (`scratch/nextjs-forge-proof`) using **Next.js `16.4.6` (Turbopack)**, TypeScript, and App Router with two routes (`/` and `/dashboard`) and `output: 'export'`.

**Test 1 — Default `output: 'export'`:**
- Built cleanly into `out/` producing **28 files** for just 2 minimal routes (`index.html`, `dashboard.html`, `404.html`, `.txt` RSC payloads, `__next.*` metadata files, and chunk files).
- **Failure 1 (Absolute Asset URLs):** `out/index.html` emitted root-relative URLs everywhere (`href="/_next/static/chunks/..."`, `src="/_next/static/chunks/..."`, and embedded `"/_next/static/chunks/..."` inside inline RSC payloads). Per Forge Custom UI documentation, absolute `/...` paths fail with **403 Forbidden** because Forge hosts Custom UI assets under an app/resource-scoped subpath, not domain root.
- **Failure 2 (Inline Scripts vs Forge CSP):** `out/index.html` injected **7 inline `<script>` tags** (`TURBOPACK` chunk manifest + `self.__next_f.push(...)` RSC flight payloads). Forge's default Custom UI CSP blocks inline scripts unless `permissions.content.scripts: ['unsafe-inline']` is declared, weakening XSS isolation.

**Test 2 — `output: 'export'` with `assetPrefix: './'`:**
- Next.js `16.4.6` accepted `assetPrefix: './'` and rewrote chunk paths in `out/index.html` to `./_next/static/chunks/...`.
- **Remaining Blockers:**
  1. **Nested route breakage:** `out/dashboard.html` still emits `./_next/static/...`, which breaks if served under `/dashboard/` (e.g., `trailingSlash: true` or multi-entry resources) or after client-side `history.pushState` transitions.
  2. **Router incompatibility:** `<Link href="/dashboard">` still outputs `<a href="/dashboard">`, targeting the Forge host origin root rather than the Custom UI iframe subpath or `@forge/bridge`'s `view.createHistory()`.
  3. **Inline script CSP issue persists:** All 7 inline `<script>` tags remain in every `.html` output, plus inline `<style>` tags.
  4. **Quota burn:** 28 files for 2 empty pages scales poorly against Forge's **250 files/week** production upload quota when adding shadcn/ui pages and chunks.

**Conclusion:** Next.js static export is **not viable as a clean multi-route Forge Custom UI framework**.

### 3.3 Recommended Alternatives

1. **Primary Recommendation (Best Alignment with `SPEC.md`, `DESIGN.md`, and Timeline): Forge UI Kit (`@forge/react`)**
   - Directly matches `DESIGN.md` §1 ("Native first") and `SPEC.md` §16.6.
   - Uses Jira's native components (`DynamicTable`, `SectionMessage`, `Lozenge`, `Modal`, `BarChart`, `Spinner`, `EmptyState`, `User`, `Link`) with automatic theme/token inheritance, zero CSP exceptions, zero asset-path bugs, and minimal bundle size.
2. **Secondary Alternative (Only if User Explicitly Chooses Custom UI + shadcn/ui + Tailwind): Vite + React + TypeScript**
   - Officially documented by Atlassian Forge (`Packaging (part 2/2)`) with `base: './'` and optional multi-entry HTML (`entry: { panel: 'panel.html', dashboard: 'dashboard.html' }`) or `view.createHistory()` routing.
   - Eliminates Next.js inline RSC hydration scripts, emits compact bundles, and cleanly hosts Tailwind CSS + shadcn/ui + Atlassian Design Tokens.

---

## 4. Hackathon Bonus Feasibility Audit

Each Codegeist 2026 bonus category was evaluated independently against official Forge documentation. *(Note: Official hackathon contest rules/rubrics on the Devpost portal were not fetched; eligibility notes below reflect technical Forge platform requirements verified via Atlassian Forge MCP.)*

### 4.1 Best Agents (`rovo:agent` + `action`)

| Dimension | Assessment (Verified) |
| --- | --- |
| **Required Implementation** | `rovo:agent` module (`key`, `name` ≤30 chars, `description`, `prompt` or `prompt: resource:...`, `conversationStarters`, `actions`) + `action` modules (`find_similar_incidents`, `get_open_corrective_actions`, `get_remediation_summary`, `draft_escalation`, `create_escalation`) backed by Forge `function` handlers. Optionally `rovo.open()` / `rovo.isEnabled()` from `@forge/bridge` in UI. |
| **Permissions & Configuration** | `read:jira-work` (for search/issue read), `write:jira-work` (only for `create_escalation` with `actionVerb: CREATE` and explicit confirmation). Optional `rovo:skill` (Preview) if multi-step orchestration needed. |
| **Docs & API Availability** | **GA** (generally available) in Forge; full docs and Jira Issue Analyst reference patterns verified. |
| **Technical Blockers** | 55s timeout and 5 MB data limit per `action` invocation. App-based Rovo agents can only access Jira data unless `app.compatibility` (multi-app) is configured. Note documented Jira doc caveat: certain views require issue-page context; ensure `incidentKey` can also be passed explicitly by user. |
| **Admin Dependencies** | Tenant must have **Rovo activated** for Rovo Chat / Browse Agents to appear. Sites without Rovo still run core F1–F3 features per `SPEC.md` §5.3. |
| **Verification Steps** | 1) Provision demo site (`forge site provision`) & verify Rovo Chat appears; 2) Deploy & install app; 3) Confirm agent appears in Rovo Chat -> Browse Agents; 4) Test all 5 actions and verify anti-hallucination prompt rules ("no strong match", exact keys); 5) Test `create_escalation` confirmation flow. |
| **Estimated Complexity** | **Low–Medium** (1.5–2 days, reusing deterministic matching & Jira service layer). |

### 4.2 Best Atlassian MCP App (`rovo:mcp`)

| Dimension | Assessment (Verified) |
| --- | --- |
| **Required Implementation** | Single `rovo:mcp` module (`key`, `name` ≤30 chars, `tools` array referencing read-only `action` keys) + mandatory `app.rovo` metadata (`tag` ≤8 chars, `description` ≤100 chars, `keywords` combined ≤50 chars) required starting **January 5, 2027**. |
| **Permissions & Configuration** | Reuses `read:jira-work` and existing read-only `action` modules (keep write actions excluded from `rovo:mcp` tools for safety). Endpoint exposed at `https://mcp.atlassian.com/forge/<appId>`. |
| **Docs & API Availability** | **Preview** feature; supported for production early adopters with shorter deprecation notice window. |
| **Technical Blockers** | **Jan 5, 2027 deadline enforcement:** Deployments of `rovo:mcp` apps without `app.rovo` will be blocked starting Jan 5, 2027 (judging opens Jan 5, 2027)—must include `app.rovo` from day one! Max 1 `rovo:mcp` module and max 50 actions. |
| **Admin Dependencies** | **High Friction for External Clients:** External MCP exposure is **disabled by default**. A site or org admin must go to Atlassian Administration -> **Apps > Sites > Connected apps** -> select app -> toggle on tools per installation. Works inside Rovo Studio custom agents without external toggle once Rovo is active. |
| **Verification Steps** | 1) Add `app.rovo` + `rovo:mcp` exposing read-only actions; 2) Test tool inside Rovo Studio custom agent; 3) Enable external exposure in Atlassian Admin -> Connected Apps; 4) Connect an MCP client to `https://mcp.atlassian.com/forge/<appId>` via OAuth 2.1 consent and invoke `get_open_corrective_actions`. |
| **Estimated Complexity** | **Low** (~0.5 day if reusing F1–F3 actions, plus ~0.5 day admin/OAuth testing). |

### 4.3 Best Teamwork Graph App (`requestTeamworkGraph` / `graph:connector`)

| Dimension | Assessment (Verified) |
| --- | --- |
| **Required Implementation** | **Option A (Querying Jira/Confluence relationships):** Call `requestTeamworkGraph` (`@forge/bridge` frontend or `@forge/api` `api.asUser().requestTeamworkGraph()` backend) using **curated queries** or **pre-registered persisted Cypher queries** (`customQuery`).<br>**Option B (Ingesting external objects):** `graph:connector` module + Teamwork Graph Connector SDK (`setObject`, relationships, `onConnectionChange`). |
| **Permissions & Configuration** | Granular per-object-type scopes (`read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, optionally `read:graph:page:confluence`). Legacy EAP scopes (`read:graph:jira`) are being retired. |
| **Docs & API Availability** | **Preview** feature. Raw `cypherQuery` is **unavailable to new apps**. Persisted Cypher queries must be pre-registered by an app contributor and allowed ~1 minute to propagate. |
| **Technical Blockers** | 1) **Silent empty results:** Any ungranted or missing intermediate scope causes queries to succeed with empty results rather than throwing an error; 2) **User-context only:** Cannot call `asApp()`; 3) **Runs on Atlassian:** Docs state Teamwork Graph API expects no non-compliant data egress; 4) **Connector mismatch:** `graph:connector` is for external tools, whereas RemedyTrace uses Jira as its single source of truth (`SPEC.md` §4). |
| **Admin Dependencies** | **Very High Friction:** Installing any app with Teamwork Graph scopes requires **Organization Administrator** permissions (not just Jira site admin). Admins can also toggle individual graph scopes off in Connected Apps. |
| **Verification Steps** | 1) Register persisted Cypher query on the Teamwork Graph endpoint; 2) Install app as Org Admin and verify scope grants; 3) Execute `customQuery` and verify non-empty hydrated JiraWorkItem/AtlassianUser nodes; 4) Test graceful degradation if an admin disables a graph scope. |
| **Estimated Complexity** | **High** (2–3 days + risky admin/propagation failure modes). **Recommendation:** Do **not** couple core F1–F3 or `SPEC.md` scope to Teamwork Graph; only consider a strictly isolated, non-blocking enhancement if all core + Rovo + MCP milestones finish early. |

### 4.4 Best Marketplace App

| Dimension | Assessment (Verified) |
| --- | --- |
| **Required Implementation** | Production-deployed Forge app (`forge deploy -e production`), **Sharing** enabled in Developer Console, published Developer Space (with billing account + Marketplace Partner Agreement), Marketplace listing metadata, support/privacy docs, and ideally **Runs on Atlassian** badge (`forge eligibility` pass: zero non-analytics external egress, no remotes/Connect). |
| **Permissions & Configuration** | Minimal OAuth scopes (`read:jira-work`, `write:jira-work`; avoid `manage:jira-project` in production if not strictly needed, or justify it for demo seeding). Zero external egress keeps **Runs on Atlassian** eligibility automatic. |
| **Docs & API Availability** | GA distribution workflow via Atlassian Developer Console + Marketplace Partner Portal. |
| **Technical Blockers** | **Critical Distribution Conflict:** Per official Forge docs (`Distribute via console (part 3/3)`): *"Once your app has been submitted for listing on Marketplace, or has a license in the app manifest, it can't be shared via installation link."* This directly conflicts with `SPEC.md` §5.2 ("Installable by judges on an EMPTY site via an installation link"). Workaround requires maintaining **two separate Forge app IDs** (one unlicensed for judge install-link testing, one for Marketplace submission), AND **Marketplace review lead time** before Dec 22, 2026 may risk approval before judging. Also, multi-app compatibility (`jira` + `confluence`) **cannot** be listed free on Marketplace (paid listings only). |
| **Admin Dependencies** | Developer Space admin must publish Developer Space with billing consent; Marketplace review team approval required for public listing. |
| **Verification Steps** | 1) Run `forge eligibility` and confirm Runs on Atlassian pass; 2) Keep single-app Jira compatibility if listing free; 3) Test `Sharing` installation link on a second clean Atlassian site using the judge app ID before any Marketplace submission; 4) Verify Marketplace submission checklist & review lead time. |
| **Estimated Complexity** | **Medium–High** (operational/review process risk rather than code complexity). |

---

## 5. Proposed Product & Technical Architecture

### 5.1 Core Architectural Principles
- **Jira is the single source of truth** (zero duplicate incident DB; optional Forge KVS only for lightweight UI preferences or persisted demo-seed metadata if needed, or zero storage at all).
- **Deterministic matching core (`src/domain/`):** Pure TypeScript modules with zero runtime `@forge/api` or LLM dependencies, enabling fast local unit testing and reproducible `npm run eval` benchmarks.
- **User-scoped execution (`asUser`):** All Jira reads and writes run via `api.asUser()` (or frontend `@forge/bridge` `requestJira` where appropriate) so Jira project/issue permissions are strictly respected.
- **Explicit write confirmation:** Every mutation (commenting on corrective action, creating escalation task + issue links, loading/cleaning sample data) requires a confirmation modal showing exact payload/targets.

### 5.2 Module & Service Architecture

```
src/
├── config.ts                 # Configurable constants: issue types, labels, weights, thresholds, overdue days
├── domain/                   # Pure deterministic TypeScript (zero Forge runtime imports)
│   ├── types.ts              # Incident, CorrectiveAction, MatchResult, EvidenceItem, DebtRow
│   ├── text.ts               # Tokenizer, stopword removal, error-code/exception token boosting
│   ├── matcher.ts            # Weighted similarity engine (service, labels, BM25/TF-IDF cosine, links)
│   ├── remediation.ts        # Unfinished fix correlation, overdue calculation, debt aggregation
│   └── eval.ts               # Precision/recall & keyword-baseline comparison logic
├── jira/                     # Jira REST v3 integration (@forge/api asUser)
│   ├── client.ts             # Bounded /rest/api/3/search/jql pagination + issue fetch + ADF text extraction
│   ├── actions.ts            # Confirmed writes: post comment, create escalation issue, create issueLink
│   └── seeder.ts             # Idempotent sample data loader (25 incidents, 6 repeat pairs, 5 decoys, 7 fixes) + cleanup
├── resolvers/                # Forge UI module resolvers (25s budget)
│   ├── issuePanel.ts         # F1 + F2 data & confirmed action handlers
│   └── dashboard.ts          # F3 reliability debt aggregation & sample data management
├── rovo/                     # Bonus: Rovo Agent & MCP action handlers (55s budget)
│   └── handlers.ts           # find_similar_incidents, get_open_corrective_actions, get_remediation_summary, draft_escalation, create_escalation
└── frontend/                 # UI Kit (@forge/react) entry points (pending ADR-001 approval)
    ├── issue-panel.tsx       # F1 Incident Memory + F2 Forgotten Remediation + Confirmation Modal
    └── dashboard.tsx         # F3 Reliability Debt Dashboard + Sample Data Loader/Cleanup controls
```

### 5.3 Feature Mapping

1. **F1 — Incident Memory (`jira:issuePanel`):**
   - Triggered on Incident issues (configurable `displayConditions` or graceful non-incident message so fallback `incident` label works too—note `displayConditions` should not hide panels on fallback-labeled issues if standard `Incident` issue type is absent on an empty Jira Software site!).
   - Fetches current issue + bounded historical incidents (`project = <key> AND ...` via `/rest/api/3/search/jql`), runs `matchIncidents()`, displays top matches with tier lozenge (`Strong` / `Possible` / `No strong match`), date, extracted root-cause snippet, and plain-English evidence list.
2. **F2 — Forgotten Remediation (inside `jira:issuePanel`):**
   - For each Strong/Possible match, resolves linked issues (`issuelinks` + `/rest/api/3/issue/{key}` or batched JQL `key in (...)`), filters corrective actions (`issuetype = "Corrective Action"` OR label `corrective-action`), checks real Jira `status.statusCategory.key !== 'done'`.
   - Surfaces `SectionMessage` warning if a Strong match has unfinished fixes, lists assignee (`Unassigned` if null) and days open, and provides confirmation-gated actions (`Open original`, `Notify owner` comment, `Create escalation task` linked to both incidents).
3. **F3 — Reliability Debt Dashboard (`jira:projectPage` and/or `jira:globalPage`):**
   - Note: `jira:globalPage` allows only **1 instance per app**, whereas `jira:projectPage` sits directly in the project tab bar where teams manage incidents. Using `jira:projectPage` (or `jira:globalPage` with project selector) ensures bounded JQL queries (`project = ...` or `created >= -365d`) never fail Jira's unbounded JQL check!
   - Displays 3 reconciled summary counts (Open actions, Overdue actions, Services with repeat incidents), expandable `DynamicTable` sorted by later-incident recurrence evidence, optional single `BarChart` (open actions by service), and the **Load / Reset Sample Data** action.
4. **Rovo Agent (`rovo:agent` + `action`) & Atlassian MCP (`rovo:mcp`):**
   - Reuses the exact same `domain/` + `jira/` functions via `rovo/handlers.ts`.
   - `rovo:mcp` exposes only the 4 read-only actions (`find_similar_incidents`, `get_open_corrective_actions`, `get_remediation_summary`, `draft_escalation`), keeping `create_escalation` restricted to interactive confirmation.
5. **Teamwork Graph Integration:**
   - Recommended **deferred/optional** in Phase 0 due to Org Admin install prerequisite and Preview persisted-Cypher requirement. If added post-MVP, use `requestTeamworkGraph` with graceful fallback when scopes are absent.
6. **Evaluation Framework (`npm run eval`):**
   - Runs offline in Node.js against a deterministic JSON fixture export of the 25-incident corpus (with labeled repeat pairs + decoy pairs) to compute Precision, Recall, F1, MRR/Top-2 hit rate for keyword-only baseline vs RemedyTrace weighted matcher, plus a separate timed benchmark helper comparing manual JQL vs RemedyTrace end-to-end retrieval.
7. **Demo Data Loading & Cleanup:**
   - Must work on an **empty Jira Software/JSM site** where custom issue types `"Incident"` and `"Corrective Action"` may not exist! Therefore, the seeder should inspect `/rest/api/3/issuetype` and `/rest/api/3/component`, use `"Incident"` / `"Corrective Action"` if present or fall back cleanly to `"Task"`/`"Bug"` + labels (`incident`, `corrective-action`, `svc-<name>`, `remedytrace-sample`), create components only if permitted, and support one-click cleanup of `labels = remedytrace-sample` (or stored created issue keys) without relying solely on immediate post-write JQL due to index lag.

---

## 6. Unresolved Questions Requiring User Approval Before Phase 1

1. **UI Technology Decision (ADR-001):** Do you confirm proceeding with **Forge UI Kit (`@forge/react`)** per `DESIGN.md` (and retiring Next.js/shadcn/Tailwind from the Forge app), OR do you want **Forge Custom UI with Vite + React + TypeScript + Tailwind + shadcn/ui** (requiring an update to `DESIGN.md`)?
2. **Local Node.js Version:** Can you install/switch to **Node.js 24 LTS** (or `22.x`) before Phase 1 so Forge CLI `16.0.0` and local TypeScript tests match the `nodejs24.x` Forge runtime?
3. **Dashboard Placement (`jira:projectPage` vs `jira:globalPage`):** Confirm whether F3 should be a `jira:projectPage` (project-scoped, natural project context) or `jira:globalPage` (cross-project with project filter), or both.
4. **Bonus Scope Priority:** Confirm keeping `SPEC.md` strategy: **Best Agents** (`rovo:agent` + `action`) as primary bonus, **Atlassian MCP** (`rovo:mcp`) as secondary bonus only after F1–F3 + Rovo Agent are verified, and **deferring Teamwork Graph & Marketplace public listing** (using a separate unlicensed app ID for judge installation link) so judge install-link testing is never blocked.

---

## 7. Readiness Verdict

**Ready for Phase 1 pending your approval on Questions 1–4 above.** No code or `SPEC.md`/`DESIGN.md` files have been modified during Phase 0.
