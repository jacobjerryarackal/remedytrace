# Privacy Policy for RemedyTrace

- **Effective Date:** December 6, 2026
- **Last Updated:** December 15, 2026
- **Product:** RemedyTrace (Atlassian Forge App for Jira Cloud)
- **Developer / Data Controller Contact:** Jacob Jerry Arackal (Independent Developer)
- **Support & Privacy Contact:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)

---

## 1. Introduction and Scope

This Privacy Policy describes how **RemedyTrace** accesses, processes, logs, and handles information when installed on an Atlassian Jira Cloud site, used through Atlassian Jira UI surfaces (`jira:globalPage` including **Connected Context**, and `jira:issuePanel`), or invoked via **Atlassian Rovo** (`rovo:agent` and `rovo:skill` Preview), **Atlassian Rovo MCP** (`rovo:mcp` Preview), and **Atlassian Teamwork Graph** (Preview).

RemedyTrace is an Atlassian Forge application providing evidence-based incident intelligence. It compares Jira incidents deterministically against historical Jira issues, checks explicit Jira issue links and subtasks to surface unfinished corrective actions and optional confirmation-gated escalations, and optionally displays read-only Connected Context relationships returned by Atlassian Teamwork Graph when permitted.

This policy applies only to the RemedyTrace Forge application and its source repository. Your use of Atlassian Jira Cloud, Atlassian Rovo, Atlassian MCP infrastructure, Atlassian Teamwork Graph, and any third-party MCP client connected by your organization remains governed by Atlassian's terms and privacy policy and those third parties' policies. This policy does not claim any security certification or Atlassian Marketplace listing approval.

---

## 2. Developer and Contact Information

- **Application Name:** RemedyTrace
- **Developer / Owner:** Jacob Jerry Arackal
- **Organization Type:** Independent Developer
- **Email:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)

For questions about this Privacy Policy, data handling, or privacy requests, please contact [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com).

---

## 3. Information Accessed Through Jira and Teamwork Graph

**Jira remains the single source of truth.** When an authenticated user interacts with RemedyTrace in **Live Jira** mode (or invokes a Rovo/MCP action), RemedyTrace reads data on demand strictly in user context (`api.asUser()`). Depending on the screen or action invoked, RemedyTrace accesses:

### Jira REST API v3 Data
- **Issue identifiers and metadata:** Issue keys, summaries, plain-text descriptions extracted from Atlassian Document Format (ADF), issue types, workflow statuses and status categories, labels, components, project keys and project names, creation timestamps (`created`), and due dates (`duedate`).
- **Explicit issue relationships:** Jira `issuelinks`, `subtasks`, available project issue types, and site issue link types.
- **Corrective-action ownership fields:** Assignee `displayName` (or `accountId` fallback if `displayName` is not present) on explicitly linked corrective-action issues.
- **Escalation tracking metadata:** Existing `[RemedyTrace-Escalation: ...]` signatures in issue descriptions and the Jira issue property `remedytrace.escalation` when present on an incident issue.
- **Existing comments (on confirm-first comment checks):** Plain-text comment bodies fetched via `GET /rest/api/3/issue/{key}/comment` strictly when checking duplicate RemedyTrace escalation comments before posting a confirmed comment.
- **Sample-data management metadata (only when confirmed by a user):** Project list metadata and Jira issues carrying the `remedytrace-demo` label when running the optional sample-data loader or cleanup workflow.

### Atlassian Teamwork Graph Data (Connected Context & Incident Context)
When a user opens **Connected Context** or inspects an incident in **Incident Detail**, RemedyTrace calls `api.asUser().requestTeamworkGraph(...)` with curated read-only GraphQL queries (`first <= 25` per page with optional `$after` cursor pagination):
- **`jiraSpaceWorkItems` (`remedytrace_jiraSpaceWorkItems`):** Retrieves Jira work-item nodes in the selected Jira space (`id`, `issueId`, `key`, `summary`, `status`, `issueType`, `webUrl`, `createdAt`, `dueAt`).
- **`atlassianTeamsBySpace` (`remedytrace_atlassianTeamsBySpace`):** Checks Atlassian teams linked to the selected Jira space (`id`, `displayName`, `description`, `profileUrl`, `organizationId`).
- **`atlassianUserInTeams` (`remedytrace_atlassianUserInTeams`):** Retrieves the invoking user's Atlassian team memberships (`id`, `displayName`, `description`, `profileUrl`, `organizationId`).
- **`atlassianUserAssignedJiraWorkItems` (`remedytrace_userAssignedWorkItems`):** Retrieves Jira work items currently assigned to the invoking user.
- **`atlassianUserReportedJiraWorkItems` (`remedytrace_userReportedWorkItems`):** Retrieves Jira work items reported by the invoking user.
- **`echo` (`remedytrace_twgEcho`):** Optional diagnostic probe string used only when checking Teamwork Graph connectivity.

RemedyTrace uses bounded Jira searches (up to 100 historical issues over a 365-day lookback window) and bounded Teamwork Graph pages (`<= 25` items per request) rather than exporting an organization's full Jira database. When switched to offline **Demo Mode**, RemedyTrace uses static synthetic fixtures bundled in application code and makes zero Jira or Teamwork Graph API calls.

---

## 4. Personal Data and User Information

RemedyTrace is designed to minimize access to personal data:

- **Fields accessed:**
  - **Corrective-action assignee names / IDs:** When displaying linked corrective actions or preparing confirmation previews/escalation drafts, RemedyTrace reads Jira's `assignee` object (`displayName`, or `accountId` if `displayName` is missing) and displays `"Unassigned"` when unset.
  - **Acting user identity for user-scoped features:** In **Live Jira** sample-data loading (`loadSampleIncidents` / `loadSampleStep`), Forge `context.accountId` may be used to assign sample corrective-action tasks to the acting user. In **Connected Context**, Forge `context.accountId` and `context.cloudId` are used to construct the invoking user's Atlassian ARI (`ari:cloud:identity::user/<accountId>`) so Teamwork Graph returns only that user's team memberships, assigned work items, and reported work items.
  - **Atlassian Team metadata (Connected Context):** Displays `displayName`, optional `description`, `profileUrl`, and `organizationId` for Atlassian teams returned by Teamwork Graph for the invoking user (labeled explicitly as user memberships rather than project ownership).
- **Fields not requested in Jira REST issue queries:** RemedyTrace's Jira issue fetches do not request `emailAddress`, user avatars, or full reporter profile objects. Free-text Jira fields authored by your team (`summary`, `description`, or `comment`) or team descriptions could still contain names or other personal details if users entered them into Jira or Atlassian Team profiles.

---

## 5. How Information Is Processed and Used

RemedyTrace processes retrieved Jira and Teamwork Graph data solely to deliver requested app features:

1. **Deterministic similarity matching:** Pure TypeScript logic tokenizes summaries, descriptions, components, labels (including `svc-*` fallback labels), and explicit links inside the Forge runtime to compute weighted similarity scores, tiers (`Strong` / `Possible`), and human-readable evidence explanations. RemedyTrace does **not** run any external large language model (LLM) or external scoring API in application code.
2. **Corrective-action & escalation resolution:** Inspects explicit `issuelinks` and `subtasks` to identify unfinished actions, exclude existing RemedyTrace escalation Tasks (`remedytrace-escalation` label / signature) and plain Tasks from corrective-action lists, and surface existing escalations across page refreshes.
3. **Confirm-before-write Jira operations (UI Modals & Confirmation-Gated Rovo Action):**
   - **Jira UI Add comment / Notify owner:** Displays a confirmation modal showing the target corrective-action key and exact comment text. Only after explicit user confirmation does RemedyTrace revalidate the link server-side and send `POST /rest/api/3/issue/{key}/comment` via `api.asUser()`.
   - **Jira UI Create escalation issue:** Displays a confirmation modal showing the exact Jira operation, project key, non-Incident issue type, summary, description, simulated-sample warnings (when applicable), and intended links. Only after explicit user confirmation does RemedyTrace revalidate server-side, check for duplicates, execute `POST /rest/api/3/issue` and `POST /rest/api/3/issueLink` via `api.asUser()`, and best-effort write `PUT /rest/api/3/issue/{key}/properties/remedytrace.escalation`.
   - **Rovo Agent `create_escalation` (`actionVerb: CREATE`):** Attached exclusively to `rovo:agent` (`remedytrace-assistant`) and blocked from `rovo:mcp`. When called without `confirmed: true` (omitted or `false`), it performs read-only pre-flight checks (`prepareEscalationIssueDraft`) and returns a non-writing preview (or `duplicatePrevented: true` if an escalation already exists). Only when the caller supplies `confirmed: true` after explicit user review does it invoke `executeCreateEscalationIssue` with server-side eligibility and duplicate guards via `api.asUser()`.
   - **Sample data load/cleanup:** Requires explicit confirmation dialogs before creating `remedytrace-demo` issues (clearly marked with `[DEMO]` prefixes and `(simulated)` chronology metadata) or deleting issues verified to carry the `remedytrace-demo` label.
4. **Connected Context visualization & graceful degradation:** Renders verified Teamwork Graph work items and user team memberships strictly separately from Jira REST deterministic incident matching. When `atlassianTeamsBySpace` returns zero teams, zero `Space -> Team` edges are fabricated; if Teamwork Graph scopes or services are unavailable (`401`/`403`/Preview errors), Connected Context surfaces explicit status notices (and preserves already-loaded page-1 rows on pagination errors) while core Jira incident intelligence remains fully operational.

---

## 6. Jira, Forge, Rovo, MCP, and Teamwork Graph Integrations

- **Atlassian Forge Runtime:** Backend resolvers and action functions run on Atlassian Forge (`nodejs24.x`). Current deployment verification (`forge eligibility -e development`) confirms the app meets Atlassian's **Runs on Atlassian** hosting requirements (zero external egress).
- **Rovo Agent (`remedytrace-assistant`) & Skill (`remedytrace-triage-skill`, Preview):**
  - Exposes **5 strictly read-only (`actionVerb: GET`) actions** (`get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`) plus **1 confirmation-gated `actionVerb: CREATE` action** (`create_escalation`, requiring `confirmed: true` after explicit user confirmation).
  - Bundles [`skills/remedytrace-triage-skill/SKILL.md`](skills/remedytrace-triage-skill/SKILL.md) under Forge's **Preview** `rovo:skill` module (introducing zero additional OAuth scopes). `remedytrace-triage-skill` instructs RemedyTrace Assistant to run read-only triage and duplicate checks first, report configured thresholds, never fabricate matches, and never set `confirmed: true` on `create_escalation` without explicit user consent.
  - Output payloads returned to Rovo are processed by Atlassian's Rovo runtime on your Atlassian Cloud tenant under Atlassian's AI and platform terms. Rovo is a tenant-dependent Atlassian feature; core RemedyTrace UI and matching continue working deterministically when Rovo is unavailable.
- **Atlassian Rovo MCP (`remedytrace-mcp` / `"RemedyTrace MCP"`, Preview):**
  - Exposes **strictly 4 read-only (`actionVerb: GET`) tools** (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`). Both `create_escalation` (`CREATE`) and `get_foundation_status` (`GET` diagnostics) are **excluded** from `rovo:mcp`, so external MCP clients cannot trigger Jira writes through RemedyTrace.
  - `rovo:mcp` is an Atlassian **Preview** module, disabled by default per site, requiring explicit Site/Organization Administrator opt-in under **Atlassian Administration → Apps → Sites → `<site>` → Connected apps**, followed by Atlassian OAuth 2.1 user consent (and prior in-Jira user consent for `api.asUser()` tool execution).
- **Atlassian Teamwork Graph (Preview):**
  - Declares 5 read-only Teamwork Graph scopes in [`manifest.yml`](manifest.yml): `read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, and `read:graph:team:atlassian` (and zero `write:graph:*` scopes).
  - All Teamwork Graph requests run strictly as the signed-in user (`api.asUser().requestTeamworkGraph(...)`; never `api.asApp()`). Installing or upgrading an app version with `read:graph:*` scopes requires **Organization Administrator** approval. Teamwork Graph is an Atlassian **Preview** API; if unapproved or unavailable on a site, Connected Context degrades gracefully without affecting Jira REST incident analysis or remediation workflows.

---

## 7. Data Storage and Retention

**Distinction between Jira-stored data and RemedyTrace storage:**

- **No RemedyTrace database or Forge persistent storage:** Code inspection confirms that RemedyTrace declares zero `@forge/kvs`, `@forge/storage`, or `@forge/sql` dependencies and stores **no** Jira issues, Teamwork Graph responses, user records, or match histories in an app database or external database.
- **No browser persistence:** Code inspection confirms that RemedyTrace does not use `localStorage`, `sessionStorage`, `indexedDB`, or tracking cookies. UI state (including a transient in-memory cache of the most recent Connected Context response per Jira space so Incident Detail and Connected Context share data without extra Teamwork Graph calls) stays in active browser tab memory and clears on page reload or unmount.
- **Transient request-scoped memory caching:** During a single Forge backend invocation, `createAsUserJiraDataSource` maintains a request-local in-memory `Map` (`issueCache` and `issueTypesCache`) to avoid duplicate Jira API requests within that invocation. This memory cache is discarded when the invocation finishes and is never shared across users or sites.
- **Data written back to Jira stays in Jira:** Comments, escalation issues, issue links, issue properties (`remedytrace.escalation`), and `remedytrace-demo` fixtures created after explicit user confirmation reside in your Jira Cloud instance and follow your organization's Jira retention policies.
- **Atlassian Forge operational logs:** Backend resolvers and Rovo actions emit structured diagnostic logs (`console.info`, `console.warn`, `console.error`) inside Atlassian Forge logging infrastructure. These logs include extension types, Jira issue keys, project keys, summary/item counts, analysis/escalation statuses, boolean confirmation/duplicate flags (`confirmedProvided`, `created`, `duplicatePrevented`, `hasThresholds`), and sanitized error messages (`sanitizeTeamworkGraphDiagnosticMessage` redacts Bearer tokens, email patterns, and cursor/token query values, caps length at 200 characters, and logs only boolean `hasAfterCursor` instead of cursor strings). RemedyTrace does not log full issue descriptions, user emails, or personal credentials. Forge log retention is managed by Atlassian under Forge platform log retention policies *(exact current Forge log retention duration should be confirmed with Atlassian documentation or Developer Console settings; see Open Operational Items below)*.

---

## 8. External Services and Third-Party Sharing

- **No external network API calls in application code:** RemedyTrace declares no `permissions.external` entries in `manifest.yml` and makes zero outbound `fetch` / HTTP requests to developer-operated servers, external analytics tools, or external LLM providers.
- **Bundled frontend assets:** The Custom UI Global Page bundles UI fonts locally (`@fontsource/geist-sans` and `@fontsource/ibm-plex-mono`) and builds without third-party CDN font or tracking script requests.
- **Atlassian-hosted panel icon:** `manifest.yml` references one Atlassian documentation asset URL (`https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg`) as the `jira:issuePanel` icon.
- **Third-party MCP clients (customer-initiated only):** RemedyTrace itself does not share data with third parties. However, if your Atlassian administrator enables `rovo:mcp` and an authorized user connects an external MCP client (such as an IDE or desktop AI client) via Atlassian OAuth 2.1, Atlassian transmits only the outputs of the 4 read-only `GET` MCP tools to the client selected by that user.

---

## 9. Security Measures

RemedyTrace applies the following technical safeguards verified in the codebase:

- **Minimal scopes matched to declared features:** `manifest.yml` declares strictly `read:jira-work`, `write:jira-work`, and the 5 read-only Teamwork Graph scopes (`read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian`) — zero `write:graph:*` scopes and zero `permissions.external` egress declarations.
- **User-scoped access (`api.asUser()`):** Every Jira REST API and Teamwork Graph call runs strictly under the invoking user's permissions (`0` `api.asApp()` calls), so users cannot inspect or modify Jira issues, spaces, or graph nodes they lack permission to access.
- **Read-only MCP isolation & confirmation-gated writes:** `rovo:mcp` exposes only `GET` tools (`create_escalation` and write resolvers remain unreachable via MCP). Jira write resolvers (`addCorrectiveActionComment`, `createEscalationIssue`, `loadSampleStep`, `removeSampleStep`) require explicit UI confirmation modals, Rovo `create_escalation` enforces `confirmed === true`, Demo Mode blocks Jira writes, and all write paths revalidate eligibility, project ownership, link relationships, and duplicate checks server-side before modifying Jira.
- **Content Security Policy hygiene:** Vite Custom UI production builds are verified to emit zero inline `<script>` tags.

*RemedyTrace does not claim external security certifications (such as SOC 2 or ISO 27001), independent third-party penetration audit attestations, or Atlassian Marketplace approval.*

---

## 10. User Permissions and Access Controls

- Installing or upgrading RemedyTrace with `read:graph:*` scopes (such as Production **`3.0.0`**, Development **`5.10.0`**, and `main`) requires an **Organization Administrator**; installations omitting Teamwork Graph scopes require only a **Jira Site Administrator**.
- All Jira queries, Teamwork Graph queries, and Jira writes honor Jira Cloud project permissions, issue-level security schemes, Atlassian team visibility rules, and workflow restrictions via `api.asUser()`.
- When a user lacks permission to view a linked issue, modify a Jira issue, or query Teamwork Graph (`HTTP 401`/`403`/`404` or `permission-or-scope-unavailable`), RemedyTrace surfaces explicit permission notices rather than bypassing access controls or fabricating data.
- Rovo MCP external exposure is controlled per site by your Atlassian Site/Organization Administrator (**Atlassian Administration → Apps → Sites → `<site>` → Connected apps**) and per user via Atlassian OAuth 2.1 consent.

---

## 11. Data Deletion and Retention Requests

- **Jira records:** Because Jira remains the source of truth and RemedyTrace stores no separate copy of Jira issues or graph data, deleting or editing issues, comments, links, or issue properties directly in Jira immediately updates what RemedyTrace reads.
- **Demo fixtures:** Sample data created by RemedyTrace (`remedytrace-demo` label) can be removed at any time via the in-app **Remove sample data** confirmation workflow, which deletes only issues verified to carry the `remedytrace-demo` label.
- **Uninstallation & log/inquiry requests:** Uninstalling RemedyTrace from a Jira Cloud site stops all app access to that site immediately. For questions regarding developer-visible Forge operational logs or privacy requests, contact [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com).

---

## 12. International Data Processing

RemedyTrace runs entirely on **Atlassian Forge** infrastructure and communicates only with the customer's Atlassian Cloud site (and, when enabled/authorized on the tenant, Atlassian's Rovo, MCP, and Teamwork Graph services). Data residency, cross-border transfers within Atlassian Cloud, and underlying infrastructure storage locations are determined by Atlassian Cloud and the customer's Atlassian tenant configuration rather than any developer-hosted server.

---

## 13. Children's Privacy

RemedyTrace is a B2B software engineering and incident-management tool built for Atlassian Jira Cloud organizations. It is not directed to, and is not intended for use by, children under the age of 13 (or the minimum digital consent age in the applicable jurisdiction).

---

## 14. Changes to This Policy

This Privacy Policy may be updated from time to time to reflect changes in RemedyTrace's features, Atlassian Forge platform capabilities, or legal requirements. Updates will be published in `PRIVACY.md` in the RemedyTrace repository with an updated **Last Updated** date at the top of the document. Material changes to required scopes (such as adding or removing `read:graph:*`) will also be reflected in `manifest.yml` and trigger Atlassian's app permission upgrade flow for administrators.

---

## 15. Contact Information & Implementation Verification Notes

- **Developer:** Jacob Jerry Arackal (Independent Developer)
- **Email:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)

### Open Operational Items Requiring Maintainer Confirmation (Not Assumed in Code)

1. **Forge operational log retention & deletion:** Source code emits structured `console.*` logs to Atlassian Forge, where retention duration is governed by Atlassian's platform settings rather than application code.
2. **Response SLA for privacy requests:** No formal SLA (such as 30 days) is configured in repository files and has not been asserted without maintainer confirmation.
3. **Applicable jurisdiction / governing law:** Not specified in repository configuration and omitted rather than assumed.
