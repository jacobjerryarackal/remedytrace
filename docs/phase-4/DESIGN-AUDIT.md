# Phase 4 Design Craft, Visual Audit & Demo Mode Documentation

## 1. Architecture Audit Decision (ADR-008)

- **Tested:** Isolated Next.js `16.4.6` static export (`output: 'export'`, `assetPrefix: './'`, `scratch/nextjs-forge-proof`) vs Vite `5.4.21` + React 18 + TypeScript (`web/`).
- **Finding:** Next.js static export embeds 7 inline `<script>` tags (violating Forge strict CSP without `unsafe-inline`), generates root-relative `<a href="/dashboard">` navigation that bypasses `@forge/bridge`'s `view.createHistory()`, breaks `./_next/` chunk URLs on nested paths, and produces 28 static files for 2 minimal routes.
- **Adopted:** Vite Custom UI (`base: './'`, `0` inline `<script>` tags, `@forge/bridge` dynamic lazy loader with offline Playwright fallback, bundled `@fontsource/geist-sans` & `@fontsource/ibm-plex-mono`) for `jira:globalPage`, while preserving native `@forge/react` UI Kit on `jira:issuePanel`. See [docs/ARCHITECTURE_DECISIONS.md](../ARCHITECTURE_DECISIONS.md).

## 2. Design System Summary

- **Surfaces & Palette:** Warm neutral canvas (`#F7F6F3`), crisp white surfaces (`#FFFFFF`), muted rail (`#F2F1ED`), charcoal typography (`#18181B` / `#52525B` / `#71717A`), cobalt primary accent (`#1D4ED8`), amber warning (`#92400E` on `#FFFBEB`), red reserved strictly for overdue actions & critical errors (`#B91C1C` on `#FEF2F2`), emerald resolved state (`#047857` on `#ECFDF5`).
- **Typography:** Self-hosted Latin `Geist Sans` for UI text and `IBM Plex Mono` (`tabular-nums`) for Jira keys, similarity scores, ISO dates, and metrics.
- **Components:** Local shadcn/ui-pattern primitives (`Button`, `Badge`, `Input`, `Tabs`) built with Radix UI + Tailwind CSS + Lucide React (`14px`/`16px` stroke icons).

## 3. Design Audit & Improvement Passes

### Mechanical Detector (`impeccable detect --json web/src`)
- Zero structural/layout/contrast/gradient/glassmorphism/card-soup errors across all 7 screens.
- Single warning (`overused-font: Geist Sans`) intentionally retained to honor the explicit user specification requiring Geist Sans + IBM Plex Mono (`impeccable` principle: *"The brief wins"*).

### Playwright Visual & Responsive Passes (`1440×900`, `768×1024`, `390×844`)
1. **Pass 1 Findings & Fixes:**
   - *False synthetic-prefix match:* Visual inspection of `Overview` and `Incident Intelligence` revealed `FIXTURE-22` matching sparse `FIXTURE-21` solely via the synthetic `[FIXTURE]` tag token (`0.43`). Added `'fixture'` and `'demo'` to `GENERIC_INCIDENT_VOCABULARY` ([config.ts](../../src/core/incident-intelligence/config.ts)), reducing Demo Mode recurring matches to the exact **6** true repeat pairs with **0** false positives.
   - *Tablet table horizontal clipping (`768px`):* Responsive inspection of `09-demo-overview-tablet.png` showed minor right-column clipping on the 6-column table; hid low-priority columns (`Service`, `Created`) below `lg` (`1024px`) and added a stacked mobile list view (`md:hidden`) in [OverviewPage.tsx](../../web/src/pages/OverviewPage.tsx).
   - *Mobile header & debt alignment (`390px`):* Compacted header action buttons (`Reset`, icon-only `Refresh` on `<sm`) in [AppShell.tsx](../../web/src/components/AppShell.tsx) and aligned recurrence count flush-left on mobile (`sm:text-right`) in [ReliabilityDebtPage.tsx](../../web/src/pages/ReliabilityDebtPage.tsx).
   - *Evidence clarity & Rovo scannability:* Normalized weight decimals (`w=0.20`) in [IncidentDetailPage.tsx](../../web/src/pages/IncidentDetailPage.tsx) and added a plain-English factual action summary banner above JSON output in [RovoAssistantPage.tsx](../../web/src/pages/RovoAssistantPage.tsx).
   - *Standalone Forge Bridge error:* Wrapped `@forge/bridge` behind iframe-guarded dynamic imports in [forge-bridge.ts](../../web/src/lib/forge-bridge.ts) so offline Playwright builds run cleanly with **0** console errors and **0** failed requests.

## 4. Attribution

Design craft principles, mechanical antipattern scanning, and multi-pass Operate-mode audits used the **Impeccable** (formerly **unslop**) design engineering toolkit (`v4.8.0`, Apache 2.0 License, by Paul Bakaus / `pbakaus`) alongside the **shadcn/ui** component audit checklist.

## 5. Safe Demo Mode Structure & Live Isolation

- **Demo Mode (`src/core/demo-workspace.ts`):** Deterministic offline snapshot comprising **25** synthetic incidents (`FIXTURE-01`..`25`), **6** true repeat pairs (`FIXTURE-13..18 -> FIXTURE-01..06`), **5** lookalike decoys (`FIXTURE-07..11`), **4** unfinished corrective actions (`DEMO-ACT-01..04`, including `Unassigned` and overdue), and **3** completed corrective actions (`DEMO-ACT-05..07`).
- **Isolation Guarantee:** `getLiveWorkspace` (`api.asUser()`) and `getDemoWorkspace` are separate resolvers with explicit `mode: 'live' | 'demo'` runtime validation, prominent `DEMO DATA` banner in UI, and zero Jira write scopes or issue mutations (`tests/demo-isolation.test.ts`).
