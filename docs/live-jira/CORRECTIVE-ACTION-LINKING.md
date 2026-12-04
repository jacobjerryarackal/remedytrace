# Corrective-Action Discovery & Linking Model

## Explicit-Relationship Principle (`src/core/corrective-actions.ts`)

RemedyTrace **never infers** a corrective action merely because an arbitrary task shares words with an incident. A follow-up item is associated with a matched historical incident **only** when Jira records an explicit structural relationship:

1. `fields.issuelinks` (`inwardIssue` or `outwardIssue`, preserving `type.inward` / `type.outward` / `type.name`).
2. `fields.subtasks` on the historical incident (`Sub-task`).

## Corrective-Action Qualification

Once fetched in batch via `POST /rest/api/3/search/jql` (`issueKey in (...)`), a linked issue qualifies as a corrective action via:

- **Explicit issue type** (`explicit-issue-type`): `Corrective Action`, `corrective-action`, `Remediation`, `Post-incident review`, `[System] Post-incident review`, `[System] Problem`.
- **Explicit label** (`explicit-label`): `corrective-action`, `remediation`, `postmortem-action`, `follow-up`.
- **Explicit linked follow-up work item** (`explicit-linked-follow-up`): `Task`, `Sub-task`, `Bug`, `Story`, `Improvement`, `Change`, or `[System] Change` explicitly linked from a historical incident (peer incidents and non-delivery types like `Solutions` or `Epic` are excluded).

If zero explicit corrective actions exist on a historical match, RemedyTrace displays `"No linked corrective action found."`.

## Status & Overdue Classification

`classifyCorrectiveActionStatus()` uses Jira's `status.name` and `status.statusCategory` (`new` / `indeterminate` / `done`) conservatively:

- **Blocked**: status name matches blocked / impediment / on hold / stalled / waiting.
- **Completed**: `statusCategory` is `Done` / `done`, or status name is `Done`, `Closed`, `Resolved`, `Completed`, `Fixed`.
- **In progress**: `statusCategory` is `In Progress` / `indeterminate`.
- **Open**: `statusCategory` is `To Do` / `new`, or status name is `Open`, `To Do`, `Backlog`, `Reopened`.
- **Unknown**: missing or unrecognized status/category.

**Overdue rule:** `isOverdue` is `true` **only** when `isUnfinished` (`Open`, `In progress`, or `Blocked`) **and** `duedate` is explicitly set in Jira and earlier than the current timestamp. Unfinished tasks without a `duedate` are never marked overdue.
