# RemedyTrace — Judge Installation & Testing Guide

> **The memory behind every incident:** When a new incident appears in Jira, RemedyTrace surfaces the earlier historical incident it resembles, shows the deterministic evidence behind the match, and traces any linked corrective actions that remain unfinished.

---

## 1. Prerequisites & Site-Admin Requirement

- **Atlassian Jira Cloud site:** Any Jira Cloud Software or Jira Service Management (JSM) site where you hold **Jira Site Administrator** (or Organization Admin) privileges.
- **Admin requirement for installation:** Installing or upgrading a Forge app that declares `read:jira-work` and `write:jira-work` requires an Atlassian Site Administrator on the target Jira Cloud tenant.
- **Project permissions for testing sample data (`Load sample incidents` / `Remove sample data`):** The logged-in user operating RemedyTrace in Jira needs **Browse Projects**, **Create Issues**, **Link Issues**, **Transition Issues**, and **Delete Issues** permissions in the selected target Jira project.

## 2. Production Installation Link Status

- **Production installation link:** *Pending distribution configuration* (no shareable production installation URL has been published yet).
- RemedyTrace must have distribution/sharing enabled in the Atlassian Developer Console (`Distribution -> Share with external sites` or Marketplace) before an external site administrator can install the production build via a shareable installation link. Until distribution settings are configured and verified, external site installation links remain pending and unpublished.

## 3. Installation Instructions (Fresh Jira Cloud Site)

Once a verified installation link is opened in your browser:

1. Sign in as a **Jira Site Administrator** for your target test site.
2. Open the installation URL and select your destination **Jira Cloud site** from the dropdown.
3. Review the requested OAuth scopes:
   - `read:jira-work` — search recent incidents, read issue descriptions/metadata, and inspect linked corrective actions using the current user's Jira permissions.
   - `write:jira-work` — only used when you explicitly trigger and confirm Jira UI actions (**Notify owner** comment on an unfinished corrective action, **Create escalation issue**, or **Load sample incidents** / **Remove sample data**).
   - **Connected Context branch (`feat/teamwork-graph` / Development `5.4.0+` only):** additionally declares 5 read-only Teamwork Graph scopes (`read:graph:issue:jira`, `read:graph:issue-status:jira`, `read:graph:project:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian`), which require **Organization Administrator** approval at installation time (`main` Production `v2.5.0` omits `read:graph:*` scopes).
4. Click **Get app** / **Accept** to complete installation on your Jira Cloud site.

## 4. First-Time Setup

1. Open your Jira Cloud site in a browser.
2. In the top navigation bar, select **Apps → RemedyTrace** (opens the RemedyTrace `jira:globalPage` workspace).
3. On a fresh Jira site with zero or fewer than 2 historical incidents, RemedyTrace loads **Live Jira** mode cleanly and explains why cross-incident matching requires at least 2 eligible incidents.
4. No background configuration files, external database setup, or API keys are required.

## 5. Live Jira Mode vs. Demo Mode

- **Live Jira Mode (default):**
  - Queries Jira REST API v3 directly as the current user (`api.asUser()`).
  - Never falls back to in-memory demo fixtures.
  - When real Jira issues carrying the `remedytrace-demo` label exist in the workspace, a visible **`SAMPLE DATA`** banner appears at the top with a **Remove sample data** action.
- **Demo Mode (`Demo Mode` toggle or `Preview demo data`):**
  - Runs strictly in-memory against isolated synthetic evaluation fixtures (`remedytrace-synthetic-golden-v1`).
  - Displays an unmistakable **`DEMO DATA`** warning banner at all times.
  - Never reads from or writes to Jira.

## 6. Loading Sample Data (With Confirmation & Progress)

Because empty evaluation Jira sites often lack historical incident-action pairs, RemedyTrace includes a confirmation-gated, idempotent sample-data loader directly in **Live Jira** mode:

1. In **Overview** (either in the empty-state card or the **Jira sample data** footer bar), select a target project from the **Project** picker (for example, your clean test Software project).
2. Click **Load sample incidents**.
3. Review the confirmation dialog identifying the target Jira project, the exact scope (`25` sample incidents and `7` corrective actions carrying `remedytrace-demo` with `[DEMO]` summary prefixes in Jira), and the non-modification guarantee for existing unrelated issues.
4. Click **Confirm load into \<PROJECT\>**.
5. Watch the 5 resumable steps execute cleanly in sequence:
   - `1 · Incident batch 1` (12 earliest origin and historical incidents)
   - `2 · Incident batch 2` (13 repeat and edge-case incidents)
   - `3 · Corrective actions` (7 corrective-action tasks)
   - `4 · Explicit Jira issue links` (7 issue links connecting corrective actions to historical origins)
   - `5 · Incident & corrective-action status transitions` (transitions the `15` Resolved sample incidents and `3` completed corrective actions to Done when permitted by the project workflow, while keeping the `10` Open incidents and `4` unfinished corrective actions unresolved; displays warnings if create screens strip optional fields or no Done transition exists)
6. **Resumable & idempotent:** If a step encounters a transient Jira timeout or rate limit, click **Resume from failed step**; existing `remedytrace-demo` issues and links are reused without creating duplicates.

## 7. Expected Sample Dataset, Statuses & Simulated Chronology

After all 5 steps complete inside your chosen Jira project, Jira holds:

- **25 incident issues** labeled `remedytrace-demo` and prefixed `[DEMO]` in their Jira summaries (RemedyTrace strips `[DEMO]` and `[FIXTURE]` prefixes in app UI titles for readability while preserving real Jira summaries, keys, and labels):
  - **Expected sample incident statuses:** `15` historical/resolved origin and intermediate fixtures are transitioned to a **Done** / Resolved workflow status (when supported by the project workflow), while `10` remain **Open** (including the active recurring incidents so the incident list reflects realistic open vs. resolved history).
  - If your target project exposes an **Incident** issue type, RemedyTrace uses it; otherwise it uses **Task** with the explicit **`incident`** label and indicates **`Incident via label (Task)`** in UI badges.
  - Service components use matching project components when present, or `svc-<service>` labels automatically.
- **7 corrective-action issues** labeled `corrective-action` and `remedytrace-demo`:
  - **4 unfinished** corrective actions (`Open` / unresolved, including **1 Unassigned** checkout database timeout action and overdue actions).
  - **3 completed** corrective actions transitioned to a **Done**-category workflow status.
- **7 explicit Jira issue links** linking each corrective action to its corresponding historical origin incident.

### Why Sample Dates Are Labelled `(simulated)` & How Chronology Markers Work

Jira Cloud REST APIs (`POST /rest/api/3/issue` and `POST /rest/api/3/issue/bulk`) do not allow backdating Jira's system `fields.created` timestamp—every sample issue created during loading receives the actual Jira timestamp of that load. Without realistic time spacing, every historical incident would appear to occur on the same day, distorting chronological precedent (`earlier` vs. `later`) and causing every corrective action to appear `0d` old.

To keep sample chronology realistic and 100% transparent:
- **Bracketed chronology marker in Jira descriptions:** Only issues created with the `remedytrace-demo` label receive an explicit metadata line appended to their description:
  - Sample incidents: `[remedytrace-demo-chronology occurredAt="<YYYY-MM-DDTHH:MM:SS.sssZ>"]`
  - Sample corrective actions: `[remedytrace-demo-chronology openedAt="<YYYY-MM-DDTHH:MM:SS.sssZ>" dueAt="<YYYY-MM-DD>"]`
- **Dynamic 365-day window alignment:** Offsets are computed dynamically relative to load time so all simulated dates stay within RemedyTrace's 365-day Jira retrieval window.
- **Strict isolation & clean matching:** RemedyTrace strictly parses this marker only when `remedytrace-demo` is present and validates strict ISO-8601 calendar dates/timezones; it strips the marker before deterministic matching and description rendering so matching scores and tokens remain identical to offline evaluation. Real Jira issues without `remedytrace-demo` ignore any bracketed text and always use actual Jira `fields.created`.
- **Transparent UI & Rovo labelling:** Real Jira `fields.created` values remain unmodified and visible separately (e.g., on Incident Detail and Issue Panel tooltips/metadata), while simulated occurrence dates, simulated corrective-action ages (`Nd open (simulated)` / `Nd old (simulated)`), and simulated due dates are explicitly labelled **`(simulated)`**.

## 8. Expected Recurrence Results (Synthetic Sample Dataset)

> **Important:** The figures below reflect RemedyTrace's deterministic matching results over the **loaded synthetic sample dataset** (`remedytrace-synthetic-golden-v1`), not general production accuracy on arbitrary customer tickets.

Across the 25 synthetic sample incidents:
- **6 true repeat pairs** surface automatically (5 marked **Strong match**, 1 marked **Possible match**):
  1. *New payments rollout failing settlement webhook signature checks* → matches *Payments capture returning 403 signature_verification_failed after canary deploy* (unfinished corrective action assigned to you or current actor)
  2. *Orders timing out in checkout during peak surge* → matches *Checkout confirmation failing with HikariPool-1 connection starvation* (**Unassigned**, overdue open corrective action + 1 completed action)
  3. *Production login rejecting bearer JWTs with 401 errors* → matches *Auth service rejecting bearer tokens after JWKS signing key rotation* (unfinished overdue corrective action)
  4. *Alert emails backed up as Kafka consumers repeatedly rebalance* → matches *Notification dispatcher stuck in Kafka consumer group rebalance loop* (unfinished corrective action)
  5. *Morning webhook sync failing with upstream 504 DNS errors* → matches *Edge proxy 504 timeouts triggered by CoreDNS ndots:5 NXDOMAIN burst* (completed corrective action)
  6. *Category pages missing search filters during catalog sync* → matches *Search catalog facets returning empty after Redis allkeys-lru eviction storm* (completed corrective action)
- **5 lookalike decoys** (sharing surface services or generic keywords but having distinct failure mechanisms, such as Stripe 429 rate limits vs. HikariPool timeouts or SAML clock skew vs. JWKS cache) yield **0 false-positive matches**.
- **Sparse / unrelated edge cases** (such as *"Service degraded"* with no description/service or generic incident boilerplate) cleanly report **No strong match**.

## 9. Opening an Incident & Inspecting the RemedyTrace Jira Issue Panel

1. Open any Jira incident issue from your Jira project board/list or by clicking an incident key link inside RemedyTrace (for example, the issue titled *"Orders timing out in checkout during peak surge"* or *"New payments rollout failing settlement webhook signature checks"*).
2. In the Jira issue view, locate the **RemedyTrace** panel (`jira:issuePanel`).
3. Verify the panel displays:
   - An unfinished corrective action warning banner when a matched historical incident still has an open/unfinished action.
   - **Matched historical incidents:** Tier lozenge (`Strong` / `Possible`), exact similarity score, Jira status, clean earlier summary, and a direct clickable Jira link to the earlier issue.
   - **Why it matched:** Plain-English match explanation plus each individual evidence signal with its exact weight and contribution, alongside the clear note distinguishing similarity from causation.
   - **Linked corrective actions:** Action key link, summary, status lozenge, **Assignee** (or **Unassigned**), **Days open**, due date, and an **Add comment** follow-up button beside each **unfinished** corrective action (`Completed` actions show `-`).
   - **Open full view:** Navigates straight to that incident inside RemedyTrace's full-page experience.
4. Opening an edge-case issue (such as *"Service degraded"*) displays **No strong match found** alongside the exact number of historical candidates compared; opening an ordinary non-incident Task without an `incident` label displays **Not an incident**.

### Confirm-First Escalation Comment ("Add comment")

Next to each **unfinished** corrective action inside the **RemedyTrace** Jira Issue Panel (`jira:issuePanel`):

1. **Confirmation required before any Jira write:** Clicking **Add comment** opens a confirmation modal displaying the target corrective-action key, its summary/matched incident context, and the **exact multi-line comment text** that will be posted. Clicking **Cancel** closes the modal without touching Jira.
2. **Adding a comment vs. notifying/mentioning an owner:** Confirming invokes `POST /rest/api/3/issue/{key}/comment` via `api.asUser()` using plain-text Atlassian Document Format (`ADF`) paragraphs. In Jira Cloud, plain-text comments add an issue comment and do not send `@mention` notifications (which require an ADF `mention` node with a valid user `accountId` and user notification settings, and cannot target `Unassigned` actions). RemedyTrace therefore labels this action **Add comment** rather than "Notify".
3. **Server-side validation guard:** Before reading or posting comments, the backend re-runs `analyzeLiveJiraIssue` under the current user's Jira permissions and **rejects** any target key that is not an **unfinished** corrective action linked to a matched historical incident of the currently displayed incident (including the current incident itself, unrelated issues, or already-completed actions).
4. **Duplicate prevention & double-click protection:**
   - The panel ignores concurrent double-clicks while submitting and disables the **Add comment** button as **Comment added** once posted.
   - Before calling `POST`, the backend fetches `GET /rest/api/3/issue/{key}/comment`, compares normalized text against existing comments, and skips `POST` (`duplicatePrevented: true`) if an identical RemedyTrace comment already exists.
5. **Permission-denied handling:** If the signed-in user lacks Jira *Add Comments* or project permissions (HTTP 401/403), Jira's error is shown cleanly inside the modal without falsely marking the action as commented.

#### Live Panel Verification Steps
1. Open a later recurring Jira incident whose matched historical incident has an **unfinished** corrective action (Discover `<INCIDENT_KEY>` and `<UNFINISHED_ACTION_KEY>` from the panel or **Incidents** table).
2. Click **Add comment** next to `<UNFINISHED_ACTION_KEY>`, verify the target key and exact preview text in the modal, then click **Cancel** and verify no comment was added in `<UNFINISHED_ACTION_KEY>`'s **Activity → Comments** section.
3. Click **Add comment** again, click **Confirm and add comment**, verify the confirmation notice and disabled **Comment added** button, then open `<UNFINISHED_ACTION_KEY>` in Jira and verify the comment appears under **Activity → Comments**.
4. Reload the incident page and click **Add comment** on `<UNFINISHED_ACTION_KEY>` again; confirm the backend detects the identical existing comment and skips creating a duplicate (`0` second comment created).

### Confirm-First Escalation Issue Creation ("Create escalation issue")

When a displayed Jira incident in the **RemedyTrace** Issue Panel matches an earlier incident with unfinished corrective action(s) and does not yet have a verified RemedyTrace escalation:

1. **Read-only preparation before confirmation:** Clicking **Create escalation issue** calls `prepareEscalationIssueDraft` (zero Jira writes), resolves a non-Incident, non-subtask follow-up issue type (such as `Task`) configured in the incident's Jira project, and opens a confirmation modal.
2. **Exact proposed operation shown before write:** The modal displays the Jira REST operation (`Create Jira issue (POST /rest/api/3/issue)`), derived target project key, resolved Jira issue type, exact summary, exact description (including `[SIMULATED SAMPLE]` notice whenever sample fixtures are involved), intended issue links, **Cancel**, and **Confirm and create escalation issue**.
3. **Persistent escalation discovery across page refresh:** On every incident analysis, RemedyTrace inspects explicit Jira issue links first, then the incident's `remedytrace.escalation` Jira issue property, and finally a bounded 365-day JQL fallback if needed—validating the project and exact `[RemedyTrace-Escalation: CURRENT-ISSUE -> HISTORICAL-ISSUE]` signature (never trusting summary alone). After page refresh, the panel displays the **Existing RemedyTrace escalations** section (issue key, summary, Jira status, open link) and replaces **Create escalation issue** with an **Escalation: `<KEY>`** link.
4. **Escalation exclusion from corrective actions:** RemedyTrace escalation Tasks (identified by `remedytrace-escalation` label, escalation signature, or verified escalation markers) and plain unrelated linked Tasks are excluded from linked corrective actions so only genuine remediation actions appear.
5. **Server-side validation, duplicate guard & concurrency scope:** On confirmation, the backend re-runs `analyzeLiveJiraIssue` via `api.asUser()`, rejects ineligible incidents, no-match incidents, completed-only corrective actions, and cross-project requests, and searches existing links/property/JQL for a verified `[RemedyTrace-Escalation: ...]` signature before creating. Synchronous UI locking, Jira issue properties, and bounded JQL reduce cross-tab race windows, though Jira REST v3 issue properties are last-writer-wins (not strictly atomic across simultaneous multi-tab requests).
6. **Honest linking report & permissions:** Issue linking (`POST /rest/api/3/issueLink`) executes per target after creation; any failed link is explicitly reported rather than masked. HTTP `401`/`403` permission errors surface cleanly in the modal.

## 10. Inspecting Historical Matches & Matching Evidence (Full View)

1. Navigate to the **Overview** tab to see the top recurring match highlighted in the 3-step focal panel (**Current incident → Matched earlier incident → Linked corrective action**) and compact list of additional matches below.
2. Click **Compare side-by-side** (or select any incident on the **Incidents** tab) to inspect:
   - Side-by-side comparison of the current and earlier incident summaries and descriptions with **shared evidence terms highlighted**.
   - Full breakdown table of every weighted signal (`Raw score`, `Weight`, `Contribution`).

## 11. Inspecting Unfinished Corrective Actions

1. Open the **Remediation** tab.
2. Filter by **Unfinished**, **Overdue**, workflow status, text search, or **Service** dropdown.
3. Sort by **Recurrence evidence** (actions whose source incident triggered later repeat failures appear first), **Age open**, or **Status**.
4. Inspect each row's assignee (**Unassigned** when no owner exists), age, due date, source incident link, and **Recurrence evidence** links.

## 12. Using the Rovo Assistant (If Available)

> **Availability Notice:** Atlassian Rovo is available only on Jira Cloud plans/sites where Rovo is enabled by Atlassian and your administrator. RemedyTrace cannot guarantee Rovo availability on every test site.

If Ask Rovo is available on your Jira site:
1. Open **Ask Rovo** from Jira's top bar or issue sidebar and choose **RemedyTrace Assistant**.
2. Ask factual questions referencing a real Jira issue key on your site (visible in the Jira issue URL or RemedyTrace **Incidents** table), such as:
   - *"Check if `<ISSUE-KEY>` resembles any earlier incident and summarize its remediation evidence."*
   - *"What linked corrective actions are unfinished for `<ISSUE-KEY>`?"*
   - *"Draft an escalation note for unfinished corrective actions on `<ISSUE-KEY>`."*
3. **Read-only Rovo triage vs. confirmation-gated `create_escalation`:** Read-only Rovo actions (`get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`) are strictly non-writing (`actionVerb: GET`). `draft_escalation` returns a suggested escalation title and body plus an explicit statement that nothing was written to Jira. Only `create_escalation` (`actionVerb: CREATE`, attached exclusively to `rovo:agent` alongside `remedytrace-triage-skill`, never to `rovo:mcp`) creates a duplicate-safe escalation issue, and strictly requires `confirmed: true` after explicit user confirmation (`confirmed: false` returns a non-writing preview).
4. For the full scenario matrix (including `draft_escalation`, earliest-incident `no-earlier-candidates`, missing key `ISSUE_NOT_FOUND`, and invalid key format), see [docs/AGENT_TESTING.md](./AGENT_TESTING.md).

## 13. What Works Without Rovo

All core RemedyTrace capabilities run **100% deterministically without Rovo or any external LLM**:
- Full `jira:globalPage` workspace (**Overview**, **Incidents**, side-by-side comparison with confirm-first **Notify owner** and **Create escalation issue** actions, **Remediation**, **Assistant** manifest, **Evaluation**, plus **Connected Context** on `feat/teamwork-graph` linking bi-directionally via `?space=<KEY>`)
- Native `jira:issuePanel` on every Jira issue (with persistent escalation discovery and confirm-first actions)
- Weighted deterministic matching engine & corrective-action linking
- Isolated read-only **Demo Mode** and confirmation-gated Jira **Sample Data** loader/remover

## 14. Removing Sample Data Safely

1. Click **Remove sample data** in the top **`SAMPLE DATA`** banner (or in Overview sample controls).
2. Confirm the deletion scope in the confirmation dialog.
3. RemedyTrace queries issues carrying `labels = "remedytrace-demo"` and verifies the label locally on every candidate before deleting in batches (`15` per step).
4. All pre-existing and non-sample issues in your Jira site remain untouched.

## 15. Permissions & Data Handling

- All Jira reads, Teamwork Graph queries, and Jira writes run via `api.asUser()` using the active user's permissions (`read:jira-work`, `write:jira-work`, plus the 5 read-only `read:graph:*` scopes on `feat/teamwork-graph`; `main` Production `v2.5.0` omits `read:graph:*`).
- **Read-only MCP vs. confirmation-gated Jira writes:** All 4 `rovo:mcp` tools are strictly read-only (`actionVerb: GET`). In `rovo:agent` (`remedytrace-assistant` + `remedytrace-triage-skill`), the 5 `GET` actions are read-only while `create_escalation` (`actionVerb: CREATE`) strictly requires `confirmed: true` after explicit confirmation and checks duplicates first. Demo Mode blocks all Jira writes client-side and in UI controls. Adding a corrective-action comment or creating an escalation issue from either the **Jira Issue Panel** or the **Global Page Incident Detail** view requires explicit modal confirmation showing exact target keys, summary/body preview, and sample warnings before executing via `api.asUser()` with duplicate-prevention checks. Loading or removing `remedytrace-demo` sample records likewise requires explicit confirmation dialogs.
- **No external API egress:** `manifest.yml` declares zero external network permissions (`permissions.external` is absent); Jira incident and graph data never leave Atlassian Forge / Atlassian Cloud.
- **No separate database copy:** RemedyTrace reads live Jira issues and Teamwork Graph relationships on demand without replicating data into Forge Storage/KVS or external databases.

## 16. Known Limitations

- **Bounded retrieval window:** Live workspace matching scans up to **100** eligible incidents (`4` pages × `25`) within the last **365 days** to comply with Forge execution limits and Jira API guardrails; Connected Context Teamwork Graph queries fetch up to **25** items per page (`$after` cursor pagination).
- **No hold-out evaluation dataset yet:** The offline evaluation suite measures regression behavior across the 25 synthetic fixtures (`remedytrace-synthetic-golden-v1`); real-world generalization on uncurated sites is not yet benchmarked against a separate hold-out corpus.
- **Project issue-type fallback:** Projects lacking an `Incident` issue type receive `Task` + label `incident` when sample data is loaded; ordinary Tasks without the `incident` label remain excluded from live matching.
- **Rovo, MCP & Teamwork Graph Preview availability:** Rovo agent (`remedytrace-assistant`), `remedytrace-triage-skill` (Preview), `rovo:mcp` (Preview), and Teamwork Graph (`read:graph:*`, Preview requiring Organization Admin consent) depend on tenant features and admin opt-in. When any of them is unavailable, core UI incident matching and corrective-action workflows operate independently via Jira REST API v3.

## 17. Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| **Permission denied (HTTP 401/403)** when creating an escalation issue or adding a comment | Current Jira user lacks *Create Issues*, *Link Issues*, or *Add Comments* permission in the target project | The Issue Panel confirmation modal displays a Jira permission warning without marking the item created/commented; grant the required project permission or ask a project member to submit. |
| **Partial escalation link failure** after issue creation | Creating the escalation issue succeeded, but linking to one or more related issues failed | RemedyTrace displays the created issue key/link alongside a warning listing the specific target key(s) whose link request failed. |
| **Duplicate comment skipped** on corrective action | An identical RemedyTrace escalation comment already exists on the corrective action | Expected safeguard: RemedyTrace checks `GET /rest/api/3/issue/{key}/comment` and prevents duplicate identical comments while disabling **Add comment** to **Comment added**. |
| **Permission denied (HTTP 401/403)** when loading/removing sample data | Current Jira user lacks *Create Issues*, *Link Issues*, *Transition Issues*, or *Delete Issues* permission in the selected project | Choose a project where you hold write permissions or ask a project administrator to grant permissions; use **Demo Mode** to inspect safely without writes. |
| **Step paused / HTTP 429 rate limit** during sample load | Jira Cloud API throttling or transient timeout | Click **Resume from failed step**; completed batches and links are skipped idempotently with zero duplicates. |
| **Issue shows `No strong match`** | Sparse description, missing component/service, or < 2 eligible incidents in Jira | Check the **Evaluated candidates** count shown on the panel/detail view, or load the sample dataset for cross-incident testing. |
| **Issue panel shows `Not an incident`** | Jira issue is a standard `Task`/`Story`/`Bug` without the `incident` label | Add label `incident` or use an `Incident` issue type if the issue represents an operational incident. |
| **Rovo reports `ISSUE_NOT_FOUND` (HTTP 404)** | Referenced key does not exist on this site or was deleted during cleanup | Verify the actual Jira issue key generated in your project rather than reusing keys from another site or deleted sample run. |
