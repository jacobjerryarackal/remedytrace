# RemedyTrace — DESIGN.md

Read this before ANY UI work. Goal: RemedyTrace should look like a native part of Jira, built by a careful product team. It must not look like a generic AI-generated dashboard.

## 1. Principles
1. **Native first.** Use Forge UI Kit components so the app inherits Atlassian's look. Use Custom UI only if a screen truly cannot be built otherwise (for example one custom chart), and then use Atlassian Design System tokens, never hard-coded colors.
2. **Evidence before decoration.** Every score, tier and warning is followed by the reason in plain words.
3. **One job per screen.** Issue panel = "have we seen this, and what is unfinished?" Dashboard = "what unfinished fixes are risky?"
4. **Calm and dense.** Real information, tight layout, no empty hero sections.
5. **Honest states.** "No strong match" is a designed state, not an error.

## 2. Banned list (reject any output that contains these)
- Gradients, glassmorphism, glow, neon, dark "hacker" themes
- Emoji used as icons or bullets
- Giant hero banners, marketing copy, taglines inside the product
- Rounded "card soup" (a card inside a card inside a card)
- Decorative stat tiles with no explanation
- Invented "AI risk scores" or percentages without shown evidence
- Lorem ipsum, "John Doe", round fake numbers (use realistic data)
- Custom fonts, custom color palettes, custom shadows
- Words like "revolutionary", "supercharge", "magic", "AI-powered" in UI text

## 3. Components to use (verify exact names via the Forge MCP server)
Heading, Text, Stack/Inline layout, Lozenge (status), Tag, Badge, Button, Link, User, DynamicTable (lists and dashboard), SectionMessage (warnings/info), Modal (confirmations), EmptyState, Spinner, Tooltip. Use UI Kit charts only if available and only for one chart.

## 4. Status language (Lozenge)
- Match tier: **Strong** = "removed"/red appearance only if urgent; otherwise "inprogress"; **Possible** = "moved"; **No strong match** = "default".
- Corrective action: **Done** = "success"; **Open** = "inprogress"; **Overdue** = "removed"; **Unassigned** = "default" with the word "Unassigned".
Color never carries meaning alone; always include text.

## 5. Screens

### 5.1 Issue panel (on an Incident)
Order, top to bottom:
1. SectionMessage (warning) only when a Strong match has an unfinished fix: "This looks like INC-087. Its fix PM-134 is still open."
2. Matches list: key (link), title, date, tier lozenge, one-line root cause.
3. Under each match: "Why it matched" as a short list of evidence items.
4. Corrective actions table: key, summary, status lozenge, owner, days open.
5. Actions row: Open original | Notify owner | Create escalation task (opens a confirmation Modal that shows exactly what will be written).
Empty: "No strong match found. Compared with 25 past incidents on checkout-api." + shown evidence.
Loading: Spinner with "Checking incident history". Error: SectionMessage with a retry button.

### 5.2 Dashboard (project/global page)
1. Heading + one line: what this page shows.
2. Three plain counts: Open corrective actions | Overdue | Services with repeat incidents. Each count links to its filter.
3. DynamicTable: action, service, owner, days open, related incidents (count, linked), status. Default sort: most related later incidents first. Rows expand to show evidence.
4. Optional single chart: open actions by service. No other charts.

### 5.3 Agent responses (Rovo)
- Start with the answer in one sentence, then a short list of issue keys with status.
- Always include keys so the user can click through.
- If there is no strong match, say so and give the compared evidence.
- No filler greeting, no emoji.

## 6. Writing style
Plain, specific, short. Prefer "still open, unassigned, 94 days" to "high risk". Use issue keys and real dates. Sentence case for headings and buttons.

## 7. Spacing, type, color
Use component defaults and Atlassian tokens. Do not set custom pixel values unless a component has no option. No custom fonts. One accent only (the default product accent).

## 8. Accessibility
Text labels on all lozenges and icons, keyboard reachable actions, confirmation modals focus-trapped by default, contrast from tokens.

## 9. Review loop (agent must do this for every screen)
1. Run the app and screenshot the screen (empty, loading, populated, error).
2. Compare against native Jira next to it. List every place it looks different.
3. Check the banned list. Check that every claim has visible evidence.
4. Fix ONE issue category at a time, re-screenshot, repeat until no difference remains.
5. Only then move on.

## 10. Demo readiness
- Realistic services (checkout-api, auth-service, payments-gateway, search-indexer, notifications), realistic root causes, believable owners and dates.
- The demo path must be fully populated: no empty panels, no scrolling hunt for the key moment.
