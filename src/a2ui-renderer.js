// Zero-dependency Vanilla JS A2UI v1.0 renderer for TheAIDictionary.
// Maintains Map<surfaceId, { root, components, dataModel, listeners }> and
// processes createSurface, updateComponents, updateDataModel, and deleteSurface
// strictly using native DOM APIs (textContent only, never innerHTML).

import { renderCatalogComponent } from './a2ui-catalog.js';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Resolve simple `{ "$bind": "path.to.key" }` references against the surface dataModel. */
function resolveBindings(value, dataModel) {
  if (Array.isArray(value)) return value.map((item) => resolveBindings(item, dataModel));
  if (!isPlainObject(value)) return value;
  if (typeof value.$bind === 'string') {
    const resolved = value.$bind.split('.').reduce((acc, part) => (acc != null ? acc[part] : undefined), dataModel);
    return resolved !== undefined ? resolved : '';
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = resolveBindings(v, dataModel);
  }
  return out;
}

/**
 * Auto-wrap a plain-text or markdown backend response into a synthetic A2UI v1.0
 * `DefinitionCard` message sequence so the renderer handles both uniformly.
 */
export function wrapPlainTextAsA2UI(
  text,
  { surfaceId = 'ask-sidebar', title = 'Grounded Answer', citations = [] } = {}
) {
  return [
    {
      op: 'createSurface',
      surfaceId,
    },
    {
      op: 'updateComponents',
      surfaceId,
      components: [
        {
          id: 'plain-definition',
          type: 'DefinitionCard',
          props: {
            title: String(title || 'Grounded Answer'),
            summary: String(text || '').trim(),
            citations: Array.isArray(citations) ? citations : [],
          },
        },
      ],
    },
  ];
}

export class A2UIRenderer {
  constructor({ doc = globalThis.document, onNavigateToTerm, onUserAction, onPinCard } = {}) {
    this.doc = doc;
    this.onNavigateToTerm = onNavigateToTerm;
    this.onUserAction = onUserAction;
    this.onPinCard = onPinCard;
    /** @type {Map<string, { root: HTMLElement, components: Map<string, object>, order: string[], dataModel: object, listeners: Array<{ target: EventTarget, type: string, fn: Function }> }>} */
    this.surfaces = new Map();
  }

  /**
   * Process a single A2UI v1.0 message, an array of messages, a JSON string,
   * or a plain-text backend response (auto-wrapped into a DefinitionCard).
   */
  process(input, { surfaceId = 'ask-sidebar', root = null, fallbackTitle = 'Grounded Answer', fallbackCitations = [] } = {}) {
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (!trimmed) return;
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed) || isPlainObject(parsed)) {
          this.process(parsed, { surfaceId, root, fallbackTitle, fallbackCitations });
          return;
        }
      } catch {
        // Plain text/markdown response -> wrap into synthetic DefinitionCard
      }
      const wrapped = wrapPlainTextAsA2UI(trimmed, {
        surfaceId,
        title: fallbackTitle,
        citations: fallbackCitations,
      });
      this.process(wrapped, { surfaceId, root });
      return;
    }

    const messages = Array.isArray(input) ? input : isPlainObject(input) ? [input] : [];
    for (const msg of messages) {
      if (!isPlainObject(msg)) continue;
      const op = msg.op || this._inferOp(msg);
      const sid = typeof msg.surfaceId === 'string' && msg.surfaceId ? msg.surfaceId : surfaceId;
      if (op === 'createSurface') {
        this.createSurface(sid, msg.root || root);
      } else if (op === 'updateComponents') {
        if (!this.surfaces.has(sid) && root) this.createSurface(sid, root);
        this.updateComponents(sid, msg.components || msg.updateComponents?.components || []);
      } else if (op === 'updateDataModel') {
        if (!this.surfaces.has(sid) && root) this.createSurface(sid, root);
        this.updateDataModel(sid, msg.data || msg.dataModel || msg.updateDataModel?.data || {});
      } else if (op === 'deleteSurface') {
        this.deleteSurface(sid);
      }
    }
  }

  _inferOp(msg) {
    if (msg.createSurface) return 'createSurface';
    if (msg.updateComponents) return 'updateComponents';
    if (msg.updateDataModel) return 'updateDataModel';
    if (msg.deleteSurface) return 'deleteSurface';
    return null;
  }

  createSurface(surfaceId, rootElement) {
    if (!surfaceId || !rootElement) return null;
    if (this.surfaces.has(surfaceId)) {
      this._clearListeners(this.surfaces.get(surfaceId));
    }
    const surface = {
      root: rootElement,
      components: new Map(),
      order: [],
      dataModel: {},
      listeners: [],
    };
    rootElement.replaceChildren();
    this.surfaces.set(surfaceId, surface);
    return surface;
  }

  updateComponents(surfaceId, components = []) {
    const surface = this.surfaces.get(surfaceId);
    if (!surface || !Array.isArray(components)) return;
    for (const raw of components) {
      if (!isPlainObject(raw)) continue;
      const id = typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `comp-${surface.order.length + 1}`;
      if (!surface.components.has(id)) surface.order.push(id);
      surface.components.set(id, {
        id,
        type: raw.type,
        props: isPlainObject(raw.props) ? raw.props : {},
        children: Array.isArray(raw.children) ? raw.children : [],
      });
    }
    this._renderSurface(surfaceId);
  }

  updateDataModel(surfaceId, patch = {}) {
    const surface = this.surfaces.get(surfaceId);
    if (!surface || !isPlainObject(patch)) return;
    surface.dataModel = { ...surface.dataModel, ...patch };
    this._renderSurface(surfaceId);
  }

  deleteSurface(surfaceId) {
    const surface = this.surfaces.get(surfaceId);
    if (!surface) return;
    this._clearListeners(surface);
    surface.root.replaceChildren();
    surface.components.clear();
    surface.order = [];
    this.surfaces.delete(surfaceId);
  }

  _clearListeners(surface) {
    for (const { target, type, fn } of surface.listeners) {
      target.removeEventListener(type, fn);
    }
    surface.listeners = [];
  }

  _renderSurface(surfaceId) {
    const surface = this.surfaces.get(surfaceId);
    if (!surface) return;
    this._clearListeners(surface);
    surface.root.replaceChildren();

    const addListener = (target, type, fn) => {
      target.addEventListener(type, fn);
      surface.listeners.push({ target, type, fn });
    };

    const childIds = new Set();
    for (const comp of surface.components.values()) {
      for (const cid of comp.children) childIds.add(cid);
    }

    const renderId = (id, depth = 0) => {
      if (depth > 8) return null;
      const comp = surface.components.get(id);
      if (!comp) return null;
      const resolvedComp = {
        ...comp,
        props: resolveBindings(comp.props, surface.dataModel),
      };
      const node = renderCatalogComponent(resolvedComp, {
        doc: this.doc,
        surfaceId,
        onNavigateToTerm: this.onNavigateToTerm,
        onUserAction: this.onUserAction,
        onPinCard: this.onPinCard,
        addListener,
      });
      if (node && comp.children.length) {
        const childWrap = this.doc.createElement('div');
        childWrap.className = 'a2ui-children';
        for (const cid of comp.children) {
          const childNode = renderId(cid, depth + 1);
          if (childNode) childWrap.appendChild(childNode);
        }
        if (childWrap.childNodes.length) node.appendChild(childWrap);
      }
      return node;
    };

    const frag = this.doc.createDocumentFragment();
    for (const id of surface.order) {
      if (childIds.has(id)) continue;
      const el = renderId(id);
      if (el) frag.appendChild(el);
    }
    surface.root.appendChild(frag);
  }
}
