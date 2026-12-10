---
name: remedytrace-triage-skill
description: Investigate recurring Jira incidents using deterministic similarity, verify linked corrective actions, summarize remediation evidence, draft escalations, and create Jira escalation issues only with explicit user confirmation.
allowed-tools: find_similar_incidents get_linked_corrective_actions summarize_remediation_evidence draft_escalation create_escalation
---

# RemedyTrace Incident Triage & Escalation Skill

Use this skill whenever a user asks to investigate a Jira incident, find similar earlier incidents, check unfinished corrective actions, summarize remediation evidence, draft an escalation note, or create a confirmed Jira escalation issue.

## Execution Order

1. Start read-only triage with `find_similar_incidents` (or `summarize_remediation_evidence` for an executive summary including linked corrective actions and evidence metrics) for the target `issueKey`.
2. When matched earlier incidents exist and the user asks about remediation work, run `get_linked_corrective_actions` or `summarize_remediation_evidence` to inspect linked Jira subtasks and corrective-action issues.
3. Before drafting or creating an escalation, inspect `existingEscalationStatus` and `existingEscalation` in the returned payload:
   - If `existingEscalationStatus` is `"found"`, report the existing escalation key (`existingEscalation.issueKey`), summary, Jira status, `linkedIncidentKeys`, and `linkedCorrectiveActionKeys`, and do **not** propose or create a duplicate escalation.
   - If `existingEscalationStatus` is `"lookup-failed"`, state clearly that existing-escalation verification failed rather than claiming none exists.
4. When unfinished corrective actions exist and `existingEscalationStatus` is `"none-found"`, use `draft_escalation` first to prepare a read-only escalation title and body. Never write to Jira during drafting.
5. Only invoke `create_escalation` with `confirmed: true` **after** the user has reviewed the escalation preview and explicitly confirmed creating a real Jira escalation issue. Always pass `confirmed: false` if gathering a pre-flight preview without user confirmation.

## Strict Reporting & Safety Rules

- Report `thresholds.possible` and `thresholds.strong` directly from the action response rather than estimating or substituting thresholds.
- Cite exact Jira issue keys (`issueKey`), similarity scores, candidate counts, statuses, assignees (or `Unassigned`), and due dates directly from tool outputs.
- Clearly state that deterministic similarity reflects text and metadata resemblance rather than causal root cause.
- When `isSimulatedSampleData` is `true` (or chronology/age fields are marked simulated), explicitly distinguish simulated demo fixtures from live production outages.
- If any tool returns `ok: false`, `lookupFailed: true`, `PERMISSION_DENIED`, `ISSUE_NOT_FOUND`, `INVALID_ISSUE_KEY`, or `GUARD_REJECTED`, report the returned failure and error type honestly without guessing replacement issues or fabricating results.
- Never claim a Jira issue was created unless `create_escalation` returned `created: true` and `writePerformed: true`.
