import { allTerms, findTerm, volumeByLetter, rangeTerms, searchTerms, RANGES } from './terms.js';
import { coverageStats } from './coverage.js';
import { letterColor } from './palette.js';
import { icon } from './icons.js';
import { filterVolumeTerms, volumeRailItems } from './navigation.js';
import {
  coverageLinks,
  entryActions,
  entryBreadcrumb,
  entrySecondPage,
  entryTransition,
  hasSecondPage,
  isCurrentEntry,
  learningItems,
  profileLinks,
  relatedGroups,
  detailHighlights,
} from './entry-actions.js';
import { TERM_TYPE_LABELS, isStoryType, hasProfileCard } from './term-schema.js';
import { EXPLAINER_LAYOUTS, EXPLAINER_TIERS, explainerSections } from './explainer.js';
import { collections, collectionsForTerm, findCollection } from './collections.js';
import { pathNeighbors } from './collection-schema.js';

const CODE_LABELS = { python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', shell: 'Terminal' };

import { renderDiagramSvg } from './diagram.js';

const $ = (id) => document.getElementById(id);

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'];

// contents spread lists this many entries per page, then paginates
const CONTENTS_PAGE_SIZE = 10;

// below this width the two-page spread collapses to a single stacked page
const STACKED_QUERY = window.matchMedia('(max-width: 860px)');

/** Format a citation into a readable reference string. */
export function formatCitation(c) {
  const bits = [];
  if (c.authors && c.authors.length) {
    const names = c.authors.join(', ');
    bits.push(`${names}${c.year ? ' (' + c.year + ').' : '.'}`);
  } else if (c.year) {
    bits.push(`${c.year}.`);
  }
  if (c.title) bits.push(`${c.title}.`);
  if (c.venue) bits.push(c.venue + '.');
  return bits.join(' ');
}

export class UI {
  constructor({ onPickVolume, onPickTerm, onVolumeClose, onAskTerm, onAskQuery, onMapTerm, onContribute }) {
    this.onContribute = onContribute; // () => void  (opens the Contribute modal)
    this.onPickVolume = onPickVolume; // (folder, letter) => void
    this.onPickTerm = onPickTerm; // (slug) => void  (main runs the pull-out ritual)
    this.onVolumeClose = onVolumeClose; // () => void (main returns the book to the shelf)
    this.onAskTerm = onAskTerm; // (slug) => void (main opens Ask prefilled)
    this.onAskQuery = onAskQuery; // (query) => void (search falls through to Ask)
    this.onMapTerm = onMapTerm; // (slug) => void (main returns book and opens Map)

    this._nav = $('letter-nav');
    this._search = $('search');
    this._results = $('results');
    this._spread = $('book-spread');
    this._spreadBook = $('spread-book');
    this._pageLeft = $('page-left');
    this._pageRight = $('page-right');
    this._flipLeaf = $('page-flip');
    this._counter = $('spread-counter');
    this._actions = $('spread-actions');
    this._helpModal = $('help-modal');
    this._shareMenu = $('share-menu');
    this._toastEl = $('toast');
    this._shareAnchor = null;

    this._mode = 'index'; // 'index' | 'entry' | 'page'
    this._path = null; // { collection, index } while walking a learning path
    this._folder = null;
    this._activeTerm = null;
    this._termList = [];
    this._termIndex = -1;
    this._entryPage = 0; // 0 = entry spread, 1 = story spread
    this._indexPage = 0; // current contents page within the open volume
    this._indexPages = 1;
    this._flipping = false;
    this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this._hasGraph = false;

    this._buildVolumeRail();
    this._bind();
    this._bindReaderGestures();
    this._syncSearchClear();
  }

  /**
   * Phone reader: swipe left/right to turn to the next/previous term (or
   * contents page), and a thin progress rule tracks how far you've read.
   */
  _bindReaderGestures() {
    const pages = this._spread.querySelector('.spread-pages');
    if (!pages) return;
    let start = null;
    pages.addEventListener('touchstart', (event) => {
      if (!STACKED_QUERY.matches || event.touches.length !== 1) return (start = null);
      const t = event.touches[0];
      start = { x: t.clientX, y: t.clientY, at: performance.now() };
    }, { passive: true });
    pages.addEventListener('touchend', (event) => {
      if (!start) return;
      const t = event.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const quick = performance.now() - start.at < 600;
      start = null;
      if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      const dir = dx < 0 ? 1 : -1;
      if (this._mode === 'entry') this._stepEntry(dir);
      else this._stepIndex(dir);
    }, { passive: true });
    pages.addEventListener('scroll', () => {
      const max = pages.scrollHeight - pages.clientHeight;
      const progress = max > 0 ? Math.min(1, pages.scrollTop / max) : 0;
      this._spreadBook.style.setProperty('--read-progress', progress.toFixed(3));
    }, { passive: true });
  }

  /**
   * Ink the freshly rendered page in: its blocks rise and fade in sequence.
   * On the stacked phone reader (no paper page-turn) the whole sheet also
   * slides in from the side the reader swiped towards.
   */
  _reveal(dir = 'rise') {
    const book = this._spreadBook;
    book.style.setProperty('--read-progress', '0');
    if (this._reducedMotion) return;
    book.classList.remove('ink-in', 'slide-next', 'slide-prev');
    void book.offsetWidth; // restart the animation on consecutive turns
    book.classList.add('ink-in');
    if (STACKED_QUERY.matches && (dir === 'next' || dir === 'prev')) book.classList.add(`slide-${dir}`);
    clearTimeout(this._revealTimer);
    this._revealTimer = setTimeout(() => book.classList.remove('ink-in', 'slide-next', 'slide-prev'), 1400);
  }

  openHelp() {
    this._helpModal.classList.add('open');
    this._helpModal.setAttribute('aria-hidden', 'false');
  }

  /** Live reduced-motion toggle: page turns become instant when enabled. */
  setReducedMotion(reduced) {
    this._reducedMotion = Boolean(reduced);
  }

  closeHelp() {
    this._helpModal.classList.remove('open');
    this._helpModal.setAttribute('aria-hidden', 'true');
  }

  _bind() {
    $('help-close').addEventListener('click', () => this.closeHelp());
    $('help-backdrop').addEventListener('click', () => this.closeHelp());

    $('spread-close').addEventListener('click', () => this.closeSpread());
    $('spread-backdrop').addEventListener('click', () => this.closeSpread());
    $('spread-crumb-shelf')?.addEventListener('click', () => this.closeSpread());
    $('spread-crumb-volume')?.addEventListener('click', () => {
      if (this._mode === 'entry' && this._folder) this.backToContents();
    });
    const volFilter = $('spread-volume-filter');
    const volResults = $('spread-filter-results');
    if (volFilter && volResults) {
      volFilter.addEventListener('input', () => this._renderVolumeFilter(volFilter.value));
      volFilter.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = volResults.querySelector('.spread-filter-item');
          if (first) first.click();
        } else if (e.key === 'Escape') {
          if (volFilter.value) {
            e.stopPropagation();
            this._clearVolumeFilter();
          }
        }
      });
      document.addEventListener('pointerdown', (e) => {
        if (!volResults.hidden && !volResults.contains(e.target) && e.target !== volFilter) {
          volResults.hidden = true;
        }
      });
    }
    $('spread-back').addEventListener('click', () => this.backToContents());
    $('spread-prev').addEventListener('click', () =>
      this._mode === 'index' ? this._stepIndex(-1) : this._stepEntry(-1)
    );
    $('spread-next').addEventListener('click', () =>
      this._mode === 'index' ? this._stepIndex(1) : this._stepEntry(1)
    );

    $('search-clear').addEventListener('click', () => {
      this._clearSearch();
      this._search.focus();
    });

    this._search.addEventListener('input', () => {
      this._syncSearchClear();
      this._onSearch();
    });
    this._search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this._moveResultCursor(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this._chooseCursor();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this._onEscape();
      const activeTag = document.activeElement?.tagName;
      const inInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      if (this.isSpreadOpen() && this._shareMenu.hidden && !inInput) {
        if (this._mode === 'entry') {
          if (e.key === 'ArrowLeft') this._stepEntry(-1);
          if (e.key === 'ArrowRight') this._stepEntry(1);
        } else if (this._mode === 'index') {
          if (e.key === 'ArrowLeft') this._stepIndex(-1);
          if (e.key === 'ArrowRight') this._stepIndex(1);
          if (e.key === 'PageUp') {
            e.preventDefault();
            this._stepIndex(-1);
          }
          if (e.key === 'PageDown') {
            e.preventDefault();
            this._stepIndex(1);
          }
          if (e.key === 'Home') {
            e.preventDefault();
            this._gotoIndex(0);
          }
          if (e.key === 'End') {
            e.preventDefault();
            this._gotoIndex(this._indexPages - 1);
          }
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this._search.focus();
        this._search.select();
        return;
      }
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        this._search.focus();
      }
    });

    document.addEventListener('pointerdown', (e) => {
      if (this._results.classList.contains('open') && !this._results.contains(e.target) && e.target !== this._search) {
        this._closeResults();
      }
      if (
        !this._shareMenu.hidden &&
        !this._shareMenu.contains(e.target) &&
        !(e.target instanceof Element && e.target.closest('.pg-share'))
      ) {
        this.closeShareMenu();
      }
    });

    // the menu is anchored to a button that can scroll away or move on resize
    window.addEventListener('resize', () => this.closeShareMenu());
    this._spread
      .querySelector('.spread-pages')
      ?.addEventListener('scroll', () => this.closeShareMenu(), { passive: true });
  }

  // ---------- volume rail ----------
  _buildVolumeRail() {
    const frag = document.createDocumentFragment();
    volumeRailItems(RANGES).forEach((item) => {
      const b = document.createElement('button');
      b.textContent = item.letters.join('–');
      b.dataset.folder = item.folder;
      const entries = `${item.count} ${item.count === 1 ? 'entry' : 'entries'}`;
      b.title = `${item.label} · ${entries}`;
      b.setAttribute('aria-label', `${item.label} volume, ${entries}`);
      b.disabled = item.disabled;
      b.addEventListener('click', () => {
        if (!item.disabled) this.onPickVolume(item.folder);
      });
      frag.appendChild(b);
    });
    this._nav.appendChild(frag);
    this._navButtons = [...this._nav.querySelectorAll('button')];
  }

  setActiveVolume(folder, letter) {
    this._navButtons.forEach((b) => {
      b.classList.toggle('active', !!folder && b.dataset.folder === folder);
    });
  }

  // ---------- reading spread ----------
  isSpreadOpen() {
    return this._spread.classList.contains('open');
  }

  _openSpread() {
    this._spread.classList.add('open');
    this._spread.setAttribute('aria-hidden', 'false');
    document.body.classList.add('reading');
  }

  /** Freshly rendered pages always open at the top, not where the user left off. */
  _resetScroll() {
    this._pageLeft.scrollTop = 0;
    this._pageRight.scrollTop = 0;
    const pages = this._spread.querySelector('.spread-pages');
    if (pages) pages.scrollTop = 0;
    const list = this._pageRight.querySelector('.contents-list');
    if (list) list.scrollTop = 0;
  }

  _setMode(mode) {
    this._mode = mode;
    this._spreadBook.classList.toggle('mode-index', mode === 'index');
    this._spreadBook.classList.toggle('mode-entry', mode === 'entry');
    this._spreadBook.classList.toggle('mode-page', mode === 'page');
    this.closeShareMenu(); // the share anchor belongs to the page being replaced
    this._syncBackButton();
    this._syncBreadcrumbs();
  }

  /** Return the currently open term (used by Ask AI for automatic grounding context). */
  getActiveTerm() {
    if (!this._activeTerm) return null;
    const vol = volumeByLetter(this._activeTerm.letter);
    return {
      slug: this._activeTerm.slug,
      title: this._activeTerm.term,
      summary: this._activeTerm.definition,
      volume: vol ? vol.label : this._folder || '',
    };
  }

  /**
   * Mount a pinned A2UI card into the right-hand page's top slot, with an
   * Unpin button that restores the default interactive canvas.
   */
  pinRightCard(renderFn, { title = 'Pinned from Ask AI', onUnpin } = {}) {
    const slot = this._pageRight.querySelector('#reading-desk-pin-slot');
    const defaultTop = this._pageRight.querySelector('#reading-desk-default-top');
    if (!slot) return false;
    slot.replaceChildren();

    const bar = document.createElement('div');
    bar.className = 'desk-pin-bar';
    const label = document.createElement('span');
    label.className = 'desk-pin-label';
    label.textContent = title;
    const unpinBtn = document.createElement('button');
    unpinBtn.type = 'button';
    unpinBtn.className = 'desk-unpin-btn';
    unpinBtn.textContent = 'Unpin';
    unpinBtn.addEventListener('click', () => {
      this.clearRightPin();
      onUnpin?.();
    });
    bar.append(label, unpinBtn);

    const body = document.createElement('div');
    body.className = 'desk-pin-body';
    renderFn(body);

    slot.append(bar, body);
    slot.hidden = false;
    if (defaultTop) defaultTop.hidden = true;
    return true;
  }

  clearRightPin() {
    const slot = this._pageRight.querySelector('#reading-desk-pin-slot');
    const defaultTop = this._pageRight.querySelector('#reading-desk-default-top');
    if (slot) {
      slot.replaceChildren();
      slot.hidden = true;
    }
    if (defaultTop) defaultTop.hidden = false;
  }

  _syncBreadcrumbs() {
    const volBtn = $('spread-crumb-volume');
    const termSep = $('spread-crumb-sep-term');
    const termSpan = $('spread-crumb-term');
    const filterWrap = $('spread-filter-wrap');
    const filterInput = $('spread-volume-filter');
    if (!volBtn) return;

    const vol = this._folder ? volumeByLetter(this._folder[0]) : null;
    if (vol && (this._mode === 'index' || this._mode === 'entry')) {
      volBtn.textContent = `Volume ${vol.label}`;
      volBtn.hidden = false;
      volBtn.disabled = this._mode === 'index';
      if (filterWrap) filterWrap.hidden = false;
      if (filterInput) filterInput.placeholder = `Filter in ${vol.label}…`;
    } else {
      volBtn.hidden = true;
      if (filterWrap) filterWrap.hidden = true;
    }

    if (this._mode === 'entry' && this._activeTerm) {
      if (termSep) termSep.hidden = false;
      if (termSpan) {
        termSpan.textContent = this._activeTerm.term;
        termSpan.hidden = false;
      }
    } else {
      if (termSep) termSep.hidden = true;
      if (termSpan) termSpan.hidden = true;
    }
    this._clearVolumeFilter();
  }

  _renderVolumeFilter(query) {
    const box = $('spread-filter-results');
    if (!box || !this._folder) return;
    const trimmed = String(query || '').trim();
    if (!trimmed) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    const matches = filterVolumeTerms(rangeTerms(this._folder), trimmed, { limit: 10 });
    box.replaceChildren();
    if (!matches.length) {
      const empty = document.createElement('p');
      empty.className = 'spread-filter-empty';
      empty.textContent = 'No matches in this volume';
      box.appendChild(empty);
    } else {
      for (const term of matches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'spread-filter-item';
        btn.setAttribute('role', 'option');
        const name = document.createElement('span');
        name.className = 'spread-filter-term';
        name.textContent = term.term;
        const cat = document.createElement('span');
        cat.className = 'spread-filter-cat';
        cat.textContent = term.category;
        btn.append(name, cat);
        btn.addEventListener('click', () => {
          this._clearVolumeFilter();
          this.openEntry(term.slug, { from: 'volume', dir: 'next' });
        });
        box.appendChild(btn);
      }
    }
    box.hidden = false;
  }

  _clearVolumeFilter() {
    const input = $('spread-volume-filter');
    const box = $('spread-filter-results');
    if (input) input.value = '';
    if (box) {
      box.hidden = true;
      box.replaceChildren();
    }
  }

  /**
   * The "↩ Contents" control only makes sense while reading an entry: it turns
   * the spread back to the word list of the very volume the entry belongs to.
   */
  _syncBackButton() {
    const btn = $('spread-back');
    if (!btn) return;
    const vol = this._folder ? volumeByLetter(this._folder[0]) : null;
    const label = vol ? vol.label : '';
    btn.hidden = this._mode !== 'entry';
    btn.innerHTML = `${icon('corner-up-left')}<span>${escapeHtml(
      label ? `${label} contents` : 'Contents'
    )}</span>`;
    const title = label ? `Back to the ${label} glossary` : 'Back to the glossary';
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }

  /** Leave an entry and return to its volume's contents spread (with a page turn). */
  backToContents() {
    if (this._mode !== 'entry' || !this._folder) return;
    this.openSpreadIndex(this._folder, { flip: true });
  }

  /** Open the book on its contents spread for a volume. */
  openSpreadIndex(folder, { flip = false } = {}) {
    const terms = rangeTerms(folder);
    if (!terms.length) return;
    const vol = volumeByLetter(terms[0].letter);
    if (this._folder !== vol.folder) this._indexPage = 0; // fresh volume starts on page 1
    this._folder = vol.folder;
    this._activeTerm = null;
    this._indexPages = Math.max(1, Math.ceil(terms.length / CONTENTS_PAGE_SIZE));
    this._indexPage = Math.min(this._indexPage, this._indexPages - 1);

    const render = () => {
      this._renderIndexPages(vol, terms);
      this._setMode('index');
      this._syncIndexChrome();
    };
    if (flip && this.isSpreadOpen()) {
      this._flip('prev', render);
    } else {
      render();
      this._openSpread();
      this._reveal();
    }
  }

  /**
   * Fill the spread footer's action slot. The footer is shared by every mode,
   * so each render declares the actions it needs (or none).
   */
  _renderFootActions(actions = []) {
    if (!this._actions) return;
    this._actions.replaceChildren();
    for (const { className, icon: iconName, label, disabled, onClick } of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `spread-action ${className}`.trim();
      button.disabled = Boolean(disabled);
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = `${icon(iconName)}<span>${escapeHtml(label)}</span>`;
      button.addEventListener('click', onClick);
      this._actions.appendChild(button);
    }
  }

  _renderIndexPages(vol, terms) {
    this._renderFootActions([]);
    const [a, b] = vol.letters;
    const idx = ROMAN[Math.max(0, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(a) >> 1)];
    this._pageLeft.innerHTML = `
      <div class="idx-left">
        <p class="idx-kicker">TheAIDictionary · AI Engineering</p>
        <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
        <h2 class="idx-range">${a} – ${b}</h2>
        <p class="idx-roman">Volume ${idx}</p>
        <div class="idx-chips">
          <span style="--chip:${letterColor(a)}">${a}</span>
          <span style="--chip:${letterColor(b)}">${b}</span>
        </div>
        <p class="idx-count">${terms.length} ${terms.length === 1 ? 'entry' : 'entries'}</p>
        <p class="idx-note">Choose a word from the contents<br />to begin reading.</p>
      </div>`;
    const pageTerms = terms.slice(
      this._indexPage * CONTENTS_PAGE_SIZE,
      (this._indexPage + 1) * CONTENTS_PAGE_SIZE
    );
    this._pageRight.innerHTML = `
      <div class="idx-right">
        <h3 class="contents-title">Contents</h3>
        <p class="contents-sub">${a} – ${b} · ${terms.length} ${terms.length === 1 ? 'entry' : 'entries'}${
      this._indexPages > 1 ? ` · page ${this._indexPage + 1} of ${this._indexPages}` : ''
    }</p>
        <ul class="contents-list"></ul>
      </div>`;
    const list = this._pageRight.querySelector('.contents-list');
    pageTerms.forEach((term) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'contents-row';
      btn.style.setProperty('--letter-color', letterColor(term.letter));
      btn.innerHTML = `
        <span class="c-term">${escapeHtml(term.term)}</span>
        <span class="c-dots" aria-hidden="true"></span>
        <span class="c-cat">${escapeHtml(term.category)}</span>`;
      btn.addEventListener('click', () => this.openEntry(term.slug, { from: 'volume', dir: 'next' }));
      li.appendChild(btn);
      list.appendChild(li);
    });

    // A long volume's contents span several sheets — draw the folio strip
    // (page numbers + turn arrows) on the paper so paging is obvious.
    if (this._indexPages > 1) this._appendIndexPager();
    this._resetScroll();
  }

  /** Build the "turn the page" strip printed on the contents sheet. */
  _appendIndexPager() {
    const pager = document.createElement('div');
    pager.className = 'idx-pager';
    pager.setAttribute('role', 'group');
    pager.setAttribute('aria-label', 'Contents pages');

    // Jump + step controls around a sliding window of page numbers. Long
    // volumes would overflow if every page got its own chip, so show at most
    // WINDOW chips and offer « first / ‹ prev / next › / last » arrows.
    const mkArrow = (page, name, label, disabled) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pager-arrow';
      b.setAttribute('aria-label', label);
      b.title = label;
      b.innerHTML = icon(name);
      b.disabled = disabled;
      b.addEventListener('click', () => this._gotoIndex(page));
      return b;
    };

    const label = document.createElement('span');
    label.className = 'pager-label';
    label.textContent = 'page';

    const nums = document.createElement('span');
    nums.className = 'pager-nums';
    const WINDOW = 5;
    let start = Math.max(0, Math.min(this._indexPage - Math.floor(WINDOW / 2), this._indexPages - WINDOW));
    const end = Math.min(start + WINDOW, this._indexPages);
    start = Math.max(0, end - WINDOW);
    for (let p = start; p < end; p++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pager-num' + (p === this._indexPage ? ' current' : '');
      b.textContent = p + 1;
      b.setAttribute('aria-label', `Go to contents page ${p + 1}`);
      if (p === this._indexPage) {
        b.disabled = true; // the current-page chip acts as a static marker
        b.setAttribute('aria-current', 'page');
      }
      b.addEventListener('click', () => this._gotoIndex(p));
      nums.appendChild(b);
    }

    const atFirst = this._indexPage === 0;
    const atLast = this._indexPage === this._indexPages - 1;
    pager.append(
      mkArrow(0, 'chevrons-left', 'First contents page', atFirst),
      mkArrow(this._indexPage - 1, 'chevron-left', 'Previous contents page', atFirst),
      label,
      nums,
      mkArrow(this._indexPage + 1, 'chevron-right', 'Next contents page', atLast),
      mkArrow(this._indexPages - 1, 'chevrons-right', 'Last contents page', atLast)
    );
    this._pageRight.querySelector('.idx-right').appendChild(pager);
  }

  /** Turn a contents page (index mode pagination). */
  _stepIndex(dir) {
    if (this._mode !== 'index' || this._indexPages <= 1) return;
    this._gotoIndex(this._indexPage + dir);
  }

  /** Jump the contents spread to an absolute page (0-based), turning the leaf. */
  _gotoIndex(page) {
    if (this._mode !== 'index' || !this._folder) return;
    if (page < 0 || page >= this._indexPages || page === this._indexPage) return;
    const dir = page > this._indexPage ? 'next' : 'prev';
    this._indexPage = page;
    this._flip(dir, () => {
      const terms = rangeTerms(this._folder);
      if (!terms.length) return;
      const vol = volumeByLetter(terms[0].letter);
      this._renderIndexPages(vol, terms);
      this._syncIndexChrome();
    });
  }

  _syncIndexChrome() {
    this._counter.textContent =
      this._indexPages > 1 ? `Contents · page ${this._indexPage + 1} of ${this._indexPages}` : 'Contents';
    this._syncSpreadNav();
  }

  /** Prev/next buttons: paginate in index mode, wrap through entries in entry mode. */
  _syncSpreadNav() {
    const prev = $('spread-prev');
    const next = $('spread-next');
    const step = this._mode === 'entry' && this._path ? pathNeighbors(this._path.collection, this._path.index) : null;
    const atFirst = (this._mode === 'index' && this._indexPage <= 0) || this._mode === 'page' || (step && !step.prev);
    const atLast =
      (this._mode === 'index' && this._indexPage >= this._indexPages - 1) || this._mode === 'page' || (step && !step.next);
    prev.disabled = Boolean(atFirst);
    next.disabled = Boolean(atLast);

    // In contents mode these buttons page through the sheets; in entry mode
    // they always walk between terms — flipping to the story is done by the
    // in-page flip buttons so the footer stays unambiguous.
    const prevLabel = this._mode === 'index' ? 'Previous contents page' : step ? 'Previous step in path' : 'Previous entry';
    const nextLabel = this._mode === 'index' ? 'Next contents page' : step ? 'Next step in path' : 'Next entry';
    prev.title = prevLabel;
    next.title = nextLabel;
    prev.setAttribute('aria-label', prevLabel);
    next.setAttribute('aria-label', nextLabel);
  }

  /**
   * Open the book on a term's entry spread.
   * Without opts.from this only notifies main (which pulls the book out first);
   * main then calls back with { from: 'ritual' } once the 3D book is open.
   */
  openEntry(slug, opts = {}) {
    const term = findTerm(slug);
    if (!term) return;
    if (!opts.from) {
      if (this.onPickTerm) this.onPickTerm(term.slug);
      return;
    }

    this._activeTerm = term;
    if (opts.path) this._path = opts.path;
    else if (this._path) {
      const index = this._path.collection.terms.indexOf(term.slug);
      this._path = index === -1 ? null : { collection: this._path.collection, index };
    }
    const vol = volumeByLetter(term.letter);
    this._folder = vol.folder;
    this._termList = rangeTerms(vol.folder);
    this._termIndex = this._termList.findIndex((t) => t.slug === slug);
    this._entryPage = 0;

    const requested = opts.transition;
    const transition =
      requested === 'first' ? 'ritual' :
      requested === 'repeat' ? 'short' :
      requested || entryTransition({ spreadOpen: this.isSpreadOpen(), mode: this._mode, reducedMotion: this._reducedMotion });
    const short = transition === 'short';

    const render = () => {
      this._renderEntrySpread(term);
      this._setMode('entry');
      this._syncEntryChrome(term, vol);
    };

    if (!this.isSpreadOpen()) {
      render();
      this._openSpread();
      this._reveal();
    } else if (this._mode === 'index') {
      this._flip('next', render);
    } else {
      this._flip(opts.dir || 'next', render, { short });
    }
  }

  /** Entry spread: definition on the left, details + citation (+ story cue) on the right. */
  // ---------- contribution flywheel ----------

  _renderContributors(term) {
    if (!term.contributors?.length) return '';
    const names = term.contributors.map(({ name, url, role }) => {
      const label = escapeHtml(name) + (role ? ` <span class="pg-contrib-role">(${escapeHtml(role)})</span>` : '');
      return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${label}</a>` : label;
    });
    return `<p class="pg-contributors">${icon('users')}<span>Contributed by ${names.join(', ')}</span></p>`;
  }

  /** Coverage dashboard: term counts per letter, category and type, with thin areas called out. */
  openCoverage() {
    const stats = coverageStats(allTerms);
    const max = Math.max(1, ...stats.letters.map(({ count }) => count));
    const bar = (label, count, top, thin, attrs = '') => `
      <li class="cov-row${thin ? ' is-thin' : ''}" ${attrs}>
        <span class="cov-label">${escapeHtml(label)}</span>
        <span class="cov-bar"><span style="width:${Math.max(2, Math.round((count / top) * 100))}%"></span></span>
        <span class="cov-count">${count.toLocaleString('en-US')}</span>
      </li>`;
    const topCategory = Math.max(1, ...stats.topCategories.map(({ count }) => count));
    const thinCats = stats.thinCategories.slice(0, 18);
    this._showPage(() => {
      this._pageLeft.innerHTML = `
        <div class="story-left page-left-intro">
          <p class="idx-kicker">TheAIDictionary · Coverage</p>
          <h2 class="story-title">Where the shelf is thin</h2>
          <p class="cov-summary">${stats.total.toLocaleString('en-US')} terms across ${stats.categoryCount.toLocaleString('en-US')} categories.
            ${stats.withExplainer.toLocaleString('en-US')} have an explainer; ${stats.withContributors.toLocaleString('en-US')} credit a contributor.</p>
          <h3 class="cov-head">Terms per letter</h3>
          <ul class="cov-list cov-letters">${stats.letters.map(({ letter, count, thin }) => bar(letter, count, max, thin)).join('')}</ul>
          <p class="cov-note">Highlighted letters hold under half the median (${stats.letterMedian}) per letter.</p>
        </div>`;
      this._pageRight.innerHTML = `
        <div class="pg-entry">
          <h3 class="cov-head">Largest categories</h3>
          <ul class="cov-list">${stats.topCategories.map(({ category, count }) => bar(category, count, topCategory, false)).join('')}</ul>
          <h3 class="cov-head">By type</h3>
          <ul class="cov-list">${stats.types
            .map(({ type, count }) => bar(TERM_TYPE_LABELS[type] || type, count, stats.types[0].count, count < 20))
            .join('')}</ul>
          ${
            thinCats.length
              ? `<h3 class="cov-head">Thin categories (${stats.thinCategories.length})</h3>
                 <p class="cov-chips">${thinCats.map(({ category, count }) => `<span class="cov-chip">${escapeHtml(category)} · ${count}</span>`).join('')}</p>`
              : ''
          }
          <p class="path-actions">
            <button type="button" class="pg-flip-page cov-request">${icon('circle-help')}<span>Request a missing term</span>${icon('arrow-right')}</button>
          </p>
        </div>`;
      this._pageRight.querySelector('.cov-request')?.addEventListener('click', () => this.openRequest());
    }, `Coverage · ${stats.total.toLocaleString('en-US')} terms`);
  }

  /** "Request a term": checks the shelf first, then opens a prefilled term-request issue. */
  openRequest() {
    this._showPage(() => {
      this._pageLeft.innerHTML = `
        <div class="story-left page-left-intro">
          <p class="idx-kicker">TheAIDictionary · Community</p>
          <h2 class="story-title">Request a term</h2>
          <p class="story-open">Missing something? Name it and say why it matters. Requests become GitHub issues labelled
            <code>term-request</code> that contributors pick up — and credit themselves on the entry.</p>
          <p class="story-open">Ready to write it yourself? Use <button type="button" class="pg-part-link req-contribute">Contribute</button> instead.</p>
        </div>`;
      this._pageRight.innerHTML = `
        <div class="pg-entry">
          <form class="req-form" autocomplete="off">
            <label>Term<input name="term" required maxlength="120" placeholder="e.g. Speculative decoding" /></label>
            <p class="req-match" role="status" aria-live="polite"></p>
            <label>Why it belongs<textarea name="reason" rows="3" maxlength="800"></textarea></label>
            <label>A good source (URL)<input name="source" type="url" placeholder="https://arxiv.org/abs/…" /></label>
            <label>Your name or @handle (optional)<input name="requester" maxlength="80" /></label>
            <button type="submit" class="pg-flip-page">${icon('arrow-up-right')}<span>Open the request on GitHub</span></button>
          </form>
        </div>`;
      const form = this._pageRight.querySelector('.req-form');
      const match = form.querySelector('.req-match');
      const input = form.elements.term;
      input.addEventListener('input', () => {
        const [hit] = input.value.trim().length >= 3 ? searchTerms(input.value) : [];
        match.innerHTML = hit
          ? `Already on the shelf? <button type="button" class="pg-part-link" data-slug="${escapeHtml(hit.slug)}">${escapeHtml(hit.term)}</button>`
          : '';
        match.querySelector('[data-slug]')?.addEventListener('click', (event) => this.onPickTerm?.(event.currentTarget.dataset.slug));
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!input.value.trim()) return input.focus();
        const { buildRequestUrl } = await import('./contribute.js');
        const data = Object.fromEntries(new FormData(form));
        window.open(buildRequestUrl(data), '_blank', 'noopener');
      });
      this._pageLeft.querySelector('.req-contribute')?.addEventListener('click', () => this.onContribute?.());
    }, 'Request a term');
  }

  // ---------- learning paths ----------

  /** "Step 3 of 8" walker while on a path, plus "Part of:" links to every path holding the term. */
  _renderPathBox(term) {
    const memberships = collectionsForTerm(term.slug);
    let walker = '';
    if (this._path && this._path.collection.terms[this._path.index] === term.slug) {
      const { collection, index } = this._path;
      const { prev, next } = pathNeighbors(collection, index);
      const stepButton = (slug, dir, label) => {
        const target = slug ? findTerm(slug) : null;
        return target
          ? `<button type="button" class="pg-path-step" data-step="${dir}">${dir < 0 ? icon('chevron-left') : ''}<span>${escapeHtml(label)}: ${escapeHtml(target.term)}</span>${dir > 0 ? icon('chevron-right') : ''}</button>`
          : '';
      };
      walker = `<nav class="pg-path" aria-label="Learning path">
          <p class="pg-path-head">${icon('graduation-cap')}<button type="button" class="pg-path-title" data-collection="${escapeHtml(collection.id)}">${escapeHtml(collection.title)}</button>
            <span>Step ${index + 1} of ${collection.terms.length}</span></p>
          <p class="pg-path-steps">${stepButton(prev, -1, 'Previous')}${stepButton(next, 1, 'Next')}</p>
        </nav>`;
    }
    const others = memberships.filter(({ collection }) => !this._path || collection.id !== this._path.collection.id);
    const partOf = others.length
      ? `<p class="pg-part-of">Part of: ${others
          .map(({ collection }) => `<button type="button" class="pg-part-link" data-collection="${escapeHtml(collection.id)}">${escapeHtml(collection.title)}</button>`)
          .join(', ')}</p>`
      : '';
    return walker + partOf;
  }

  _bindPathBox() {
    this._pageLeft.querySelectorAll('[data-collection]').forEach((button) =>
      button.addEventListener('click', () => this.openCollection(button.dataset.collection))
    );
    this._pageLeft.querySelectorAll('.pg-path-step').forEach((button) =>
      button.addEventListener('click', () => this._stepEntry(Number(button.dataset.step)))
    );
  }

  /**
   * Book pages that are not entries (learning paths, dashboards). They open
   * without pulling a volume, so the prev/next arrows are disabled.
   */
  _showPage(render, counter) {
    this._activeTerm = null;
    this._termIndex = -1;
    const draw = () => {
      this._renderFootActions([]);
      render();
      this._setMode('page');
      this._counter.textContent = counter;
      this._syncSpreadNav();
      this._resetScroll();
    };
    if (this.isSpreadOpen()) this._flip('next', draw);
    else {
      draw();
      this._openSpread();
      this._reveal();
    }
  }

  /** Shelf of every learning path. */
  openCollections() {
    this._showPage(() => {
      this._pageLeft.innerHTML = `
        <div class="story-left page-left-intro">
          <p class="idx-kicker">TheAIDictionary · Learning paths</p>
          <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
          <h2 class="story-title">Learning paths</h2>
          <p class="story-open">Short, ordered routes through the dictionary. Each path reads like a chapter: start at step one and turn the page to the next idea.</p>
        </div>`;
      this._pageRight.innerHTML = `
        <div class="pg-entry">
          <ul class="path-shelf">${collections
            .map(
              (c) => `<li><button type="button" class="path-card" data-collection="${escapeHtml(c.id)}">
                  <strong>${escapeHtml(c.title)}</strong>
                  <span>${escapeHtml(c.description)}</span>
                  <em>${c.terms.length} terms</em>
                </button></li>`
            )
            .join('')}</ul>
        </div>`;
      this._pageRight.querySelectorAll('[data-collection]').forEach((button) =>
        button.addEventListener('click', () => this.openCollection(button.dataset.collection))
      );
    }, `Learning paths · ${collections.length}`);
  }

  /** One learning path: description on the left, the ordered steps on the right. */
  openCollection(id) {
    const collection = findCollection(id);
    if (!collection) return false;
    const steps = collection.terms.map((slug) => findTerm(slug)).filter(Boolean);
    this._showPage(() => {
      this._pageLeft.innerHTML = `
        <div class="story-left page-left-intro">
          <p class="idx-kicker">TheAIDictionary · Learning path</p>
          <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
          <h2 class="story-title">${escapeHtml(collection.title)}</h2>
          <p class="story-open">${escapeHtml(collection.description)}</p>
          <p class="path-actions">
            <button type="button" class="pg-flip-page path-start">${icon('book-open')}<span>Start at step 1</span>${icon('arrow-right')}</button>
            <button type="button" class="path-all">${icon('chevron-left')}<span>All learning paths</span></button>
          </p>
        </div>`;
      this._pageRight.innerHTML = `
        <div class="pg-entry">
          <ol class="path-steps">${steps
            .map(
              (term, i) => `<li><button type="button" class="path-step" data-index="${i}">
                  <span class="path-step-n">${i + 1}</span>
                  <span class="path-step-body"><strong>${escapeHtml(term.term)}</strong><span>${escapeHtml(term.definition)}</span></span>
                </button></li>`
            )
            .join('')}</ol>
        </div>`;
      const open = (index) => {
        this._path = { collection, index };
        this.openEntry(collection.terms[index]);
      };
      this._pageLeft.querySelector('.path-start')?.addEventListener('click', () => open(0));
      this._pageLeft.querySelector('.path-all')?.addEventListener('click', () => this.openCollections());
      this._pageRight.querySelectorAll('.path-step').forEach((button) =>
        button.addEventListener('click', () => open(Number(button.dataset.index)))
      );
    }, `Learning path · ${steps.length} terms`);
    return true;
  }

  /** Structured card for people, organizations and libraries on the entry page. */
  _renderEntryCard(term) {
    if (term.type === 'person' || term.type === 'organization') {
      const profile = term.profile;
      const knownFor = profile.knownFor || (term.explainer && term.explainer.knownFor) || '';
      if (!knownFor && !hasProfileCard(profile)) return '';
      const works = profile.notableWorks
        .map((work) => {
          const title = work.url
            ? `<a href="${escapeHtml(work.url)}" target="_blank" rel="noopener">${escapeHtml(work.title)}${icon('arrow-up-right')}</a>`
            : escapeHtml(work.title);
          return `<li>${title}${work.year ? ` <span class="card-year">${escapeHtml(work.year)}</span>` : ''}</li>`;
        })
        .join('');
      return `<aside class="entry-card entry-card-${term.type}" aria-label="${term.type === 'person' ? 'Person' : 'Organization'} card">
          <dl>
            ${knownFor ? `<dt>Known for</dt><dd>${escapeHtml(knownFor)}</dd>` : ''}
            ${profile.currentRole ? `<dt>${term.type === 'person' ? 'Current role' : 'Today'}</dt><dd>${escapeHtml(profile.currentRole)}</dd>` : ''}
            ${works ? `<dt>Notable works</dt><dd><ul class="card-works">${works}</ul></dd>` : ''}
          </dl>
        </aside>`;
    }
    if (term.type === 'library' && term.library) {
      const lib = term.library;
      const link = (url, label, iconName) =>
        url ? `<a class="card-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon(iconName)}<span>${label}</span></a>` : '';
      return `<aside class="entry-card entry-card-library" aria-label="Library card">
          <dl>
            ${lib.package ? `<dt>Package</dt><dd><code>${escapeHtml(lib.package)}</code>${lib.language ? ` · ${escapeHtml(lib.language)}` : ''}</dd>` : ''}
            ${
              lib.installCmd
                ? `<dt>Install</dt><dd class="card-install"><code>${escapeHtml(lib.installCmd)}</code>
                     <button type="button" class="card-copy" data-copy="${escapeHtml(lib.installCmd)}" aria-label="Copy install command">${icon('copy')}</button></dd>`
                : ''
            }
            ${lib.useCases.length ? `<dt>Use cases</dt><dd><ul class="card-uses">${lib.useCases.map((use) => `<li>${escapeHtml(use)}</li>`).join('')}</ul></dd>` : ''}
          </dl>
          ${lib.githubUrl || lib.docsUrl ? `<p class="card-links">${link(lib.githubUrl, 'GitHub', 'arrow-up-right')}${link(lib.docsUrl, 'Docs', 'book-open')}</p>` : ''}
        </aside>`;
    }
    return '';
  }

  _bindEntryCard() {
    this._pageRight.querySelectorAll('.card-copy').forEach((button) =>
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        this._toast((await this._copyText(button.dataset.copy)) ? 'Install command copied' : 'Copying was blocked');
      })
    );
  }

  _renderEntrySpread(term) {
    const vol = volumeByLetter(term.letter);
    const breadcrumb = entryBreadcrumb(term, vol);
    const citation = formatCitation(term.citation);
    const actions = entryActions({ hasGraph: this._hasGraph, hasAsk: true });
    const enabled = (id) => actions.find((action) => action.id === id).enabled;

    this._renderFootActions([
      {
        className: 'pg-ask',
        icon: 'message-circle',
        label: 'Ask about this',
        disabled: !enabled('ask'),
        onClick: () => this.onAskTerm?.(term.slug),
      },
      {
        className: 'pg-map',
        icon: 'network',
        label: 'View in Map',
        disabled: !enabled('map'),
        onClick: () => this.onMapTerm?.(term.slug),
      },
    ]);

    // Left Page: Timeless Editorial Reference
    this._pageLeft.innerHTML = `
      <div class="pg-entry pg-editorial">
        <div class="pg-head">
          <p class="pg-breadcrumb">${escapeHtml(breadcrumb.text)}</p>
          <button class="pg-share" type="button" aria-haspopup="dialog" aria-expanded="false"
                  title="Share “${escapeHtml(term.term)}”">
            ${icon('share-2')}<span>Share</span>
          </button>
        </div>
        <p class="pg-kicker">${escapeHtml(breadcrumb.category)}${
          TERM_TYPE_LABELS[term.type] && term.type !== 'concept'
            ? `<span class="pg-type-chip">${escapeHtml(TERM_TYPE_LABELS[term.type])}</span>`
            : ''
        }</p>
        <h2 class="pg-term">${escapeHtml(term.term)}</h2>
        ${term.aka.length ? `<p class="pg-aka">also known as: ${escapeHtml(term.aka.join(', '))}</p>` : ''}
        <p class="pg-rule"></p>
        <p class="pg-def">${escapeHtml(term.definition)}</p>
        ${term.details ? `<p class="pg-details">${escapeHtml(term.details)}</p>` : ''}
        ${
          citation || term.citation.url
            ? `<aside class="pg-citation">
                 <h3>${icon('book-open')}&nbsp; Source</h3>
                 <p class="pg-citation-text">${escapeHtml(citation)}</p>
                 ${
                   term.citation.url
                     ? `<a class="pg-citation-link" href="${term.citation.url}" target="_blank" rel="noopener"
                          aria-label="Open source: ${escapeHtml(term.citation.title)}">Read the source ${icon('arrow-up-right')}</a>`
                     : ''
                 }
               </aside>`
            : ''
        }
        ${this._renderContributors(term)}
        ${this._renderPathBox(term)}
      </div>`;
    this._bindPathBox();
    this._pageLeft.querySelector('.pg-share')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleShareMenu(e.currentTarget);
    });

    // Right Page: Living Interactive Canvas (Top Slot + Bottom 1-hop Mini-Graph)
    const diagramHtml = term.explainer?.diagram ? this._renderDiagramFigure(term, term.explainer.diagram) : '';
    const cardHtml = this._renderEntryCard(term);
    const highlights = !diagramHtml && !cardHtml ? detailHighlights(term.details).slice(0, 3) : [];
    const takeawaysHtml = highlights.length
      ? `<aside class="desk-takeaways">
           <p class="desk-slot-kicker">Key Takeaways</p>
           <ul>${highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>
         </aside>`
      : '';
    const collectionCardHtml = this._renderDeskCollectionCard(term);

    this._pageRight.innerHTML = `
      <div class="pg-entry pg-canvas">
        <div class="desk-canvas-top" id="reading-desk-right-top">
          <div class="desk-pin-slot" id="reading-desk-pin-slot" hidden></div>
          <div class="desk-default-top" id="reading-desk-default-top">
            ${diagramHtml || cardHtml || takeawaysHtml || `<aside class="desk-takeaways"><p class="desk-slot-kicker">Interactive Canvas</p><p class="desk-slot-empty">Ask AI about <strong>${escapeHtml(term.term)}</strong> to generate comparison tables or code cards and pin them here.</p></aside>`}
            ${collectionCardHtml}
            ${
              hasSecondPage(term)
                ? `<button class="pg-flip-page" type="button">${icon('book-open')}<span>${escapeHtml(
                    entrySecondPage(term).cue
                  )}</span>${icon('arrow-right')}</button>`
                : ''
            }
          </div>
        </div>
        <div class="desk-canvas-bottom">
          <aside class="pg-trail pg-mini-graph" aria-live="polite"></aside>
        </div>
      </div>`;
    this._pageRight
      .querySelector('.pg-flip-page')
      ?.addEventListener('click', () => this._flipToPage(1));
    this._pageRight.querySelectorAll('.desk-col-open').forEach((btn) =>
      btn.addEventListener('click', () => this.openCollection(btn.dataset.collection))
    );
    this._bindEntryCard();
    this._renderConceptTrail(term);
    this._resetScroll();
  }

  /** Compact Collection Progress card for the right-page top slot when a term sits on a path. */
  _renderDeskCollectionCard(term) {
    const active = this._path && this._path.collection.terms[this._path.index] === term.slug
      ? { collection: this._path.collection, index: this._path.index }
      : collectionsForTerm(term.slug)[0];
    if (!active) return '';
    const { collection, index } = active;
    const total = collection.terms.length;
    const pct = Math.round(((index + 1) / Math.max(1, total)) * 100);
    return `
      <aside class="desk-collection-card">
        <div class="desk-col-head">
          <span class="desk-slot-kicker">Collection Progress</span>
          <span class="desk-col-step">Step ${index + 1} of ${total}</span>
        </div>
        <p class="desk-col-title">${escapeHtml(collection.title)}</p>
        <div class="desk-col-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
        <button type="button" class="desk-col-open" data-collection="${escapeHtml(collection.id)}">View path overview →</button>
      </aside>`;
  }

  /** Graph data became available: enable the Map action on the open entry. */
  _setGraphReady() {
    this._hasGraph = true;
    const map = this._actions?.querySelector('.pg-map');
    if (map) map.disabled = false;
  }

  /**
   * 1-hop Related Terms mini-graph: renders immediately from term.related, then
   * upgrades with weighted graph neighbors once graph.js loads.
   */
  _renderConceptTrail(term) {
    const container = this._pageRight.querySelector('.pg-trail');
    if (!container) return;
    const slug = term.slug;

    // Immediate 1-hop fallback from term.related so the mini-graph appears right away
    const immediate = (term.related || [])
      .map((s) => findTerm(s))
      .filter(Boolean)
      .slice(0, 6)
      .map((t) => ({ slug: t.slug, label: t.term }));
    if (immediate.length) this._renderLearning(container, immediate, term.term);
    else container.innerHTML = '';

    (async () => {
      try {
        const { loadGraph, nearestTrail, FOUNDATION_SLUGS, neighbors } = await import('./graph.js');
        const index = await loadGraph();
        if (!index) return;
        this._setGraphReady();
        if (!isCurrentEntry(this._activeTerm?.slug, slug)) return;
        const trail = nearestTrail(index, FOUNDATION_SLUGS, slug, { predicates: ['RELATED'], maxNodes: 5 });
        const items = learningItems({
          trail,
          neighbors: neighbors(index, slug, { predicates: ['RELATED'] }),
          currentSlug: slug,
          limit: 6,
          labelOf: (s) => index.bySlug.get(s)?.label || s,
        });
        if (!isCurrentEntry(this._activeTerm?.slug, slug)) return;
        if (items.length) this._renderLearning(container, items, term.term);
      } catch {
        // Keep immediate fallback if graph fetch fails
      }
    })();
  }

  _renderLearning(container, items, centerLabel = '') {
    container.innerHTML = '';
    if (!items.length) return;

    // Build a compact hub-and-spoke SVG preview of the 1-hop neighborhood
    const W = 320;
    const H = 140;
    const cx = W / 2;
    const cy = H / 2;
    const rx = 112;
    const ry = 46;
    const nodes = items.slice(0, 6);
    const spokes = nodes
      .map((item, i) => {
        const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
        const nx = cx + Math.cos(angle) * rx;
        const ny = cy + Math.sin(angle) * ry;
        const short = item.label.length > 16 ? `${item.label.slice(0, 15)}…` : item.label;
        return `
          <line class="mg-edge" x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" />
          <g class="mg-node" data-slug="${escapeHtml(item.slug)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(item.label)}">
            <circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="5" />
            <text x="${nx.toFixed(1)}" y="${(ny + (ny < cy ? -9 : 14)).toFixed(1)}" text-anchor="middle">${escapeHtml(short)}</text>
          </g>`;
      })
      .join('');
    const centerShort = centerLabel.length > 18 ? `${centerLabel.slice(0, 17)}…` : centerLabel;

    container.innerHTML = `
      <div class="mg-head">
        <h3 class="pg-trail-title">Related Terms · Mini Map</h3>
        <span class="pg-trail-note">1-hop neighbors</span>
      </div>
      <svg class="mg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="1-hop related terms around ${escapeHtml(centerLabel)}">
        ${spokes}
        <g class="mg-center">
          <circle cx="${cx}" cy="${cy}" r="7.5" />
          <text x="${cx}" y="${cy + 20}" text-anchor="middle">${escapeHtml(centerShort)}</text>
        </g>
      </svg>
      <div class="pg-trail-path">${nodes
        .map(
          ({ slug, label }) =>
            `<button class="trail-chip" type="button" data-slug="${escapeHtml(slug)}">${escapeHtml(label)}</button>`
        )
        .join('')}</div>`;

    const navigate = (el) => {
      const s = el.dataset.slug;
      if (s) {
        el.blur?.();
        this.openEntry(s);
      }
    };
    container.querySelectorAll('.trail-chip, .mg-node').forEach((el) => {
      el.addEventListener('click', () => navigate(el));
      if (el.classList.contains('mg-node')) {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(el);
          }
        });
      }
    });
  }

  /** Footer chrome shared by every second spread: back to the entry. */
  _renderSecondPageFoot() {
    this._renderFootActions([
      {
        className: 'pg-flip-back',
        icon: 'chevron-left',
        label: 'Flip back to the entry',
        onClick: () => this._flipToPage(0),
      },
    ]);
  }

  /**
   * The entry's second spread. What sits there follows the entry's type: a
   * story for a concept, a profile for a person or organization, coverage for
   * an event, paper, venue, policy or award.
   */
  _renderSecondSpread(term) {
    const { presentation } = entrySecondPage(term);
    if (presentation === 'explainer') return this._renderExplainerSpread(term);
    if (presentation === 'profile') return this._renderProfileSpread(term);
    if (presentation === 'coverage') return this._renderCoverageSpread(term);
    return this._renderStorySpread(term);
  }

  /**
   * Explainer spread: the plain-language lead and the entry's figure (left),
   * then the sections its type's layout reads in — how it works, the parts,
   * their work, what happened — followed by where to go next (right).
   */
  _renderExplainerSpread(term) {
    const explainer = term.explainer;
    const layout = EXPLAINER_LAYOUTS[explainer.layout];
    this._renderSecondPageFoot();

    const diagram = explainer.diagram ? this._renderDiagramFigure(term, explainer.diagram) : '';
    const image = explainer.image ? this._renderImageFigure(term, explainer.image) : '';
    const [leadFigure, trailFigure] = layout.figure === 'image' ? [image || diagram, image ? diagram : ''] : [diagram || image, diagram ? image : ''];
    const typeLabel = TERM_TYPE_LABELS[term.type] || 'Entry';

    this._pageLeft.innerHTML = `
      <div class="story-left xp-left xp-layout-${escapeHtml(explainer.layout)}">
        <p class="idx-kicker">TheAIDictionary · ${escapeHtml(typeLabel)}</p>
        <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
        <h2 class="story-title">${escapeHtml(layout.title)}</h2>
        <p class="story-subject">${escapeHtml(term.term)}</p>
        ${term.aka.length ? `<p class="pg-aka">also known as: ${escapeHtml(term.aka.join(', '))}</p>` : ''}
        <p class="story-open xp-lead">${escapeHtml(explainer.lead)}</p>
        ${leadFigure}
      </div>`;

    const filled = explainerSections(explainer);
    const sections = filled.map((section) => this._renderExplainerSection(section, term)).join('');
    const codeLangs = new Set(filled.filter((s) => s.kind === 'code').flatMap((s) => s.value.map((item) => item.lang)));
    const langTabs =
      codeLangs.has('python') && (codeLangs.has('javascript') || codeLangs.has('typescript'))
        ? `<div class="xp-lang-tabs" role="group" aria-label="Code language">
            <button type="button" data-lang="python" aria-pressed="true">Python</button>
            <button type="button" data-lang="javascript" aria-pressed="false">JavaScript / TypeScript</button>
          </div>`
        : '';
    let next;
    if (explainer.layout === 'person' || explainer.layout === 'organization') {
      next = `${this._renderLinks('', profileLinks(term))}${this._renderRelatedGroups(term)}`;
    } else if (explainer.layout === 'timeline') {
      next = `${this._renderArticles(term)}${this._renderLinks('Search the record', coverageLinks(term))}${this._renderRelatedGroups(term)}`;
    } else {
      next = this._renderSuggested(term);
    }
    const sources = (explainer.sources || [])
      .map((src) => `<a href="${escapeHtml(src.url)}" target="_blank" rel="noopener">${escapeHtml(src.title)}${icon('arrow-up-right')}</a>`)
      .join(' · ');

    this._pageRight.innerHTML = `
      <div class="pg-entry xp-right"${langTabs ? ' data-lang="python"' : ''}>
        <p class="pg-story-term">${escapeHtml(term.term)}</p>
        ${isStoryType(term.type) ? this._renderExplainerTiers(explainer.tiers) : ''}
        ${langTabs}
        ${sections}
        ${this._renderExampleCallout(explainer.example)}
        ${this._renderUsedIn(explainer.usedIn)}
        ${trailFigure}
        ${sources ? `<p class="xp-sources">Sources: ${sources}</p>` : ''}
        <p class="pg-story-end" aria-hidden="true">❦</p>
        ${next}
      </div>`;
    this._bindLangTabs();
    this._bindTierTabs();
    this._bindRelatedChips();
    this._bindSuggestedRows();
    this._resetScroll();
  }

  /** ELI5 / Practitioner / Paper-level reading levels as a tab strip. */
  _renderExplainerTiers(tiers) {
    const levels = EXPLAINER_TIERS.filter(([field]) => tiers && tiers[field]);
    if (!levels.length) return '';
    const tabs = levels
      .map(
        ([field, label], i) =>
          `<button type="button" role="tab" id="xp-tier-tab-${field}" aria-controls="xp-tier-${field}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-tier="${field}">${escapeHtml(label)}</button>`
      )
      .join('');
    const panels = levels
      .map(
        ([field], i) =>
          `<p class="xp-tier-panel" role="tabpanel" id="xp-tier-${field}" aria-labelledby="xp-tier-tab-${field}"${i === 0 ? '' : ' hidden'}>${escapeHtml(tiers[field])}</p>`
      )
      .join('');
    return `<section class="xp-tiers" aria-label="Explain it at your level">
        <div class="xp-tier-tabs" role="tablist" aria-label="Reading level">${tabs}</div>
        ${panels}
      </section>`;
  }

  _renderExampleCallout(example) {
    if (!example) return '';
    return `<aside class="xp-example" aria-label="Example">
        <p class="xp-example-label">Example</p>
        <p>${escapeHtml(example)}</p>
      </aside>`;
  }

  _renderUsedIn(usedIn) {
    if (!usedIn || !usedIn.length) return '';
    const items = usedIn
      .map((item) => {
        const name = item.url
          ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.name)}${icon('arrow-up-right')}</a>`
          : `<strong>${escapeHtml(item.name)}</strong>`;
        return `<li>${name}${item.detail ? ` — ${escapeHtml(item.detail)}` : ''}</li>`;
      })
      .join('');
    return `<section class="xp-section xp-used-in"><h3 class="xp-h">Used in</h3><ul class="xp-list">${items}</ul></section>`;
  }

  _bindTierTabs() {
    const tabs = [...this._pageRight.querySelectorAll('.xp-tier-tabs [role="tab"]')];
    const select = (tab) => {
      for (const other of tabs) {
        const on = other === tab;
        other.setAttribute('aria-selected', String(on));
        other.tabIndex = on ? 0 : -1;
        const panel = this._pageRight.querySelector(`#${other.getAttribute('aria-controls')}`);
        if (panel) panel.hidden = !on;
      }
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        event.stopPropagation(); // arrows otherwise turn the page
        const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        select(next);
      });
    });
  }

  _renderExplainerSection({ field, heading, kind, icon: iconName, value }, term) {
    const ordered = ['howItWorks', 'flow', 'steps', 'howScored'].includes(field);
    let body;
    if (kind === 'text') body = `<p>${highlightTerm(value, term)}</p>`;
    else if (kind === 'formula') body = `<pre class="xp-formula">${escapeHtml(value)}</pre>`;
    else if (kind === 'list') {
      const tag = ordered ? 'ol' : 'ul';
      body = `<${tag} class="xp-list${ordered ? ' xp-steps' : ''}">${value.map((item) => `<li>${highlightTerm(item, term)}</li>`).join('')}</${tag}>`;
    } else if (kind === 'items') {
      body = `<ul class="xp-items">${value
        .map((item) => `<li><strong>${escapeHtml(item.name)}</strong>${item.detail ? ` <span>${escapeHtml(item.detail)}</span>` : ''}</li>`)
        .join('')}</ul>`;
    } else if (kind === 'events') {
      body = `<ol class="xp-timeline">${value
        .map((item) => `<li>${item.when ? `<span class="xp-when">${escapeHtml(item.when)}</span>` : ''}<span class="xp-what">${escapeHtml(item.what)}</span></li>`)
        .join('')}</ol>`;
    } else if (kind === 'works') {
      body = `<ul class="xp-works">${value
        .map((item) => {
          const title = escapeHtml(item.title);
          const linked = item.url ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${title}${icon('arrow-up-right')}</a>` : title;
          return `<li>${linked}${item.year ? ` <span class="xp-year">${escapeHtml(item.year)}</span>` : ''}</li>`;
        })
        .join('')}</ul>`;
    } else if (kind === 'code') {
      body = value
        .map(
          (item) => `
        <div class="xp-code" data-lang="${escapeHtml(item.lang)}">
          <span class="xp-code-lang">${escapeHtml(CODE_LABELS[item.lang] || item.lang)}</span>
          <pre><code>${escapeHtml(item.code)}</code></pre>
        </div>`,
        )
        .join('');
      const hasJs = value.some((item) => item.lang === 'javascript' || item.lang === 'typescript');
      const hasPy = value.some((item) => item.lang === 'python');
      return `
      <section class="xp-section xp-kind-code${hasJs ? ' xp-has-js' : ''}${hasPy ? ' xp-has-py' : ''}">
        <h3>${icon(iconName)}&nbsp; ${escapeHtml(heading)}</h3>
        ${body}
      </section>`;
    } else return '';
    return `
      <section class="xp-section xp-kind-${escapeHtml(kind)}">
        <h3>${icon(iconName)}&nbsp; ${escapeHtml(heading)}</h3>
        ${body}
      </section>`;
  }

  _renderDiagramFigure(term, diagram) {
    const svg = renderDiagramSvg(diagram, { id: `dg-${term.slug}`, title: `${term.term} diagram` });
    if (!svg) return '';
    return `
      <figure class="xp-figure xp-diagram">
        ${svg}
        <figcaption>${escapeHtml(diagram.caption || `${term.term}, drawn as a diagram`)}</figcaption>
      </figure>`;
  }

  _renderImageFigure(term, image) {
    const credit = [
      image.credit && escapeHtml(image.credit),
      image.license &&
        (image.licenseUrl
          ? `<a href="${escapeHtml(image.licenseUrl)}" target="_blank" rel="noopener license">${escapeHtml(image.license)}</a>`
          : escapeHtml(image.license)),
      image.page && `<a href="${escapeHtml(image.page)}" target="_blank" rel="noopener">via Wikimedia Commons</a>`,
    ]
      .filter(Boolean)
      .join(' · ');
    const size = image.width && image.height ? ` width="${image.width}" height="${image.height}"` : '';
    return `
      <figure class="xp-figure xp-photo">
        <img src="${escapeHtml(image.src)}" alt="${escapeHtml(image.alt || term.term)}" loading="lazy" decoding="async"${size} />
        ${credit ? `<figcaption>${credit}</figcaption>` : ''}
      </figure>`;
  }

  _bindSuggestedRows() {
    this._pageRight.querySelectorAll('.suggested-row').forEach((btn) =>
      btn.addEventListener('click', () => {
        const slug = btn.dataset.slug;
        if (slug) {
          btn.blur(); // don't keep focus inside the overlay while it closes
          this.openEntry(slug);
        }
      })
    );
  }

  /**
   * Profile spread: the one-line bio and where to find them (left), then what
   * they did and the entries around them (right). Curated `profile.highlights`
   * and `profile.links` lead; searches stand in until a curator fills them.
   */
  _renderProfileSpread(term) {
    this._renderSecondPageFoot();
    this._renderSecondPageHead(term, { kicker: 'The Profile', title: 'Profile' });

    this._pageRight.innerHTML = `
      <div class="pg-entry">
        <p class="pg-story-term">${escapeHtml(term.term)}</p>
        ${this._renderHighlights(term)}
        ${this._renderLinks('', profileLinks(term))}
        ${this._renderRelatedGroups(term)}
      </div>`;
    this._bindRelatedChips();
    this._resetScroll();
  }

  /**
   * Coverage spread: the brief and where to read more (left), then dated
   * references and everyone involved (right).
   */
  _renderCoverageSpread(term) {
    this._renderSecondPageFoot();
    this._renderSecondPageHead(term, { kicker: 'The Coverage', title: 'Coverage' });

    this._pageRight.innerHTML = `
      <div class="pg-entry">
        <p class="pg-story-term">${escapeHtml(term.term)}</p>
        ${this._renderArticles(term)}
        ${this._renderLinks('Search the record', coverageLinks(term))}
        ${this._renderRelatedGroups(term)}
      </div>`;
    this._bindRelatedChips();
    this._resetScroll();
  }

  /** Left page shared by the profile and coverage spreads. */
  _renderSecondPageHead(term, { kicker, title }) {
    this._pageLeft.innerHTML = `
      <div class="story-left">
        <p class="idx-kicker">TheAIDictionary · ${escapeHtml(kicker)}</p>
        <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
        <h2 class="story-title">${escapeHtml(title)}</h2>
        <p class="story-subject">${escapeHtml(term.term)}</p>
        ${term.aka.length ? `<p class="pg-aka">also known as: ${escapeHtml(term.aka.join(', '))}</p>` : ''}
        <p class="story-open">${highlightTerm(term.definition, term)}</p>
      </div>`;
  }

  /** "What they did" — the curated highlights of a person or organization. */
  _renderHighlights(term) {
    const highlights = (term.profile && term.profile.highlights && term.profile.highlights.length ? term.profile.highlights : detailHighlights(term.details));
    if (!highlights.length) return '';
    return `
      <section class="pg-highlights">
        <h3>${icon('sparkles')}&nbsp; What they did</h3>
        <ul>${highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      </section>`;
  }

  /** Dated references covering an event, policy, paper, venue or award. */
  _renderArticles(term) {
    const items = (term.coverage || []).filter((item) => item.title && item.url);
    if (!items.length) return '';
    const dated = items
      .map((item) => ({ ...item, stamp: Date.parse(item.date) }))
      .sort((a, b) => (Number.isNaN(b.stamp) ? -Infinity : b.stamp) - (Number.isNaN(a.stamp) ? -Infinity : a.stamp));
    return `
      <section class="pg-articles">
        <h3>${icon('clock')}&nbsp; In the news</h3>
        <ul>
          ${dated
            .map(
              (item) => `
            <li>
              <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">
                <span class="pg-article-title">${escapeHtml(item.title)}</span>${icon('arrow-up-right')}
              </a>
              <span class="pg-article-meta">${escapeHtml([item.source, item.date].filter(Boolean).join(' · '))}</span>
            </li>`
            )
            .join('')}
        </ul>
      </section>`;
  }

  /**
   * Outbound links as a row of icon chips. Curated links read as themselves;
   * generated ones are marked as searches so the two never look alike.
   */
  _renderLinks(title, links) {
    if (!links.length) return '';
    return `
      <section class="pg-links">
        ${title ? `<h3>${icon('search')}&nbsp; ${escapeHtml(title)}</h3>` : ''}
        <ul class="pg-link-row">
          ${links
            .map((link) => {
              const label = escapeHtml(link.label);
              // "X" is only rendered as a label: its mark and its name are the
              // same glyph, so showing both reads as a stutter.
              const mark = link.icon === 'x' && link.label.trim().toLowerCase() === 'x' ? '' : icon(link.icon || 'link');
              const kind = link.curated ? '' : icon('search', 'icon pg-link-kind');
              return `
            <li>
              <a class="pg-link-chip${link.curated ? '' : ' is-search'}" href="${escapeHtml(link.url)}"
                 target="_blank" rel="noopener" title="${escapeHtml(link.description || link.label)}">${mark}<span>${label}</span>${kind}</a>
            </li>`;
            })
            .join('')}
        </ul>
      </section>`;
  }

  /** Related entries bucketed by what they are: people, organizations, events. */
  _renderRelatedGroups(term) {
    const resolved = (term.related || []).map((slug) => findTerm(slug)).filter(Boolean);
    const groups = relatedGroups(resolved, { perGroup: 4 });
    if (!groups.length) return '';
    return `
      <aside class="pg-related">
        ${groups
          .map(
            (group) => `
          <section class="pg-group">
            <h3>${escapeHtml(group.label)}</h3>
            <div class="pg-group-items">
              ${group.items
                .map(
                  (item) =>
                    `<button class="related-chip" type="button" data-slug="${escapeHtml(item.slug)}">${escapeHtml(
                      item.term
                    )}</button>`
                )
                .join('')}
            </div>
          </section>`
          )
          .join('')}
      </aside>`;
  }

  _bindLangTabs() {
    const right = this._pageRight.querySelector('.xp-right[data-lang]');
    if (!right) return;
    const buttons = [...right.querySelectorAll('.xp-lang-tabs button')];
    for (const button of buttons) {
      button.addEventListener('click', () => {
        right.dataset.lang = button.dataset.lang;
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      });
    }
  }

  _bindRelatedChips() {
    this._pageRight.querySelectorAll('.related-chip').forEach((btn) =>
      btn.addEventListener('click', () => {
        const slug = btn.dataset.slug;
        if (slug) {
          btn.blur(); // don't keep focus inside the overlay while it closes
          this.openEntry(slug);
        }
      })
    );
  }

  /**
   * Story spread: the opening sentence on the left ("Imagine…" no longer sits
   * alone), the rest of the vignette plus suggested related terms on the right.
   */
  _renderStorySpread(term) {
    const sentences = splitSentences(term.story);
    const opening = sentences[0] || '';
    const rest = sentences.slice(1);
    const moral = rest.length ? rest.pop() : '';
    const body = rest;

    this._renderSecondPageFoot();

    this._pageLeft.innerHTML = `
      <div class="story-left">
        <p class="idx-kicker">TheAIDictionary · The Story</p>
        <p class="idx-ornament">✦&nbsp;&nbsp;❦&nbsp;&nbsp;✦</p>
        <h2 class="story-title">In a story</h2>
        <p class="story-subject">${escapeHtml(term.term)}</p>
        ${term.aka.length ? `<p class="pg-aka">also known as: ${escapeHtml(term.aka.join(', '))}</p>` : ''}
        <p class="story-open">${highlightTerm(opening, term)}</p>
      </div>`;

    const bodyHtml = body.map((s) => `<p class="story-line">${highlightTerm(s, term)}</p>`).join('');
    const moralHtml = moral ? `<p class="story-moral">${highlightTerm(moral, term)}</p>` : '';

    this._pageRight.innerHTML = `
      <div class="pg-entry">
        <p class="pg-story-term">${escapeHtml(term.term)}</p>
        ${bodyHtml}
        ${moralHtml}
        <p class="pg-story-end" aria-hidden="true">❦</p>
        ${this._renderSuggested(term)}
      </div>`;

    this._bindSuggestedRows();
    this._resetScroll();
  }

  /** "Suggested terms" — related entries computed from shared category/words. */
  _renderSuggested(term) {
    const related = (term.related || [])
      .map((slug) => findTerm(slug))
      .filter(Boolean)
      .slice(0, 4);
    if (!related.length) return '';
    return `
      <aside class="pg-suggested">
        <h3>${icon('sparkles')}&nbsp; Suggested terms</h3>
        <ul class="suggested-list">
          ${related
            .map(
              (r) => `
            <li>
              <button class="suggested-row" type="button" data-slug="${escapeHtml(r.slug)}">
                <span class="s-term">${escapeHtml(r.term)}</span>
                <span class="s-cat">${escapeHtml(r.category)}</span>
              </button>
            </li>`
            )
            .join('')}
        </ul>
      </aside>`;
  }

  /** Footer chrome for the entry mode (counter + prev/next labels). */
  _syncEntryChrome(term, vol) {
    this.closeShareMenu();
    const page = this._entryPage === 1 ? ` · ${entrySecondPage(term).counter}` : '';
    this._counter.textContent = this._path
      ? `Step ${this._path.index + 1} of ${this._path.collection.terms.length} · ${this._path.collection.title}${page}`
      : `${this._termIndex + 1} of ${this._termList.length} · ${vol.label}${page}`;
    this._syncSpreadNav();
  }

  _stepEntry(dir) {
    if (this._mode === 'entry' && this._path) {
      const { prev, next } = pathNeighbors(this._path.collection, this._path.index);
      const slug = dir > 0 ? next : prev;
      if (!slug) return;
      this._path = { collection: this._path.collection, index: this._path.index + (dir > 0 ? 1 : -1) };
      this.openEntry(slug, { dir: dir > 0 ? 'next' : 'prev' });
      return;
    }
    if (this._mode !== 'entry' || this._termIndex === -1 || !this._termList.length) return;
    const next = (this._termIndex + dir + this._termList.length) % this._termList.length;
    this.openEntry(this._termList[next].slug, { from: 'volume', dir: dir > 0 ? 'next' : 'prev' });
  }

  /** Flip between a term's entry spread and its story spread (in-page turn). */
  _flipToPage(page) {
    if (this._mode !== 'entry' || !this._activeTerm || page === this._entryPage) return;
    const term = this._activeTerm;
    const vol = volumeByLetter(term.letter);
    const dir = page > this._entryPage ? 'next' : 'prev';
    this._entryPage = page;
    this._flip(dir, () => {
      if (page === 1) this._renderSecondSpread(term);
      else this._renderEntrySpread(term);
      this._syncEntryChrome(term, vol);
    });
  }

  /** Paper page-turn: the leaf covers the right page, content swaps mid-flip. */
  _flip(dir, swap, { short = false } = {}) {
    const leaf = this._flipLeaf;
    // the turning leaf needs the two-page spread; stacked layouts swap instantly
    const instant = this._reducedMotion || STACKED_QUERY.matches;
    if (instant || this._flipping) {
      swap();
      this._reveal(dir);
      return;
    }
    this._flipping = true;
    const swapDelay = short ? 130 : 240;
    const total = short ? 360 : 580;
    leaf.classList.remove('hidden');
    leaf.style.transition = 'none';
    leaf.style.transform = dir === 'prev' ? 'rotateY(-179deg)' : 'rotateY(0deg)';
    leaf.getBoundingClientRect(); // force reflow so the start pose sticks
    requestAnimationFrame(() => {
      leaf.style.transition = '';
      leaf.style.transform = dir === 'prev' ? 'rotateY(0deg)' : 'rotateY(-179deg)';
      setTimeout(() => {
        swap();
        this._reveal(dir);
      }, swapDelay);
      setTimeout(() => {
        leaf.classList.add('hidden');
        leaf.style.transition = 'none';
        leaf.style.transform = 'rotateY(0deg)';
        this._flipping = false;
      }, total);
    });
  }

  closeSpread({ silent = false } = {}) {
    if (!this.isSpreadOpen()) return;
    this.closeShareMenu();
    this._spread.classList.remove('open');
    this._spread.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('reading');
    this._activeTerm = null;
    this._termIndex = -1;
    if (!silent) this._path = null;
    this.setActiveVolume(null);
    if (!silent && this.onVolumeClose) this.onVolumeClose();
  }

  // ---------- share ----------
  /**
   * Canonical share link for the current entry. The /term/<slug> form has a
   * prerendered page carrying its own Open Graph tags — that is what makes
   * link previews (LinkedIn, X, Medium) show the term instead of a bare site.
   */
  _shareUrl() {
    const slug = this._activeTerm ? this._activeTerm.slug : null;
    if (!slug) return location.href;
    if (location.protocol === 'file:') {
      return `${location.href.split(/[?#]/)[0]}?term=${encodeURIComponent(slug)}`;
    }
    return `${location.origin}/term/${encodeURIComponent(slug)}/`;
  }

  /** True when the page is served from a host social crawlers cannot reach. */
  _isLocalPreview() {
    if (location.protocol === 'file:') return true;
    const host = location.hostname;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  }

  /** A ready-to-paste blurb: term, definition, link and source. */
  _shareBlurb() {
    const t = this._activeTerm;
    if (!t) return this._shareUrl();
    const lines = [`${t.term} — ${t.definition}`, '', `Read it in TheAIDictionary: ${this._shareUrl()}`];
    const cite = formatCitation(t.citation);
    if (cite) lines.push('', `Source: ${cite}`);
    return lines.join('\n');
  }

  toggleShareMenu(anchor) {
    if (!this._shareMenu.hidden && this._shareAnchor === anchor) return this.closeShareMenu();
    this.openShareMenu(anchor);
  }

  openShareMenu(anchor) {
    if (!this._activeTerm) return;
    this._shareAnchor = anchor;
    this._buildShareMenu();
    this._shareMenu.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    this._positionShareMenu(anchor);
    this._shareMenu.querySelector('.share-item')?.focus({ preventScroll: true });
  }

  closeShareMenu({ restoreFocus = false } = {}) {
    if (this._shareMenu.hidden) return;
    this._shareMenu.hidden = true;
    this._shareMenu.innerHTML = '';
    const anchor = this._shareAnchor;
    this._shareAnchor = null;
    if (anchor) {
      anchor.setAttribute('aria-expanded', 'false');
      if (restoreFocus && document.contains(anchor)) anchor.focus({ preventScroll: true });
    }
  }

  _positionShareMenu(anchor) {
    const menu = this._shareMenu;
    const a = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const pad = 10;
    // right-align under the button, then keep it inside the viewport
    const left = Math.min(Math.max(pad, a.right - mw), window.innerWidth - mw - pad);
    let top = a.bottom + 8;
    if (top + mh > window.innerHeight - pad) top = Math.max(pad, a.top - mh - 8);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  _buildShareMenu() {
    const menu = this._shareMenu;
    const t = this._activeTerm;
    menu.innerHTML = '';
    if (!t) return;

    const url = this._shareUrl();
    const title = `${t.term} — The AI Encyclopaedia`;
    const blurb = this._shareBlurb();

    const heading = document.createElement('p');
    heading.className = 'share-menu-title';
    heading.textContent = `Share “${t.term}”`;
    menu.appendChild(heading);

    // Sharing a dev/preview URL silently produces empty previews — say so.
    if (this._isLocalPreview()) {
      const note = document.createElement('p');
      note.className = 'share-note';
      note.innerHTML =
        '<strong>Local link.</strong> LinkedIn, X and Medium can’t fetch localhost, so previews stay blank until the site is deployed.';
      menu.appendChild(note);
    }

    const addItem = (iconHtml, label, sub, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'share-item';
      b.setAttribute('role', 'menuitem');
      b.innerHTML = `<span class="si-icon" aria-hidden="true">${iconHtml}</span>
        <span><span class="si-label">${escapeHtml(label)}</span>${
          sub ? `<span class="si-sub">${escapeHtml(sub)}</span>` : ''
        }</span>`;
      b.addEventListener('click', onClick);
      menu.appendChild(b);
      return b;
    };

    // Native share sheet first where the platform supports it (mostly mobile).
    if (navigator.share) {
      addItem(icon('share'), 'Share…', "Use your device's share sheet", async () => {
        this.closeShareMenu();
        try {
          await navigator.share({ title, text: `${t.term} — ${t.definition}`, url });
        } catch {
          /* the user dismissed the sheet */
        }
      });
    }

    addItem(icon('copy'), 'Copy link', 'Paste it anywhere', async (e) => {
      const btn = e.currentTarget;
      if (!(await this._copyText(url))) {
        this._toast('Copying was blocked — use the address bar to copy the link');
        return;
      }
      btn.classList.add('copied');
      btn.querySelector('.si-label').textContent = 'Link copied';
      btn.querySelector('.si-sub').textContent = 'Ready to paste';
      setTimeout(() => this.closeShareMenu(), 900);
    });

    addItem('in', 'LinkedIn', 'Share as a post', () => {
      this.closeShareMenu();
      this._openWindow(
        `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`
      );
    });

    addItem('X', 'X', 'Post to X', () => {
      this.closeShareMenu();
      this._openWindow(
        `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`
      );
    });

    addItem('M', 'Medium', 'Copies the entry & opens the editor', async () => {
      await this._copyText(blurb);
      this.closeShareMenu();
      this._toast('Entry copied — paste it into your Medium story');
      this._openWindow('https://medium.com/new-story');
    });

    addItem(icon('mail'), 'Email', 'Send the entry to someone', () => {
      this.closeShareMenu();
      location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(blurb)}`;
    });
  }

  async _copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  _openWindow(url) {
    const w = window.open(url, '_blank', 'noopener,noreferrer');
    if (w) w.opener = null;
  }

  _toast(message) {
    const el = this._toastEl;
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  // ---------- search ----------
  _onSearch() {
    const q = this._search.value;
    if (!q) return this._closeResults();
    const results = this._searchResults(q).slice(0, 8);
    this._renderResults(results);
  }

  _searchResults(q) {
    return searchTerms(q);
  }

  _renderResults(results) {
    this._results.innerHTML = '';
    if (results.length === 0) {
      const d = document.createElement('div');
      d.className = 'results-empty';
      d.textContent = 'No matches — try “transformer”, “quantization”…';
      this._results.appendChild(d);
      this._resultItems = [];
    } else {
      this._resultItems = results.map((term) => {
        const b = document.createElement('button');
        b.className = 'result-item';
        const col = letterColor(term.letter);
        b.style.setProperty('--letter-color', col);
        b.innerHTML = `<span class="ri-letter">${term.letter}</span>
          <span class="ri-content">
            <span class="ri-term">${escapeHtml(term.term)}</span>
            <span class="ri-meta">${escapeHtml(term.category)}</span>
            <span class="ri-excerpt">${escapeHtml(term.definition.slice(0, 120))}</span>
          </span>
          <span class="ri-action">Open entry →</span>`;
        b.addEventListener('click', () => {
          this._closeResults();
          this._search.blur();
          this.openEntry(term.slug);
        });
        this._results.appendChild(b);
        return b;
      });
    }
    // Ask now lives at the end of search instead of in the header.
    const query = this._search.value.trim();
    if (query && this.onAskQuery) {
      const ask = document.createElement('button');
      ask.className = 'result-item result-ask';
      ask.innerHTML = `<span class="ri-letter">${icon('message-circle')}</span>
        <span class="ri-content">
          <span class="ri-term">Ask about “${escapeHtml(query)}”</span>
          <span class="ri-meta">Get an answer grounded in the encyclopaedia</span>
        </span>
        <span class="ri-action">Ask →</span>`;
      ask.addEventListener('click', () => {
        this._closeResults();
        this._search.blur();
        this.onAskQuery(query);
      });
      this._results.appendChild(ask);
      this._resultItems.push(ask);
    }
    this._results.classList.add('open');
    this._resultCursor = -1;
  }

  _moveResultCursor(dir) {
    if (!this._resultItems || !this._resultItems.length) return;
    const n = this._resultItems.length;
    this._resultCursor = (this._resultCursor + dir + n) % n;
    this._resultItems.forEach((b, i) => {
      b.style.background = i === this._resultCursor ? 'rgba(255,255,255,0.1)' : '';
    });
  }

  _chooseCursor() {
    const items = this._resultItems;
    const pick = (items && items[this._resultCursor]) || (items && items[0]);
    if (pick) pick.click();
  }

  _closeResults() {
    this._results.classList.remove('open');
    this._resultItems = [];
  }

  /** Show the ✕ only when there is something to clear (never overlaps a hint). */
  _syncSearchClear() {
    const btn = $('search-clear');
    if (btn) btn.hidden = this._search.value.length === 0;
  }

  _clearSearch() {
    this._search.value = '';
    this._syncSearchClear();
    this._closeResults();
  }

  _onEscape() {
    if (!this._shareMenu.hidden) return this.closeShareMenu({ restoreFocus: true });
    if (this._helpModal.classList.contains('open')) return this._helpModal.classList.remove('open');
    // Esc inside a filled search box clears it first
    if (this._search === document.activeElement && this._search.value) {
      return this._clearSearch();
    }
    if (this._results.classList.contains('open')) return this._closeResults();
    if (this.isSpreadOpen()) {
      if (this._mode === 'entry' && this._folder) {
        // first Esc returns to the book's contents page
        return this.backToContents();
      }
      return this.closeSpread();
    }
    if (this._search === document.activeElement) this._search.blur();
  }

  clearAll() {
    this._closeResults();
    this.closeSpread();
  }
}

function escapeHtml(str = '') {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Split prose into sentences on ". ! ?" followed by a capital/quote or end. */
function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+(?=[A-Z"'“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const REGEX_ESCAPE = /[.*+?^${}()|[\]\\]/g;
const escapeRegex = (s) => String(s).replace(REGEX_ESCAPE, '\\$&');

/** Escape text and wrap the term and its aliases in highlighted marks. */
function highlightTerm(text, term) {
  const html = escapeHtml(text);
  const names = [term.term, ...(term.aka || [])]
    .map((n) => escapeHtml(n).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!names.length) return html;
  const pattern = names
    .map((n) => `\\b${escapeRegex(n)}${/\w$/.test(n) ? '\\b' : ''}`)
    .join('|');
  return html.replace(new RegExp(pattern, 'gi'), (m) => `<mark class="story-hl">${m}</mark>`);
}
