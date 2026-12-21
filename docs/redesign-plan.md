# TheAIDictionary — 3D Bookshelf & Vanilla JS A2UI Redesign Plan

## Architectural Constraints
- **Zero-Framework Vanilla JS:** Keep `vite` + `three` + `@netlify/blobs` lean. Do not introduce React, Preact, Lit, or Tailwind.
- **Preserve Build & Data Pipelines:** Do not break `npm run build` (`build-graph.mjs` -> `generate-og.mjs` -> `vite build` -> `prerender-share.mjs`), `npm test`, `src/term-schema.js`, `src/collection-schema.js`, `src/contribute.js`, or `src/visits.js`.
- **Respect Existing Capabilities:** Reuse `src/motion-preference.js`, `src/render-capability.js`, and `src/scene-quality.js` for reduced-motion and low-end GPU fallbacks.

---

## Phase 1: Choreographed Front-Stage 3D Bookshelf & Command Bar
**Goal:** Replace slippery free-orbit camera controls with a locked, architecturally lit bookshelf, realistic spine textures, and a unified floating command bar.

### File-by-File Changes
1. **`src/library.js` & `src/scene-quality.js`:**
   - Lock the Three.js camera to a clean, front-facing architectural view of all volumes (`A–B` through `Y–Z`) so every spine is legible without zooming.
   - Replace free drag-to-orbit with subtle damped cursor parallax (`±3deg` max), disabled automatically when `src/motion-preference.js` detects `prefers-reduced-motion`.
   - Upgrade shelf lighting: add soft studio rim lighting and baked/subtle contact shadows under the walnut shelf frame.
2. **`src/textures.js` & `src/palette.js`:**
   - Upgrade procedural canvas/PBR spine textures to distinct leather/linen grain finishes with crisp gold-foil embossed volume ranges (`A–B`, `C–D`, …).
3. **`src/anim.js` & `src/volume-card.js`:**
   - Implement damped spring **Hover-Peek** physics in `src/anim.js` so hovered spines slide forward ~15–20% and cast a soft shadow onto adjacent books.
   - Wire `src/volume-card.js` to appear as a floating glassmorphism preview popover next to the peeked spine, displaying 3–4 featured terms from that volume plus an `Open Volume →` action.
4. **`src/ui.js`, `src/archive-nav.js`, `src/archive-home.js` & `src/styles.css`:**
   - Consolidate Search (`⌘K` / `/`), mode pills (**Shelf**, **Knowledge Map**, **Ask AI**), and a **Collections** switcher (powered by `src/collections.js`) into one floating glassmorphism header.
   - Add a bottom-right **`3D` | `List` | `Grid`** toggle wired to `src/archive-discovery.js` (auto-defaulting to `List` on narrow mobile screens or low WebGL capability via `src/render-capability.js`).

**Phase 1 Verification:** Run `npm test && npm run build`. Confirm 60fps hover-peek, zero camera drift, and instant `3D / List / Grid` switching.

---

## Phase 2: Pull-and-Open Choreography & Hybrid Two-Page Reading Desk
**Goal:** Preserve the signature 3D book pull-out animation, then hand off smoothly to a crisp, selectable HTML/DOM two-page spread.

### File-by-File Changes
1. **`src/book3d.js` & `src/anim.js`:**
   - Choreograph the 4-stage pull-and-open sequence:
     - **0–150ms:** Volume slides completely clear of its shelf slot.
     - **150–450ms:** Book rotates from spine-first to cover-first and glides onto the desk while the shelf softens into the background.
     - **450–700ms:** Front cover hinges open with spring momentum.
     - **700ms (3D-to-DOM Handoff):** Cross-fade cleanly into the live HTML/DOM reading spread so typography and math are 100% sharp and selectable.
   - Reverse the sequence cleanly on `Esc` or `Return to Shelf`.
2. **`src/ui.js`, `src/explainer.js`, `src/entry-actions.js` & `src/styles.css`:**
   - Redesign the open book into an **asymmetric two-page spread**:
     - **Left Page (Editorial Reference):** Warm paper grain texture, crisp serif typography, pronunciation/type badge, definition, citations, and existing share/copy controls from `src/entry-actions.js`.
     - **Right Page (Living Interactive Canvas):** Split into two clean slots:
       - *Top Slot:* Mount `src/diagram.js` (interactive concept diagrams) or a Collection progress card when browsing via `src/collections.js`.
       - *Bottom Slot:* Mount a compact 1-hop **Related Terms** mini-graph using `src/graph.js`—clicking any node triggers `src/navigation.js` to flip directly to that term (even across volumes).
3. **`src/navigation.js` & `src/terms.js`:**
   - Add a clean top breadcrumb bar (`← Return to Shelf • Volume • Term`) with an inline volume-filter input so users can jump straight to any term inside large volumes like `a-b/` without heavy pagination.
   - Ensure URL deep links (`?term=...`) and `scripts/prerender-share.mjs` routes still pull the right volume and open directly to the target entry.

**Phase 2 Verification:** Run `npm test && npm run graph:check && npm run build`. Test deep-link loading, cross-volume node clicks, and `Esc` return-to-shelf.

---

## Phase 3: Native Vanilla JS A2UI Integration (`src/ask.js` & Right Page)
**Goal:** Upgrade **Ask TheAIDictionary** from plain text responses to a context-aware, grounded A2UI companion drawer using A2UI's declarative JSON protocol without adding React. Follow `.agents/skills/a2ui-vanilla/SKILL.md`.

### File-by-File Changes
1. **`src/a2ui-renderer.js`:**
   - Implement a zero-dependency Vanilla JS A2UI v1.0 renderer handling `createSurface`, `updateComponents`, `updateDataModel`, and `deleteSurface` strictly via `textContent` (never `innerHTML`).
2. **`src/a2ui-catalog.js`:**
   - Register 5 brand-styled native DOM components: `DefinitionCard`, `ComparisonTable`, `CodeSnippetCard`, `MiniGraphCard`, and `FollowUpChips`.
3. **`src/ask.js` & `src/styles.css`:**
   - Dock `Ask TheAIDictionary` as a collapsible dark translucent companion sidebar on the right edge of the reading desk.
   - Pass the currently open term (from `src/terms.js`) as automatic grounding context.
   - Add a **"Pin to Page"** button on rendered A2UI cards that mounts the card into the right-hand page's top slot alongside `src/diagram.js`.
   - Keep a graceful fallback: plain text/markdown or invalid component types render safely as a `DefinitionCard`.

**Phase 3 Verification:** Run `npm test && npm run build`. Verify invalid A2UI payloads fail safely, follow-up chips trigger grounded follow-ups, and clicking a term chip flips the open book.

---

## Phase 4: Performance, Accessibility & Full Regression Suite
1. **Lazy-Loading:** Dynamically `import()` `src/map.js`, `src/ask.js`, `src/a2ui-renderer.js`, and `src/a2ui-catalog.js` on demand so the initial 3D bookshelf load stays fast.
2. **Reduced Motion & Mobile:** Verify `src/motion-preference.js` switches 3D book transitions to instant cross-fades and mobile viewports default cleanly to `List` / single-page reading mode.
3. **Final Checks:**
   - `npm test`
   - `npm run graph:check`
   - `npm run build` && `npm run preview`
   - Smoke-test: Hover-peek -> open volume -> interact with `src/diagram.js` -> click related node in another volume -> open Ask AI drawer -> `Esc` back to shelf -> verify `src/contribute.js` GitHub issue flow.
