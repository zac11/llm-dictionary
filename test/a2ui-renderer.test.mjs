import test from 'node:test';
import assert from 'node:assert/strict';
import { A2UIRenderer, wrapPlainTextAsA2UI } from '../src/a2ui-renderer.js';
import { ALLOWED_COMPONENT_TYPES } from '../src/a2ui-catalog.js';

function createFakeDoc() {
  class FakeNode {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.dataset = {};
      this.childNodes = [];
      this._text = '';
      this._listeners = new Map();
    }
    get textContent() {
      if (this.childNodes.length) {
        return this.childNodes.map((c) => c.textContent).join('');
      }
      return this._text;
    }
    set textContent(v) {
      this.childNodes = [];
      this._text = String(v ?? '');
    }
    appendChild(child) {
      if (child.tagName === '#FRAGMENT') {
        for (const grand of child.childNodes) this.childNodes.push(grand);
        child.childNodes = [];
      } else {
        this.childNodes.push(child);
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.childNodes = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    click() {
      for (const fn of this._listeners.get('click') || []) fn({ target: this });
    }
    findAll(pred, acc = []) {
      if (pred(this)) acc.push(this);
      for (const c of this.childNodes) c.findAll(pred, acc);
      return acc;
    }
  }
  return {
    createElement: (tag) => new FakeNode(tag),
    createDocumentFragment: () => new FakeNode('#fragment'),
  };
}

test('locked catalog registers exactly the 5 approved components', () => {
  assert.deepEqual(ALLOWED_COMPONENT_TYPES, [
    'DefinitionCard',
    'ComparisonTable',
    'CodeSnippetCard',
    'MiniGraphCard',
    'FollowUpChips',
  ]);
});

test('valid createSurface + updateComponents renders DefinitionCard and handles citation click', () => {
  const doc = createFakeDoc();
  const root = doc.createElement('div');
  const navigated = [];
  const renderer = new A2UIRenderer({ doc, onNavigateToTerm: (slug) => navigated.push(slug) });

  renderer.process(
    [
      { op: 'createSurface', surfaceId: 'ask-sidebar' },
      {
        op: 'updateComponents',
        surfaceId: 'ask-sidebar',
        components: [
          {
            id: 'def-1',
            type: 'DefinitionCard',
            props: {
              title: 'Attention',
              summary: 'Weighted focus over input tokens.',
              citations: [{ label: 'Transformer', slug: 'transformer' }],
            },
          },
        ],
      },
    ],
    { surfaceId: 'ask-sidebar', root }
  );

  const cards = root.findAll((n) => n.dataset.a2uiType === 'DefinitionCard');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /Attention/);
  assert.match(cards[0].textContent, /Weighted focus/);

  const citeButtons = root.findAll((n) => n.tagName === 'BUTTON' && n.dataset.slug === 'transformer');
  assert.equal(citeButtons.length, 1);
  citeButtons[0].click();
  assert.deepEqual(navigated, ['transformer']);
});

test('unknown component type gracefully falls back to DefinitionCard', () => {
  const doc = createFakeDoc();
  const root = doc.createElement('div');
  const renderer = new A2UIRenderer({ doc });

  renderer.process(
    [
      { op: 'createSurface', surfaceId: 'ask-sidebar' },
      {
        op: 'updateComponents',
        surfaceId: 'ask-sidebar',
        components: [
          {
            id: 'rogue-1',
            type: 'ScriptExecutorWidget',
            props: { title: 'Unknown', summary: 'Fallback text preserved safely.' },
          },
        ],
      },
    ],
    { surfaceId: 'ask-sidebar', root }
  );

  const cards = root.findAll((n) => n.dataset.a2uiType === 'DefinitionCard');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /Fallback text preserved safely/);
});

test('XSS payload is rendered inert as plain text via textContent', () => {
  const doc = createFakeDoc();
  const root = doc.createElement('div');
  const renderer = new A2UIRenderer({ doc });
  const xss = '<img src=x onerror=alert(1)>';

  renderer.process(
    [
      { op: 'createSurface', surfaceId: 'ask-sidebar' },
      {
        op: 'updateComponents',
        surfaceId: 'ask-sidebar',
        components: [
          {
            id: 'xss-1',
            type: 'DefinitionCard',
            props: { title: xss, summary: xss },
          },
        ],
      },
    ],
    { surfaceId: 'ask-sidebar', root }
  );

  assert.equal(root.findAll((n) => n.tagName === 'IMG').length, 0);
  assert.ok(root.textContent.includes(xss));
});

test('plain-text backend response auto-wraps into a DefinitionCard', () => {
  const doc = createFakeDoc();
  const root = doc.createElement('div');
  const renderer = new A2UIRenderer({ doc });

  renderer.process('RAG retrieves relevant passages before generation.', {
    surfaceId: 'ask-sidebar',
    root,
    fallbackTitle: 'RAG',
  });

  const cards = root.findAll((n) => n.dataset.a2uiType === 'DefinitionCard');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /RAG retrieves relevant passages/);
  assert.equal(wrapPlainTextAsA2UI('hello')[1].components[0].type, 'DefinitionCard');
});

test('ComparisonTable, CodeSnippetCard, MiniGraphCard, FollowUpChips, updateDataModel & deleteSurface work end-to-end', () => {
  const doc = createFakeDoc();
  const root = doc.createElement('div');
  const actions = [];
  const pinned = [];
  const navigated = [];
  const renderer = new A2UIRenderer({
    doc,
    onUserAction: (ev) => actions.push(ev),
    onPinCard: (comp) => pinned.push(comp),
    onNavigateToTerm: (slug) => navigated.push(slug),
  });

  renderer.process(
    [
      { op: 'createSurface', surfaceId: 'ask-sidebar' },
      {
        op: 'updateDataModel',
        surfaceId: 'ask-sidebar',
        data: { tableTitle: 'Attention vs RNN' },
      },
      {
        op: 'updateComponents',
        surfaceId: 'ask-sidebar',
        components: [
          {
            id: 'cmp-1',
            type: 'ComparisonTable',
            props: {
              title: { $bind: 'tableTitle' },
              columns: ['Metric', 'Attention', 'RNN'],
              rows: [['Parallelism', 'High', 'Sequential']],
            },
          },
          {
            id: 'code-1',
            type: 'CodeSnippetCard',
            props: { title: 'Scaled Dot-Product', language: 'python', code: 'scores = q @ k.T' },
          },
          {
            id: 'mg-1',
            type: 'MiniGraphCard',
            props: {
              centerTerm: 'Transformer',
              related: [{ label: 'Self-Attention', slug: 'self-attention', relation: 'core' }],
            },
          },
          {
            id: 'fu-1',
            type: 'FollowUpChips',
            props: { chips: [{ label: 'Compare with RNNs', prompt: 'Compare complexity with RNNs' }] },
          },
        ],
      },
    ],
    { surfaceId: 'ask-sidebar', root }
  );

  assert.match(root.textContent, /Attention vs RNN/);
  assert.equal(root.findAll((n) => n.tagName === 'TABLE').length, 1);
  assert.equal(root.findAll((n) => n.tagName === 'PRE').length, 1);

  // Pin to Page on ComparisonTable
  const pinBtns = root.findAll((n) => n.className === 'a2ui-pin-btn');
  assert.equal(pinBtns.length, 2);
  pinBtns[0].click();
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].type, 'ComparisonTable');

  // MiniGraphCard click navigates
  root.findAll((n) => n.className === 'a2ui-minigraph-node')[0].click();
  assert.deepEqual(navigated, ['self-attention']);

  // FollowUpChips click dispatches structured userAction
  root.findAll((n) => n.className === 'a2ui-followup-chip')[0].click();
  assert.deepEqual(actions, [
    {
      userAction: {
        surfaceId: 'ask-sidebar',
        action: 'ask_followup',
        payload: { prompt: 'Compare complexity with RNNs' },
      },
    },
  ]);

  // deleteSurface cleans up DOM and listeners
  renderer.deleteSurface('ask-sidebar');
  assert.equal(root.childNodes.length, 0);
  assert.equal(renderer.surfaces.has('ask-sidebar'), false);
});
