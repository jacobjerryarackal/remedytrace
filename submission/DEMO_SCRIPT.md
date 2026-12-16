# RemedyTrace — Codegeist 2026 Demo Recording Script (4:00 – 4:30)

**Production Site (Read-Only):** `Chrome Incognito` → `https://it-team-usiakl4c.atlassian.net` (`SAM1-34` → `SAM1-15` → `SAM1-39` → `SAM1-43`)  
**Development Site (Phases 1–4 Preview, `5.10.0`):** `Brave normal window` → `https://one-atlas-fgyy.atlassian.net` (`MOBL-305` → `MOBL-286` → `MOBL-310` → `MOBL-314`)  
**Pre-Flight Check:**
1. Production `3.0.0` (`2026-12-12`) does **not** yet include Phases 1–4 (**Overview** `How RemedyTrace works · Quick orientation`, **Incident Detail** `Teamwork Graph context` card, **Assistant** copyable prompts & Demo Mode `<ISSUE-KEY>` guard, and **Evaluation** `remedytrace-adversarial-holdout-v1`). Either promote `main` (`4ef6e6f`) to `production` first before recording on `Chrome Incognito — https://it-team-usiakl4c.atlassian.net`, or rehearse Phases 1–4 on `Brave normal window — https://one-atlas-fgyy.atlassian.net` (`5.10.0`).
2. Keep Jira mutations strictly **OFF** (do not confirm escalation creation, Jira comments, or sample-data deletion on camera). Close personal bookmarks/tabs and keep browser zoom at `100%`.

---

## Timeline Overview (`4:20` Target Pacing)

| Segment | Time | Screen | Core Beat |
|---|---|---|---|
| 1 | `0:00 – 0:35` | **Overview** (`jira:globalPage`) | The recurring incident problem & data boundaries |
| 2 | `0:35 – 1:25` | **Incident Detail** (`SAM1-34` + Issue Panel) | Match `SAM1-34` ↔ `SAM1-15` & explainable evidence |
| 3 | `1:25 – 2:05` | **Incident Detail** (`SAM1-39` & `SAM1-43`) | Unfinished corrective action, existing escalation & confirm-first guard |
| 4 | `2:05 – 2:45` | **Connected Context** (`/connected-context?space=SAM1`) | Teamwork Graph context & zero fabricated edges |
| 5 | `2:45 – 3:30` | **Assistant** + **Ask Rovo** + **MCP** | `remedytrace-assistant`, `remedytrace-triage-skill`, & read-only OAuth 2.1 MCP |
| 6 | `3:30 – 4:20` | **Evaluation** (`/evaluation`) & Wrap-up | Synthetic benchmarks, adversarial hold-out & honest limitations |

---

## Shot-by-Shot Script

### 1. The Recurring Incident Problem & Quick Orientation (`0:00 – 0:35`)
- **Action:** Open Jira in `Chrome Incognito` (`https://it-team-usiakl4c.atlassian.net`) → **Apps → RemedyTrace**. Pause on **Overview** showing the `Current incident → Matched earlier incident → Linked corrective action` focal card (and `How RemedyTrace works · Quick orientation` once `main` `4ef6e6f` is promoted, or on Development `5.10.0`).
- **Show on screen:** Top focal progression, `SAMPLE DATA` vs `Live Jira` boundary clarity, and clean workspace navigation tabs (**Overview**, **Incidents**, **Remediation**, **Connected Context**, **Assistant**, **Evaluation**).
- **Narration:**
  > "Most recurring production outages don't happen because teams never identified a fix — they happen because postmortem action items quietly stall in Jira queues. RemedyTrace is an Atlassian Forge application that gives Jira deterministic incident memory. Without leaving Jira or sending data to external servers, it matches new incidents against historical Jira incidents, surfaces weighted evidence, and checks explicitly linked corrective actions so teams catch unfinished work before it causes another outage."

---

### 2. Historical Match & Explainable Evidence: `SAM1-34` → `SAM1-15` (`0:35 – 1:25`)
- **Action:** Click **Compare** (or open **Incidents** → `SAM1-34`). Highlight **SAM1-34** side by side with **SAM1-15**, then scroll gently to **Evidence signals and exact weights**. *(Briefly mention or show the native `@forge/react` `jira:issuePanel` on `SAM1-34` or keep focus on Incident Detail.)*
- **Show on screen:**
  - `SAM1-34` matched with historical incident `SAM1-15` (`score 0.6596`, **Strong match** tier).
  - Configured threshold bands (`Possible: 0.36`, `Strong: 0.54`).
  - Individual signal breakdown (`summary`, `description`, `svc-*` label fallback vs empty native Jira `components` limitation explicitly noted).
  - Highlighted matching tokens and non-causation disclaimer.
- **Narration:**
  > "Here is an active incident, `SAM1-34`. RemedyTrace compares it deterministically against up to 100 eligible incidents over the last 365 days using our user's own Jira permissions (`api.asUser()`). It surfaces historical incident `SAM1-15` as a Strong match at `0.6596`, well above our `0.36` Possible and `0.54` Strong thresholds. Instead of a black-box LLM confidence number, engineers see the exact highlighted terms and signal contributions—including honest provenance: shared service evidence came from the `svc-*` label fallback because native Jira `components` are empty, and similarity is framed transparently as technical resemblance, not causal proof."

---

### 3. Unfinished Corrective Action (`SAM1-39`), Existing Escalation (`SAM1-43`) & Confirm-First Guard (`1:25 – 2:05`)
- **Action:** Scroll to **Linked corrective actions** and **Existing RemedyTrace escalations** on `SAM1-34`. Click **Notify owner** (or **Create escalation issue** when available on another action) briefly ONLY if showing the modal preview, then immediately click **Cancel** (do not submit!). With `SAM1-43` present, point directly to the persistent **Existing RemedyTrace escalations** card showing `SAM1-43` and duplicate prevention.
- **Show on screen:**
  - Unfinished corrective action `SAM1-39` (`Open` / unresolved status, assignee/owner, age).
  - Separate **Existing RemedyTrace escalations** panel showing `SAM1-43` (discovered across reloads via Jira issue links / property / bounded JQL, linked to `SAM1-34`, `SAM1-15`, and `SAM1-39`).
  - Duplicate prevention: `SAM1-43` is excluded from corrective actions and suppresses duplicate **Create escalation issue** prompts.
- **Narration:**
  > "Once `SAM1-15` matches, RemedyTrace inspects explicit Jira `issuelinks` and subtasks and finds `SAM1-39`, an unfinished corrective action that is still open. Rather than silently creating duplicate tickets or cluttering actions, RemedyTrace discovers existing escalation `SAM1-43` across page reloads, keeps it in a dedicated escalations panel, and disables duplicate escalation creation. When a user chooses to comment on an action or escalate a new pair, RemedyTrace previews the exact Jira payload inside a confirmation modal first and executes every write strictly in user context."

---

### 4. Teamwork Graph Contextual Relationships (`2:05 – 2:45`)
- **Action:** Scroll to the **Teamwork Graph context** card on `SAM1-34` *(visible on Development `5.10.0` / post-promotion `main`; or navigate directly via the top nav on `3.0.0`)*, then click **Inspect `SAM1` in Connected Context** (`/connected-context?space=SAM1`). Click a work-item node to open the right-hand inspector, toggle team nodes or view **Current user's team memberships**, and point to the **Space teams** panel (`Direct space-team relationship unavailable`).
- **Show on screen:**
  - Separation callout: Teamwork Graph enriches investigation context and never alters similarity scores.
  - Interactive Relationship Explorer (`jiraSpaceWorkItems`, `atlassianUserAssignedJiraWorkItems`, `atlassianUserReportedJiraWorkItems`, `atlassianUserInTeams`) with cursor pagination (`first <= 25`).
  - Honest empty handling when `atlassianTeamsBySpace` returns `0` linked teams—rendering an explicit unavailable notice with **zero fabricated `Space → Team` edges**.
- **Narration:**
  > "To connect broader team and project context without polluting deterministic incident matching, RemedyTrace uses five read-only `read:graph:*` Atlassian Teamwork Graph queries via `api.asUser().requestTeamworkGraph`. Inside Incident Detail and the Connected Context workspace, engineers explore work items in the `SAM1` space, assigned and reported items, and their Atlassian team memberships. And when `atlassianTeamsBySpace` returns empty for a site, RemedyTrace surfaces that boundary honestly rather than fabricating space-to-team edges."

---

### 5. Rovo Assistant, Bundled Skill & Read-Only MCP + OAuth 2.1 (`2:45 – 3:30`)
- **Action:** Click **Assistant** (`/rovo`). Show the capability cards (`5` GET actions + `1` confirm-gated `create_escalation`), `remedytrace-triage-skill`, the `RemedyTrace MCP` section (`4` GET tools + endpoint URL + OAuth 2.1 `Connected apps` checklist). Then switch briefly to **Ask Rovo** (or open sidebar) → select **RemedyTrace Assistant** and run one read-only prompt:  
  `"Check SAM1-34 for similar earlier incidents, report exact thresholds (0.36/0.54) and any existing escalation without writing to Jira."`
- **Show on screen:**
  - `RemedyTrace Assistant` (`rovo:agent`): `5` read-only (`GET`) actions vs `1` confirmation-gated `create_escalation` (`CREATE`, `confirmed: true`).
  - Bundled `remedytrace-triage-skill` (`rovo:skill` Preview) orchestrating read-only triage before any write proposal.
  - `RemedyTrace MCP` (`rovo:mcp` Preview): strictly `4` read-only `GET` tools (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`), excluding `create_escalation`, enabled per site under `Connected apps` with OAuth 2.1.
  - Ask Rovo reply citing `SAM1-34`, `SAM1-15`, `0.36 / 0.54` thresholds, `SAM1-39`, existing escalation `SAM1-43`, and explicit zero-write confirmation.
- **Narration:**
  > "RemedyTrace extends cleanly into Atlassian Rovo and external AI clients through OAuth 2.1. On the Assistant manifest, we keep clear permission boundaries: `RemedyTrace Assistant` and its bundled `remedytrace-triage-skill` expose five read-only actions plus a single confirmation-gated `create_escalation` action that refuses to write unless `confirmed: true` is provided. External clients connecting to `RemedyTrace MCP` over OAuth 2.1 get strictly the four read-only GET tools—writes are excluded entirely. Asking Rovo about `SAM1-34` triggers those deterministic actions to report `SAM1-15`, the `0.36` and `0.54` thresholds, unfinished `SAM1-39`, and existing escalation `SAM1-43` without modifying Jira."

---

### 6. Independent Synthetic Evaluation & Honest Limitations (`3:30 – 4:20`)
- **Action:** Click **Evaluation** (`/evaluation`). Pause cleanly over **A · Existing synthetic golden benchmark** (`remedytrace-synthetic-golden-v1`), **B · Author-created adversarial hold-out benchmark** (`remedytrace-adversarial-holdout-v1`, present on Development `5.10.0` / post-promotion `main`), the category breakdown, and the scope boundary banner. Switch briefly back to **Overview** for the closing shot.
- **Show on screen:**
  - `remedytrace-synthetic-golden-v1` (`100.0%` Precision@1/Recall vs Keyword Jaccard `33.3%`, `0` Decoy FPs).
  - `remedytrace-adversarial-holdout-v1` (`60` items / `24` historical pool / `36` cases): Engine `56.3%` recall/P@1 vs Okapi BM25 `75.0%` and Jaccard `62.5%`; Engine `0.0%` FPR, `100.0%` Eligible-Incident No-Match, `100.0%` Non-Incident Gate, `0` Decoy FPs (vs BM25 `0.7%` FPR, `0.0%` Non-Incident Gate, `1` Decoy FP).
  - Scope banner clarifying offline synthetic suites, no external telemetry/egress (`Runs on Atlassian`), and Preview fallbacks.
- **Narration:**
  > "Finally, our Evaluation tab reports deterministic regression and adversarial hold-out checks honestly. On our 25-fixture golden suite, RemedyTrace achieves 100% precision and recall. On our separate 60-item adversarial hold-out suite, we transparently show the trade-off: raw Okapi BM25 achieves higher recall at 75% versus our 56.3% on unseen paraphrases and metadata-stripped tickets, while RemedyTrace maintains a 0% false-positive rate, zero decoy false positives, and 100% non-incident gating—trading aggressive guessing for high-precision operational trust. Both benchmarks are author-created synthetic suites rather than external production logs, and live matching scans up to 100 issues across 365 days. RemedyTrace runs entirely on Atlassian Forge with zero external egress, deterministic Jira REST fallbacks, and full user-permission isolation—turning past postmortems into active incident memory."
