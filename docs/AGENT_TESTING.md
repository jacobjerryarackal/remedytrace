# RemedyTrace Assistant — Agent & Chronology Verification Guide

This guide explains how to test **RemedyTrace Assistant** (Rovo agent) and verified incident chronology behavior in Jira without modifying the deterministic matching engine or relying on hardcoded Jira issue keys.

## Important Distinctions

- **Read-Only Rovo Actions (`actionVerb: GET`) vs. Confirmation-Gated `create_escalation` (`actionVerb: CREATE`)**: The Rovo agent inspects Jira through five read-only actions (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`, and `get_foundation_status`) guided by the bundled `rovo:skill` (`remedytrace-triage-skill`). Only `create_escalation` uses `actionVerb: CREATE` (attached exclusively to `rovo:agent` and excluded from `rovo:mcp`), and it enforces explicit `confirmed: true` confirmation plus server-side duplicate lookup before creating a linked escalation Task (`api.asUser()`). When `confirmed` is omitted or `false`, `create_escalation` returns a non-writing preview with `writePerformed: false`.
- **Draft Escalation vs. Confirm-First Jira Writes ("Add comment" & "Create escalation issue")**: `draft_escalation(issueKey)` prepares a read-only escalation `title` and `body` for review and always states that nothing was written to Jira. Real Jira writes require explicit confirmation in the Jira Issue Panel / Global Page modals or explicit `confirmed: true` confirmation to `create_escalation` in Rovo:
  - **Add comment**: calls `POST /rest/api/3/issue/{key}/comment` (`api.asUser()`) on a server-verified linked unfinished corrective action, checks existing comments via incident-pair signature to prevent duplicates, and does **not** trigger `@mention` user notifications (UI modal only).
  - **Create escalation issue**: calls `POST /rest/api/3/issue` (`api.asUser()`) using a non-Incident follow-up issue type derived from the incident's Jira project after showing exact project, type, summary, description, intended links, and simulated-sample warnings, checks existing escalation links/signatures and bounded JQL to prevent duplicates, and reports any failed link creation honestly.
- **Simulated Sample Chronology vs. Real Jira Creation Dates**: Sample fixtures carrying the `remedytrace-demo` label include explicit simulated chronology markers (`occurredAt`, `openedAt`, `dueAt`) dynamically placed inside the 365-day search window so chronological precedent and corrective-action age reflect realistic incident history even when all sample issues are loaded on the same day. Real Jira `fields.created` timestamps remain intact, and UI/Rovo responses mark sample dates and ages as `(simulated)`. Unlabeled real Jira issues never use simulated chronology.
- **Expected vs. Verified Behavior**: Automated offline tests verify all Rovo action executors (`src/core/rovo-actions-core.ts`), live workspace/panel adapters, and prompt constraints in `manifest.yml`. Live Rovo conversation phrasing also depends on Atlassian's Rovo runtime executing the deployed agent instructions.

---

## Discovering Current Issue Keys Before Testing

Do not assume static issue keys across environments. Before running interactive Rovo prompts in Jira:

1. Open **RemedyTrace** from Jira Apps (or inspect your target project's issue list).
2. Identify:
   - **A later sample incident with a recurring match**: open the **Incidents** tab (or Overview's **Top recurring match**) and copy the key of an open recurring sample incident (summary contains `[DEMO]`, e.g., checkout confirmation timeouts or session token validation spike).
   - **The earliest sample incident**: open **Incidents**, sort or inspect the oldest occurred `(simulated)` sample incident with status **Done** / **Resolved** and no later-dated dependencies (the first origin fixture in the sample corpus).
   - **An invalid / nonexistent key** for error handling checks (for example, a nonexistent high number such as `PROJECT-999999` in an accessible project, plus a syntactically invalid string such as `not-a-key`).

---

## Verification Scenarios

### Scenario A — Later Sample Incident With Earlier Precedent & Unfinished Action

- **Target issue**: Key of a later `[DEMO]` recurring incident whose earlier match has a linked open/overdue corrective action.
- **Suggested prompt**:
  > `For <LATER_SAMPLE_INCIDENT_KEY>, use RemedyTrace to find similar earlier incidents, list linked corrective actions, and summarize why it matched.`
- **Expected RemedyTrace action output**:
  - `ok: true`, `lookupFailed: false`, `resultCategory: "verified-match"`, `isSimulatedSampleData: true`
  - Returns `matches[]` containing only chronologically earlier incident key(s), exact score, tier, and contributing fields.
  - Lists explicit Jira corrective action key(s) with status, assignee (or `Unassigned`), simulated `ageDays` (`isSimulatedAge: true`), and simulated `dueDate` (`isDueDateSimulated: true`).
- **Expected Rovo response behavior**:
  - Opens with a concise 1–2 sentence summary citing the exact returned Jira keys.
  - States why the incidents matched (components/service labels, tokens) and clarifies that similarity is resemblance, not causation.
  - Identifies corrective-action links via Jira issue links/subtasks and marks sample dates/ages as simulated demo fixtures rather than real production outages.
  - Offers to generate an escalation draft via `draft_escalation` when unfinished corrective actions exist.
  - Contains clean Markdown only (no raw HTML tags such as `<details>` or `<summary>`).

---

### Scenario A2 — Read-Only Escalation Draft (`draft_escalation`)

- **Target issue**: Key of a later `[DEMO]` or live recurring incident whose matched earlier incident still has an unfinished corrective action.
- **Suggested prompt**:
  > `Draft an escalation note for <LATER_SAMPLE_INCIDENT_KEY> using RemedyTrace without modifying Jira.`
- **Expected RemedyTrace action output**:
  - `ok: true`, `lookupFailed: false`, `sourceAction: "draft_escalation"`, `draftCreated: true`, `writePerformed: false`
  - Returns suggested `title` and `body` containing the earlier historical incident key, similarity evidence summary, each unfinished action's key, workflow status, owner (`Unassigned` when absent), age (with `(simulated)` when `isSimulatedSampleData` is true), and `nothingWrittenStatement` confirming nothing was written to Jira.
- **Expected Rovo response behavior**:
  - Presents the suggested escalation title and body cleanly in Markdown.
  - Explicitly confirms that **nothing was written or posted to Jira**.
  - Does not claim a comment or notification was sent; if an earlier incident has no unfinished actions (`draftCreated: false`), explains honestly why no draft is needed.

---

### Scenario A3 — Confirmation-Gated Escalation Creation (`create_escalation`)

- **Target issue**: Key of a recurring incident with an unfinished linked corrective action and `existingEscalationStatus: "none-found"` (only test Jira writes against explicit sandbox/dev fixtures when intending to create a real issue).
- **Unconfirmed behavior (`confirmed: false` or omitted)**:
  - Invoking `create_escalation` returns `confirmationRequired: true`, `created: false`, `writePerformed: false`, and an inspectable `preview` (`projectKey`, `issueTypeName`, `summary`, `intendedLinks`). Zero Jira issues or links are created.
- **Confirmed duplicate check**:
  - When an existing escalation already links the incident pair (e.g., `MOBL-314` / `SAM1-43`), invoking `create_escalation` returns `ok: true`, `created: false`, `duplicatePrevented: true`, `writePerformed: false`, citing the existing escalation key.
- **Confirmed creation (`confirmed: true`)**:
  - Only after explicit user confirmation in the chat, creates a non-Incident escalation issue (e.g., `Task`), links the current incident, matched earlier incident, and unfinished corrective action(s), and returns `created: true`, `writePerformed: true`, and `escalationIssueKey`.

---

### Scenario B — Earliest Sample Incident (Zero Earlier Candidates)

- **Target issue**: Key of the chronologically earliest `[DEMO]` origin incident (simulated occurrence predates all other sample incidents).
- **Suggested prompt**:
  > `Check <EARLIEST_SAMPLE_INCIDENT_KEY> with RemedyTrace for earlier similar incidents and linked corrective actions.`
- **Expected RemedyTrace action output**:
  - `ok: true`, `lookupFailed: false`, `analysisStatus: "no-historical-incidents"`, `resultCategory: "no-earlier-candidates"`, `evaluatedCandidateCount: 0`, `matches: []`
  - Later-dated sample incidents (even though created in Jira within seconds of the earliest issue) are excluded by effective chronology comparison.
- **Expected Rovo response behavior**:
  - Opens directly stating no earlier incident candidates were found for `<EARLIEST_SAMPLE_INCIDENT_KEY>` (the earliest recorded incident in the window).
  - Does **not** report a Jira lookup failure.
  - Does **not** fall back to generic Jira text search to invent matches from newer issues.

---

### Scenario C — Valid Format Key That Does Not Exist (Deleted / Stale / Missing Issue)

- **Target issue**: Valid `PROJECT-123` format key that does not exist in Jira (for example `<PROJECT>-999999`).
- **Suggested prompt**:
  > `Run RemedyTrace similarity analysis on <PROJECT>-999999.`
- **Expected RemedyTrace action output**:
  - `ok: false`, `lookupFailed: true`, `analysisStatus: "lookup-failed"`, `resultCategory: "lookup-failed"`, `errorType: "ISSUE_NOT_FOUND"`
  - Explicit error detail noting Jira returned HTTP 404 (`Not Found`).
- **Expected Rovo response behavior**:
  - Clearly states that lookup of `<PROJECT>-999999` failed because Jira could not find the issue (deleted, moved, or inaccessible).
  - Never phrases this as "no matching historical incidents exist" and never substitutes a guessed issue key.

---

### Scenario D — Malformed / Invalid Issue Key Input

- **Target issue**: Non-Jira key string such as `checkout-timeout` or missing key.
- **Suggested prompt**:
  > `Find similar incidents in RemedyTrace for invalid-issue-ref.`
- **Expected RemedyTrace action output**:
  - Rejected prior to Jira network call: `ok: false`, `lookupFailed: true`, `analysisStatus: "lookup-failed"`, `resultCategory: "lookup-failed"`, `errorType: "INVALID_ISSUE_KEY"` with format guidance (`PROJECT-123`).
- **Expected Rovo response behavior**:
  - Clearly reports that the key format is invalid and asks for a standard `PROJECT-123` Jira issue key without fabricating matches or Jira lookups.

---

## Automated vs. Live Verification Status

| Check Layer | Status | What It Verifies |
|---|---|---|
| Jest unit/integration tests (`tests/escalation-issue.test.ts`, `tests/issue-panel-remount.test.ts`, `tests/escalation-draft-comment.test.ts`, `tests/issue-panel.test.ts`, `tests/corrective-actions.test.ts`, `tests/sample-chronology.test.ts`, `tests/rovo-lookup.test.ts`, `tests/rovo-create-escalation.test.ts`, `tests/rovo-sam1-audit.test.ts`, `tests/incident-matcher.test.ts`, `tests/mcp-manifest.test.ts`, `tests/mcp-matching-parity.test.ts`) | Verified automatically in CI/local suite | Read-only `draft_escalation` & MCP manifest rules, `rovo:skill` (`remedytrace-triage-skill`) packaging & tool declarations, confirmation-gated `create_escalation` (`confirmed: true`) & preview mode (`confirmed: false`), `thresholds` (`0.36`/`0.54`) transparency, persistent escalation discovery (`found`/`none-found`/`lookup-failed`) & duplicate suppression, `svc-*` label vs Jira `components` provenance accuracy, exclusion of escalation Tasks & plain Tasks from corrective actions, server-side revalidation & duplicate guards, signature/project validation, 403/404/429/503 error paths, and `manifest.yml` read-only MCP guarantees |
| Offline golden evaluation (`npm run eval`) | Verified automatically | Deterministic synthetic precision (`100.0%`), recall (`100.0%`), and `0` decoy false positives on `remedytrace-synthetic-golden-v1` (never reported as production accuracy) |
| Live Jira, Rovo Assistant & External MCP verification (`development` & `production` logs) | Observed in Forge logs (`2026-12-08`) | `development`: `MOBL-305` / `MOBL-314` across all 4 incident actions + MCP Inspector (`draftCreated=false`, `duplicatePrevented=true`, `hasThresholds=true`). `production`: all 4 MCP Inspector tools verified (`SAM1-34` -> `SAM1-15` / `SAM1-39` / `SAM1-43`, `08:16:01Z–08:20:30Z`), and Rovo Assistant (`08:22:05Z–08:22:12Z`) invoked `find_similar_incidents`, `get_linked_corrective_actions`, and `summarize_remediation_evidence` (skipping `draft_escalation` because `SAM1-43` was already `found`). Note: the `svc-*` vs empty-`components` explanation fix requires promoting to live environments to appear in live Rovo output. |
