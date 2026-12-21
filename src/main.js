import './styles.css';
import './visits.js';
import { volumes, findTerm, volumeByLetter, rangeTerms, summary, allTerms, searchTerms } from './terms.js';
import { Library } from './library.js';
import { UI } from './ui.js';
import { VolumeCard, volumeCardData } from './volume-card.js';
import { ArchiveNav, exploreActions } from './archive-nav.js';
import { parseAppLocation } from './navigation.js';
import { ArchiveHome } from './archive-home.js';
import { defaultViewMode, discoveryTarget, normalizeViewMode } from './archive-discovery.js';
import { collections } from './collections.js';
import { letterColor } from './palette.js';
import { canCreateWebGL, createLibraryFacade, renderMode } from './render-capability.js';
import { MotionPreference } from './motion-preference.js';

const container = document.getElementById('scene-container');
const state = { folder: null, busy: false, view: 'library', map: null, shelfMode: '3d' };
const volumeCard = new VolumeCard(document.getElementById('volume-card'), {
  onOpen: (folder) => openVolumeRitual(folder),
  onHoverChange: (hovered) => realLibrary?.setCardHovered?.(hovered),
});
const volumesByFolder = new Map(volumes.map((volume) => [volume.folder, volume]));
const motionPreference = new MotionPreference(window.matchMedia('(prefers-reduced-motion: reduce)'));
let ui;
// One action list drives the Explore menu. Learning Paths lives in its own
// top-bar control, and missing-term suggestions + full entries are unified in Contribute.
const archiveActions = exploreActions({
  openMap: () => (state.view === 'map' ? closeMap() : openMap()),
  openRandomTerm: () => openRandomTerm(),
  openTermOfDay: () => archiveHome.openTermOfDay(),
  openRecentlyAdded: () => archiveHome.openRecentlyAdded(),
  openCoverage: () => openPage(() => ui.openCoverage()),
  focusVolumeRail: () => focusVolumeRail(),
  openContribute: () => openContribute({ mode: 'suggest' }),
  openFeedback: () => openFeedback(),
  openHelp: () => ui.openHelp(),
});
const archiveNav = new ArchiveNav({
  toggle: document.getElementById('explore-toggle'),
  menu: document.getElementById('explore-menu'),
  actions: archiveActions,
});

// Probe WebGL once, then either construct the live library or fall back to a
// static shelf poster. The `library` facade keeps every downstream call safe.
let realLibrary = null;
let constructionFailed = false;
const webglAvailable = canCreateWebGL({
  document,
  WebGLRenderingContext: window.WebGLRenderingContext,
});
if (webglAvailable) {
  try {
    realLibrary = new Library(container, volumes, {
      onSelectVolume: (folder) => openVolumeRitual(folder),
      onHoverVolume: (hover) => {
        if (!hover?.point?.visible) return volumeCard.hide();
        const volume = volumesByFolder.get(hover.folder);
        if (!volume) return volumeCard.hide();
        volumeCard.show(volumeCardData(volume, rangeTerms(volume.folder)), hover.point, hover.anchor);
      },
    });
  } catch (error) {
    console.warn('Library construction failed — using static fallback:', error);
    constructionFailed = true;
  }
}
const library = createLibraryFacade(realLibrary);
const hasLive3D = renderMode({ webglAvailable, constructionFailed }) === 'webgl';
if (!hasLive3D) {
  document.body.classList.add('library-fallback');
  container?.classList.add('library-fallback');
}

// On the mobile immersive header, constrain volume hover/selection to the
// header canvas so the discovery sheet below scrolls without interacting.
const applyInteractiveRegion = () => {
  if (window.innerWidth < 860 && container && realLibrary) {
    const rect = container.getBoundingClientRect();
    realLibrary.setInteractiveRegion({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
  } else {
    realLibrary?.setInteractiveRegion(null);
  }
};
window.addEventListener('resize', applyInteractiveRegion);
applyInteractiveRegion();

ui = new UI({
  onPickVolume: (folder, letter) => openVolumeRitual(folder, { letter }),
  onPickTerm: async (slug) => {
    if (state.view === 'map') await closeMap({ updateHistory: false });
    openTermRitual(slug);
  },
  onVolumeClose: () => {
    state.folder = null;
    if (state.shelfMode === '3d') library.returnBook();
  },
  onAskTerm: (slug) => openAskForTerm(slug),
  onAskQuery: (query) => openAsk({ query }),
  onMapTerm: (slug) => openMapForTerm(slug),
  onContribute: (options) => openContribute(options),
});

const archiveHome = new ArchiveHome(document.getElementById('archive-home'), {
  terms: allTerms,
  onSearch: () => document.getElementById('search')?.focus(),
  onRandomTerm: () => openRandomTerm(),
  onOpenMap: () => openMap(),
  onOpenTerm: (slug) => openTermRitual(slug),
});

// ---------- Command bar: Mode pills, Learning Paths dropdown, 3D | List | Grid ----------
const modePills = [...document.querySelectorAll('#mode-pills .mode-pill')];
function syncModePills() {
  const askOpen = Boolean(document.getElementById('ask-view')?.classList.contains('open'));
  const activeMode = askOpen ? 'ask' : state.view === 'map' ? 'map' : 'shelf';
  for (const pill of modePills) {
    const active = pill.dataset.mode === activeMode;
    pill.classList.toggle('active', active);
    pill.setAttribute('aria-pressed', String(active));
  }
}

for (const pill of modePills) {
  pill.addEventListener('click', async () => {
    const mode = pill.dataset.mode;
    if (mode === 'shelf') {
      if (askView?.classList.contains('open')) closeAsk();
      if (state.view === 'map') await closeMap();
      if (ui.isSpreadOpen()) ui.closeSpread();
    } else if (mode === 'map') {
      if (askView?.classList.contains('open')) closeAsk();
      if (state.view !== 'map') await openMap();
    } else if (mode === 'ask') {
      if (askView?.classList.contains('open')) closeAsk();
      else openAsk();
    } else if (mode === 'paths') {
      if (askView?.classList.contains('open')) closeAsk();
      openPage(() => ui.openCollections());
    }
    syncModePills();
  });
}

const collectionsToggle = document.getElementById('collections-toggle');
const collectionsMenu = document.getElementById('collections-menu');
if (collectionsToggle && collectionsMenu) {
  const closeCollectionsMenu = () => {
    collectionsMenu.hidden = true;
    collectionsToggle.setAttribute('aria-expanded', 'false');
  };
  const renderCollectionsMenu = () => {
    collectionsMenu.replaceChildren();
    const heading = document.createElement('p');
    heading.className = 'explore-menu-group';
    heading.textContent = 'Curated Learning Paths';
    collectionsMenu.appendChild(heading);

    for (const col of collections) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'explore-menu-item';
      btn.setAttribute('role', 'menuitem');
      const body = document.createElement('span');
      body.className = 'explore-menu-text';
      const label = document.createElement('span');
      label.className = 'explore-menu-label';
      label.textContent = col.title;
      const desc = document.createElement('span');
      desc.className = 'explore-menu-desc';
      desc.textContent = `${col.terms.length} terms · ${col.description}`;
      body.append(label, desc);
      btn.appendChild(body);
      btn.addEventListener('click', () => {
        closeCollectionsMenu();
        openPage(() => ui.openCollection(col.id));
      });
      collectionsMenu.appendChild(btn);
    }

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'explore-menu-item collections-all-item';
    allBtn.setAttribute('role', 'menuitem');
    const allLabel = document.createElement('span');
    allLabel.className = 'explore-menu-label';
    allLabel.textContent = 'Browse all learning paths →';
    allBtn.appendChild(allLabel);
    allBtn.addEventListener('click', () => {
      closeCollectionsMenu();
      openPage(() => ui.openCollections());
    });
    collectionsMenu.appendChild(allBtn);
  };
  renderCollectionsMenu();

  collectionsToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    const opening = collectionsMenu.hidden;
    collectionsMenu.hidden = !opening;
    collectionsToggle.setAttribute('aria-expanded', String(opening));
  });
  document.addEventListener('pointerdown', (event) => {
    if (!collectionsMenu.hidden && !collectionsMenu.contains(event.target) && !collectionsToggle.contains(event.target)) {
      closeCollectionsMenu();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !collectionsMenu.hidden) closeCollectionsMenu();
  });
}

// 3D | List | Grid view mode switcher
const archiveIndexEl = document.getElementById('archive-index');
const viewSwitchButtons = [...document.querySelectorAll('#view-switcher [data-view-mode]')];

function renderArchiveIndex(mode) {
  if (!archiveIndexEl) return;
  archiveIndexEl.replaceChildren();
  archiveIndexEl.dataset.layout = mode;

  const header = document.createElement('div');
  header.className = 'archive-index-head';
  const title = document.createElement('h2');
  title.textContent = mode === 'grid' ? 'Dictionary Volumes' : 'A–Z Index';
  const sub = document.createElement('p');
  sub.textContent = `${allTerms.length.toLocaleString()} AI terms across ${volumes.length} volumes — pick a volume or featured term.`;
  header.append(title, sub);
  archiveIndexEl.appendChild(header);

  const list = document.createElement('div');
  list.className = mode === 'grid' ? 'archive-index-grid' : 'archive-index-list';

  for (const vol of volumes) {
    const terms = rangeTerms(vol.folder);
    const data = volumeCardData(vol, terms);
    const card = document.createElement('article');
    card.className = 'index-volume-card';
    card.style.setProperty('--volume-accent', letterColor(vol.letters[0]));

    const top = document.createElement('div');
    top.className = 'index-volume-top';
    const badge = document.createElement('span');
    badge.className = 'index-volume-badge';
    badge.textContent = vol.label;
    const count = document.createElement('span');
    count.className = 'index-volume-count';
    count.textContent = `${data.count.toLocaleString()} terms`;
    top.append(badge, count);

    const samples = document.createElement('div');
    samples.className = 'index-volume-samples';
    for (const sampleTerm of terms.slice(0, mode === 'list' ? 6 : 4)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'index-term-chip';
      chip.textContent = sampleTerm.term;
      chip.addEventListener('click', () => openTermRitual(sampleTerm.slug));
      samples.appendChild(chip);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'index-volume-open';
    openBtn.textContent = 'Open Volume →';
    openBtn.addEventListener('click', () => openVolumeRitual(vol.folder));

    card.append(top, samples, openBtn);
    list.appendChild(card);
  }
  archiveIndexEl.appendChild(list);
}

function setShelfMode(requested) {
  const mode = normalizeViewMode(requested, { webglAvailable: hasLive3D });
  state.shelfMode = mode;
  document.body.dataset.shelfMode = mode;
  for (const btn of viewSwitchButtons) {
    const m = btn.dataset.viewMode;
    const active = m === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    if (m === '3d') btn.disabled = !hasLive3D;
  }
  if (archiveIndexEl) {
    if (mode === '3d') {
      archiveIndexEl.hidden = true;
      if (state.view === 'library') library.resume();
    } else {
      renderArchiveIndex(mode);
      archiveIndexEl.hidden = false;
      volumeCard.hide();
      library.pause();
    }
  }
}

for (const btn of viewSwitchButtons) {
  btn.addEventListener('click', () => {
    if (!btn.disabled) setShelfMode(btn.dataset.viewMode);
  });
}

setShelfMode(
  defaultViewMode({
    width: window.innerWidth,
    webglAvailable: hasLive3D,
    reducedMotion: motionPreference.reduced,
  })
);

// One observer fans live reduced-motion changes out to every consumer.
motionPreference.subscribe((reduced) => {
  realLibrary?.setReducedMotion(reduced);
  ui?.setReducedMotion(reduced);
});

// The top bar wraps differently at every width (the Explore button drops to its
// own row on the narrowest phones), so keep the --topbar-h layout constant in
// sync with the real height rather than trusting a hard-coded guess.
const topbarEl = document.querySelector('.topbar');
if (topbarEl) {
  const syncTopbarHeight = () => {
    const { height } = topbarEl.getBoundingClientRect();
    if (height > 0) {
      document.documentElement.style.setProperty('--topbar-h', `${Math.round(height)}px`);
    }
  };
  syncTopbarHeight();
  new ResizeObserver(() => {
    syncTopbarHeight();
    applyInteractiveRegion();
  }).observe(topbarEl);
  window.addEventListener('resize', syncTopbarHeight);
}

// Touch or narrow screens get tap-friendly wording in the shelf hint.
const hintEl = document.getElementById('hint');
const syncHintText = () => {
  if (!hintEl?.lastChild) return;
  const mobileOrTouch = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 860;
  hintEl.lastChild.textContent = mobileOrTouch
    ? ' Tap a volume to open it on the reading desk'
    : ' Digital Archive · Hover a spine to peek · ⌘K';
};
syncHintText();
window.addEventListener('resize', syncHintText);

// Any direct use of search is a meaningful first interaction.
document.getElementById('search')?.addEventListener('input', () => archiveHome.collapseWelcome());

/** Random Term from the welcome panel / Explore menu. */
function openRandomTerm() {
  const term = discoveryTarget({ busy: state.busy, terms: allTerms });
  if (term) openTermRitual(term.slug);
}

let railAttentionTimer = null;

/** Move keyboard focus to the A–B volume rail and make sure it is on screen. */
function focusVolumeRail() {
  const first = document.querySelector('#letter-nav button:not(:disabled)');
  if (!first) return;
  first.focus();
  first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // A focus ring is easy to miss when the click came from a menu, so flash the
  // rail itself to show where the user has been sent.
  const rail = document.getElementById('letter-nav');
  if (!rail) return;
  rail.classList.remove('attention');
  void rail.offsetWidth; // restart the animation if it is already running
  rail.classList.add('attention');
  clearTimeout(railAttentionTimer);
  railAttentionTimer = setTimeout(() => rail.classList.remove('attention'), 1500);
}

const viewToggle = document.getElementById('view-toggle');
const graphView = document.getElementById('graph-view');
const graphSearch = document.getElementById('graph-search');

const toastEl = document.getElementById('toast');
let toastTimer = null;
function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

function setMapChrome(active) {
  document.body.classList.toggle('map-mode', active);
  viewToggle.setAttribute('aria-pressed', String(active));
  viewToggle.title = active ? 'Return to 3D library' : 'Open knowledge map';
  const label = viewToggle.querySelector('.explore-menu-label') || viewToggle;
  label.textContent = active ? 'Return to Library' : 'Knowledge Map';
  const desc = viewToggle.querySelector('.explore-menu-desc');
  if (desc) desc.textContent = active ? 'Back to the 3D shelves' : 'See how every term connects';
  syncModePills();
}

async function openMap(slug = null, { updateHistory = true } = {}) {
  if (state.busy) return;
  archiveHome.collapseWelcome();
  if (state.view === 'map' && state.map) {
    if (slug) state.map.select(slug, { center: true, notify: false });
    return;
  }
  state.busy = true;
  viewToggle.disabled = true;
  try {
    if (ui.isSpreadOpen()) ui.closeSpread({ silent: true });
    if (state.folder) await library.returnBook();
    state.folder = null;
    state.view = 'map';
    library.pause();
    setMapChrome(true);
    graphView.classList.add('open');
    graphView.setAttribute('aria-hidden', 'false');
    if (!state.map) {
      const { GraphMap } = await import('./map.js');
      state.map = new GraphMap(graphView, {
        onSelection: (selectedSlug) => {
          history.replaceState({}, '', `/?map=${encodeURIComponent(selectedSlug)}`);
        },
        onOpenTerm: async (selectedSlug) => {
          await closeMap({ updateHistory: false });
          history.pushState({}, '', `/term/${encodeURIComponent(selectedSlug)}/`);
          openTermRitual(selectedSlug);
        },
      });
    }
    if (!state.map.nodes) await state.map.load();
    const selected = state.map.show(slug);
    if (slug && !selected) {
      state.map.status.textContent = `"${slug}" wasn't found — explore the map or search instead.`;
    }
    if (updateHistory) {
      const target = slug && selected ? `/?map=${encodeURIComponent(slug)}` : '/?view=map';
      history.pushState({}, '', target);
    }
    // Phones: don't summon the keyboard over the map they came to look at.
    if (!window.matchMedia('(pointer: coarse)').matches) graphSearch?.focus();
  } catch (error) {
    await closeMap({ updateHistory: false });
    showToast('Knowledge map is unavailable right now — try again.');
    archiveNav.toggle.focus();
    console.warn('Map open failed:', error);
  } finally {
    state.busy = false;
    viewToggle.disabled = false;
  }
}

async function closeMap({ updateHistory = true } = {}) {
  if (state.view !== 'map') return;
  state.map?.hide();
  graphView.classList.remove('open');
  graphView.setAttribute('aria-hidden', 'true');
  state.view = 'library';
  setMapChrome(false);
  if (state.shelfMode === '3d') library.resume();
  if (updateHistory) history.pushState({}, '', '/');
}

document.getElementById('graph-back')?.addEventListener('click', () => closeMap());

// Escape inside the map first clears the selection, then returns to the library.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || state.view !== 'map' || !state.map) return;
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active !== graphSearch) return;
  if (state.map.selected) state.map.deselect();
  else {
    closeMap();
    archiveNav.toggle.focus();
  }
});

// ---------- Ask ----------
const askView = document.getElementById('ask-view');
let askChat = null;
let askReturnFocus = null;

async function openAsk({ query } = {}) {
  archiveHome.collapseWelcome();
  if (!askChat) {
    const { AskChat } = await import('./ask.js');
    askChat = new AskChat(askView, {
      onOpenTerm: async (slug) => {
        if (state.view === 'map') await closeMap({ updateHistory: false });
        openTermRitual(slug);
      },
      getActiveTerm: () => ui.getActiveTerm(),
      onPinCard: (component, renderer) => {
        if (!ui.isSpreadOpen() || !ui.getActiveTerm()) {
          showToast('Open any term in the book first to pin this card to its right page.');
          return;
        }
        const ok = ui.pinRightCard(
          (mount) => {
            renderer.process(
              [
                { op: 'createSurface', surfaceId: 'reading-desk-right' },
                { op: 'updateComponents', surfaceId: 'reading-desk-right', components: [component] },
              ],
              { surfaceId: 'reading-desk-right', root: mount }
            );
          },
          {
            title: component?.props?.title ? `Pinned · ${component.props.title}` : 'Pinned from Ask AI',
            onUnpin: () => renderer.deleteSurface('reading-desk-right'),
          }
        );
        if (ok) showToast('Pinned to the right page of the open book.');
      },
    });
  }
  if (!askView.classList.contains('open')) askReturnFocus = document.activeElement;
  askView.classList.add('open');
  askView.setAttribute('aria-hidden', 'false');
  document.body.classList.add('ask-open');
  syncModePills();
  askChat.open({ query });
}

/** Ask about a term straight from its entry page. */
async function openAskForTerm(slug) {
  const term = findTerm(slug);
  if (!term) return;
  if (state.view === 'map') await closeMap({ updateHistory: false });
  openAsk({ query: term.term });
}

/** Close the reader safely, then open the Map focused on a term. */
async function openMapForTerm(slug) {
  if (!findTerm(slug)) return;
  if (askView.classList.contains('open')) closeAsk();
  await openMap(slug);
}

function closeAsk() {
  askView.classList.remove('open');
  askView.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('ask-open');
  askChat?.close();
  syncModePills();
  if (askReturnFocus?.isConnected && askReturnFocus !== document.body) askReturnFocus.focus();
  askReturnFocus = null;
}

document.getElementById('ask-close')?.addEventListener('click', closeAsk);
document.getElementById('ask-backdrop')?.addEventListener('click', closeAsk);

const feedbackModal = document.getElementById('feedback-modal');
const feedbackToggle = document.getElementById('feedback-toggle');
const feedbackClose = document.getElementById('feedback-close');

function openFeedback() {
  if (askView.classList.contains('open')) closeAsk();
  feedbackModal.classList.add('open');
  feedbackModal.setAttribute('aria-hidden', 'false');
  feedbackToggle?.setAttribute('aria-expanded', 'true');
  document.getElementById('feedback-message')?.focus();
}

function closeFeedback() {
  feedbackModal.classList.remove('open');
  feedbackModal.setAttribute('aria-hidden', 'true');
  feedbackToggle?.setAttribute('aria-expanded', 'false');
  archiveNav.toggle.focus();
}

feedbackClose.addEventListener('click', closeFeedback);
document.getElementById('feedback-backdrop')?.addEventListener('click', closeFeedback);

// ---------- Contribute (Suggest missing term + Write full entry) ----------
const contributeModal = document.getElementById('contribute-modal');
const contributeToggle = document.getElementById('contribute-toggle');
let contributeForm = null;

async function openContribute({ mode = 'suggest', prefillTerm = '' } = {}) {
  if (askView.classList.contains('open')) closeAsk();
  if (!contributeForm) {
    const { ContributeForm } = await import('./contribute.js');
    contributeForm = new ContributeForm(contributeModal, {
      searchTerms,
      onPickTerm: async (slug) => {
        closeContribute();
        if (state.view === 'map') await closeMap({ updateHistory: false });
        openTermRitual(slug);
      },
    });
  }
  contributeModal.classList.add('open');
  contributeModal.setAttribute('aria-hidden', 'false');
  contributeToggle?.setAttribute('aria-expanded', 'true');
  contributeForm.open({ mode, prefillTerm });
}

function closeContribute() {
  contributeModal.classList.remove('open');
  contributeModal.setAttribute('aria-hidden', 'true');
  contributeForm?.close();
  contributeToggle?.setAttribute('aria-expanded', 'false');
  archiveNav.toggle.focus();
}

document.getElementById('contribute-close')?.addEventListener('click', closeContribute);
document.getElementById('contribute-backdrop')?.addEventListener('click', closeContribute);

// Capture-phase Escape: the Ask overlay takes priority over book/map/help Escape.
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape') return;
    if (feedbackModal.classList.contains('open')) {
      event.stopPropagation();
      closeFeedback();
    } else if (contributeModal.classList.contains('open')) {
      event.stopPropagation();
      closeContribute();
    } else if (askView.classList.contains('open')) {
      event.stopPropagation();
      closeAsk();
    }
  },
  true
);

/** Click a shelf book / letter: pull the volume out and open its contents spread. */
async function openVolumeRitual(folder, { letter } = {}) {
  if (state.busy) return;
  archiveHome.collapseWelcome();
  // clicking the volume that's already open puts it back on the shelf
  if (state.folder === folder && ui.isSpreadOpen()) {
    ui.closeSpread();
    return;
  }
  state.busy = true;
  try {
    if (state.folder) {
      ui.closeSpread({ silent: true });
      if (state.shelfMode === '3d') await library.returnBook();
    }
    state.folder = folder;
    ui.setActiveVolume(folder, letter);
    if (state.shelfMode === '3d') {
      await library.pullOutBook(folder);
      if (state.folder !== folder) return; // interrupted meanwhile
    }
    ui.openSpreadIndex(folder);
  } finally {
    state.busy = false;
  }
}

/** Learning paths and other book pages that are not tied to a volume. */
async function openPage(open) {
  if (state.busy) return;
  archiveHome.collapseWelcome();
  if (state.view === 'map') await closeMap({ updateHistory: false });
  open();
}

/** Search pick: pull the right volume and land straight on the term's page. */
async function openTermRitual(slug) {
  const term = findTerm(slug);
  if (!term || state.busy) return;
  archiveHome.collapseWelcome();
  const vol = volumeByLetter(term.letter);
  if (!vol) return;
  state.busy = true;
  try {
    if (state.folder !== vol.folder) {
      if (state.folder) {
        ui.closeSpread({ silent: true });
        if (state.shelfMode === '3d') await library.returnBook();
      }
      state.folder = vol.folder;
      ui.setActiveVolume(vol.folder, term.letter);
      if (state.shelfMode === '3d') {
        await library.pullOutBook(vol.folder);
        if (state.folder !== vol.folder) return;
      }
    }
    ui.openEntry(slug, { from: 'ritual' });
  } finally {
    state.busy = false;
  }
}

// Report how many terms were found (helpful when authoring content).
console.info(`📚 ${summary()} — ${volumes.length} volumes on the shelf.`);

// Deep links: /term/attention (the share-link form, also prerendered for
// crawlers) and ?term=attention open straight to an entry; ?volume=a-b opens a
// contents spread.
async function applyLocation() {
  const { view, slug, folder } = parseAppLocation({
    pathname: location.pathname,
    search: location.search,
  });
  if (view === 'map') {
    await openMap(slug, { updateHistory: false });
    return;
  }
  if (state.view === 'map') await closeMap({ updateHistory: false });
  if (view === 'term') openTermRitual(slug);
  else if (view === 'volume') openVolumeRitual(folder);
  else if (view === 'paths') openPage(() => ui.openCollections());
  else if (view === 'today') archiveHome.openTermOfDay();
  else if (view === 'coverage') openPage(() => ui.openCoverage());
  else if (view === 'request') openContribute({ mode: 'suggest', prefillTerm: slug || '' });
  else if (view === 'path') openPage(() => ui.openCollection(slug) || ui.openCollections());
}

window.addEventListener('popstate', () => applyLocation());
applyLocation();

// Dev/debug handle (safe to keep; exposes scene for inspection).
window.__theaidictionary = {
  library,
  scene: realLibrary?.scene,
  camera: realLibrary?._camera,
  get map() { return state.map; },
};
