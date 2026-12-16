# RemedyTrace Rovo MCP Setup & Governance Guide (Preview)

RemedyTrace exposes its **4 strictly read-only (`GET`)** Jira incident intelligence actions as an Atlassian Forge `rovo:mcp` server (**`RemedyTrace MCP`**) for use in Rovo Studio and external MCP-compatible AI clients.

> **Preview & Live Verification Notice:** Connecting `rovo:mcp` tools to third-party AI clients is an Atlassian **Preview** feature. Automated tests verify manifest constraints, read-only action definitions, and `forge lint`, **but external MCP connectivity and remote tool invocation are not verified live until a site administrator enables the tools and you connect a real MCP client.**

---

## 1. Exposed MCP Tools (`actionVerb: GET`)

The `remedytrace-mcp` module exposes **only** the following 4 read-only Jira tools:

| Tool Key | Required Input | What It Does | Writes to Jira? |
|---|---|---|---|
| `find_similar_incidents` | `issueKey` (`PROJECT-123`) | Finds and ranks earlier similar historical Jira incidents within the bounded 365-day window (`100` issue cap), returning tier (`Strong` / `Possible`), score, deterministic reasons, and simulated-date flags when applicable. | No (`GET`) |
| `get_linked_corrective_actions` | `issueKey` (`PROJECT-123`) | Inspects explicit Jira `issuelinks` and `subtasks` on matched earlier incidents to list linked corrective actions, statuses, assignees (or `Unassigned`), ages, and due dates. | No (`GET`) |
| `summarize_remediation_evidence` | `issueKey` (`PROJECT-123`) | Returns a combined read-only report distinguishing deterministic symptom/component similarity from verified Jira corrective-action links and noting missing-data limitations. | No (`GET`) |
| `draft_escalation` | `issueKey` (`PROJECT-123`) | Generates a suggested escalation title and body (earlier incident key, evidence summary, unfinished action key/status/owner/age, plus a clear statement that nothing was written to Jira). | No (`GET`) |

Explicitly **excluded** from MCP exposure:
- `get_foundation_status` (internal diagnostics only)
- `create_escalation` (`actionVerb: CREATE` — restricted to `rovo:agent` with explicit user `confirmed: true` confirmation; never exposed via `rovo:mcp`)
- All Jira UI write operations (`addCorrectiveActionComment`, `createEscalationIssue`, sample-data creation/removal — those remain confirmation-gated inside Jira UI / Assistant only)

---

## 2. Deriving the Endpoint URL from `app.id`

In [manifest.yml](../manifest.yml):

```yaml
app:
  id: ari:cloud:ecosystem::app/687cc33d-db4b-4248-87f0-9b91191d3b62
```

Take the UUID after `ari:cloud:ecosystem::app/`:

```text
https://mcp.atlassian.com/forge/<appId>
```

For RemedyTrace, the MCP server endpoint is:

```text
https://mcp.atlassian.com/forge/687cc33d-db4b-4248-87f0-9b91191d3b62
```

---

## 3. Development vs. Production Endpoint Routing

Per Atlassian's Forge `rovo:mcp` documentation:
- Atlassian defines a **single endpoint format** (`https://mcp.atlassian.com/forge/<appId>`) per app ID rather than separate `/development` vs. `/production` URLs.
- Access and tool toggles are managed **per app installation (per site)** in Atlassian Administration (**Connected apps**), and OAuth 2.1 binds a connecting client to the authorized Jira Cloud site where the app is installed.
- If multiple Atlassian products on a tenant carry different versions of the same app, Atlassian notes the exposed tools reflect the latest app version.
- **Current RemedyTrace state:** Historically, **`v2.2.0`** (`v0.10.0`) predated `rovo:mcp` before **`v0.11.0`** promoted `rovo:mcp` and `rovo:agent` to **`production`**, **`v2.5.0`** added provenance/MCP hardening, and **`v3.0.0`** (`Major Version 3`) promoted Teamwork Graph Connected Context and `remedytrace-triage-skill` to **`production`**. All four `RemedyTrace MCP` (`GET`) tools (`find_similar_incidents`, `get_linked_corrective_actions`, `summarize_remediation_evidence`, `draft_escalation`) and `RemedyTrace Assistant` (`remedytrace-assistant`) have been verified live in `production` (using `SAM1-34`, `SAM1-15`, `SAM1-39`, and `SAM1-43`, returning configured thresholds `0.36`/`0.54`, existing escalation detection, and `draftCreated=false` / `duplicatePrevented=true`), as well as in `development` (`MOBL-305` / `MOBL-314`). Notice that during the live `SAM1-34` Rovo Assistant check, Rovo invoked `find_similar_incidents`, `get_linked_corrective_actions`, and `summarize_remediation_evidence`, and did not invoke `draft_escalation` or `get_foundation_status` because `SAM1-43` was already detected as an existing escalation. (`main` / `development` **`5.10.0`** adds the adversarial hold-out evaluation, incident-level Teamwork Graph context, and Assistant prompt/MCP UX & Demo Mode isolation updates ahead of the next `production` release.)

---

## 4. What an Atlassian Admin Must Approve (Enablement Steps)

External MCP exposure for Forge apps is **disabled by default**. Before any MCP client can discover or run tools, a **Site or Organization Administrator** must opt in per site:

1. Open **[Atlassian Administration](https://admin.atlassian.com/)** and select your organization.
2. In the left navigation, go to **Apps → Sites → `<your Jira Cloud site>` → Connected apps**.
3. Locate **RemedyTrace** (representing the installed Forge app declaring `rovo:mcp`).
4. Open its app details (**View app details** / **Tools** / **Tools selection**).
5. Explicitly **enable** the tools you approve for external clients:
   - `find_similar_incidents`
   - `get_linked_corrective_actions`
   - `summarize_remediation_evidence`
   - `draft_escalation`

Additionally, during OAuth 2.1 connection, the connecting user reviews and approves the app's declared OAuth scopes (`read:jira-work`, `write:jira-work`, plus the 5 read-only `read:graph:*` Connected Context scopes declared on Production `3.0.0`, Development `5.10.0`, and `main`)—even though every MCP tool executes strictly read-only Jira REST `GET` queries.

---

## 5. Connecting an External Client

### Option A — MCP Inspector

1. Launch MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
2. Select **Streamable HTTP** (Remote HTTP) transport.
3. Enter the RemedyTrace MCP URL:
   ```text
   https://mcp.atlassian.com/forge/687cc33d-db4b-4248-87f0-9b91191d3b62
   ```
4. Click **Connect** and complete the Atlassian OAuth 2.1 browser authorization flow, choosing the Jira site where RemedyTrace is installed and admin-enabled.
5. Open **Tools → List Tools** to confirm only the 4 `RemedyTrace MCP` read-only tools appear (`remtrace` discovery metadata).

### Option B — Desktop / IDE AI Client (e.g., Claude Code, Claude Desktop, Cursor)

Configure the remote HTTP MCP server using the same URL:

- **Claude Code CLI example:**
  ```bash
  claude mcp add --transport http remedytrace https://mcp.atlassian.com/forge/687cc33d-db4b-4248-87f0-9b91191d3b62
  ```
  Then run `/mcp` inside Claude Code to initiate OAuth 2.1 authorization.

- **JSON client configuration shape (for clients supporting remote `url` HTTP transport):**
  ```json
  {
    "mcpServers": {
      "remedytrace": {
        "url": "https://mcp.atlassian.com/forge/687cc33d-db4b-4248-87f0-9b91191d3b62",
        "transport": "http"
      }
    }
  }
  ```

---

## 6. Example Prompts

Before testing in MCP Inspector or an AI client, open RemedyTrace's **Incidents** or **Overview** tab in Jira to inspect issue keys and statuses cleanly:
- **6 repeat-later incidents** (`[DEMO]` open recurring incidents in checkout, auth, search, notifications, payments, and edge-proxy) will return **`analysisStatus: "matched"`** with deterministic evidence and linked corrective actions.
- **Unrelated / sparse / decoy fixtures** (for example, GraphQL `PersistedQueryNotFound`, Elasticsearch `ClusterBlockException`, `"Service degraded"`, or `"Critical production error issue failure reported"`) intentionally return **`analysisStatus: "no-match"`** to prevent false positives.

- **Similarity & evidence check:**
  > `Use RemedyTrace to find earlier Jira incidents similar to <INCIDENT_KEY> and explain what technical evidence matched.`
- **Unfinished remediation lookup:**
  > `Check <INCIDENT_KEY> with RemedyTrace for any linked corrective actions on matched earlier incidents that remain unfinished or Unassigned.`
- **Read-only escalation draft:**
  > `Run RemedyTrace draft_escalation for <INCIDENT_KEY> and show the suggested title and body without modifying Jira.`

---

## 7. Honest Limits & Known Preview Caveats

- **Preview stability:** Forge `rovo:mcp` and third-party remote MCP connectivity are Atlassian **Preview** capabilities under active development and may experience shorter deprecation or behavior changes.
- **Installed app required:** Tools only work against Jira Cloud sites where RemedyTrace is actively installed (`forge install`).
- **Per-site admin opt-in required:** External tools remain hidden until a site/org admin enables them under **Atlassian Administration → Apps → Sites → `<site>` → Connected apps**.
- **Personal user app consent caveat (`api.asUser()`):** Atlassian documents a known Preview caveat where remote `api.asUser()` tool calls from third-party clients can fail unless the invoking user already has a consent entry for the app in their personal Atlassian profile ([Connected apps](https://id.atlassian.com/manage-profile/apps)). Opening RemedyTrace inside Jira once as that user establishes user consent before remote MCP calls.
- **Permission & scope boundaries:** MCP tool calls execute strictly under the invoking user's Jira permissions (`read:jira-work`) and inspect up to `100` eligible incidents in the last `365` days. On Production **`3.0.0`**, Development **`5.10.0`**, and `main`, the five `read:graph:*` scopes for Teamwork Graph require **Organization Administrator** approval at installation or major-version upgrade time. `create_escalation` (`CREATE` action) and `remedytrace-triage-skill` (`rovo:skill` Preview module) do not add any new OAuth scopes and remain excluded from `rovo:mcp`.
