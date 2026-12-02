# RemedyTrace — SPEC.md

> The memory behind every incident. Find the recurring incident. Trace the unfinished fix. Prevent the next failure.

Hackathon: Codegeist 2026 (Atlassian Forge). Category: Apps for Software Teams.
Primary bonus: Best Agents (`rovo:agent` + `action`). Secondary: Best Atlassian MCP (`rovo:mcp`), only after everything else works. Teamwork Graph is deferred. Marketplace is lowest priority and must never interfere with the judge-installable application.
Deadline: Dec 22, 2026, 12:00 PM PST. Deploy and judge-test by Dec 18.

## 1. One-sentence pitch
When a new incident appears in Jira, RemedyTrace shows the earlier incident it repeats and the fix the team promised but never finished.

## 2. User and problem
- **User:** Engineering Manager or SRE Lead at a software company with several teams. Secondary: the on-call engineer.
- **Problem:** Postmortems create corrective-action tickets. Those tickets get forgotten. The same failure returns.
- **Today:** Someone manually searches old incidents and checks whether the fix ticket was ever finished.
- **Evidence to gather (do NOT cite the 67% blog statistic until the primary source is verified):** Google SRE postmortem guidance, PagerDuty incident research, DORA, Atlassian DevEx 2025 (50% of developers lose 10+ hours/week; finding information is the top time-waster). Talk to 2-3 on-call engineers.

## 3. USP (the one thing)
Connect a CURRENT incident to an UNFINISHED corrective action from a PREVIOUS incident, with visible evidence.
We are not a chatbot and not generic "similar ticket" search.

## 4. Non-goals (do not build)
- No outage-prevention claims. Say "surfaces unfinished fixes before recurrence".
- No separate database that duplicates Jira. Jira is the source of truth.
- No runtime dependency on an external LLM or API key.
- No coding-agent safety check, Confluence weekly report, or auto-assignment in v1.
- No more than the 3 features below.

## 5. Hard constraints
1. Real single Forge app with `manifest.yml` (`nodejs24.x` runtime) and native Forge UI Kit (`@forge/react`); no Next.js, Vite, Tailwind CSS, or shadcn/ui.
2. Permanent dashboard surface is `jira:globalPage` only; issue-level intelligence lives in `jira:issuePanel`.
3. Installable by judges on an EMPTY site via an installation link. Judging runs Jan 5 - Feb 3, 2027.
4. Core features (issue panel + dashboard) work WITHOUT Rovo. The Rovo agent is an additional layer.
5. Matching is deterministic code in `src/core/` with zero Forge API or LLM dependencies. The Rovo agent provides the conversational layer.
6. Jira searches must use `POST /rest/api/3/search/jql` with bounded JQL, explicit `fields`, and `nextPageToken` pagination.
7. Any write to Jira (create task, comment, link) requires an explicit user confirmation click.
8. Respect user permissions (prefer `asUser` requests). Verify scopes before deploying.
9. Include an idempotent "Load sample data" action and safe cleanup policy.

## 6. Data conventions (configurable constants in one file)
- **Incident** = Jira issue of type "Incident" (fallback: label `incident`).
- **Service** = Jira component (fallback: label `svc-<name>`).
- **Corrective action** = issue linked to an incident AND (issue type "Corrective Action" OR label `corrective-action`).
- **Unfinished** = corrective action whose status category is not Done.
- Also record: assignee (or "Unassigned"), created date, days open, priority.

## 7. Matching engine (pure functions, fully unit-tested)
Inputs: new incident + historical incidents. Output: ranked matches, each with evidence.

Score = weighted sum, weights in `config.ts`:
1. Same service/component (high weight)
2. Shared labels
3. Text similarity of summary + description (TF-IDF / BM25 style cosine, stopwords removed, error-code and exception-name tokens boosted)
4. Existing issue links between the two incidents

Confidence tiers: **Strong**, **Possible**, **No strong match** (show why; avoid false alarms).
Every match shows an evidence list in plain words, for example:
"Same service: checkout-api | 5 shared terms: connection, pool, exhausted, timeout, db | Linked postmortem PM-87".
Never claim an action is unfinished without reading its real Jira status.

## 8. Features and acceptance criteria

### F1 Incident Memory (issue panel)
- Panel on every Incident issue lists top matches with tier, date, root cause text (from description/postmortem field), and evidence.
- AC: on the seeded data, all 6 true repeat pairs rank in the top 2; the 5 decoys are not marked Strong.

### F2 Forgotten Remediation (signature feature)
- For each Strong/Possible match, list its corrective actions with status, owner, days open.
- Highlight unfinished ones: "Still open: PM-134, unassigned, 94 days".
- Buttons (each needs confirmation): Open original, Comment on the action to notify its owner, Create escalation task linked to both incidents.
- AC: unfinished vs completed fixes are always correct versus Jira; confirmation dialog shown before any write.

### F3 Reliability Debt Dashboard
- Table: open corrective actions across services, sorted by recurrence evidence (number of later incidents matching the same service/terms), with overdue flag.
- Summary counts: open actions, overdue, services with repeat incidents.
- Each row links to the evidence, no unexplained "risk scores".
- AC: numbers reconcile with a JQL search a human can run.

## 9. Rovo agent (Best Agents bonus)
Actions (Forge functions, read-only unless stated):
- `find_similar_incidents(incidentKey)`
- `get_open_corrective_actions(service | incidentKey)`
- `get_remediation_summary(service)`
- `draft_escalation(incidentKey)` returns text only
- `create_escalation(incidentKey, confirmed=true)` write action, requires confirmation
Agent prompt rules: use only data returned by actions; cite issue keys; say "no strong match" when true; never invent incidents.
Verify: multi-product compatibility if the agent must read Jira and Confluence.

## 10. MCP (only if all else is green)
Expose the SAME read-only actions via `rovo:mcp`. Preview feature; admin must enable tools. Demo story: an external coding agent asks "any unfinished fixes on checkout-api?".

## 11. Sample data (generated by script AND by the "Load sample data" button)
- 25 incidents across 5 services; 6 true repeat pairs; 5 lookalike decoys (similar words, different root cause); 4 unfinished corrective actions (one unassigned, one 90+ days old); 3 completed fixes.
- Realistic names, timestamps and root causes. No lorem ipsum.
- **Demo data policy:** apply label `remedytrace-demo`, prefix demo issue summaries with `[DEMO]`, never prefix Jira issue keys, keep loader idempotent, and restrict cleanup strictly to issues carrying `remedytrace-demo` (never modify or delete unrelated Jira records).

## 12. Evaluation (`npm run eval`)
- Labeled pairs from the sample data (repeat / not repeat).
- Report precision and recall for: keyword-only baseline vs RemedyTrace matcher.
- Report time to find the unfinished fix: manual JQL search (timed) vs RemedyTrace (timed).
- Use these real numbers on the before/after slide.

## 13. Day-1 spikes (verify before building anything else)
- [ ] `forge site provision`, deploy and `forge install --demo-site`; confirm Rovo Chat appears
- [ ] Deploy the hello-world Rovo agent; see it in Browse agents
- [ ] Confirm module names and scopes with the Forge MCP server (`jira:issuePanel`, `jira:globalPage`, `rovo:agent`, `action`, `rovo:mcp`)
- [ ] Confirm `POST /rest/api/3/search/jql` works `asUser` with `read:jira-work`
- [ ] Create the install link and install on a second account

## 14. Milestones
- Dec 1-3: spikes, SPEC/DESIGN locked, sample data script
- Dec 4-7: Forge app skeleton, Jira retrieval, issue panel shell
- Dec 8-11: matching engine + tests, remediation correlation, evidence text
- Dec 12-14: Rovo agent + actions
- Dec 15-17: dashboard, escalation flow, eval, polish
- Dec 18: deployed, install link tested by a second account
- Dec 19-21: README, judge instructions, 5-minute video, bonus write-up
- Dec 22: submit well before noon PST (about 1:30 AM IST Dec 23)

## 15. Demo storyboard (every feature has a moment)
0:00 problem question to the audience | 0:35 evidence | 1:15 open a new incident; show the match | 1:50 the unfinished fix and owner | 2:30 agent investigates and drafts escalation | 3:20 dashboard | 4:10 measured before/after | 4:40 close: "It remembers what your organization promised to fix."

## 16. Rules for the coding agent (Antigravity)
1. Before writing Forge code, query the Forge MCP server; do not guess module or API names.
2. Matching code first, with tests, before any UI.
3. Never call an external LLM at runtime.
4. Keep commits small; run tests before each commit.
5. Do not add features not in this SPEC. Ask first.
6. Read DESIGN.md before any UI work.

## 17. Submission checklist
- [ ] Working install link + setup/config steps + how to load sample data
- [ ] Public YouTube video under 5 minutes (shows bonus features working)
- [ ] Description incl. how it meets the Forge requirement
- [ ] Category and bonus prizes selected, bonus explanation written
- [ ] Tested install from a fresh account with no Rovo and with Rovo
