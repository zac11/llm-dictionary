import { letterColor } from './palette.js';

export function volumeCardData(volume, terms = []) {
  const sorted = [...terms]
    .map((term) => term.term)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  return {
    folder: volume.folder,
    label: volume.label,
    count: sorted.length,
    samples: sorted.slice(0, 3),
    color: letterColor(volume.letters?.[0]),
  };
}

export function clampCardPosition(point, cardSize, viewport, margin = 12) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const preferredLeft = point.x + 16;
  const preferredTop = point.y - cardSize.height / 2;
  return {
    left: Math.max(margin, Math.min(preferredLeft, viewport.width - cardSize.width - margin)),
    top: Math.max(margin, Math.min(preferredTop, viewport.height - cardSize.height - margin)),
  };
}

/**
 * Center the hover card horizontally above the hovered spine's top edge so it
 * never covers adjacent spines and its "Open Volume" button sits right above the book.
 * When the header leaves too little room there, hang it below the spine instead.
 */
export function positionAboveAnchor(
  anchor,
  cardSize,
  viewport,
  { margin = 12, topMin = 132, gap = 8 } = {}
) {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  const left = Math.max(
    margin,
    Math.min(anchor.x - cardSize.width / 2, viewport.width - cardSize.width - margin)
  );
  const maxTop = Math.max(topMin, viewport.height - cardSize.height - margin);
  const above = Math.max(topMin, Math.min(anchor.y - cardSize.height - gap, maxTop));
  if (Number.isFinite(anchor.bottom)) {
    const below = Math.min(anchor.bottom + gap, viewport.height - cardSize.height - margin);
    const coveredAbove = Math.max(0, above + cardSize.height - anchor.y);
    const coveredBelow = Math.max(0, anchor.bottom - below);
    if (coveredBelow < coveredAbove) return { left, top: below };
  }
  return { left, top: above };
}

export function nextVolumeCardState({ folder, animating = false, pulled = false, paused = false } = {}) {
  return folder && !animating && !pulled && !paused ? 'show' : 'hide';
}

function text(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  return element;
}

export class VolumeCard {
  constructor(element, { onOpen, onHoverChange } = {}) {
    this.element = element;
    this.onOpen = onOpen;
    this.onHoverChange = onHoverChange;
    this.point = null;
    this.anchor = null;
    this._folder = null;
    this.isHovered = false;

    if (this.element) {
      this.element.addEventListener('pointerenter', () => {
        if (!this.element.classList.contains('visible')) return;
        this.isHovered = true;
        this.onHoverChange?.(true);
      });
      this.element.addEventListener('pointerleave', () => {
        this.isHovered = false;
        this.onHoverChange?.(false);
      });
      this.element.addEventListener('click', (event) => {
        if (!this._folder) return;
        event.stopPropagation();
        const folder = this._folder;
        this.hide();
        this.onOpen?.(folder);
      });
    }
  }

  show(data, point, anchor = null) {
    this.point = point;
    this.anchor = anchor;
    const sameFolder = this._folder === data.folder && this.element.classList.contains('visible');
    this._folder = data.folder;
    if (!sameFolder) {
      this.element.replaceChildren();
      this.element.style.setProperty('--volume-accent', data.color);
      this.element.append(
        text('p', 'volume-card-kicker', `Volume ${data.label}`),
        text('h2', 'volume-card-title', `${data.count.toLocaleString()} terms`)
      );
      if (data.samples.length) {
        const list = document.createElement('ul');
        list.className = 'volume-card-samples';
        for (const sample of data.samples) {
          const item = document.createElement('li');
          item.textContent = sample;
          list.appendChild(item);
        }
        this.element.appendChild(list);
      }
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'volume-card-open';
      action.textContent = 'Open Volume →';
      action.addEventListener('click', (event) => {
        event.stopPropagation();
        const folder = data.folder;
        this.hide();
        this.onOpen?.(folder);
      });
      this.element.appendChild(action);
      this.element.classList.add('visible');
      this.element.setAttribute('aria-hidden', 'false');
    }
    if (!this.isHovered) {
      this.move(point, anchor);
    }
  }

  move(point, anchor = this.anchor) {
    if ((!point && !anchor) || !this.element.classList.contains('visible')) return;
    this.point = point;
    this.anchor = anchor;
    const rect = this.element.getBoundingClientRect();
    const view = this.element.ownerDocument.defaultView;
    const viewport = { width: view.innerWidth, height: view.innerHeight };
    const cardSize = { width: rect.width || 248, height: rect.height || 170 };
    const position = anchor?.visible
      ? positionAboveAnchor(anchor, cardSize, viewport)
      : clampCardPosition(point, cardSize, viewport);
    if (!position) return;
    this.element.style.left = `${position.left}px`;
    this.element.style.top = `${position.top}px`;
    this.element.classList.toggle('below', Boolean(anchor?.visible) && position.top > anchor.y);
  }

  hide() {
    this.point = null;
    this.anchor = null;
    this._folder = null;
    if (this.isHovered) {
      this.isHovered = false;
      this.onHoverChange?.(false);
    }
    this.element.classList.remove('visible');
    this.element.setAttribute('aria-hidden', 'true');
  }
}
