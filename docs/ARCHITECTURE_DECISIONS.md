# RemedyTrace — Architecture Decision Records (Phase 0)

All decisions below are grounded in Phase 0 inspections of `SPEC.md`, `DESIGN.md`, official Atlassian Forge MCP documentation, Context7 Next.js documentation, and an isolated Next.js `16.4.6` static export proof.

---

## ADR-001: UI Layer — Forge UI Kit (`@forge/react`) vs. Next.js / Vite Custom UI

- **Status:** Proposed (Awaiting User Approval)
- **Context:**
  - `SPEC.md` §16.6 and `DESIGN.md` §1–3 explicitly require **native-first Forge UI Kit (`@forge/react`)** and forbid custom color palettes, shadows, fonts, and card soup.
  - The Phase 0 evaluation prompt proposed testing Next.js (App Router, `output: 'export'`, TypeScript) + Tailwind CSS + shadcn/ui + Forge Custom UI.
- **Evidence Gathered:**
  1. **Next.js `16.4.6` static export proof (`scratch/nextjs-forge-proof`):**
     - Default `output: 'export'` emits `/_next/static/...` root-relative URLs, which return **403 Forbidden** under Forge Custom UI's subpath-hosted static resource CDN.
     - Setting `assetPrefix: './'` rewrites chunk paths to `./_next/static/...`, but breaks on nested routes/subdirectories, leaves `<Link>` pointing to `/dashboard` (origin root), injects **7 inline `<script>` tags** per HTML file (requiring `permissions.content.scripts: ['unsafe-inline']`), and generates **28 files for 2 empty routes** against Forge's **250 files/week** production quota.
  2. **UI Kit (`@forge/react`) inventory (`list-ui-kit-components`):**
     - Provides **106 components** (`forgeReactTypesVersion: 2.15.3`), covering every component needed by F1, F2, and F3 (`DynamicTable`, `SectionMessage`, `Lozenge`, `Tag`, `Badge`, `Button`, `Link`, `User`, `Modal`, `EmptyState`, `Spinner`, `Tooltip`, `BarChart`, `AdfRenderer`, `Stack`, `Inline`, `Box`).
     - Zero CSP exceptions, zero asset-path rewriting, and native Jira look-and-feel by default.
- **Decision:**
  - **Recommended:** **Forge UI Kit (`@forge/react`)** for all Jira UI modules (`jira:issuePanel`, `jira:projectPage`/`jira:globalPage`).
  - **Fallback if Custom UI is mandated by user:** **Vite + React + TypeScript** (`base: './'`) with Tailwind CSS + shadcn/ui using Atlassian Design System tokens—**never** Next.js App Router.
- **Consequences:**
  - If UI Kit is approved, no changes to `DESIGN.md` are needed and UI development stays fast and compliant.
  - If Vite Custom UI is chosen instead, `DESIGN.md` §1 & §3 must be updated with user approval before Phase 1.

---

## ADR-002: Jira REST Search Endpoint — `/rest/api/3/search/jql` Instead of `/rest/api/3/search`

- **Status:** Accepted (Platform Mandatory)
- **Context:** RemedyTrace must query historical incidents and linked corrective actions across Jira projects.
- **Evidence Gathered (`get-api-required-scopes` & `forge-backend-developer-guide`):**
  - `GET /rest/api/3/search` is **deprecated and unavailable to new Forge apps**.
  - Current endpoint is `GET/POST /rest/api/3/search/jql` requiring classic scope `read:jira-work`.
  - `/rest/api/3/search/jql` uses `nextPageToken` (not `startAt`), rejects unbounded JQL queries with HTTP 400, returns only issue `id` unless `fields` is explicitly listed, and exhibits eventual-consistency lag immediately after `POST /rest/api/3/issue`.
- **Decision:**
  - All JQL queries will use `POST /rest/api/3/search/jql` with bounded JQL (project-scoped or time-bounded), explicit `fields` projection, and `nextPageToken` loop pagination.
  - The sample data seeder will track created issue keys directly from `POST /rest/api/3/issue` responses rather than relying on an immediate JQL re-query.

---

## ADR-003: Deterministic Matching Core Isolated from Forge Runtime & LLMs

- **Status:** Accepted (Aligns with `SPEC.md` §5.4 & §7)
- **Context:** RemedyTrace's core value proposition is transparent, evidence-backed matching without hallucination or runtime LLM dependencies.
- **Decision:**
  - Implement all tokenization, error-code/exception boosting, BM25/TF-IDF cosine scoring, link/component/label weighting, confidence tiering, and evidence string generation as **pure TypeScript functions** under `src/domain/` with zero imports from `@forge/api` or external AI SDKs.
  - Configurable weights, thresholds, issue types, and fallback labels live in one file (`src/config.ts`).
- **Consequences:**
  - Same deterministic core serves F1/F2/F3 UI resolvers, Rovo Agent actions (`rovo:agent`), MCP tools (`rovo:mcp`), and the offline `npm run eval` benchmark.

---

## ADR-004: Execution Context (`asUser`) & Mandatory Write Confirmation

- **Status:** Accepted (Aligns with `SPEC.md` §5.5 & §5.6)
- **Context:** Incident data and corrective-action tickets may reside in restricted Jira projects.
- **Decision:**
  - Execute Jira REST calls via `api.asUser().requestJira(...)` (or `@forge/bridge` `requestJira`) so Jira project and issue permissions are enforced per user.
  - Handle `NeedsAuthenticationError` (`401` thrown by `@forge/api` on missing scope/consent) explicitly.
  - Gate every Jira mutation (commenting on corrective actions, creating escalation tasks/links, loading or cleaning sample data) behind an explicit user confirmation modal (`Modal` in UI Kit) or explicit confirmed parameter in Rovo `create_escalation`.

---

## ADR-005: Jira Data Conventions & Empty-Site Fallback Strategy

- **Status:** Accepted (Refines `SPEC.md` §6 for Empty Judge Sites)
- **Context:** Judges will install RemedyTrace on empty Jira sites (`SPEC.md` §5.2), which default to standard Jira Software/Work Management issue types (`Task`, `Bug`, `Epic`) and may lack `"Incident"` or `"Corrective Action"` issue types or pre-existing components.
- **Decision:**
  - Support primary Jira conventions (`Incident` issue type, Jira Components, `Corrective Action` issue type) **AND** deterministic fallbacks (`incident` label, `svc-<name>` label, `corrective-action` label).
  - Do **not** hard-gate `jira:issuePanel` `displayConditions` strictly on `issueType: Incident` if fallback-labeled issues (`Task`/`Bug` with label `incident`) must also show the panel; instead, render a compact empty/non-incident prompt or configure flexible display logic.
  - Sample data seeder inspects `/rest/api/3/issuetype` first and automatically falls back to existing issue types + labels if `"Incident"` / `"Corrective Action"` cannot be used, avoiding `manage:jira-configuration` admin scopes.

---

## ADR-006: Bonus Strategy — Prioritizing Rovo Agent & Rovo MCP, Deferring Teamwork Graph & Marketplace Coupling

- **Status:** Proposed (Awaiting User Approval)
- **Context:** Deadline is December 22, 2026; judging runs January 5 – February 3, 2027.
- **Evidence Gathered:**
  - `rovo:agent` + `action` is GA and directly enhances RemedyTrace's incident triage story without blocking non-Rovo sites.
  - `rovo:mcp` (Preview) cleanly reuses the read-only `action` modules, **must** include `app.rovo` metadata before January 5, 2027, and requires site/org admin toggle in Connected Apps for third-party MCP clients.
  - Teamwork Graph API (`requestTeamworkGraph`) is Preview, requires **Organization Admin** installation permissions, forbids raw `cypherQuery`, and fails silently on missing scopes.
  - Listing on Atlassian Marketplace or declaring `licensing` **disables Forge installation links** for that app ID.
- **Decision:**
  1. Ship **Core F1–F3** (no Rovo required) first.
  2. Add **Best Agents** (`rovo:agent` + 5 `action` modules) as Primary Bonus.
  3. Add **Best Atlassian MCP App** (`rovo:mcp` + `app.rovo` metadata, exposing the 4 read-only actions) as Secondary Bonus once core + Rovo Agent pass verification.
  4. **Defer Teamwork Graph** (`requestTeamworkGraph` / `graph:connector`) out of critical path to avoid Org Admin installation blockers.
  5. **Keep judge installation app unlicensed** (do not submit the judge-link app ID to Marketplace; if submitting to Marketplace, clone to a separate app ID per Atlassian's documented workaround).

---

## ADR-007: Runtime & Local Environment Alignment (`nodejs24.x`)

- **Status:** Accepted
- **Context:** Local Node.js is `v26.14.0`, while Forge CLI `16.0.0` supports Node.js `22.x` or `24.x`, and Forge's recommended FaaS runtime is `nodejs24.x`.
- **Decision:** Target `app.runtime.name: nodejs24.x` in `manifest.yml` and standardize local development/CI on Node.js `24.x` LTS (e.g., via `nvm-windows` or Node 24 installer) before Phase 1 Day-1 spikes.
