# Incident Eligibility Strategy & Live Site Discovery

## Authenticated Jira Discovery Findings (`one-atlas-fgyy.atlassian.net`)

Executed read-only via `discoverJiraData` (`api.asUser()`, `GET /rest/api/3/issuetype`, bounded `POST /rest/api/3/search/jql` across `created >= -365d`, and `GET /rest/api/3/issue/{key}`):

| Item | Actual Finding |
| --- | --- |
| Available issue types | `[System] Incident`, `Security Incident`, `[System] Post-incident review`, `[System] Problem`, `[System] Change`, `[System] Service request`, `Task`, `Bug`, `Story`, `Epic`, `Solutions`, `Bet`, `Edition`, `Questions for HR`, `Sub-task`, etc. (no custom `Incident` or `Corrective Action` type) |
| Projects observed (365d window) | `HR`, `ITO`, `ITS`, `MOBL` (6 issues: 5 `Task`, 1 `Epic`), `MPLAT` (Jira Product Discovery) — 49 recent issues total |
| Explicit incident records | **1** (`ITS-6258`, issue type `[System] Incident`) |
| Explicit incident labels / components | Labels: `VIP` (2 issues); `incident` / `corrective-action` labels: **0**; Components: **0** |
| Explicit corrective-action records | **0** |
| Explicit incident-action links | **0** (`23` linked issues exist in `MPLAT` using `Discovery - Connected` between `Solutions` items; `ITS-6258` has 0 links and 0 subtasks) |
| Missing information | Older issues outside the 365-day window were not scanned; site currently lacks >=2 incidents or linked corrective actions to exercise multi-incident matching live |

## Eligibility Rules (`src/core/incident-eligibility.ts`)

Ordinary Jira `Task`, `Bug`, `Story`, `Epic`, `Solutions`, or `[System] Service request` items (such as `MOBL-57`) are **never** silently classified as production incidents. An issue is eligible only if it satisfies one of:

1. **Incident issue type** (`DEFAULT_INCIDENT_ISSUE_TYPES`): `Incident`, `[System] Incident`, or `Security Incident` (case-insensitive).
2. **Explicit incident label** (`DEFAULT_INCIDENT_LABELS`): label `incident` (case-insensitive) — supporting empty Jira Software judge sites that lack JSM system types.
3. **Documented project rule** (`projectRules`): optional per-project `{ projectKey, issueTypes, requiredLabels }` overrides (empty by default).

## Site-Safe Bounded JQL Construction

Before calling `POST /rest/api/3/search/jql`, `resolveAvailableIncidentTypeNames()` checks `GET /rest/api/3/issuetype` so JQL only references issue types that actually exist on the site:
- Sites with JSM incident types (like `one-atlas-fgyy.atlassian.net`): `(issuetype in ("Security Incident", "[System] Incident") OR labels = "incident") AND created >= -365d ORDER BY created DESC`
- Sites without JSM incident types (empty Jira Software sites): `labels = "incident" AND created >= -365d ORDER BY created DESC`
