// Local, grounded Q&A over the generated retrieval corpus. Works offline, no key.
import { normalizeGraphLabel, tokenizeText } from './term-schema.js';

const RETRIEVAL_SCHEMA_VERSION = 1;

/**
 * Decide the input value after `open({ query })`. A provided query pre-fills
 * the field but never auto-submits; a plain `open()` keeps the current value.
 */
export function askPrefill(query, current = '') {
  return typeof query === 'string' && query.trim() ? query.trim() : current;
}

/** True when an open() carries its own question, i.e. starts a fresh ask. */
export function isFreshAsk(query) {
  return typeof query === 'string' && query.trim().length > 0;
}

const ASK_PROMPT = 'Ask about any AI term — try “difference between RAG and fine-tuning”.';

let corpusPromise = null;
const rankingStats = new WeakMap();

async function loadCorpus() {
  if (!corpusPromise) {
    corpusPromise = (async () => {
      const manifestResponse = await fetch('/generated/manifest.json', { cache: 'no-cache' });
      if (!manifestResponse.ok) throw new Error(`Manifest failed (${manifestResponse.status}).`);
      const manifest = await manifestResponse.json();
      if (typeof manifest.retrievalUrl !== 'string') throw new Error('No retrieval corpus in manifest.');
      const response = await fetch(manifest.retrievalUrl, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Retrieval corpus failed (${response.status}).`);
      const corpus = await response.json();
      if (corpus.schemaVersion !== RETRIEVAL_SCHEMA_VERSION || !Array.isArray(corpus.terms)) {
        throw new Error('Unsupported retrieval corpus.');
      }
      const bySlug = new Map(corpus.terms.map((entry) => [entry.slug, entry]));
      return { corpus, bySlug };
    })().catch((error) => {
      corpusPromise = null;
      throw error;
    });
  }
  return corpusPromise;
}

function termFrequency(tokens) {
  const frequencies = new Map();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1);
  return frequencies;
}

function getRankingStats(corpus) {
  if (rankingStats.has(corpus)) return rankingStats.get(corpus);
  const documentFrequency = new Map();
  let totalLength = 0;
  for (const entry of corpus.terms) {
    const categoryTokens = tokenizeText(entry.category);
    const tokens = [...entry.termTokens, ...categoryTokens, ...entry.textTokens];
    totalLength += entry.termTokens.length * 3 + categoryTokens.length * 2 + entry.textTokens.length;
    for (const token of new Set(tokens)) {
      documentFrequency.set(token, (documentFrequency.get(token) || 0) + 1);
    }
  }
  const stats = {
    documentCount: corpus.terms.length,
    documentFrequency,
    averageLength: totalLength / Math.max(1, corpus.terms.length),
  };
  rankingStats.set(corpus, stats);
  return stats;
}

function scoreEntry(entry, ql, qTokens, stats) {
  let score = 0;
  const reasons = [];
  const termNorm = normalizeGraphLabel(entry.term);
  const aliasNorms = entry.aliases.map((alias) => normalizeGraphLabel(alias));
  const queryPhrase = ` ${ql} `;
  if (normalizeGraphLabel(entry.slug) === ql || termNorm === ql) {
    return { entry, score: 100, reasons: ['exact-term'] };
  }
  if (aliasNorms.includes(ql)) {
    return { entry, score: 100, reasons: ['exact-alias'] };
  }
  if (` ${ql} `.includes(` ${termNorm} `)) {
    score += 95;
    reasons.push('term-in-query');
  } else if (aliasNorms.some((alias) => queryPhrase.includes(` ${alias} `))) {
    score += 92;
    reasons.push('alias-in-query');
  } else if (ql.length >= 3 && termNorm.startsWith(ql)) {
    score += 70;
    reasons.push('prefix');
  }

  const categoryTokens = tokenizeText(entry.category);
  const termFrequencies = termFrequency(entry.termTokens);
  const categoryFrequencies = termFrequency(categoryTokens);
  const textFrequencies = termFrequency(entry.textTokens);
  const documentLength = entry.termTokens.length * 3 + categoryTokens.length * 2 + entry.textTokens.length;
  const matched = new Set();
  let bm25 = 0;
  for (const token of new Set(qTokens)) {
    const frequency = (termFrequencies.get(token) || 0) * 3
      + (categoryFrequencies.get(token) || 0) * 2
      + (textFrequencies.get(token) || 0);
    if (!frequency) continue;
    matched.add(token);
    const documents = stats.documentFrequency.get(token) || 0;
    const idf = Math.log(1 + (stats.documentCount - documents + 0.5) / (documents + 0.5));
    const denominator = frequency + 1.2 * (0.25 + 0.75 * documentLength / Math.max(1, stats.averageLength));
    bm25 += idf * frequency * 2.2 / denominator;
  }
  if (bm25) {
    score += Math.min(65, bm25 * 8);
    reasons.push(`bm25:${bm25.toFixed(3)}`);
  }
  if (matched.size) {
    const coverage = matched.size / Math.max(1, new Set(qTokens).size);
    score += coverage * 18;
    reasons.push(`coverage:${coverage.toFixed(3)}`);
  }
  if (normalizeGraphLabel(entry.category) === ql) {
    score += 25;
    reasons.push('category');
  }
  return { entry, score, reasons };
}

/** Deterministic weighted ranker over the corpus. Exported for tests. */
export function rankTerms(query, corpus, { limit = 8 } = {}) {
  const ql = normalizeGraphLabel(query);
  const qTokens = tokenizeText(query);
  if (!ql || !qTokens.length) return [];
  const stats = getRankingStats(corpus);
  return corpus.terms
    .map((entry) => scoreEntry(entry, ql, qTokens, stats))
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.slug.localeCompare(b.entry.slug))
    .slice(0, limit);
}

/** Detect "A vs B", "difference between A and B", "compare A and B". Exported for tests. */
export function parseComparison(query) {
  const q = query.trim().replace(/[?!.]+$/, '');
  const patterns = [
    /^compare\s+(.+?)\s+(?:and|to|with)\s+(.+)$/i,
    /^difference\s+between\s+(.+?)\s+and\s+(.+)$/i,
    /^(.+?)\s+vs\.?\s+(.+)$/i,
    /^(.+?)\s+versus\s+(.+)$/i,
  ];
  for (const pattern of patterns) {
    const match = q.match(pattern);
    if (match) return [match[1].trim(), match[2].trim()];
  }
  return null;
}

function resolve(phrase, { corpus, bySlug }) {
  const norm = normalizeGraphLabel(phrase);
  for (const entry of corpus.terms) {
    if (
      normalizeGraphLabel(entry.slug) === norm ||
      normalizeGraphLabel(entry.term) === norm ||
      entry.aliases.some((alias) => normalizeGraphLabel(alias) === norm)
    ) {
      return entry;
    }
  }
  return rankTerms(phrase, corpus, { limit: 1 })[0]?.entry || null;
}

function synthesize(query, corpus, bySlug) {
  const comparison = parseComparison(query);
  if (comparison) {
    const a = resolve(comparison[0], { corpus, bySlug });
    const b = resolve(comparison[1], { corpus, bySlug });
    if (a && b && a.slug !== b.slug) {
      const aRel = new Set(a.related);
      const bRel = new Set(b.related);
      const shared = [...aRel].filter((slug) => bRel.has(slug)).slice(0, 6);
      const onlyA = [...aRel].filter((slug) => !bRel.has(slug)).slice(0, 4);
      const onlyB = [...bRel].filter((slug) => !aRel.has(slug)).slice(0, 4);
      return { type: 'compare', a, b, shared, onlyA, onlyB };
    }
  }

  const ranked = rankTerms(query, corpus, { limit: 8 });
  if (!ranked.length) {
    const qTokens = tokenizeText(query);
    const suggestions = corpus.terms
      .map((entry) => {
        const set = new Set(entry.termTokens);
        const overlap = qTokens.filter((token) => set.has(token)).length;
        return { entry, overlap };
      })
      .filter((result) => result.overlap >= 1)
      .sort((a, b) => b.overlap - a.overlap || a.entry.slug.localeCompare(b.entry.slug))
      .slice(0, 3)
      .map((result) => result.entry);
    return { type: 'no-match', suggestions };
  }

  const top = ranked[0];
  const looksLikeDefinition = /^(what|whats|what's|define|definition|explain)\b/i.test(query.trim());
  if (top.score >= 90 || looksLikeDefinition) {
    return { type: 'definition', entry: top.entry, related: top.entry.related.slice(0, 5) };
  }
  return { type: 'broad', results: ranked.slice(0, 5) };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sourceLink(entry) {
  if (!entry.citation || !entry.citation.url) return null;
  const link = el('a', 'ask-source-link', entry.citation.title || 'Read the source');
  link.href = entry.citation.url;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

export function buildRetrievalContext(query, corpus, bySlug, { limit = 10 } = {}) {
  const primary = [];
  const comparison = parseComparison(query);
  if (comparison) {
    const a = resolve(comparison[0], { corpus, bySlug });
    const b = resolve(comparison[1], { corpus, bySlug });
    if (a) primary.push(a);
    if (b) primary.push(b);
  }
  for (const { entry } of rankTerms(query, corpus, { limit: 8 })) primary.push(entry);

  const seen = new Set();
  const selected = [];
  for (const entry of primary) {
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    selected.push(entry);
    if (selected.length >= limit) break;
  }
  for (const entry of [...selected]) {
    for (const slug of [...(entry.related || []), ...(entry.coOccurring || [])]) {
      if (seen.has(slug)) continue;
      const neighbor = bySlug.get(slug);
      if (!neighbor) continue;
      seen.add(slug);
      selected.push(neighbor);
      if (selected.length >= limit) break;
    }
    if (selected.length >= limit) break;
  }

  return selected.map((entry) => ({
    slug: entry.slug,
    term: entry.term,
    aliases: entry.aliases,
    category: entry.category,
    definition: entry.definition,
    details: entry.details,
    citation: entry.citation,
  }));
}

export class AskChat {
  constructor(root, { onOpenTerm, getActiveTerm, onPinCard } = {}) {
    this.root = root;
    this.onOpenTerm = onOpenTerm;
    this.getActiveTerm = getActiveTerm;
    this.onPinCard = onPinCard;
    this.input = root.querySelector('#ask-input');
    this.form = root.querySelector('#ask-form');
    this.answer = root.querySelector('#ask-answer');
    this.status = root.querySelector('#ask-status');
    this.contextBadge = root.querySelector('#ask-context-badge');
    this._data = null;
    this._busy = false;
    this._renderer = null;
    // Bumped on every new ask so a slow in-flight answer can never render into
    // a question the visitor has already moved on from.
    this._generation = 0;
    this._bind();
  }

  _bind() {
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this._answer();
    });
  }

  async _getRenderer() {
    if (!this._renderer) {
      const { A2UIRenderer } = await import('./a2ui-renderer.js');
      this._renderer = new A2UIRenderer({
        onNavigateToTerm: (slug) => this.onOpenTerm?.(slug),
        onUserAction: (event) => this._handleUserAction(event),
        onPinCard: (component) => this._handlePinCard(component),
      });
    }
    return this._renderer;
  }

  _handleUserAction(event) {
    const action = event?.userAction;
    if (!action || action.action !== 'ask_followup') return;
    const prompt = String(action.payload?.prompt || '').trim();
    if (!prompt || this._busy) return;
    this.input.value = prompt;
    this._answer();
  }

  async _handlePinCard(component) {
    if (typeof this.onPinCard !== 'function' || !component) return;
    const renderer = await this._getRenderer();
    const cloned = structuredClone ? structuredClone(component) : JSON.parse(JSON.stringify(component));
    this.onPinCard(cloned, renderer);
  }

  _syncContextBadge() {
    if (!this.contextBadge) return;
    const active = this.getActiveTerm?.();
    if (active && active.title) {
      this.contextBadge.textContent = `Grounded on: ${active.title}${active.volume ? ` · ${active.volume}` : ''}`;
      this.contextBadge.hidden = false;
    } else {
      this.contextBadge.textContent = '';
      this.contextBadge.hidden = true;
    }
  }

  async open({ query } = {}) {
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    this._syncContextBadge();
    // A question-carrying open ("Ask about this") starts clean: the previous
    // answer is dropped so it never sits under a freshly prefilled query.
    const fresh = isFreshAsk(query);
    this.input.value = askPrefill(query, this.input.value);
    if (fresh) this._resetAnswer();
    this.input.focus();
    if (!this._data) {
      try {
        this.status.textContent = 'Loading the encyclopaedia index…';
        this._data = await loadCorpus();
        this.status.textContent = ASK_PROMPT;
      } catch {
        this.status.textContent = 'The index could not be loaded — please try again later.';
      }
    }
  }

  /** Clear any previous answer and cancel whatever was still being composed. */
  _resetAnswer() {
    this._generation += 1;
    this._renderer?.deleteSurface('ask-sidebar');
    this.answer.replaceChildren();
    this._setBusy(false);
    if (this._data) this.status.textContent = ASK_PROMPT;
  }

  close() {
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
  }

  async _answer() {
    const query = this.input.value.trim();
    if (!query || this._busy) return;
    if (!this._data) {
      this.status.textContent = 'The index is still loading — one moment.';
      return;
    }
    const { corpus, bySlug } = this._data;
    const activeTerm = this.getActiveTerm?.() || null;
    this._syncContextBadge();

    this._setBusy(true);
    const generation = (this._generation += 1);
    // Stage 1 — retrieve from the dictionary corpus (RAG) and show what was found.
    this.status.textContent = 'Searching the encyclopaedia…';
    const context = this._buildContext(query, corpus, bySlug, activeTerm);
    this._renderLoading('Searching the encyclopaedia…', context);
    // Let the browser paint the retrieval stage before the network wait begins.
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (generation !== this._generation) return; // superseded by a newer ask

    // Stage 2 — compose the answer, grounded strictly on those entries.
    // Skipped when the dictionary has nothing to ground on.
    let remote = null;
    if (context.length) {
      this._setLoadingText('Composing a grounded answer…');
      this.status.textContent = 'Composing a grounded answer…';
      remote = await this._tryRemote(query, context, activeTerm);
      if (generation !== this._generation) return; // superseded while composing
    }

    const renderer = await this._getRenderer();
    if (generation !== this._generation) return;

    if (remote) {
      this.status.textContent = remote.retrieval === 'typesafe'
        ? `Grounded answer with TypeSafe-ranked dictionary sources (${context.length} entries).`
        : `Grounded answer, based on ${context.length} dictionary ${context.length === 1 ? 'entry' : 'entries'}.`;
      this._renderRemoteA2UI(renderer, remote, query, activeTerm);
    } else {
      // No composer available: answer straight from the dictionary's own entries via A2UI cards.
      this.status.textContent = context.length
        ? `Grounded in ${context.length} dictionary ${context.length === 1 ? 'entry' : 'entries'}.`
        : ASK_PROMPT;
      this._renderLocalA2UI(renderer, synthesize(query, corpus, bySlug), query, bySlug);
    }
    this._setBusy(false);
  }

  _renderLoading(message, context = []) {
    const container = this.answer;
    container.replaceChildren();
    container.setAttribute('aria-busy', 'true');
    const loading = el('div', 'ask-loading');
    loading.append(el('span', 'ask-spinner'));
    loading.append(el('p', 'ask-loading-text', message));
    container.append(loading);
    if (context.length) {
      const found = el('section', 'ask-found');
      found.append(
        el(
          'p',
          'ask-found-title',
          `Found ${context.length} related ${context.length === 1 ? 'entry' : 'entries'} in the dictionary:`
        )
      );
      const row = el('div', 'ask-chip-row');
      for (const entry of context.slice(0, 6)) row.append(this._chip(entry.slug, entry.term));
      found.append(row);
      container.append(found);
    }
  }

  _setLoadingText(message) {
    const text = this.answer.querySelector('.ask-loading-text');
    if (text) text.textContent = message;
  }

  _setBusy(busy) {
    this._busy = busy;
    const submit = this.root.querySelector('#ask-submit');
    if (submit) submit.disabled = busy;
    this.input.disabled = busy;
    if (!busy) this.answer.removeAttribute('aria-busy');
  }

  _buildContext(query, corpus, bySlug, activeTerm = null) {
    const entries = buildRetrievalContext(query, corpus, bySlug);
    if (activeTerm?.slug && !entries.some((e) => e.slug === activeTerm.slug)) {
      const activeEntry = bySlug.get(activeTerm.slug);
      if (activeEntry) {
        entries.unshift({
          slug: activeEntry.slug,
          term: activeEntry.term,
          aliases: activeEntry.aliases,
          category: activeEntry.category,
          definition: activeEntry.definition,
          details: activeEntry.details,
          citation: activeEntry.citation,
        });
      }
    }
    return entries.slice(0, 10);
  }

  async _tryRemote(query, context, activeTerm = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24000);
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, context, activeTerm }),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (Array.isArray(data?.a2ui) && data.a2ui.length) return data;
      return data?.mode === 'llm' && data.answer ? data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  _renderRemoteA2UI(renderer, result, query, activeTerm) {
    if (Array.isArray(result.a2ui) && result.a2ui.length) {
      renderer.process(result.a2ui, { surfaceId: 'ask-sidebar', root: this.answer });
      return;
    }

    const cleanAnswer = String(result.answer || '').replace(/\[([a-z0-9-]{1,120})\]/gi, '').trim();
    const citations = Array.isArray(result.sources)
      ? result.sources
          .filter((s) => s?.slug && s?.term)
          .map((s) => ({ label: s.term, slug: s.slug }))
      : [];

    const components = [
      {
        id: 'remote-def',
        type: 'DefinitionCard',
        props: {
          title: query,
          summary: cleanAnswer,
          citations,
        },
      },
    ];

    if (citations.length > 1) {
      components.push({
        id: 'remote-followups',
        type: 'FollowUpChips',
        props: {
          chips: [
            {
              label: `Compare ${citations[0].label} vs ${citations[1].label}`,
              prompt: `Compare ${citations[0].label} and ${citations[1].label}`,
            },
            ...(activeTerm?.title
              ? [{ label: `Relate to ${activeTerm.title}`, prompt: `How does ${query} relate to ${activeTerm.title}?` }]
              : []),
          ],
        },
      });
    }

    renderer.process(
      [
        { op: 'createSurface', surfaceId: 'ask-sidebar' },
        { op: 'updateComponents', surfaceId: 'ask-sidebar', components },
      ],
      { surfaceId: 'ask-sidebar', root: this.answer }
    );
  }

  _renderLocalA2UI(renderer, result, query, bySlug) {
    const components = [];
    const resolveRelated = (slugs, relation) =>
      slugs
        .map((s) => bySlug.get(s))
        .filter(Boolean)
        .map((e) => ({ label: e.term, slug: e.slug, relation }));

    if (result.type === 'compare') {
      const { a, b, shared, onlyA, onlyB } = result;
      components.push({
        id: 'cmp-table',
        type: 'ComparisonTable',
        props: {
          title: `${a.term} vs ${b.term}`,
          columns: ['Aspect', a.term, b.term],
          rows: [
            ['Category', a.category || '—', b.category || '—'],
            ['Definition', a.definition || '—', b.definition || '—'],
            [
              'Key Focus',
              (a.details || '').slice(0, 140) || '—',
              (b.details || '').slice(0, 140) || '—',
            ],
          ],
          pinnable: true,
        },
      });
      const relatedNodes = [
        ...resolveRelated(shared, 'shared'),
        ...resolveRelated(onlyA.slice(0, 2), a.term),
        ...resolveRelated(onlyB.slice(0, 2), b.term),
      ];
      if (relatedNodes.length) {
        components.push({
          id: 'cmp-graph',
          type: 'MiniGraphCard',
          props: {
            title: 'Connected Concepts',
            centerTerm: `${a.term} ↔ ${b.term}`,
            related: relatedNodes,
          },
        });
      }
      components.push({
        id: 'cmp-followups',
        type: 'FollowUpChips',
        props: {
          chips: [
            { label: `Define ${a.term}`, prompt: `What is ${a.term}?` },
            { label: `Define ${b.term}`, prompt: `What is ${b.term}?` },
          ],
        },
      });
    } else if (result.type === 'definition') {
      const entry = result.entry;
      const citations = [{ label: entry.term, slug: entry.slug }];
      if (entry.citation?.url) {
        citations.push({ label: entry.citation.title || 'Source paper', url: entry.citation.url });
      }
      const summaryText = [
        entry.definition,
        entry.details ? entry.details.slice(0, 360) : '',
      ]
        .filter(Boolean)
        .join(' ');
      components.push({
        id: 'local-def',
        type: 'DefinitionCard',
        props: {
          title: entry.term,
          summary: summaryText,
          citations,
        },
      });
      const relatedNodes = resolveRelated(result.related, 'related');
      if (relatedNodes.length) {
        components.push({
          id: 'local-graph',
          type: 'MiniGraphCard',
          props: {
            title: 'Related Concepts',
            centerTerm: entry.term,
            related: relatedNodes,
          },
        });
        components.push({
          id: 'local-followups',
          type: 'FollowUpChips',
          props: {
            chips: relatedNodes.slice(0, 2).map((node) => ({
              label: `Compare with ${node.label}`,
              prompt: `Compare ${entry.term} and ${node.label}`,
            })),
          },
        });
      }
    } else if (result.type === 'broad') {
      const top = result.results[0]?.entry;
      components.push({
        id: 'broad-def',
        type: 'DefinitionCard',
        props: {
          title: `Top matches for “${query}”`,
          summary: top ? `${top.term}: ${top.definition}` : 'Select a matching dictionary term below.',
          citations: result.results.map(({ entry }) => ({ label: entry.term, slug: entry.slug })),
        },
      });
      if (result.results.length >= 2) {
        const [r1, r2] = result.results;
        components.push({
          id: 'broad-followups',
          type: 'FollowUpChips',
          props: {
            chips: [
              {
                label: `${r1.entry.term} vs ${r2.entry.term}`,
                prompt: `Compare ${r1.entry.term} and ${r2.entry.term}`,
              },
            ],
          },
        });
      }
    } else {
      components.push({
        id: 'nomatch-def',
        type: 'DefinitionCard',
        props: {
          title: 'Nothing matched',
          summary: `No dictionary entries matched “${query}”. Try a canonical AI term or one of the suggestions below.`,
          citations: result.suggestions.map((entry) => ({ label: entry.term, slug: entry.slug })),
        },
      });
    }

    renderer.process(
      [
        { op: 'createSurface', surfaceId: 'ask-sidebar' },
        { op: 'updateComponents', surfaceId: 'ask-sidebar', components },
      ],
      { surfaceId: 'ask-sidebar', root: this.answer }
    );
  }

  _chip(slug, label) {
    const button = el('button', 'ask-chip');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      button.blur();
      this.onOpenTerm?.(slug);
    });
    return button;
  }
}
