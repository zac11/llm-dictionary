---
name: a2ui-vanilla
description: Build and maintain the zero-framework Vanilla JS A2UI v1.0 renderer and locked component catalog for TheAIDictionary (`src/a2ui-renderer.js`, `src/a2ui-catalog.js`, `src/ask.js`). Use whenever implementing or modifying grounded AI UI cards, comparison tables, interactive follow-ups, or right-page pinned cards.
---

# Vanilla JS A2UI Skill — TheAIDictionary

## 1. Non-Negotiable Architecture Rules
- **100% Vanilla JS (ESM):** Do NOT install React, Preact, Lit, or Tailwind. Build all components using native DOM APIs (`document.createElement`, `textContent`, `dataset`, `classList`) styled via `src/styles.css`.
- **Zero `innerHTML`:** Never pass LLM-generated strings into `innerHTML` or `insertAdjacentHTML`. Always use `textContent` to prevent XSS.
- **Strict Catalog Allowlist:** Only render component types explicitly registered in `src/a2ui-catalog.js`. Any unknown type, missing required prop, or malformed JSON payload must gracefully fall back to a plain `DefinitionCard` without throwing.
- **Lazy-Loaded:** Dynamically `import()` `src/a2ui-renderer.js` and `src/a2ui-catalog.js` from `src/ask.js` so the initial 3D bookshelf bundle stays minimal.

---

## 2. A2UI v1.0 Message Envelope
`src/a2ui-renderer.js` must maintain a `Map<surfaceId, { root, components, dataModel }>` and process these four message operations:

1. `createSurface`: Initialize a surface container (`ask-sidebar` or `reading-desk-right`).
2. `updateComponents`: Upsert component definitions by `id` (flat adjacency list: `{ id, type, props, children }`).
3. `updateDataModel`: Merge structured data values referenced by components.
4. `deleteSurface`: Cleanly unmount DOM nodes and remove event listeners.

If the backend returns plain text or markdown instead of an A2UI JSON envelope, wrap it into a synthetic `DefinitionCard` payload automatically.

---

## 3. Locked Component Catalog (`src/a2ui-catalog.js`)

Register exactly these 5 native DOM components:

### `DefinitionCard`
- **Props:** `{ title: string, summary: string, citations?: Array<{ label: string, slug?: string, url?: string }> }`
- **Behavior:** Renders a crisp grounded answer card with clickable citation pills. If a citation has a `slug`, clicking it navigates the open book via `src/navigation.js`.

### `ComparisonTable`
- **Props:** `{ title: string, columns: string[], rows: string[][], pinnable?: boolean }`
- **Behavior:** Renders a clean semantic `<table>` for side-by-side tradeoffs (e.g., Self-Attention vs. LSTM, RAG vs. Fine-Tuning). Includes a **"Pin to Page"** button when `pinnable !== false`.

### `CodeSnippetCard`
- **Props:** `{ title?: string, language: string, code: string, pinnable?: boolean }`
- **Behavior:** Renders a `<pre><code>` block using `textContent` with a one-click **Copy** button and optional **Pin to Page** button.

### `MiniGraphCard`
- **Props:** `{ title?: string, centerTerm: string, related: Array<{ label: string, slug: string, relation?: string }> }`
- **Behavior:** Renders interactive related-term chips/nodes. Clicking any node triggers `onNavigateToTerm(slug)` in `src/navigation.js` to flip the open book directly to that entry (even across volumes).

### `FollowUpChips`
- **Props:** `{ chips: Array<{ label: string, prompt: string }> }`
- **Behavior:** Renders one-tap pill buttons. Clicking a chip dispatches a structured `userAction` event back to `src/ask.js`:
  ```json
  {
    "userAction": {
      "surfaceId": "ask-sidebar",
      "action": "ask_followup",
      "payload": { "prompt": "Compare complexity with RNNs" }
    }
  }
  ```

---

## 4. Outbound `userAction` Protocol

Interactive components never call `src/navigation.js` or `src/ask.js` directly. They dispatch a single `CustomEvent('a2ui:userAction', { bubbles: true, detail })` from the surface root. `src/ask.js` owns the listener and routes on `detail.userAction.action`:

| `action` | Emitted by | `payload` | Handler behavior |
|---|---|---|---|
| `ask_followup` | `FollowUpChips` | `{ prompt: string }` | Sends `prompt` as the next grounded question, keeping the current term as context. |
| `navigate_to_term` | `DefinitionCard` citations, `MiniGraphCard` nodes | `{ slug: string }` | Calls `src/navigation.js` to flip the open book to `slug` (cross-volume allowed). |
| `pin_to_page` | Any `pinnable` card's **Pin to Page** button | `{ componentId: string }` | Moves/clones the rendered card into the `reading-desk-right` surface's top slot. |
| `copy_snippet` | `CodeSnippetCard` Copy button | `{ componentId: string }` | No `userAction` needed — copy via `navigator.clipboard.writeText` locally; fall back to `userAction` only if clipboard API is unavailable. |

Unknown `action` values must be ignored without throwing.

---

## 5. Renderer Implementation Rules (`src/a2ui-renderer.js`)

- **Surface registry:** `const surfaces = new Map()` keyed by `surfaceId`. Each entry: `{ root: HTMLElement, components: Map<id, def>, dataModel: object, abort: AbortController }`. Register every component listener on the entry's `AbortController.signal` so `deleteSurface` is a single `abort()` + `root.remove()`.
- **Rendering model:** `updateComponents` upserts into `components` then re-renders the surface subtree. Build each node bottom-up from the flat adjacency list (`children` is an array of child ids). A component whose `id` is referenced but not yet defined renders as an empty placeholder comment node, never a thrown error.
- **DOM construction:** `document.createElement` only. All LLM-supplied strings go through `textContent`; URLs go through `new URL()` with an `https?` protocol check before becoming `href`s. No `innerHTML`, no `insertAdjacentHTML`, no `setAttribute('onclick', ...)`.
- **Data binding:** props may contain `{ "$ref": "path.into.dataModel" }` bindings resolved against `dataModel` at render time. `updateDataModel` merges shallowly and re-renders only surfaces whose components reference changed paths. Missing refs render as empty strings.
- **Ordering:** `createSurface` for an unknown container id is a no-op with a `console.warn`. `updateComponents`/`updateDataModel` before `createSurface` are buffered and flushed when the surface is created.

---

## 6. Fallback Ladder

Apply the first rule that matches, in order — never throw on model output:

1. Valid A2UI envelope (`{ a2ui: "1.0", messages: [...] }` or a bare `messages` array) → process operations.
2. JSON that parses but has no `messages` → treat the whole object as a `DefinitionCard` props attempt; sanitize to `{ title: "Answer", summary: JSON.stringify(obj, null, 2) }` shape only if a `summary`/`answer`-like string field exists, else rule 4.
3. Plain text / markdown → wrap in a synthetic `DefinitionCard` (`title` = current term's name, `summary` = the text).
4. Anything else (binary, empty, unparseable) → `DefinitionCard` with `summary: "No response received."`
5. Within a valid envelope: unknown component `type`, missing required props, or a `children` id cycle → replace that subtree with a `DefinitionCard` titled `"Unsupported content"` summarizing what was dropped; siblings still render.

Log every fallback hit with `console.warn('[a2ui] fallback:', reason)` so silent degradation is debuggable.

---

## 7. Pin to Page

- Only cards with `pinnable !== false` show the **Pin to Page** button (DefinitionCard defaults to not pinnable; ComparisonTable and CodeSnippetCard default to pinnable).
- Pinning re-renders the same component definition into the `reading-desk-right` surface's top slot — it does not move DOM nodes across surfaces. The source card stays in `ask-sidebar` and is marked `data-pinned="true"` so duplicate pins collapse.
- The top slot is exclusive: pinning a new card replaces the previous one, which is restored to the sidebar.
- When `src/diagram.js` already occupies the top slot, the pinned card stacks below it rather than replacing it.

---

## 8. Verification Checklist

Before considering A2UI work done:

- `npm test` — includes `test/a2ui-renderer.test.mjs` cases for each message op, each catalog component, every fallback rule, and listener cleanup on `deleteSurface`.
- Manual: ask a question that yields a `ComparisonTable`, pin it, ask a `FollowUpChips` chip, click a `MiniGraphCard` node in another volume, confirm the book flips.
- Manual XSS: feed the renderer `{ "type": "DefinitionCard", "props": { "title": "<img src=x onerror=alert(1)>", "summary": "x" } }` — must render literal text.
- `npm run build` — confirm `a2ui-renderer.js`/`a2ui-catalog.js` appear as lazy chunks, not in the entry bundle.
