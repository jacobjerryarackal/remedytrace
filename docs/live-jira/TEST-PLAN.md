# Phase 3 Test Plan & Live Validation Guide

## Automated Test Suite (Mocked Jira Responses, Zero Live Jira Dependency)

| Test Suite | Coverage |
| --- | --- |
| `tests/jira-discovery.test.ts` | `GET /rest/api/3/issuetype`, bounded `POST /rest/api/3/search/jql`, `GET /rest/api/3/issue/{key}`, non-PII guarantee |
| `tests/incident-eligibility.test.ts` | `[System] Incident`, `Security Incident`, `incident` label, non-classification of `Task`/`Bug`/`Epic`/`Solutions`, site-safe JQL |
| `tests/corrective-actions.test.ts` | `issuelinks`/`subtasks` extraction, peer-incident exclusion, `Open`/`In progress`/`Completed`/`Blocked`/`Unknown`, `duedate` overdue check, empty `"No linked corrective action found."` |
| `tests/live-jira-integration.test.ts` | End-to-end issue panel, global overview, pagination, self-exclusion, Rovo actions, `ITS-6258` single-incident site, empty project, HTTP `401`/`403`/`429` error handling |
| `tests/issue-panel.test.ts` & `tests/foundation-page.test.ts` | UI Kit loader state transitions for `analyzeIssueIncident`, `getGlobalIncidentOverview`, plus Phase 1 regression |
| `tests/core-isolation.test.ts`, `tests/incident-*.test.ts`, `tests/jira-search.test.ts`, `tests/health-resolver.test.ts`, `tests/foundation-status-action.test.ts` | Full Phase 1 and Phase 2 regression suite |

## Manual Development-Site Validation Steps

Since `one-atlas-fgyy.atlassian.net` currently has only **1** explicit incident (`ITS-6258`) and **0** linked corrective actions in the last 365 days:

1. **Verify honest non-incident state on `MOBL-57`:**
   - Open `MOBL-57` -> RemedyTrace issue panel -> confirms `Not classified as incident` (`Task`), 0 historical matches shown, no fabricated incident classification.
2. **Verify honest single-incident state on `ITS-6258`:**
   - Open `ITS-6258` -> RemedyTrace issue panel -> confirms `Eligible incident` (`[System] Incident`), `0` historical candidates evaluated in last 365 days, and `No reliable historical match found`.
3. **Verify global page empty/single-incident overview:**
   - Open the **RemedyTrace** global page -> confirms `Last 365 days` window, `Eligible incidents loaded: 1`, `Incidents with matches: 0`, `Open linked corrective actions: 0`, and honest explanation referencing `ITS-6258`.
4. **Optional manual live match validation (user-controlled, outside automated app writes):**
   - If you wish to observe live matching + forgotten remediation in the UI without automated seeding, manually create two test issues labeled `incident` sharing a technical symptom/component and link an open `Task` labeled `corrective-action` to the earlier incident, then open the newer incident's RemedyTrace panel (and clean them up afterward).
