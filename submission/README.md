# RemedyTrace — Codegeist 2026 Submission Package

This directory organizes the final hackathon submission materials for **RemedyTrace**, derived strictly from the verified implementation on `main` (`4ef6e6f`).

## Package Contents

- **[Demo Recording Script (4:00 – 4:30)](./DEMO_SCRIPT.md):** Exact browser navigation, visual cues, and narration covering the recurring incident problem, historical matching, unfinished corrective actions, existing escalation detection, Teamwork Graph context, Rovo Assistant + Skill, read-only OAuth 2.1 MCP tools, and independent synthetic evaluation with honest limitations.
- **[Devpost Submission Checklist & Copy](./DEVPOST_SUBMISSION_CHECKLIST.md):** Ready-to-paste Devpost narrative fields, architecture & privacy summaries, installation & admin-consent guidance, bonus-track evidence, and final pre-submission sign-off items.

## Supporting Documentation Index

- **[README.md](../README.md):** Product overview, architecture diagram, `5-Minute Judge Walkthrough`, evaluation benchmarks, and release status.
- **[PRIVACY.md](../PRIVACY.md):** Public privacy policy disclosing all `7` OAuth scopes (`read:jira-work`, `write:jira-work`, `5` `read:graph:*`), confirmation-gated writes, `rovo:skill` / `rovo:mcp` Preview modules, transient tab caching, and support contact (`jacobjerryarackal123@gmail.com`).
- **[docs/JUDGE_TESTING.md](../docs/JUDGE_TESTING.md):** Fresh-site judge installation sequence, Organization Administrator consent requirements, `remedytrace-demo` lifecycle, and troubleshooting.
- **[docs/MCP_SETUP.md](../docs/MCP_SETUP.md):** Site-level `Connected apps` enablement, OAuth 2.1 flow, client configuration snippets, and Preview caveats for the `4` strictly read-only `GET` MCP tools.

## Target Environments & Safety Rules

- **Development Verification (`5.10.0` — `Up-to-date`):** **Brave normal window** → `https://one-atlas-fgyy.atlassian.net`
- **Production Recording / Read-Only Inspection (`3.0.0` — `Up-to-date`):** **Chrome Incognito** → `https://it-team-usiakl4c.atlassian.net`
  > **Release Note Before Recording:** Production `3.0.0` (`2026-12-12`) precedes Phases 1–4 (`Evaluation` adversarial hold-out, `Incident Detail` Teamwork Graph context card, `Overview` quick orientation, `Assistant` copyable prompts & Demo Mode `<ISSUE-KEY>` isolation) currently deployed in Development `5.10.0`. If demonstrating Phases 1–4 on Production in Chrome Incognito, promote `main` (`4ef6e6f`) to `production` with explicit approval first.
- **Read-Only Recording Discipline:** Never click confirm on Jira write modals, create escalations, edit sample issues, or expose signed Developer Console installation URLs in recorded frames or repository commits.
