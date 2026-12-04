# Live Jira Incident Intelligence Architecture

## Overview

Phase 3 connects the deterministic Incident Intelligence Engine ([src/core/incident-intelligence/](file:///d:/AI/remedytrace/src/core/incident-intelligence/index.ts)) to live Jira Cloud data through authenticated, strictly read-only `api.asUser()` requests using the existing `read:jira-work` scope.

## Modules Reused vs Added

| Component | Module | Role |
| --- | --- | --- |
| Reused (Phase 1) | `src/core/health.ts`, `src/core/jira-search.ts`, `src/actions/foundation-status-action.ts` | Preserved foundation status, JQL bounds validator, and Phase 1 Rovo action |
| Reused (Phase 2) | `src/core/incident-intelligence/*` | `INCIDENT_JIRA_SEARCH_FIELDS`, `extractAdfPlainText`, `mapJiraIssueToIncident`, `findSimilarIncidents` (`v2.0.0`) |
| Added (Pure TS) | `src/core/jira-discovery.ts` | Read-only PII-free Jira schema/issue/link diagnostics |
| Added (Pure TS) | `src/core/incident-eligibility.ts` | Explicit incident classification and site-safe bounded JQL construction |
| Added (Pure TS) | `src/core/corrective-actions.ts` | Explicit `issuelinks` / `subtasks` extraction and conservative status/overdue classification |
| Added (Pure TS) | `src/core/live-incident-service.ts` | Issue-panel live analysis (`analyzeLiveJiraIssue`) and bounded global overview (`buildGlobalIncidentOverview`) |
| Added (Forge API) | `src/jira/incident-client.ts`, `src/jira/jira-discovery-client.ts` | `api.asUser().requestJira(...)` data source with request-scoped deduplication and error formatting |
| Upgraded (UI Kit) | `src/frontend/issue-panel-view.tsx`, `src/frontend/foundation-page.tsx` | Native `@forge/react` issue panel (Sections A–E) and bounded global overview |
| Added (Rovo) | `src/actions/incident-actions.ts`, `manifest.yml` | 3 read-only (`actionVerb: GET`) Rovo actions on `remedytrace-assistant` |

## Jira REST API v3 Endpoints & Scopes

| Endpoint | Usage | Scope |
| --- | --- | --- |
| `GET /rest/api/3/issuetype` | Check which incident types exist on the site before building JQL | `read:jira-work` |
| `GET /rest/api/3/issue/{issueIdOrKey}` | Fetch current issue fields + `issuelinks` + `subtasks` | `read:jira-work` |
| `POST /rest/api/3/search/jql` | Bounded historical candidate pagination (`maxResults: 25`, max `4` pages, `365d` window) + batched `issueKey in (...)` corrective-action lookup | `read:jira-work` |

No new scopes or write permissions were added; no major-version approval or reinstall is required.

## Permission, Security & Caching Boundaries

- All Jira queries execute with `api.asUser().requestJira(...)` so Jira project browsing and issue-level security permissions are enforced per signed-in user.
- Request-scoped `Map` caches inside `createAsUserJiraDataSource()` live strictly for one resolver or Rovo action invocation and are discarded immediately afterward—no cross-user or cross-site data leakage is possible.
- If a matched historical incident links to a restricted issue in another project, `fetchIssuesByKeys` tolerates HTTP errors per item and reports inaccessible keys cleanly without failing the rest of the analysis.
