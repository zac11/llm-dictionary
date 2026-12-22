// Library — the British Museum Grand Round Reading Room 3D bookcase:
// a carved English-oak architectural bay with crown cornice, fluted pilasters,
// lower archive tier, and 13 gold-tooled leather & parchment volumes standing
// in front of the domed reading room backdrop, with damped ±3deg cursor parallax,
// spring hover-peek physics, and the 4-stage pull-and-open ritual.
import * as THREE from 'three';
import { letterColor, volumeFinish } from './palette.js';
import { TweenRunner, easeInOutCubic, easeOutCubic, springStep } from './anim.js';
import { makeSpineTexture, fillerSpineTexture, creamTexture, woodTexture, softShadowTexture, contactShadowTexture } from './textures.js';
import { AnimatedBook, W as BOOK_W, SLIDE } from './book3d.js';
import { currentSceneEnvironment, parallaxOffset, selectSceneProfile } from './scene-quality.js';
import { nextVolumeCardState } from './volume-card.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'];

// --- British Museum carved English-oak bookcase layout constants ---
const BOOK_THICKNESS = 0.82;
const BOOK_GAP = 0.032;
const BOOK_HEIGHT = 3.22;
const SHELF_BOTTOM_Y = -2.25;
const SHELF_DEPTH = 2.15;
const SHELF_FRONT_Z = 0.25;
const SLOT_Z = SHELF_FRONT_Z - 0.16 - BOOK_W / 2;

// Framed slightly back and lower so the domed Reading Room skylight rises above
// the carved oak cornice and the emerald banker's lamps glow on both flanks.
const OVERVIEW_POSE = { pos: [0, 0.42, 15.2], target: [0, 0.22, -0.4] };
const LOWER_TIER_H = 2.6;
const PLINTH_H = 0.52;
const CABINET_MIN_H = 0.9;
const CABINET_MAX_H = 3.2;
const READING_POSE = { pos: [0, -0.35, 6.2], target: [0, -0.55, 2.2] };
const HOVER_PEEK_DISTANCE = BOOK_W * 0.28; // slides ~28% forward with subtle natural lean

export class Library {
  constructor(container, volumes, hooks = {}) {
    this.container = container;
    this.hooks = hooks;
    this.volumes = volumes;
    this.anim = new TweenRunner();
    this._environment = currentSceneEnvironment(window);
    this.quality = selectSceneProfile(this._environment);

    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this._renderer.setClearColor(0x000000, 0);
    this._renderer.setPixelRatio(Math.min(this._environment.devicePixelRatio, this.quality.maxPixelRatio));
    this._renderer.setSize(container.clientWidth, container.clientHeight);
    this._renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this._renderer.toneMappingExposure = 1.08;
    container.appendChild(this._renderer.domElement);

    this.scene = new THREE.Scene();
    // Transparent scene so the British Museum Grand Reading Room backdrop shines behind the oak bay
    this.scene.background = null;

    this._buildLights();
    this._slots = this._computeSlots();
    this._buildShadowBox();
    this._buildVolumes();

    this._camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / container.clientHeight,
      0.1,
      100
    );
    this._fitCamera();
    const initialPose = this._poseFor(OVERVIEW_POSE);
    this._camBasePos = new THREE.Vector3(...initialPose.pos);
    this._camTarget = new THREE.Vector3(...initialPose.target);
    this._camera.position.set(0, initialPose.pos[1] + 0.13, initialPose.pos[2] + 1.4);
    this._camera.lookAt(this._camTarget);

    this._parallaxTarget = { yaw: 0, pitch: 0 };
    this._parallax = { yaw: 0, pitch: 0 };

    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    this._hover = null;
    this._pulled = null;
    this._ritual = 0;
    this._reducedMotion = this._environment.reducedMotion;

    this._clock = new THREE.Clock();
    this._elapsed = 0;
    this._active = true;

    this._bindEvents();
    this._animate();

    if (this._reducedMotion) {
      this._camera.position.copy(this._camBasePos);
      this._camera.lookAt(this._camTarget);
      this._introRunning = false;
      this._intro = Promise.resolve();
    } else {
      this._introRunning = true;
      this._intro = this.anim
        .delay(0.08)
        .then(() => this._camTo(OVERVIEW_POSE, 0.85))
        .then(() => (this._introRunning = false));
    }
  }

  // ---------------- construction ----------------
  _buildLights() {
    // Warm museum oculus daylight mixed with dark English-oak shadow bounce
    this.scene.add(new THREE.HemisphereLight('#ffe9c6', '#2b1b10', 1.15));

    // Golden skylight key light from above-front illuminating the gold-leaf spine tooling
    const key = new THREE.DirectionalLight('#ffecd0', 1.75);
    key.position.set(3.2, 10.5, 9.5);
    this.scene.add(key);

    // Subtle warm-amber museum sconce accent
    const warmRim = new THREE.DirectionalLight('#f2c06e', 0.72);
    warmRim.position.set(-5.5, 5.5, 8.2);
    this.scene.add(warmRim);

    // Whisper of emerald banker's-lamp side bounce on the outer pilasters
    const emeraldLeft = new THREE.PointLight('#6ec98a', 0.85, 18);
    emeraldLeft.position.set(-8.6, -1.6, 3.2);
    this.scene.add(emeraldLeft);

    const emeraldRight = new THREE.PointLight('#6ec98a', 0.85, 18);
    emeraldRight.position.set(8.6, -1.6, 3.2);
    this.scene.add(emeraldRight);
  }

  /** Single tight horizontal row of all alphabetical volumes centered in the oak bay. */
  _computeSlots() {
    const count = this.volumes.length;
    const step = BOOK_THICKNESS + BOOK_GAP;
    const totalW = count * step - BOOK_GAP;
    const startX = -totalW / 2 + BOOK_THICKNESS / 2;
    return this.volumes.map((_, i) => ({
      x: startX + i * step,
      shelfTop: SHELF_BOTTOM_Y,
      z: SLOT_Z,
    }));
  }

  /**
   * Carved dark English-oak British Museum bookcase bay with stepped crown
   * cornice, fluted side pilasters, antique-brass accent frieze, and a shadowed
   * lower archive tier grounding the bookcase into the Reading Room.
   */
  _buildShadowBox() {
    const count = this.volumes.length;
    const step = BOOK_THICKNESS + BOOK_GAP;
    const innerW = count * step - BOOK_GAP + 0.44;
    const innerH = BOOK_HEIGHT + 0.46;
    const pilasterW = 0.54;
    const shelfThick = 0.28;
    const lowerTierH = LOWER_TIER_H;
    const outerW = innerW + pilasterW * 2;
    const centerY = SHELF_BOTTOM_Y + innerH / 2;
    const boardZ = SHELF_FRONT_Z - SHELF_DEPTH / 2;

    const oakMain = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#4a2e1a', plank: 96 }),
      roughness: 0.56,
      metalness: 0.06,
    });
    const oakCarved = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#3b2414', plank: 72, horizontal: false }),
      roughness: 0.62,
      metalness: 0.05,
    });
    const oakDark = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#2a180d', plank: 96 }),
      roughness: 0.74,
    });
    const backPanelMat = new THREE.MeshStandardMaterial({
      color: '#130b06',
      roughness: 0.96,
    });
    const antiqueBrass = new THREE.MeshStandardMaterial({
      color: '#b89149',
      roughness: 0.36,
      metalness: 0.72,
    });

    const group = new THREE.Group();
    this.scene.add(group);

    const add = (w, h, d, x, y, z, mat = oakMain) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    };

    const topShelfY = SHELF_BOTTOM_Y + innerH;
    const totalColumnH = innerH + shelfThick + lowerTierH;
    const columnCenterY = topShelfY - totalColumnH / 2;

    // Main horizontal shelf ledger & top frieze board
    add(outerW, shelfThick, SHELF_DEPTH + 0.06, 0, SHELF_BOTTOM_Y - shelfThick / 2, boardZ + 0.03, oakMain);
    add(outerW + 0.14, 0.36, SHELF_DEPTH + 0.12, 0, topShelfY + 0.18, boardZ + 0.06, oakMain);

    // Multi-stepped overhanging architectural crown cornice
    add(outerW + 0.56, 0.22, SHELF_DEPTH + 0.34, 0, topShelfY + 0.45, boardZ + 0.16, oakCarved);
    add(outerW + 0.96, 0.24, SHELF_DEPTH + 0.56, 0, topShelfY + 0.68, boardZ + 0.26, oakMain);

    // Subtle antique-brass cornice trim strip across the frieze
    add(innerW + 0.18, 0.045, 0.05, 0, topShelfY + 0.16, SHELF_FRONT_Z + 0.09, antiqueBrass);

    // Carved fluted side pilasters + ornamental corbel capitals
    const leftX = -(innerW / 2 + pilasterW / 2);
    const rightX = innerW / 2 + pilasterW / 2;
    add(pilasterW, totalColumnH, SHELF_DEPTH + 0.04, leftX, columnCenterY, boardZ + 0.02, oakCarved);
    add(pilasterW, totalColumnH, SHELF_DEPTH + 0.04, rightX, columnCenterY, boardZ + 0.02, oakCarved);

    // Raised decorative capital corbels & vertical fluting trims on each pilaster
    for (const px of [leftX, rightX]) {
      add(pilasterW + 0.12, 0.58, 0.26, px, topShelfY - 0.28, SHELF_FRONT_Z + 0.06, oakMain);
      add(pilasterW * 0.62, totalColumnH - 0.8, 0.06, px, columnCenterY - 0.25, SHELF_FRONT_Z + 0.05, oakDark);
      add(pilasterW * 0.26, 0.36, 0.08, px, topShelfY - 0.28, SHELF_FRONT_Z + 0.18, antiqueBrass);
    }

    // Deep recessed oak back panel spanning main and lower tier
    add(innerW + 0.08, totalColumnH + 0.08, 0.14, 0, columnCenterY, SHELF_FRONT_Z - SHELF_DEPTH + 0.07, backPanelMat);

    // Shadowed lower archive volumes tucked below the main shelf (matching Option 1)
    const lowerPalette = ['#2e1d13', '#233022', '#3c1e1a', '#24293a', '#442b19', '#5a4630'];
    const lowerStep = 0.88;
    const lowerCount = Math.floor(innerW / lowerStep);
    const lowerStartX = -((lowerCount - 1) * lowerStep) / 2;
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const lowerMatSide = new THREE.MeshStandardMaterial({ color: '#1b110b', roughness: 0.85 });
    for (let i = 0; i < lowerCount; i++) {
      const bw = 0.78 + rand() * 0.08;
      const bh = 2.25 + rand() * 0.18;
      const spine = new THREE.MeshStandardMaterial({
        map: fillerSpineTexture({ base: lowerPalette[i % lowerPalette.length], rand }),
        roughness: 0.72,
      });
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(bw, bh, BOOK_W * 0.9),
        [lowerMatSide, lowerMatSide, lowerMatSide, lowerMatSide, spine, lowerMatSide]
      );
      m.position.set(lowerStartX + i * lowerStep, SHELF_BOTTOM_Y - shelfThick - lowerTierH + bh / 2 + 0.15, SLOT_Z - 0.12);
      group.add(m);
    }

    // Subtle interior shadow lip under the top cornice
    const innerAo = new THREE.Mesh(
      new THREE.PlaneGeometry(innerW, 0.48),
      new THREE.MeshBasicMaterial({ color: '#080402', transparent: true, opacity: 0.48, depthWrite: false })
    );
    innerAo.position.set(0, topShelfY - 0.24, SHELF_FRONT_Z - 0.12);
    group.add(innerAo);

    // Soft atmospheric shadow cast behind the freestanding museum bay
    const wallShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(outerW + 3.2, totalColumnH + 2.4),
      new THREE.MeshBasicMaterial({
        map: softShadowTexture(),
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      })
    );
    wallShadow.position.set(0, columnCenterY - 0.15, SHELF_FRONT_Z - SHELF_DEPTH - 0.06);
    group.add(wallShadow);

    // crownY leaves clearance for the cornice, which overhangs towards the camera
    this._case = { crownY: topShelfY + 1.15, crownW: outerW + 0.96, tierY: topShelfY - totalColumnH };
    this._buildBase({ add, group, innerW, outerW, pilasterW, boardZ, oakMain, oakCarved, oakDark, backPanelMat, antiqueBrass });
  }

  /** Cupboard, plinth and floor shadow that stand the bookcase on the Reading Room floor. */
  _buildBase({ add, group, innerW, outerW, pilasterW, boardZ, oakMain, oakCarved, oakDark, backPanelMat, antiqueBrass }) {
    const tierY = this._case.tierY;
    add(outerW + 0.1, 0.2, SHELF_DEPTH + 0.12, 0, tierY - 0.02, boardZ + 0.06, oakMain);
    add(innerW, 0.04, SHELF_DEPTH - 0.3, 0, tierY + 0.09, boardZ - 0.15, backPanelMat);

    const cabinet = new THREE.Group();
    group.add(cabinet);
    // Cupboard pieces are unit-height boxes: [mesh, trim], where trim is the height left clear of the doors' rails
    const stretch = [];
    const addTall = (w, trim, d, x, z, mat) => {
      const m = add(w, 1, d, x, 0, z, mat);
      cabinet.add(m);
      stretch.push([m, trim]);
    };
    addTall(outerW, 0, SHELF_DEPTH, 0, boardZ, oakDark);
    for (const side of [-1, 1]) {
      const px = side * (innerW / 2 + pilasterW / 2);
      addTall(pilasterW, 0, SHELF_DEPTH + 0.08, px, boardZ + 0.04, oakCarved);
      addTall(pilasterW * 0.62, 0.5, 0.06, px, SHELF_FRONT_Z + 0.1, oakDark);
    }
    const doors = 4;
    const doorW = innerW / doors;
    const knobs = [];
    for (let i = 0; i < doors; i++) {
      const x = -innerW / 2 + doorW * (i + 0.5);
      addTall(doorW - 0.1, 0.24, 0.08, x, SHELF_FRONT_Z + 0.04, oakMain);
      addTall(doorW - 0.62, 0.8, 0.05, x, SHELF_FRONT_Z + 0.08, oakDark);
      addTall(doorW - 0.8, 0.98, 0.05, x, SHELF_FRONT_Z + 0.11, oakCarved);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), antiqueBrass);
      knob.position.set(x + (i % 2 ? -1 : 1) * (doorW / 2 - 0.19), 0, SHELF_FRONT_Z + 0.14);
      cabinet.add(knob);
      knobs.push(knob);
    }

    const plinth = new THREE.Group();
    group.add(plinth);
    plinth.add(
      add(outerW + 0.2, 0.14, SHELF_DEPTH + 0.2, 0, PLINTH_H - 0.07, boardZ + 0.1, oakCarved),
      add(outerW + 0.44, PLINTH_H - 0.14, SHELF_DEPTH + 0.4, 0, (PLINTH_H - 0.14) / 2, boardZ + 0.2, oakMain)
    );
    const floorShadow = (w, d, opacity) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.01, boardZ + 0.2);
      plinth.add(m);
    };
    floorShadow(outerW + 6, SHELF_DEPTH + 9, 0.85);
    floorShadow(outerW + 5, SHELF_DEPTH + 3.4, 0.95);

    this._base = { cabinet, plinth, stretch, knobs };
    this._setCabinetHeight(0);
  }

  _setCabinetHeight(height) {
    const { cabinet, plinth, stretch, knobs } = this._base;
    const { tierY } = this._case;
    cabinet.visible = height > 0;
    for (const [mesh, trim] of stretch) {
      mesh.scale.y = Math.max(0.01, height - trim);
      mesh.position.y = tierY - height / 2;
    }
    for (const knob of knobs) knob.position.y = tierY - height / 2;
    plinth.position.y = tierY - height - PLINTH_H;
  }

  /**
   * Fit the bookcase between the container's top and bottom padding with its
   * plinth on the bottom edge, growing the cupboard when there is height to spare.
   */
  _frameOverview() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const style = getComputedStyle(this.container);
    const top = parseFloat(style.paddingTop) || 0;
    const foot = h - (parseFloat(style.paddingBottom) || 0);
    const room = Math.max(80, foot - top);
    const { crownY, crownW, tierY } = this._case;
    const minH = crownY - tierY + PLINTH_H;

    const halfTan = Math.tan((this._camera.fov * Math.PI) / 360);
    const scaleAt = (z) => h / (2 * halfTan * (z - SHELF_FRONT_Z));
    const scale = Math.min(scaleAt(OVERVIEW_POSE.pos[2]), (w * 0.95) / crownW, room / minH);
    const spare = Math.min(CABINET_MAX_H, room / scale - minH);
    const cabinetH = spare >= CABINET_MIN_H ? spare : 0;
    this._setCabinetHeight(cabinetH);

    const footY = tierY - cabinetH - PLINTH_H;
    const y = footY + (foot - h / 2) / scale;
    const z = SHELF_FRONT_Z + h / (2 * halfTan * scale);
    this._overview = { pos: [0, y, z], target: [0, y, OVERVIEW_POSE.target[2]] };
  }

  _buildVolumes() {
    this.items = [];
    const group = new THREE.Group();
    this.scene.add(group);
    const peekShadowTex = softShadowTexture();

    this.volumes.forEach((vol, i) => {
      const slot = this._slots[i];
      // Subtle editorial height rhythm so the row feels handcrafted, not robotic
      const h = BOOK_HEIGHT + ((i % 3) - 1) * 0.025;

      const c1 = letterColor(vol.letters[0]);
      const c2 = letterColor(vol.letters[1]);
      const label = vol.label.replace(/\s/g, '');
      const roman = ROMAN[i];
      const finish = volumeFinish(i);

      const spineMat = new THREE.MeshStandardMaterial({
        map: makeSpineTexture({
          label,
          letters: vol.letters,
          count: vol.count,
          c1,
          c2,
          roman,
          finish: finish.kind,
          baseColor: finish.color,
          lightSpine: finish.light,
        }),
        roughness: finish.roughness,
        metalness: finish.metalness,
        emissive: new THREE.Color('#d9a44e'),
        emissiveIntensity: 0,
      });
      const coverMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(finish.color),
        roughness: finish.roughness + 0.06,
        metalness: finish.metalness * 0.5,
      });
      const pages = new THREE.MeshStandardMaterial({ map: creamTexture(), roughness: 0.9 });

      // box faces: +x -x covers · +y -y page edges · +z spine · -z fore-edge
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(BOOK_THICKNESS, h, BOOK_W),
        [coverMat, coverMat, pages, coverMat, spineMat, pages]
      );
      mesh.position.y = h / 2;
      mesh.userData = { folder: vol.folder };

      // Soft cast shadow onto neighboring spines when this volume peeks out
      const peekShadowMat = new THREE.MeshBasicMaterial({
        map: peekShadowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const peekShadow = new THREE.Mesh(new THREE.PlaneGeometry(BOOK_THICKNESS * 1.9, h * 1.04), peekShadowMat);
      peekShadow.position.set(0.12, h / 2, BOOK_W / 2 - 0.16);

      const book = new THREE.Group();
      book.add(peekShadow, mesh);
      book.position.set(slot.x, slot.shelfTop, SLOT_Z - 0.55);
      group.add(book);

      vol.c1 = finish.color;
      vol.c2 = finish.color;

      const book3d = new AnimatedBook(vol, roman, this.anim, { h });
      this.scene.add(book3d.group);

      this.items.push({
        vol,
        group: book,
        mesh,
        spineMat,
        peekShadowMat,
        book3d,
        h,
        slot,
        hoverK: 0,
        hoverV: 0,
        enterDelay: 0.08 + i * 0.03,
      });
    });
  }

  // ---------------- events ----------------
  _bindEvents() {
    const el = this._renderer.domElement;
    el.style.cursor = 'default';
    el.addEventListener('pointermove', this._onMove);
    el.addEventListener('pointerleave', this._onLeave);
    el.addEventListener('pointerdown', this._onSceneEngage);
    el.addEventListener('click', this._onClick);

    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.container);

    this._onViewport = () => this.applyViewportProfile(currentSceneEnvironment(window));
    window.addEventListener('resize', this._onViewport);
    window.addEventListener('orientationchange', this._onViewport);
  }

  _pick(ev) {
    if (this._interactiveRegion) {
      const r = this._interactiveRegion;
      if (
        ev.clientX < r.left ||
        ev.clientX > r.left + r.width ||
        ev.clientY < r.top ||
        ev.clientY > r.top + r.height
      ) {
        return null;
      }
    }
    const rect = this._renderer.domElement.getBoundingClientRect();
    this._pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this._pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._pointer, this._camera);
    const meshes = this.items.filter((it) => it.group.visible).map((it) => it.mesh);
    const hits = this._raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.folder : null;
  }

  _onSceneEngage = () => {
    if (this._introRunning) this.anim.finishAll();
  };

  _onMove = (e) => {
    const rect = this._renderer.domElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._parallaxTarget = parallaxOffset(
        { x: nx, y: ny },
        { reducedMotion: this._reducedMotion, coarsePointer: this._environment.coarsePointer }
      );
    }
    if (this._pulled || this.anim.busy) {
      if (this._hover) this._setHover(null);
      return;
    }
    const folder = this._pick(e);
    if (folder) {
      clearTimeout(this._hoverHideTimer);
      this._hoverHideTimer = null;
      if (folder !== this._hover) {
        this._setHover(folder);
      }
      this._renderer.domElement.style.cursor = 'pointer';
    } else {
      this._renderer.domElement.style.cursor = 'default';
      if (this._hover && !this._cardHovered) {
        this._scheduleHoverClear(260);
      }
    }
  };

  _onLeave = () => {
    this._parallaxTarget = { yaw: 0, pitch: 0 };
    if (this._hover && !this._cardHovered) {
      this._scheduleHoverClear(260);
    }
  };

  setCardHovered(hovered) {
    this._cardHovered = Boolean(hovered);
    if (this._cardHovered) {
      clearTimeout(this._hoverHideTimer);
      this._hoverHideTimer = null;
    } else if (this._hover) {
      this._scheduleHoverClear(180);
    }
  }

  _scheduleHoverClear(delayMs) {
    clearTimeout(this._hoverHideTimer);
    this._hoverHideTimer = setTimeout(() => {
      this._hoverHideTimer = null;
      if (!this._cardHovered) this._setHover(null);
    }, delayMs);
  }

  _onClick = (e) => {
    if (this.anim.busy) {
      this.anim.finishAll();
      return;
    }
    if (this._pulled) return;
    const folder = this._pick(e);
    if (folder && this.hooks.onSelectVolume) this.hooks.onSelectVolume(folder);
  };

  _setHover(folder) {
    clearTimeout(this._hoverHideTimer);
    this._hoverHideTimer = null;
    this._hover = folder;
    this._emitHover();
  }

  _emitHover() {
    if (!this.hooks.onHoverVolume) return;
    const state = nextVolumeCardState({
      folder: this._hover,
      animating: this.anim.busy,
      pulled: Boolean(this._pulled),
      paused: !this._active,
    });
    if (state === 'hide') this.hooks.onHoverVolume(null);
    else {
      this.hooks.onHoverVolume({
        folder: this._hover,
        point: this.screenPointOf(this._hover),
        anchor: this.screenTopPointOf(this._hover),
      });
    }
  }

  // ---------------- camera ----------------
  _poseFor(pose) {
    const aspect = this._camera.aspect || 1.6;
    if (pose === OVERVIEW_POSE) return this._overview || pose;
    const k = aspect >= 1.55 ? 1 : Math.min(1.24, 1.32 / aspect);
    if (k === 1) return pose;
    const pos = new THREE.Vector3(...pose.pos);
    const target = new THREE.Vector3(...pose.target);
    pos.sub(target).multiplyScalar(k).add(target);
    return { pos: pos.toArray(), target: pose.target };
  }

  _camTo(pose, dur) {
    const framed = this._poseFor(pose);
    const pos0 = this._camera.position.clone();
    const tgt0 = this._camTarget.clone();
    const pos1 = new THREE.Vector3(...framed.pos);
    const tgt1 = new THREE.Vector3(...framed.target);
    return this.anim.add(
      dur,
      (k) => {
        this._camBasePos.lerpVectors(pos0, pos1, k);
        this._camera.position.copy(this._camBasePos);
        this._camTarget.lerpVectors(tgt0, tgt1, k);
        this._camera.lookAt(this._camTarget);
      },
      easeInOutCubic
    );
  }

  _focusPose(item) {
    return {
      pos: [item.slot.x * 0.42, 0.08, 11.2],
      target: [item.slot.x * 0.65, item.slot.shelfTop + item.h / 2, -0.5],
    };
  }

  _anchor() {
    return {
      pos: new THREE.Vector3(0, -0.05, 2.5),
      rotX: -0.14,
    };
  }

  // ---------------- the ritual ----------------
  /** Glide to the shelf, slide the volume out, fly it to the desk, and open it. */
  async pullOutBook(folder) {
    const item = this.items.find((it) => it.vol.folder === folder);
    if (!item || this._pulled) return;
    const ritual = ++this._ritual;
    const stale = () => ritual !== this._ritual;

    this._pulled = item;
    this._cardHovered = false;
    this._setHover(null);

    await this._intro;
    if (stale()) return;

    if (this._reducedMotion) {
      item.book3d.snapOpen(this._anchor());
      item.group.visible = false;
      await this._camTo(READING_POSE, 0);
      return;
    }

    item.book3d.poseAtShelf(item.slot);
    item.group.visible = false;

    await this._camTo(this._focusPose(item), 0.75);
    if (stale()) return;
    await item.book3d.slideOut();
    if (stale()) return;
    await Promise.all([
      item.book3d.flyToDesk(this._anchor()),
      this._camTo(READING_POSE, 0.95),
    ]);
    if (stale()) return;
    await item.book3d.open();
  }

  /** Close the book, fly it back to the shelf, and slide it into its slot. */
  async returnBook() {
    const item = this._pulled;
    if (!item) return;
    const ritual = ++this._ritual;
    const stale = () => ritual !== this._ritual;
    this._pulled = null;

    const slotPose = {
      pos: new THREE.Vector3(item.slot.x, item.slot.shelfTop + item.h / 2, item.slot.z + SLIDE),
    };

    if (this._reducedMotion) {
      item.book3d.group.visible = false;
      item.group.visible = true;
      await this._camTo(OVERVIEW_POSE, 0);
      return;
    }

    await item.book3d.close();
    if (stale()) return;
    await Promise.all([
      item.book3d.flyBack(slotPose),
      this._camTo(OVERVIEW_POSE, 0.95),
    ]);
    if (stale()) return;
    await item.book3d.slideIn();
    if (stale()) return;
    item.book3d.group.visible = false;
    item.group.position.z = item.slot.z;
    item.group.visible = true;
  }

  overview() {
    return this._camTo(OVERVIEW_POSE, 0.9);
  }

  screenPointOf(folder) {
    const item = this.items.find((it) => it.vol.folder === folder);
    if (!item) return null;
    const v = new THREE.Vector3();
    item.mesh.getWorldPosition(v);
    v.project(this._camera);
    const rect = this._renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
      visible: v.z < 1,
    };
  }

  /** Project a volume's spine top (x, y) and foot (bottom) for placing the hover plaque clear of the books. */
  screenTopPointOf(folder) {
    const item = this.items.find((it) => it.vol.folder === folder);
    if (!item) return null;
    const v = new THREE.Vector3();
    item.mesh.getWorldPosition(v);
    const foot = new THREE.Vector3(v.x, v.y - item.h / 2, v.z + BOOK_W / 2).project(this._camera);
    v.y += item.h / 2 + 0.06;
    v.project(this._camera);
    const rect = this._renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
      bottom: rect.top + ((1 - foot.y) / 2) * rect.height,
      visible: v.z < 1,
    };
  }

  _fitCamera() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    this._camera.aspect = aspect;
    const BASE_ASPECT = 1.6;
    const BASE_FOV = 36;
    let fov = BASE_FOV;
    if (aspect < BASE_ASPECT) {
      const vHalf = Math.atan(Math.tan((BASE_FOV * Math.PI) / 360) * (BASE_ASPECT / aspect));
      fov = Math.min(84, (vHalf * 360) / Math.PI);
    }
    this._camera.fov = fov;
    this._camera.updateProjectionMatrix();
    this._frameOverview();
  }

  _resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this._fitCamera();
    this._renderer.setSize(w, h);

    if (!this._pulled && !this.anim.busy) {
      const framed = this._poseFor(OVERVIEW_POSE);
      this._camBasePos.set(...framed.pos);
      this._camTarget.set(...framed.target);
    }
  }

  applyViewportProfile(environment) {
    const quality = selectSceneProfile(environment);
    this.quality = quality;
    this._environment = environment;
    this._reducedMotion = environment.reducedMotion;
    if (this._reducedMotion || environment.coarsePointer) {
      this._parallaxTarget = { yaw: 0, pitch: 0 };
    }
    this._renderer.setPixelRatio(Math.min(environment.devicePixelRatio || 1, quality.maxPixelRatio));
  }

  setInteractiveRegion(rect) {
    this._interactiveRegion = rect || null;
  }

  setReducedMotion(reduced) {
    this._reducedMotion = Boolean(reduced);
    this._environment.reducedMotion = this._reducedMotion;
    if (this._reducedMotion) {
      this.quality = { ...this.quality, idleMotion: false };
      this._parallaxTarget = { yaw: 0, pitch: 0 };
      this._parallax = { yaw: 0, pitch: 0 };
      this.anim.finishAll();
      this._introRunning = false;
    } else {
      this.quality = selectSceneProfile(this._environment);
    }
  }

  // ---------------- loop ----------------
  _animate = () => {
    requestAnimationFrame(this._animate);
    if (!this._active) {
      this._clock.getDelta();
      return;
    }
    const dt = Math.min(this._clock.getDelta(), 0.05);
    this._elapsed += dt;
    const t = this._elapsed;

    this.anim.tick(dt);

    for (const it of this.items) {
      const p = this._reducedMotion ? 1 : THREE.MathUtils.clamp((t - it.enterDelay) / 0.55, 0, 1);
      const ease = easeOutCubic(p);

      const hoverTarget = it.vol.folder === this._hover && !this._pulled ? 1 : 0;
      if (this._reducedMotion) {
        it.hoverK = hoverTarget;
        it.hoverV = 0;
      } else {
        const next = springStep(it.hoverK, it.hoverV, hoverTarget, dt, { stiffness: 190, damping: 21 });
        it.hoverK = next.x;
        it.hoverV = next.v;
      }

      if (it.group.visible) {
        const pulled = this._pulled === it;
        if (!pulled) {
          const hk = Math.max(0, it.hoverK);
          it.group.position.z = it.slot.z - 0.55 * (1 - ease) + it.hoverK * HOVER_PEEK_DISTANCE;
          it.group.position.y = it.slot.shelfTop + hk * 0.045;
          it.group.rotation.x = hk * 0.045;
          it.group.rotation.z = hk * 0.018;
          it.spineMat.emissiveIntensity = hk * 0.11;
          if (it.peekShadowMat) {
            it.peekShadowMat.opacity = Math.min(1, hk) * 0.48;
          }
        }
      }
    }

    if (!this.anim.busy) {
      const targetYaw = this._pulled || this._reducedMotion ? 0 : this._parallaxTarget.yaw;
      const targetPitch = this._pulled || this._reducedMotion ? 0 : this._parallaxTarget.pitch;
      const damp = 1 - Math.exp(-7.5 * dt);
      this._parallax.yaw += (targetYaw - this._parallax.yaw) * damp;
      this._parallax.pitch += (targetPitch - this._parallax.pitch) * damp;

      const offset = this._camBasePos.clone().sub(this._camTarget);
      const radius = offset.length();
      const baseYaw = Math.atan2(offset.x, offset.z);
      const basePitch = Math.asin(THREE.MathUtils.clamp(offset.y / Math.max(radius, 0.001), -0.95, 0.95));
      const yaw = baseYaw + this._parallax.yaw;
      const pitch = THREE.MathUtils.clamp(basePitch + this._parallax.pitch, -0.45, 0.65);

      this._camera.position.set(
        this._camTarget.x + Math.sin(yaw) * Math.cos(pitch) * radius,
        this._camTarget.y + Math.sin(pitch) * radius,
        this._camTarget.z + Math.cos(yaw) * Math.cos(pitch) * radius
      );
      this._camera.lookAt(this._camTarget);
    }

    if (this._hover) this._emitHover();
    this._renderer.render(this.scene, this._camera);
  };

  pause() {
    this._active = false;
    this._emitHover();
    this._renderer.domElement.style.pointerEvents = 'none';
  }

  resume() {
    this._active = true;
    this._renderer.domElement.style.pointerEvents = '';
    this._clock.getDelta();
    this._emitHover();
  }

  dispose() {
    this._ro && this._ro.disconnect();
    window.removeEventListener('resize', this._onViewport);
    window.removeEventListener('orientationchange', this._onViewport);
    this._setHover(null);
    const el = this._renderer.domElement;
    el.removeEventListener('pointermove', this._onMove);
    el.removeEventListener('pointerleave', this._onLeave);
    el.removeEventListener('pointerdown', this._onSceneEngage);
    el.removeEventListener('click', this._onClick);
    this._renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
