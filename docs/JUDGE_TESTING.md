# RemedyTrace — Judge Installation & Testing Guide

> **The memory behind every incident:** When a new incident appears in Jira, RemedyTrace surfaces the earlier historical incident it resembles, shows the deterministic evidence behind the match, and traces any linked corrective actions that remain unfinished.

---

## 1. Prerequisites & Site-Admin Requirement

- **Atlassian Jira Cloud site:** Any Jira Cloud Software or Jira Service Management (JSM) site where you hold **Jira Site Administrator** (or Organization Admin) privileges.
- **Admin requirement for installation:** Installing or upgrading a Forge app that declares `read:jira-work` and `write:jira-work` requires an Atlassian Site Administrator on the target Jira Cloud tenant.
- **Project permissions for testing sample data (`Load sample incidents` / `Remove sample data`):** The logged-in user operating RemedyTrace in Jira needs **Browse Projects**, **Create Issues**, **Link Issues**, **Transition Issues**, and **Delete Issues** permissions in the selected target Jira project.

## 2. Production Installation Link Status

- **Production installation link:** `[PRODUCTION_INSTALL_URL_PENDING_DISTRIBUTION_CONFIGURATION]`
- RemedyTrace must have distribution/sharing enabled in the Atlassian Developer Console (`Distribution -> Share with external sites` or Marketplace) before an external site administrator can install the production build via a shareable installation link. Until distribution settings are configured and verified, external site installation links are marked pending.

## 3. Installation Instructions (Fresh Jira Cloud Site)

Once a verified installation link is opened in your browser:

1. Sign in as a **Jira Site Administrator** for your target test site.
2. Open the installation URL and select your destination **Jira Cloud site** from the dropdown.
3. Review the requested OAuth scopes:
   - `read:jira-work` — search recent incidents, read issue descriptions/metadata, and inspect linked corrective actions using the current user's Jira permissions.
   - `write:jira-work` — only used when you explicitly trigger and confirm **Load sample incidents** or **Remove sample data** (`remedytrace-demo` issues only).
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
   - `5 · Completed status transitions` (transitions the 3 completed actions to Done)
6. **Resumable & idempotent:** If a step encounters a transient Jira timeout or rate limit, click **Resume from failed step**; existing `remedytrace-demo` issues and links are reused without creating duplicates.

## 7. Expected Sample Dataset

After all 5 steps complete inside your chosen Jira project, Jira holds:

- **25 incident issues** labeled `remedytrace-demo` and prefixed `[DEMO]` in their Jira summaries (Note: RemedyTrace hides the `[DEMO]` and `[FIXTURE]` prefixes in app UI titles for readability while preserving real Jira issue summaries, keys, and labels).
  - If your target project exposes an **Incident** issue type, RemedyTrace uses it; otherwise it uses **Task** with the explicit **`incident`** label and indicates **`Incident via label (Task)`** in UI badges.
  - Service components use matching project components when present, or `svc-<service>` labels automatically.
- **7 corrective-action issues** labeled `corrective-action` and `remedytrace-demo`:
  - **4 unfinished** corrective actions (including **1 Unassigned** checkout database timeout action and overdue actions).
  - **3 completed** corrective actions transitioned to a Done-category workflow status.
- **7 explicit Jira issue links** linking each corrective action to its corresponding historical origin incident.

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
   - **Linked corrective actions:** Action key link, summary, status lozenge, **Assignee** (or **Unassigned**), **Days open**, and due date.
   - **Open full view:** Navigates straight to that incident inside RemedyTrace's full-page experience.
4. Opening an edge-case issue (such as *"Service degraded"*) displays **No strong match found** alongside the exact number of historical candidates compared; opening an ordinary non-incident Task without an `incident` label displays **Not an incident**.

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
3. **Read-only Rovo separation:** Registered Rovo actions (`get_foundation_status`, `find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`) are strictly read-only (`GET`) and completely separate from confirmation-gated sample-data writes.
4. If you query a deleted or nonexistent issue key, the agent cleanly distinguishes lookup errors (`ISSUE_NOT_FOUND` / `INVALID_ISSUE_KEY`) from valid `no-match` results and never fabricates matches.

## 13. What Works Without Rovo

All core RemedyTrace capabilities run **100% deterministically without Rovo or any external LLM**:
- Full `jira:globalPage` workspace (**Overview**, **Incidents**, side-by-side comparison, **Remediation**, **Assistant** manifest, **Evaluation**)
- Native `jira:issuePanel` on every Jira issue
- Weighted deterministic matching engine & corrective-action linking
- Isolated **Demo Mode** and confirmation-gated Jira **Sample Data** loader/remover

## 14. Removing Sample Data Safely

1. Click **Remove sample data** in the top **`SAMPLE DATA`** banner (or in Overview sample controls).
2. Confirm the deletion scope in the confirmation dialog.
3. RemedyTrace queries issues carrying `labels = "remedytrace-demo"` and verifies the label locally on every candidate before deleting in batches (`15` per step).
4. All pre-existing and non-sample issues in your Jira site remain untouched.

## 15. Permissions & Data Handling

- All Jira reads and writes run via `api.asUser()` using the active user's Jira permissions (`read:jira-work` and `write:jira-work`).
- **No external API egress:** `manifest.yml` declares zero external network permissions (`permissions.external` is absent); Jira incident data never leaves Atlassian Forge / Jira Cloud.
- **No separate database copy:** RemedyTrace reads live Jira issues directly without replicating Jira data into Forge Storage/KVS or external databases.

## 16. Known Limitations

- **Bounded retrieval window:** Live workspace matching scans up to **100** eligible incidents (`4` pages × `25`) within the last **365 days** to comply with Forge execution limits and Jira API guardrails.
- **No hold-out evaluation dataset yet:** The offline evaluation suite measures regression behavior across the 25 synthetic fixtures (`remedytrace-synthetic-golden-v1`); real-world generalization on uncurated sites is not yet benchmarked against a separate hold-out corpus.
- **Project issue-type fallback:** Projects lacking an `Incident` issue type receive `Task` + label `incident` when sample data is loaded; ordinary Tasks without the `incident` label remain excluded from live matching.
- **Rovo availability:** Rovo agent testing requires a Rovo-enabled Jira Cloud site; core UI and matching operate independently.

## 17. Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| **Permission denied (HTTP 401/403)** when loading/removing sample data | Current Jira user lacks *Create Issues*, *Link Issues*, *Transition Issues*, or *Delete Issues* permission in the selected project | Choose a project where you hold write permissions or ask a project administrator to grant permissions; use **Demo Mode** to inspect safely without writes. |
| **Step paused / HTTP 429 rate limit** during sample load | Jira Cloud API throttling or transient timeout | Click **Resume from failed step**; completed batches and links are skipped idempotently with zero duplicates. |
| **Issue shows `No strong match`** | Sparse description, missing component/service, or < 2 eligible incidents in Jira | Check the **Evaluated candidates** count shown on the panel/detail view, or load the sample dataset for cross-incident testing. |
| **Issue panel shows `Not an incident`** | Jira issue is a standard `Task`/`Story`/`Bug` without the `incident` label | Add label `incident` or use an `Incident` issue type if the issue represents an operational incident. |
| **Rovo reports `ISSUE_NOT_FOUND` (HTTP 404)** | Referenced key does not exist on this site or was deleted during cleanup | Verify the actual Jira issue key generated in your project rather than reusing keys from another site or deleted sample run. |
