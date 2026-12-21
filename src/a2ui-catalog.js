// Locked A2UI v1.0 component catalog for TheAIDictionary.
// 100% Vanilla JS DOM APIs, strictly textContent (zero innerHTML).

function createEl(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function safeHref(url) {
  const value = String(url || '').trim();
  if (/^https?:\/\//i.test(value) || value.startsWith('/')) return value;
  return null;
}

function makeFallbackSummary(component) {
  const props = component?.props && typeof component.props === 'object' ? component.props : {};
  if (typeof props.summary === 'string' && props.summary.trim()) return props.summary.trim();
  if (typeof props.text === 'string' && props.text.trim()) return props.text.trim();
  if (typeof props.code === 'string' && props.code.trim()) return props.code.trim();
  if (typeof props.content === 'string' && props.content.trim()) return props.content.trim();
  return 'Grounded dictionary response.';
}

/**
 * Render `DefinitionCard`:
 * Props: { title: string, summary: string, citations?: Array<{ label: string, slug?: string, url?: string }> }
 */
function renderDefinitionCard(props, ctx) {
  const { doc, onNavigateToTerm, addListener } = ctx;
  if (!props || typeof props.title !== 'string' || typeof props.summary !== 'string') return null;

  const card = createEl(doc, 'article', 'a2ui-card a2ui-definition-card');
  card.dataset.a2uiType = 'DefinitionCard';

  card.appendChild(createEl(doc, 'h3', 'a2ui-card-title', props.title));
  card.appendChild(createEl(doc, 'p', 'a2ui-definition-summary', props.summary));

  if (Array.isArray(props.citations) && props.citations.length) {
    const row = createEl(doc, 'div', 'a2ui-citation-row');
    for (const cite of props.citations) {
      if (!cite || typeof cite.label !== 'string' || !cite.label.trim()) continue;
      if (typeof cite.slug === 'string' && cite.slug.trim()) {
        const btn = createEl(doc, 'button', 'a2ui-citation-pill', cite.label);
        btn.type = 'button';
        btn.dataset.slug = cite.slug.trim();
        addListener(btn, 'click', () => onNavigateToTerm?.(cite.slug.trim()));
        row.appendChild(btn);
      } else {
        const href = safeHref(cite.url);
        if (href) {
          const a = createEl(doc, 'a', 'a2ui-citation-pill a2ui-citation-link', cite.label);
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          row.appendChild(a);
        } else {
          row.appendChild(createEl(doc, 'span', 'a2ui-citation-pill', cite.label));
        }
      }
    }
    if (row.childNodes.length) card.appendChild(row);
  }
  return card;
}

/**
 * Render `ComparisonTable`:
 * Props: { title: string, columns: string[], rows: string[][], pinnable?: boolean }
 */
function renderComparisonTable(props, ctx) {
  const { doc, onPinCard, addListener, component, surfaceId } = ctx;
  if (
    !props ||
    typeof props.title !== 'string' ||
    !Array.isArray(props.columns) ||
    !props.columns.length ||
    !Array.isArray(props.rows)
  ) {
    return null;
  }

  const card = createEl(doc, 'article', 'a2ui-card a2ui-comparison-card');
  card.dataset.a2uiType = 'ComparisonTable';

  const head = createEl(doc, 'div', 'a2ui-card-head');
  head.appendChild(createEl(doc, 'h3', 'a2ui-card-title', props.title));

  if (props.pinnable !== false && surfaceId !== 'reading-desk-right' && typeof onPinCard === 'function') {
    const pinBtn = createEl(doc, 'button', 'a2ui-pin-btn', 'Pin to Page');
    pinBtn.type = 'button';
    addListener(pinBtn, 'click', () => onPinCard(component));
    head.appendChild(pinBtn);
  }
  card.appendChild(head);

  const wrap = createEl(doc, 'div', 'a2ui-table-wrap');
  const table = createEl(doc, 'table', 'a2ui-table');

  const thead = doc.createElement('thead');
  const headRow = doc.createElement('tr');
  for (const col of props.columns) {
    headRow.appendChild(createEl(doc, 'th', '', String(col ?? '')));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = doc.createElement('tbody');
  for (const row of props.rows) {
    if (!Array.isArray(row)) continue;
    const tr = doc.createElement('tr');
    for (let i = 0; i < props.columns.length; i++) {
      tr.appendChild(createEl(doc, 'td', '', String(row[i] ?? '')));
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  card.appendChild(wrap);
  return card;
}

/**
 * Render `CodeSnippetCard`:
 * Props: { title?: string, language: string, code: string, pinnable?: boolean }
 */
function renderCodeSnippetCard(props, ctx) {
  const { doc, onPinCard, addListener, component, surfaceId } = ctx;
  if (!props || typeof props.language !== 'string' || typeof props.code !== 'string') return null;

  const card = createEl(doc, 'article', 'a2ui-card a2ui-code-card');
  card.dataset.a2uiType = 'CodeSnippetCard';

  const head = createEl(doc, 'div', 'a2ui-card-head');
  const titleWrap = createEl(doc, 'div', 'a2ui-code-meta');
  if (props.title) titleWrap.appendChild(createEl(doc, 'h3', 'a2ui-card-title', props.title));
  titleWrap.appendChild(createEl(doc, 'span', 'a2ui-code-lang', props.language));
  head.appendChild(titleWrap);

  const actions = createEl(doc, 'div', 'a2ui-card-actions');
  const copyBtn = createEl(doc, 'button', 'a2ui-copy-btn', 'Copy');
  copyBtn.type = 'button';
  addListener(copyBtn, 'click', async () => {
    try {
      await globalThis.navigator?.clipboard?.writeText?.(props.code);
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1400);
    } catch {
      copyBtn.textContent = 'Copy failed';
    }
  });
  actions.appendChild(copyBtn);

  if (props.pinnable !== false && surfaceId !== 'reading-desk-right' && typeof onPinCard === 'function') {
    const pinBtn = createEl(doc, 'button', 'a2ui-pin-btn', 'Pin to Page');
    pinBtn.type = 'button';
    addListener(pinBtn, 'click', () => onPinCard(component));
    actions.appendChild(pinBtn);
  }
  head.appendChild(actions);
  card.appendChild(head);

  const pre = createEl(doc, 'pre', 'a2ui-code-pre');
  const code = createEl(doc, 'code', `language-${props.language}`, props.code);
  pre.appendChild(code);
  card.appendChild(pre);
  return card;
}

/**
 * Render `MiniGraphCard`:
 * Props: { title?: string, centerTerm: string, related: Array<{ label: string, slug: string, relation?: string }> }
 */
function renderMiniGraphCard(props, ctx) {
  const { doc, onNavigateToTerm, addListener } = ctx;
  if (!props || typeof props.centerTerm !== 'string' || !Array.isArray(props.related)) return null;

  const card = createEl(doc, 'article', 'a2ui-card a2ui-minigraph-card');
  card.dataset.a2uiType = 'MiniGraphCard';

  card.appendChild(createEl(doc, 'h3', 'a2ui-card-title', props.title || `Related to ${props.centerTerm}`));
  const center = createEl(doc, 'p', 'a2ui-minigraph-center', props.centerTerm);
  card.appendChild(center);

  const row = createEl(doc, 'div', 'a2ui-minigraph-nodes');
  for (const item of props.related) {
    if (!item || typeof item.label !== 'string' || typeof item.slug !== 'string') continue;
    const btn = createEl(doc, 'button', 'a2ui-minigraph-node');
    btn.type = 'button';
    btn.dataset.slug = item.slug;
    btn.appendChild(createEl(doc, 'span', 'a2ui-node-label', item.label));
    if (item.relation) {
      btn.appendChild(createEl(doc, 'span', 'a2ui-node-rel', item.relation));
    }
    addListener(btn, 'click', () => onNavigateToTerm?.(item.slug));
    row.appendChild(btn);
  }
  card.appendChild(row);
  return card;
}

/**
 * Render `FollowUpChips`:
 * Props: { chips: Array<{ label: string, prompt: string }> }
 */
function renderFollowUpChips(props, ctx) {
  const { doc, onUserAction, addListener, surfaceId } = ctx;
  if (!props || !Array.isArray(props.chips) || !props.chips.length) return null;

  const card = createEl(doc, 'div', 'a2ui-followup-card');
  card.dataset.a2uiType = 'FollowUpChips';

  const row = createEl(doc, 'div', 'a2ui-followup-row');
  for (const chip of props.chips) {
    if (!chip || typeof chip.label !== 'string' || typeof chip.prompt !== 'string') continue;
    const btn = createEl(doc, 'button', 'a2ui-followup-chip', chip.label);
    btn.type = 'button';
    addListener(btn, 'click', () => {
      onUserAction?.({
        userAction: {
          surfaceId,
          action: 'ask_followup',
          payload: { prompt: chip.prompt },
        },
      });
    });
    row.appendChild(btn);
  }
  if (!row.childNodes.length) return null;
  card.appendChild(row);
  return card;
}

/** Strictly locked allowlist of the 5 approved native DOM components. */
export const A2UI_CATALOG = Object.freeze({
  DefinitionCard: renderDefinitionCard,
  ComparisonTable: renderComparisonTable,
  CodeSnippetCard: renderCodeSnippetCard,
  MiniGraphCard: renderMiniGraphCard,
  FollowUpChips: renderFollowUpChips,
});

export const ALLOWED_COMPONENT_TYPES = Object.freeze(Object.keys(A2UI_CATALOG));

/**
 * Render a component through the strict allowlist. Unknown component types or
 * invalid/missing required props gracefully fall back to a plain DefinitionCard.
 */
export function renderCatalogComponent(component, ctx) {
  const type = typeof component?.type === 'string' ? component.type : '';
  const renderer = Object.prototype.hasOwnProperty.call(A2UI_CATALOG, type)
    ? A2UI_CATALOG[type]
    : null;
  if (renderer) {
    const node = renderer(component.props, { ...ctx, component });
    if (node) return node;
  }
  return renderDefinitionCard(
    {
      title: typeof component?.props?.title === 'string' && component.props.title.trim()
        ? component.props.title
        : 'Grounded Answer',
      summary: makeFallbackSummary(component),
      citations: Array.isArray(component?.props?.citations) ? component.props.citations : [],
    },
    { ...ctx, component }
  );
}
