# Privacy Policy for RemedyTrace

**Effective Date:** December 6, 2026  
**Last Updated:** December 6, 2026  
**Product:** RemedyTrace (Atlassian Forge App for Jira Cloud)  
**Developer / Data Controller Contact:** Jacob Jerry Arackal (Independent Developer)  
**Support & Privacy Contact:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)  

---

## 1. Introduction and Scope

This Privacy Policy describes how **RemedyTrace** accesses, processes, logs, and handles information when installed on an Atlassian Jira Cloud site, used through Atlassian Jira UI surfaces (`jira:globalPage` and `jira:issuePanel`), or invoked via **Atlassian Rovo** (`rovo:agent`) and **Atlassian Rovo MCP** (`rovo:mcp`).

RemedyTrace is an Atlassian Forge application providing evidence-based incident intelligence. It compares Jira incidents deterministically against historical Jira issues and checks explicit Jira issue links and subtasks to surface unfinished corrective actions and optional confirmation-gated escalations.

This policy applies only to the RemedyTrace Forge application and its source repository. Your use of Atlassian Jira Cloud, Atlassian Rovo, Atlassian MCP infrastructure, and any third-party MCP client connected by your organization remains governed by Atlassian's terms and privacy policy and those third parties' policies.

---

## 2. Developer and Contact Information

- **Application Name:** RemedyTrace  
- **Developer / Owner:** Jacob Jerry Arackal  
- **Organization Type:** Independent Developer  
- **Email:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)  

For questions about this Privacy Policy, data handling, or privacy requests, please contact [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com).

---

## 3. Information Accessed Through Jira

**Jira remains the single source of truth.** When an authenticated user interacts with RemedyTrace in **Live Jira** mode (or invokes a Rovo/MCP action), RemedyTrace reads Jira data on demand via Jira Cloud REST API v3 using `api.asUser()`. Depending on the screen or action invoked, RemedyTrace accesses:

- **Issue identifiers and metadata:** Issue keys, summaries, plain-text descriptions extracted from Atlassian Document Format (ADF), issue types, workflow statuses and status categories, labels, components, project keys and project names, creation timestamps (`created`), and due dates (`duedate`).
- **Explicit issue relationships:** Jira `issuelinks`, `subtasks`, available project issue types, and site issue link types.
- **Corrective-action ownership fields:** Assignee `displayName` (or `accountId` fallback if `displayName` is not present) on explicitly linked corrective-action issues.
- **Escalation tracking metadata:** Existing `[RemedyTrace-Escalation: ...]` signatures in issue descriptions and the Jira issue property `remedytrace.escalation` when present on an incident issue.
- **Existing comments (on confirm-first comment checks):** Plain-text comment bodies fetched via `GET /rest/api/3/issue/{key}/comment` strictly when checking duplicate RemedyTrace escalation comments before posting a confirmed comment.
- **Sample-data management metadata (only when confirmed by a user):** Project list metadata and Jira issues carrying the `remedytrace-demo` label when running the optional sample-data loader or cleanup workflow.

RemedyTrace uses bounded Jira searches (for example, up to 100 historical issues over a 365-day lookback window) rather than exporting an organization's full Jira database. When RemedyTrace is switched to offline **Demo Mode**, it uses static synthetic fixtures bundled in application code and makes zero Jira API calls.

---

## 4. Personal Data and User Information

RemedyTrace is designed to minimize access to personal data:

- **Fields accessed:**
  - **Corrective-action assignee names / IDs:** When displaying linked corrective actions or preparing confirmation previews/escalation drafts, RemedyTrace reads Jira's `assignee` object (`displayName`, or `accountId` if `displayName` is missing) and displays `"Unassigned"` when unset.
  - **Acting user `accountId` during sample loading:** When a user explicitly confirms loading sample incidents (`loadSampleIncidents` / `loadSampleStep`), the Forge invocation `context.accountId` is passed so sample corrective-action tasks can be assigned to that acting user (or omitted if Jira rejects the `assignee` field).
- **Fields not requested in Jira issue queries:** RemedyTrace's Jira issue fetches do not request user email addresses (`emailAddress`), user avatars, or issue reporters. Free-text Jira fields authored by your team (such as `summary`, `description`, or `comment`) could contain names or other personal details if users entered them into Jira issues.

---

## 5. How Information Is Processed and Used

RemedyTrace processes retrieved Jira data solely to deliver requested app features:

1. **Deterministic similarity matching:** Pure TypeScript logic tokenizes summaries, descriptions, components, labels, and explicit links inside the Forge runtime to compute weighted similarity scores, tiers (`Strong` / `Possible`), and human-readable evidence explanations. RemedyTrace does **not** run any external large language model (LLM) or external scoring API in application code.
2. **Corrective-action & escalation resolution:** Inspects explicit `issuelinks` and `subtasks` to identify unfinished actions, exclude existing RemedyTrace escalation Tasks from corrective-action lists, and surface existing escalations across page refreshes.
3. **Confirm-before-write Jira operations (Jira UI only):**
   - **Add comment:** Displays a confirmation modal showing the target corrective-action key and exact comment text. Only after explicit user confirmation does RemedyTrace revalidate the link server-side and send `POST /rest/api/3/issue/{key}/comment` as the user (`api.asUser()`).
   - **Create escalation issue:** Displays a confirmation modal showing the exact Jira operation, project key, non-Incident issue type, summary, description, simulated-sample warnings (when applicable), and intended links. Only after explicit user confirmation does RemedyTrace revalidate server-side, check for duplicates, execute `POST /rest/api/3/issue` and `POST /rest/api/3/issueLink` as the user, and best-effort write `PUT /rest/api/3/issue/{key}/properties/remedytrace.escalation`.
   - **Sample data load/cleanup:** Requires explicit confirmation dialogs before creating `remedytrace-demo` issues or deleting issues verified to carry the `remedytrace-demo` label.

---

## 6. Jira, Forge, Rovo, and MCP Integrations

- **Atlassian Forge Runtime:** Backend resolvers and action functions run on Atlassian Forge (`nodejs24.x`). The deployed application currently meets Atlassian's **Runs on Atlassian** eligibility criteria (no non-compliant external egress configured).
- **Rovo Agent (`remedytrace-assistant`):** Exposes five strictly read-only (`actionVerb: GET`) actions: `get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, and `draft_escalation`. None of these actions create, update, comment on, or transition Jira issues. Output payloads returned to Rovo are processed by Atlassian's Rovo runtime on your Atlassian Cloud tenant in accordance with Atlassian's AI and platform governance terms.
- **Atlassian Rovo MCP (`remedytrace-mcp` / `"RemedyTrace MCP"`):** Exposes only four strictly read-only (`actionVerb: GET`) tools (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`). External MCP access is disabled by default and requires explicit enablement by a Site or Organization Administrator in Atlassian Administration, followed by OAuth 2.1 user authorization. If an administrator enables MCP access and a user connects an external AI/MCP client, tool responses returned by RemedyTrace are transmitted by Atlassian's MCP gateway to that client.
- **Teamwork Graph:** RemedyTrace does **not** use Atlassian Teamwork Graph APIs and declares zero `read:graph:*` scopes.

---

## 7. Data Storage and Retention

**Distinction between Jira-stored data and RemedyTrace storage:**

- **No RemedyTrace database or Forge persistent storage:** Code inspection confirms that RemedyTrace declares zero `@forge/kvs`, `@forge/storage`, or `@forge/sql` dependencies and stores **no** Jira issues, user records, or match histories in an app database or external database.
- **No browser persistence:** Code inspection confirms that RemedyTrace does not use `localStorage`, `sessionStorage`, `indexedDB`, or tracking cookies. UI state stays in active browser tab memory and clears on page reload or unmount.
- **Transient request-scoped memory caching:** During a single Forge backend invocation, `createAsUserJiraDataSource` maintains a request-local in-memory `Map` (`issueCache` and `issueTypesCache`) to avoid duplicate Jira API requests within that invocation. This memory cache is discarded when the invocation finishes and is never shared across users or sites.
- **Data written back to Jira stays in Jira:** Comments, escalation issues, issue links, issue properties (`remedytrace.escalation`), and `remedytrace-demo` fixtures created after explicit user confirmation reside in your Jira Cloud instance and follow your organization's Jira retention policies.
- **Atlassian Forge operational logs:** Backend resolvers and Rovo actions emit structured diagnostic logs (`console.info`, `console.warn`, `console.error`) inside Atlassian Forge logging infrastructure. These logs include extension types, Jira issue keys, project keys (e.g., in `discoverJiraData`), summary counts, analysis statuses, durations, and sanitized HTTP error messages. RemedyTrace does not log full issue descriptions, user emails, or personal credentials, though Jira issue keys or upstream Jira error strings may appear in logs. Forge log retention is managed by Atlassian under Forge platform log retention policies *(exact current Forge log retention duration should be confirmed with Atlassian documentation or Developer Console settings; see Open Implementation/Operational Questions below)*.

---

## 8. External Services and Third-Party Sharing

- **No external network API calls in application code:** RemedyTrace declares no `permissions.external` entries in `manifest.yml` and makes zero outbound `fetch` / HTTP requests to developer-operated servers, external analytics tools, or external LLM providers.
- **Bundled frontend assets:** The Custom UI Global Page bundles UI fonts locally (`@fontsource/geist-sans` and `@fontsource/ibm-plex-mono`) and builds without third-party CDN font or tracking script requests.
- **Atlassian-hosted panel icon:** `manifest.yml` references one Atlassian documentation asset URL (`https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg`) as the `jira:issuePanel` icon.
- **Third-party MCP clients (customer-initiated only):** RemedyTrace itself does not share data with third parties. However, if your Atlassian administrator enables `rovo:mcp` and an authorized user connects an external MCP client (such as an IDE or desktop AI client) via Atlassian OAuth 2.1, Atlassian transmits the outputs of the four read-only MCP tools to the client selected by that user.

---

## 9. Security Measures

RemedyTrace applies the following technical safeguards verified in the codebase:

- **Minimal scopes:** `manifest.yml` declares strictly `read:jira-work` and `write:jira-work` (no admin, user-email, Teamwork Graph, or external egress scopes).
- **User-scoped Jira access (`api.asUser()`):** Every Jira API read and write runs under the invoking user's Jira permissions (`0` `api.asApp()` calls), so users cannot view or modify Jira projects or issues they lack Jira permission to access.
- **Confirmation-gated & server-revalidated writes:** Write resolvers (`addCorrectiveActionComment`, `createEscalationIssue`, `loadSampleStep`, `removeSampleStep`) are unreachable from Rovo/MCP (`actionVerb: GET` only), require explicit Jira UI confirmation modals, and revalidate eligibility, project ownership, link relationships, and duplicate checks server-side before modifying Jira.
- **Content Security Policy hygiene:** Vite Custom UI production builds are verified to emit zero inline `<script>` tags.

*RemedyTrace does not claim external security certifications (such as SOC 2 or ISO 27001) or independent third-party penetration audit attestations.*

---

## 10. User Permissions and Access Controls

- All Jira queries and writes honor Jira Cloud project permissions, issue-level security schemes, and workflow restrictions via `api.asUser()`.
- When a user lacks permission to view a linked corrective-action issue or modify a Jira issue, Jira returns HTTP `401`/`403`/`404` or omits the restricted link, and RemedyTrace surfaces a permission notice rather than bypassing access controls.
- Rovo MCP external exposure is controlled per site by your Atlassian Site/Organization Administrator (**Atlassian Administration → Apps → Sites → `<site>` → Connected apps**) and per user via Atlassian OAuth 2.1 consent.

---

## 11. Data Deletion and Retention Requests

- **Jira records:** Because Jira remains the source of truth and RemedyTrace stores no separate copy of Jira issues, deleting or editing issues, comments, links, or issue properties directly in Jira immediately updates what RemedyTrace reads.
- **Demo fixtures:** Sample data created by RemedyTrace (`remedytrace-demo` label) can be removed at any time via the in-app **Remove sample data** confirmation workflow, which deletes only issues verified to carry the `remedytrace-demo` label.
- **Uninstallation & log/inquiry requests:** Uninstalling RemedyTrace from a Jira Cloud site stops all app access to that site immediately. For questions regarding developer-visible Forge operational logs or privacy requests, contact [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com).

---

## 12. International Data Processing

RemedyTrace runs entirely on **Atlassian Forge** infrastructure and communicates only with the customer's Atlassian Cloud site (and, when enabled by an administrator, Atlassian's Rovo / MCP services). Data residency, cross-border transfers within Atlassian Cloud, and underlying infrastructure storage locations are determined by Atlassian Cloud and the customer's Atlassian tenant configuration rather than any developer-hosted server.

---

## 13. Children's Privacy

RemedyTrace is a B2B software engineering and incident-management tool built for Atlassian Jira Cloud organizations. It is not directed to, and is not intended for use by, children under the age of 13 (or the minimum digital consent age in the applicable jurisdiction).

---

## 14. Changes to This Policy

This Privacy Policy may be updated from time to time to reflect changes in RemedyTrace's features, Atlassian Forge platform capabilities, or legal requirements. Updates will be published in `PRIVACY.md` in the RemedyTrace repository with an updated **Last Updated** date at the top of the document. Material changes to required Jira permissions will also be reflected in `manifest.yml` and trigger Atlassian's app permission upgrade flow for site administrators.

---

## 15. Contact Information & Implementation Verification Notes

- **Developer:** Jacob Jerry Arackal (Independent Developer)  
- **Email:** [jacobjerryarackal123@gmail.com](mailto:jacobjerryarackal123@gmail.com)  

### Open Operational Items Requiring Maintainer Confirmation (Not Assumed in Code)

1. **Forge operational log retention & deletion:** Source code emits structured `console.*` logs to Atlassian Forge, where retention duration is governed by Atlassian's platform settings rather than application code.
2. **Response SLA for privacy requests:** No formal SLA (such as 30 days) is configured in repository files and has not been asserted without maintainer confirmation.
3. **Applicable jurisdiction / governing law:** Not specified in repository configuration and omitted rather than assumed.
