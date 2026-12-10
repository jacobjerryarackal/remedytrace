# RemedyTrace — Phase 12 Teamwork Graph Integration Feasibility & Verification

> **Current Status (`feat/teamwork-graph` — Development `5.4.0+`):** Initially deferred prior to `v0.11.0`/`v2.5.0` production due to the Organization Administrator installation requirement, then implemented and verified on the isolated `feat/teamwork-graph` branch against `one-atlas-fgyy.atlassian.net` (`5.1.0`–`5.4.0`). **Production (`main` `v2.5.0`) remains unmodified without `read:graph:*` scopes.**

**Status:** Curated Query Client + Connected Context UI Implemented & Verified in `development` (Org-Admin Trade-Off Preserved for Production)
**Verified Live Development Facts (`5.1.0`–`5.4.0` on `one-atlas-fgyy.atlassian.net`):**
- Root field `jiraWorkItem(id)` is **not** defined in the live Teamwork Graph schema and was excluded; operation names require `<company>_<operation>` format (`remedytrace_*`).
- Verified curated queries (`first <= 25`, cursor-paginated via `$after` + `pageInfo`): `jiraSpaceWorkItems` (`25 + 8 = 33` items on `MOBL`), `atlassianUserReportedJiraWorkItems` (`25 + 8 = 33` items), `atlassianUserAssignedJiraWorkItems` (`6` items), `atlassianUserInTeams` (`20` personal user memberships), and `atlassianTeamsBySpace` (`0` links on `MOBL`, displayed explicitly as unavailable with zero fabricated edges).
- Global Page **Connected Context** (`/connected-context?space=<PROJECT_KEY>`) preserves existing page-1 rows on intermittent `permission-or-scope-unavailable` (`403`) or gateway errors and supports inline retry, node/team expansion, and bi-directional navigation with **Incident Detail**.
- Persisted Cypher (`customQuery`) remains unimplemented/optional; Jira REST v3 stays primary/fallback.
**Target App ID:** `ari:cloud:ecosystem::app/687cc33d-db4b-4248-87f0-9b91191d3b62`  
**Development Site:** `one-atlas-fgyy.atlassian.net` (`Version 4` / `4.8.0`, Forge CLI `16.0.0`, `Runs on Atlassian` eligible)  
**Installed SDK Packages:** `@forge/api` (`^8.5.1`), `@forge/bridge` (`^7.4.0`), `@forge/react` (`^12.6.0`), `@forge/resolver` (`^2.0.2`)

---

## 1. Executive Summary

Atlassian Teamwork Graph API access is **supported at the Forge platform & SDK level in Preview**, and RemedyTrace's deployed architecture (`nodejs24.x`, zero `permissions.external` egress, `forge eligibility -e development` passing **Runs on Atlassian**) satisfies the platform hosting prerequisites.

However, **live API access against `one-atlas-fgyy.atlassian.net` cannot be verified until `read:graph:*` scopes are declared in `manifest.yml` and approved by an Organization Administrator via `forge install --upgrade`.** Because Teamwork Graph scopes introduce **Organization Administrator** installation requirements and **fail silently** when ungranted, implementation must remain **strictly isolated and non-blocking**, never replacing RemedyTrace's deterministic matching engine or core Jira REST v3 workflows.

---

## 2. API Availability & SDK Verification

Verified directly against installed packages and official Atlassian Forge MCP documentation:

- **Backend SDK (`@forge/api` `^8.5.1`):** Confirmed `api.asUser().requestTeamworkGraph(query, variables?, operationName?, extensions?, headers?)` exists in `node_modules/@forge/api/out/index.d.ts` and `out/api/fetch.js` (routing user-context calls through Stargate to Teamwork Graph).
- **Frontend SDK (`@forge/bridge` `^7.4.0`):** Confirmed `requestTeamworkGraph(query, variables?)` exists in `node_modules/@forge/bridge/out/requestTeamworkGraph`.
- **No App-Context Access (`asApp()`):** Confirmed in `node_modules/@forge/api/out/api/fetch.js` that `api.asApp()` does **not** provide `requestTeamworkGraph`. All Teamwork Graph queries execute strictly in user context (`api.asUser()` or frontend bridge).
- **GraphQL Endpoint:** `https://<site>.atlassian.net/gateway/api/graphql/twg` (reached via Forge `requestTeamworkGraph`, without external egress).
- **Preview Lifecycle:** Teamwork Graph is a Forge **Preview** feature; schemas and query behavior may evolve with a minimum 1-month deprecation notice.
- **Query Modes Available to New Apps:**
  1. **Connectivity check (`echo`):** Built-in `echo(myString: "...")` query verifies TWG connectivity and auth without graph data scopes or Cypher registration.
  2. **Direct Object Querying:** Top-level `jiraWorkItem(id: "<IssueARI>")` lookup without Cypher registration.
  3. **Curated Queries:** Typed root GraphQL fields maintained by Atlassian with **zero registration step** and versioned stability (`first <= 25`).
  4. **Persisted Cypher Queries (`customQuery`):** Pre-registered parameterized Cypher queries owned by `app.id` (submitted via TWG Labs `https://teamwork-graph.atlassian.net/query-builder` or `POST https://<site>.atlassian.net/gateway/api/twg/cypher-queries`, ~1 minute propagation). **Raw ad-hoc `cypherQuery` is unavailable to new apps.**

---

## 3. Required Scopes & Permissions

Legacy EAP scopes (`read:graph:jira`, `read:graph:confluence`) are deprecated/retiring in favor of granular read-only `read:graph:<object>:<product>` scopes. Every object type read or traversed (including intermediate hops) must be declared and granted.

| Object Type | Required Forge Scope | Purpose in RemedyTrace | Required for MVP? |
|---|---|---|---|
| `JiraWorkItem` | `read:graph:issue:jira` | Read current incident, matched historical incident, corrective action, escalation Task nodes | **Yes** |
| `JiraWorkItemStatus` | `read:graph:issue-status:jira` | Read hydrated `status` subfields on `JiraWorkItem` nodes | **Yes** (if selecting `status`) |
| `JiraSpace` | `read:graph:project:jira` | Read Jira space/project node (e.g., `MOBL`) and project work items | **Yes** |
| `AtlassianUser` | `read:graph:user:atlassian` | Read assignee/reporter/current-user nodes and user team/work queries | **Yes** |
| `AtlassianTeam` | `read:graph:team:atlassian` | Read Atlassian Teams associated with project `MOBL`, users, or work items | **Yes** |
| `ConfluencePage` | `read:graph:page:confluence` | Optional postmortem/runbook Confluence page links (only if needed) | No (defer to avoid extra scope surface unless Confluence is tested) |

### Authentication & Admin Constraints

1. **Organization Administrator Required:** Installing or upgrading a Forge app declaring `read:graph:*` scopes requires **Organization Administrator** permissions (Jira Site Admin alone is insufficient).
2. **Site Admin Granular Toggles:** Organization/site admins can selectively toggle individual `read:graph:*` scopes in Atlassian Administration (**Connected apps → RemedyTrace → Permissions**), with up to ~1 minute propagation.
3. **Runs on Atlassian Compliance:** `forge eligibility -e development --non-interactive` confirms `4.8.0` is eligible for **Runs on Atlassian** (zero external egress). Teamwork Graph policies require non-egress compliance, which RemedyTrace already satisfies.
4. **Silent Failure on Missing Scopes:** Missing or ungranted scopes (anywhere along a traversal) do **not** throw HTTP `403` errors—instead, TWG fails closed and omits unreadable nodes/edges, returning HTTP `200` with empty `edges: []` / `null`.

---

## 4. Supported Entity Types & Relationship Types for RemedyTrace Data

### Relevant Teamwork Graph Object Types & ARIs

- **`JiraWorkItem`** (`ari:cloud:jira:<cloudId>:issue/<issueId>`) — represents incidents (`MOBL-305`, `MOBL-286`), corrective actions (`MOBL-310`), escalations (`MOBL-314`), and no-match issues (`MOBL-300`).
- **`JiraSpace`** (`ari:cloud:jira:<cloudId>:project/<projectId>`) — represents the Jira project (`MOBL`).
- **`AtlassianUser`** (`ari:cloud:identity::user/<accountId>`) — represents assignees, reporters, and the current user.
- **`AtlassianTeam`** (`ari:cloud:identity:team/<teamId>`) — represents Atlassian Teams configured on the organization/site.

### Supported Traversals (Zero-Registration vs. Persisted Cypher)

#### A. Zero-Registration Curated Queries & Direct Lookups (Work Immediately Once Scoped)

| GraphQL Field | Arguments | Returned Entities / Relationships | Expected Result on RemedyTrace `MOBL-*` Demo Data |
|---|---|---|---|
| `jiraWorkItem` | `id: <IssueARI>` | `JiraWorkItem` fields (`key`, `summary`, `status`, `issueType`, `assignee`, `reporter`, `createdAt`, `webUrl`) | Populated for accessible `MOBL-305`, `MOBL-286`, `MOBL-310`, `MOBL-314`, `MOBL-300` |
| `atlassianTeamsBySpace` | `spaceAri: <SpaceARI>` | `AtlassianTeam[]` linked to `MOBL` | Populated only if Atlassian Teams are linked to `MOBL`; otherwise empty `[]` |
| `atlassianUserInTeams` | `userId: <UserARI>` | `AtlassianTeam[]` for assignee / reporter / current user | Populated only if user belongs to an Atlassian Team; otherwise empty `[]` |
| `atlassianUserAssignedJiraWorkItems` | `userId: <UserARI>` | `JiraWorkItem[]` assigned to action owner / reporter | Populated for assigned users (empty for `Unassigned` actions like `MOBL-310`) |
| `atlassianUserReportedJiraWorkItems` | `userId: <UserARI>` | `JiraWorkItem[]` reported by incident/action creator | Populated for sample issues created by the demo loader user |
| `jiraSpaceWorkItems` | `spaceAri: <SpaceARI>` | `JiraWorkItem[]` in `MOBL` | Populated (`first <= 25`) |
| `jiraWorkItemComments` | `id: <IssueARI>, since: "P30D"` | `JiraWorkItemComment[]` | Populated when comments exist (e.g., Phase 10 comment tests) |

#### B. Persisted Cypher Queries (`customQuery`) — Required for Direct Issue-to-Issue & Team-to-Issue Edges

Issue-to-issue link traversals (`JiraWorkItem` → `JiraWorkItem`) are **not** exposed as Curated Query root fields in the catalog and require pre-registered Persisted Cypher queries:

| Canonical Relationship Name | Cypher Edge Name | Direction | RemedyTrace `MOBL-*` Mapping |
|---|---|---|---|
| `JiraWorkItemLinksJiraWorkItem` | `jira_work_item_links_jira_work_item` | `JiraWorkItem → JiraWorkItem` | `MOBL-314` ↔ `MOBL-305`, `MOBL-286`, `MOBL-310` |
| `JiraWorkItemBlocksJiraWorkItem` | `jira_work_item_blocks_jira_work_item` | `JiraWorkItem → JiraWorkItem` | `MOBL-286` ↔ `MOBL-310` |
| `JiraWorkItemHasChildJiraWorkItem` | `jira_work_item_has_child_jira_work_item` | `JiraWorkItem → JiraWorkItem` | Parent incident → subtasks |
| `JiraSpaceHasJiraWorkItem` | `jira_space_has_jira_work_item` | `JiraSpace → JiraWorkItem` | `MOBL` → `MOBL-305`, `MOBL-286`, etc. |
| `AtlassianUserAssignedJiraWorkItem` | `atlassian_user_assigned_jira_work_item` | `AtlassianUser → JiraWorkItem` | Owner → corrective action |
| `AtlassianUserReportedJiraWorkItem` | `atlassian_user_reported_jira_work_item` | `AtlassianUser → JiraWorkItem` | Reporter → incident/action |
| `AtlassianTeamAssignedJiraWorkItem` | `atlassian_team_assigned_jira_work_item` | `AtlassianTeam → JiraWorkItem` | Only if Atlassian Team field is set on issues |

---

## 5. Key Limitations & Bonus-Eligibility Blockers

1. **Organization Admin Installation Blocker (Primary Risk):**
   - Adding `read:graph:*` scopes requires **Organization Administrator** rights to install/upgrade the app. A user or Codegeist judge with only Jira Site Admin permissions cannot approve those scopes at installation time.
2. **Unverified Live Site Capability Until Scope Upgrade:**
   - Because `manifest.yml` (`4.8.0`) has zero `read:graph:*` scopes today, we have **not** yet verified live TWG API connectivity (`echo`), Organization Admin rights on `one-atlas-fgyy.atlassian.net`, or whether **Persisted Cypher** is enabled on your tenant (`404 NOT_FOUND` / `FEATURE_UNAVAILABLE` occurs if Persisted Cypher is disabled for the caller/environment).
3. **Silent Empty Results Under Missing Scopes or Missing Tenant Graph Entities:**
   - Unapproved `read:graph:*` scopes return empty arrays without GraphQL errors, and standard sample fixtures (`MOBL-*`) may have no `AtlassianTeam`, `AtlassianGoal`, or external PR nodes unless configured on the Jira Cloud organization.
4. **Pagination Cap (`first <= 25`):**
   - Both Curated Queries and Persisted Cypher cap page size at `25` items.
5. **Non-Substitution Rule:**
   - TWG edges represent actual Atlassian platform graph links (links, ownership, spaces, teams). They **must never** be mixed with or used as substitutes for RemedyTrace's deterministic text/metadata similarity matches or ordinary Jira REST API link displays.
6. **Git / Branch State Note:**
   - Local branch `feat/phase-11-mcp` currently holds uncommitted Phase 11.1 changes; those should be committed cleanly on `feat/phase-11-mcp` before branching `feat/phase-12-teamwork-graph` for Stage 2.

---

## 6. Exact Implementation Plan (Stages 2–5, Conditional on Org-Admin Approval)

1. **Branch Hygiene:** Commit verified Phase 11.1 changes cleanly on `feat/phase-11-mcp`, then create branch `feat/phase-12-teamwork-graph`.
2. **Stage 2A — Scopes & Connectivity Probe (`echo` + Curated Queries):**
   - Add strictly read-only scopes to `manifest.yml`: `read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian` (leaving MCP `rovo:mcp` and `action` modules completely unchanged and read-only).
   - Implement an isolated backend Teamwork Graph gateway (`src/jira/teamwork-graph-client.ts`) and pure response normalizer (`src/core/teamwork-graph.ts`) calling `api.asUser().requestTeamworkGraph(...)`.
   - Extract real ARIs from Jira context & REST metadata (`cloudId` from Forge `context`, numeric `issue.id` / `project.id`, `assignee.accountId` / `reporter.accountId`)—never synthesizing ARIs when IDs are absent.
   - Run **Curated Queries + Direct Lookup** (`jiraWorkItem`, `atlassianTeamsBySpace`, `atlassianUserInTeams`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserReportedJiraWorkItems`, `jiraSpaceWorkItems`) first because they require zero external registration and degrade gracefully cleanly.
3. **Stage 2B — Optional Persisted Cypher (`customQuery`) Enhancement:**
   - Attempt pre-registration of read-only incident-link Cypher query (`jira_work_item_links_jira_work_item | jira_work_item_blocks_jira_work_item | jira_work_item_has_child_jira_work_item`) on `one-atlas-fgyy.atlassian.net` for `appId`. If Persisted Cypher is enabled, configure the returned `queryKey` safely; if unavailable (`FEATURE_UNAVAILABLE`/`NOT_FOUND`), rely cleanly on Curated Queries + Direct Lookup without failing.
4. **Stage 3 — Frontend UI (`jira:issuePanel` & `jira:globalPage`):**
   - Add a clearly separated **Teamwork Graph context** section displaying: source issue keys/ARIs, retrieved nodes (`JiraWorkItem`, `JiraSpace`, `AtlassianUser`, `AtlassianTeam`), exact relationship types, retrieval status (`available`, `empty`, `permission-or-scope-unavailable`, `error`), and an explicit legend distinguishing:
     1. **Teamwork Graph relationships** (Atlassian TWG GraphQL API)
     2. **Deterministic similarity matches** (RemedyTrace matcher)
     3. **Ordinary Jira issue links** (Jira REST v3 `issuelinks`)
5. **Stage 4 & 5 — Testing, Docs, Verification & Development Deploy:**
   - Unit tests (mocked API responses clearly marked as test fixtures) for success, empty graph, missing scopes/permissions (`errors[]` & silent empty), API errors, unsupported relationship types, zero fabricated data, and clear separation from similarity matches.
   - Update `README.md`, architecture docs, `docs/TEAMWORK_GRAPH_FEASIBILITY.md`, and `docs/JUDGE_TESTING.md`, run full verification (`typecheck`, `jest`, `eval`, `build`, `playwright`, `forge lint`), deploy to `development` only, and execute live TWG tests with Org Admin consent on `one-atlas-fgyy.atlassian.net`.
