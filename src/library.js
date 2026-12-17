// Library — the 3D reading room: bookshelf wall, filler books, reading desk,
// lighting, dust, camera choreography and the pull-out / put-back ritual.
import * as THREE from 'three';
import { letterColor, volumeFinish } from './palette.js';
import { TweenRunner, easeInOutCubic, easeOutCubic, lerp, springStep } from './anim.js';
import { makeSpineTexture, fillerSpineTexture, creamTexture, woodTexture, softShadowTexture, makeCanvas } from './textures.js';
import { AnimatedBook, W as BOOK_W, SLIDE } from './book3d.js';
import { currentSceneEnvironment, parallaxOffset, selectSceneProfile } from './scene-quality.js';
import { nextVolumeCardState } from './volume-card.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'];

// --- room layout constants ---
const SHELF_FRONT = -4.5; // front face of the shelf boards
const SLOT_Z = SHELF_FRONT - 0.06 - BOOK_W / 2; // book centre while on the shelf
const ROW_BOTTOM = 0.62; // plinth top — volumes O–P … Y–Z
const ROW_TOP = 3.7; // middle board top — volumes A–B … M–N
const TOP_ROW_COUNT = 7;
// volumes stand in alphabetical order but spread across the whole shelf wall,
// with filler books between them — a real library never clusters them together
const SLOT_X_MIN = -11.4;
const SLOT_X_MAX = 11.4;
const SHELF_X_MIN = -13.1;
const SHELF_X_MAX = 13.1;

const DESK_TOP = 1.32;
const LECTERN_TILT = -0.35;

const OVERVIEW_POSE = { pos: [0, 3.65, 13.0], target: [0, 3.45, -4.8] };
const READING_POSE = { pos: [0, 3.05, 7.7], target: [0, 2.3, 2.6] };
const HOVER_PEEK_DISTANCE = BOOK_W * 0.19; // ~19% forward slide on hover

const FILLER_COLORS = [
  '#6b3f2e', '#2e4a3a', '#3a3f6b', '#6b5a2e', '#5a2e4a',
  '#4a4a52', '#7a4a2e', '#2e3a4a', '#503018', '#39504a',
];

// faux scholarly titles for the filler-book spines
const FILLER_TITLES = [
  'Principia', 'Ars Combinatoria', 'The Analytical Engine', 'On the Nature of Signals',
  'Gradient Arts', 'Logica Machinalis', 'De Computis', 'Harmonics of Thought',
  'The Calculus of Ideas', 'Syntactic Structures', 'Cybernetica', 'Morphic Fields',
  'A Treatise on Tokens', 'The Engines of Reason', 'Weights & Measures', 'On Learning',
  'The Grammar of Machines', 'Entropy & Order', 'Machina Sapiens', 'The Pattern Makers',
  'Codex Mathematica', 'The Silent Archive', 'Fragments on Mind', 'Opticks & Axioms',
  'The Turing Lectures', 'Bayesian Meditations', 'The Loom of Language', 'Annotations',
];

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Library {
  constructor(container, volumes, hooks = {}) {
    this.container = container;
    this.hooks = hooks;
    this.volumes = volumes;
    this.anim = new TweenRunner();
    this._environment = currentSceneEnvironment(window);
    this.quality = selectSceneProfile(this._environment);

    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this._renderer.setPixelRatio(Math.min(this._environment.devicePixelRatio, this.quality.maxPixelRatio));
    this._renderer.setSize(container.clientWidth, container.clientHeight);
    this._renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this._renderer.toneMappingExposure = 1.15;
    container.appendChild(this._renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#120c08');
    this.scene.fog = new THREE.Fog('#120c08', 18, 48);

    this._buildLights();
    this._buildRoom();
    this._slots = this._computeSlots(); // shelf position of every volume
    this._buildShelfWall();
    this._buildVolumes();
    this._buildDesk();
    this._buildDust();
    this._buildBackglow();

    this._camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      200
    );
    const initialPose = this._poseFor(OVERVIEW_POSE);
    this._camBasePos = new THREE.Vector3(...initialPose.pos);
    this._camTarget = new THREE.Vector3(...initialPose.target);
    this._camera.position.set(0, 4.35, initialPose.pos[2] + 3.2);
    this._camera.lookAt(this._camTarget);

    // Subtle damped cursor parallax (replaces free drag-to-orbit)
    this._parallaxTarget = { yaw: 0, pitch: 0 };
    this._parallax = { yaw: 0, pitch: 0 };

    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    this._hover = null;
    this._pulled = null; // item currently on the desk
    this._ritual = 0; // increments to cancel stale async sequences
    this._reducedMotion = this._environment.reducedMotion;

    this._clock = new THREE.Clock();
    this._elapsed = 0;
    this._active = true;

    this._bindEvents();
    this._animate();

    // Gentle architectural settle-in (skipped when reduced motion is preferred)
    if (this._reducedMotion) {
      this._camera.position.copy(this._camBasePos);
      this._camera.lookAt(this._camTarget);
      this._introRunning = false;
      this._intro = Promise.resolve();
    } else {
      this._introRunning = true;
      this._intro = this.anim
        .delay(0.15)
        .then(() => this._camTo(OVERVIEW_POSE, 1.1))
        .then(() => (this._introRunning = false));
    }
  }

  // ---------------- construction ----------------
  _buildLights() {
    this.scene.add(new THREE.HemisphereLight('#fff2dc', '#2d1d14', 0.92));

    const key = new THREE.SpotLight('#ffe0b0', 240, 52, 0.64, 0.58, 1.35);
    key.position.set(4.5, 11.2, 7.2);
    key.target.position.set(0, 3.3, -5);
    this.scene.add(key, key.target);

    // Studio rim light from upper-left to catch embossed gold foil & spine edges
    const rim = new THREE.DirectionalLight('#b79bff', 0.72);
    rim.position.set(-10, 8.5, -1.5);
    this.scene.add(rim);

    // Warm architectural counter-rim from upper-right
    const warmRim = new THREE.DirectionalLight('#ffcf91', 0.45);
    warmRim.position.set(11, 7.5, 2.5);
    this.scene.add(warmRim);

    const fill = new THREE.DirectionalLight('#ffd9ad', 0.46);
    fill.position.set(0, 4.2, 13);
    this.scene.add(fill);

    // wall sconces
    this._sconces = [];
    for (const x of [-11.6, 11.6]) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 16, 12),
        new THREE.MeshBasicMaterial({ color: '#ffcf9a' })
      );
      bulb.position.set(x, 4.7, -4.15);
      this.scene.add(bulb);
      const pt = new THREE.PointLight('#ffb46a', 18, 14, 1.75);
      pt.position.copy(bulb.position).z += 0.3;
      this.scene.add(pt);
      this._sconces.push(pt);
    }
  }

  _buildRoom() {
    const floorTex = woodTexture({ base: '#33241a', plank: 96, horizontal: false });
    floorTex.repeat.set(5, 3.2);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 50),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 8);
    this.scene.add(floor);

    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 24),
      new THREE.MeshStandardMaterial({ color: '#161009', roughness: 1 })
    );
    wall.position.set(0, 8, -6.7);
    this.scene.add(wall);

    // rug under the desk
    const rug = new THREE.Mesh(
      new THREE.CircleGeometry(4.8, 64),
      new THREE.MeshStandardMaterial({ color: '#43222e', roughness: 1 })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.012, 3.4);
    this.scene.add(rug);
    const rugRing = new THREE.Mesh(
      new THREE.RingGeometry(4.45, 4.8, 64),
      new THREE.MeshStandardMaterial({ color: '#8a6a3a', roughness: 0.9 })
    );
    rugRing.rotation.x = -Math.PI / 2;
    rugRing.position.set(0, 0.014, 3.4);
    this.scene.add(rugRing);
  }

  _buildShelfWall() {
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture({ base: '#543925' }), roughness: 0.7 });
    const woodDark = new THREE.MeshStandardMaterial({ color: '#2d1d13', roughness: 0.88 });
    const group = new THREE.Group();
    this.scene.add(group);

    const add = (w, h, d, x, y, z, mat = wood) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    };

    const boardZ = SHELF_FRONT - 1.95 / 2 + 0.02;
    add(27, ROW_BOTTOM, 1.95, 0, ROW_BOTTOM / 2, boardZ); // plinth
    add(27, 0.18, 1.95, 0, ROW_TOP - 0.09, boardZ); // middle board
    add(27.6, 0.3, 2.15, 0, 6.92, boardZ + 0.05); // cornice
    add(0.28, 6.9, 1.95, -13.5, 3.45, boardZ); // sides
    add(0.28, 6.9, 1.95, 13.5, 3.45, boardZ);
    add(27, 6.9, 0.12, 0, 3.45, -6.33, woodDark); // back panel

    // Subtle baked contact shadows under the walnut plinth and shelf overhangs
    const shadowTex = softShadowTexture();
    const plinthShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(29.5, 3.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false })
    );
    plinthShadow.rotation.x = -Math.PI / 2;
    plinthShadow.position.set(0, 0.015, SHELF_FRONT + 0.35);
    group.add(plinthShadow);

    const shelfAoMat = new THREE.MeshBasicMaterial({
      color: '#080503',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (const y of [ROW_TOP - 0.2, 6.74]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(26.8, 0.28), shelfAoMat);
      strip.position.set(0, y, SHELF_FRONT - 0.02);
      group.add(strip);
    }

    this._buildFillers();
  }

  /** Shelf position of every volume: alphabetical, spread across the row. */
  _computeSlots() {
    const topCount = Math.min(TOP_ROW_COUNT, this.volumes.length);
    return this.volumes.map((vol, i) => {
      const topRow = i < topCount;
      const rowIndex = topRow ? i : i - topCount;
      const rowCount = topRow ? topCount : this.volumes.length - topCount;
      const x =
        rowCount === 1 ? 0 : SLOT_X_MIN + (rowIndex / (rowCount - 1)) * (SLOT_X_MAX - SLOT_X_MIN);
      return { x, shelfTop: topRow ? ROW_TOP : ROW_BOTTOM, z: SLOT_Z };
    });
  }

  _buildFillers() {
    const rand = mulberry32(42);
    const simplified = this.quality.simplifiedFillers;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const group = new THREE.Group();
    this.scene.add(group);

    // shared materials: cream page edges + one plain cover per colour
    const pages = new THREE.MeshStandardMaterial({ map: creamTexture(), roughness: 0.9 });
    const cover = {};
    for (const col of FILLER_COLORS) {
      cover[col] = new THREE.MeshStandardMaterial({ color: col, roughness: 0.82 });
    }

    // a few titled spine variants per colour — upright, and flat for stacks
    const spine = {};
    const spineFlat = {};
    const variants = simplified ? 1 : 3;
    for (const col of FILLER_COLORS) {
      spine[col] = [];
      spineFlat[col] = [];
      for (let i = 0; i < variants; i++) {
        spine[col].push(
          new THREE.MeshStandardMaterial({
            map: fillerSpineTexture({
              base: col,
              title: FILLER_TITLES[Math.floor(rand() * FILLER_TITLES.length)],
              rand,
            }),
            roughness: 0.72,
          })
        );
        spineFlat[col].push(
          new THREE.MeshStandardMaterial({
            map: fillerSpineTexture({
              base: col,
              title: FILLER_TITLES[Math.floor(rand() * FILLER_TITLES.length)],
              horizontal: true,
              rand,
            }),
            roughness: 0.72,
          })
        );
      }
    }
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    const fillRow = (shelfTop, keepOuts) => {
      let x = SHELF_X_MIN;
      while (x < SHELF_X_MAX - 0.4) {
        const blocked = (w) => keepOuts.find(([a, b]) => x + w > a - 0.05 && x < b + 0.05);

        // occasionally lay a small stack of flat books instead of upright ones
        if (!simplified && rand() < 0.1) {
          const w = 0.95 + rand() * 0.3;
          if (!blocked(w) && x + w < SHELF_X_MAX - 0.3) {
            let y = shelfTop;
            const n = 2 + Math.floor(rand() * 3);
            for (let i = 0; i < n; i++) {
              const col = FILLER_COLORS[Math.floor(rand() * FILLER_COLORS.length)];
              const th = 0.16 + rand() * 0.1;
              const mesh = new THREE.Mesh(geo, [pages, pages, cover[col], cover[col], pick(spineFlat[col]), pages]);
              mesh.scale.set(w - rand() * 0.12, th, 1.3 + rand() * 0.2);
              mesh.position.set(x + w / 2 + (rand() - 0.5) * 0.06, y, SLOT_Z + (rand() - 0.5) * 0.1);
              mesh.rotation.y = (rand() - 0.5) * 0.14;
              group.add(mesh);
              y += th + 0.005;
            }
            x += w + 0.06 + rand() * 0.14;
            continue;
          }
        }

        const t = 0.38 + rand() * 0.5;
        const hit = blocked(t);
        if (hit) {
          x = hit[1] + 0.05 + rand() * 0.1;
          continue;
        }
        if (x + t > SHELF_X_MAX) break;
        const h = 1.7 + rand() * 1.2;
        const d = 1.45 + rand() * 0.25;
        const col = FILLER_COLORS[Math.floor(rand() * FILLER_COLORS.length)];
        const mesh = new THREE.Mesh(geo, [cover[col], cover[col], pages, cover[col], pick(spine[col]), pages]);
        mesh.scale.set(t, h, d);
        mesh.position.set(x + t / 2, shelfTop, SLOT_Z + (rand() - 0.5) * 0.1);
        if (rand() < 0.14) mesh.rotation.z = (rand() - 0.5) * 0.1; // gently leaning
        group.add(mesh);
        x += t + 0.02 + rand() * 0.1;
        if (rand() < 0.06) x += 0.25 + rand() * 0.5; // breathing gap, like a real shelf
      }
    };

    // fill the shelf wall around the volumes' slots, never over them
    const keepOut = (row) =>
      this._slots
        .filter((s) => s.shelfTop === row)
        .map((s) => [s.x - 0.62, s.x + 0.62])
        .sort((a, b) => a[0] - b[0]);
    fillRow(ROW_TOP, keepOut(ROW_TOP));
    fillRow(ROW_BOTTOM, keepOut(ROW_BOTTOM));
  }

  _buildVolumes() {
    this.items = [];
    const group = new THREE.Group();
    this.scene.add(group);
    const peekShadowTex = softShadowTexture();

    this.volumes.forEach((vol, i) => {
      const slot = this._slots[i];
      const h = 2.3 + Math.min(vol.count, 8) * 0.06 + (i % 3) * 0.06;

      const c1 = letterColor(vol.letters[0]);
      const c2 = letterColor(vol.letters[1]);
      const label = vol.label.replace(/\s/g, '');
      const roman = ROMAN[i];
      const finish = volumeFinish(i);

      const spineMat = new THREE.MeshStandardMaterial({
        map: makeSpineTexture({ label, letters: vol.letters, count: vol.count, c1, c2, roman, finish: finish.kind }),
        roughness: finish.roughness,
        metalness: finish.metalness,
        emissive: new THREE.Color(c1),
        emissiveIntensity: 0,
      });
      const leather = new THREE.MeshStandardMaterial({
        color: new THREE.Color(c1).lerp(new THREE.Color(c2), 0.5).multiplyScalar(0.32),
        roughness: finish.roughness + 0.08,
        metalness: finish.metalness * 0.5,
      });
      const pages = new THREE.MeshStandardMaterial({ map: creamTexture(), roughness: 0.9 });

      // box faces: +x -x covers · +y -y page edges · +z spine · -z fore-edge
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, h, BOOK_W),
        [leather, leather, pages, leather, spineMat, pages]
      );
      mesh.position.y = h / 2;
      mesh.userData = { folder: vol.folder };

      // Soft shadow cast onto adjacent spines when the volume slides forward
      const peekShadowMat = new THREE.MeshBasicMaterial({
        map: peekShadowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const peekShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.55, h * 1.04), peekShadowMat);
      peekShadow.position.set(0.08, h / 2, BOOK_W / 2 - 0.14);

      const book = new THREE.Group();
      book.add(peekShadow, mesh);
      book.position.set(slot.x, slot.shelfTop, SLOT_Z - 0.9); // starts recessed, slides in on load
      group.add(book);

      vol.c1 = c1;
      vol.c2 = c2;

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
        enterDelay: 0.25 + i * 0.045,
      });
    });
  }

  _buildDesk() {
    const wood = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#3a2818', plank: 84 }),
      roughness: 0.6,
    });
    const desk = new THREE.Group();
    this.scene.add(desk);

    const top = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 3.4), wood);
    top.position.set(0, DESK_TOP - 0.08, 2.7);
    desk.add(top);
    for (const lx of [-2.45, 2.45]) {
      for (const lz of [1.3, 4.1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, DESK_TOP - 0.16, 0.26), wood);
        leg.position.set(lx, (DESK_TOP - 0.16) / 2, lz);
        desk.add(leg);
      }
    }

    // lectern the pulled book rests on
    const slope = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.07, 1.85), wood);
    slope.position.set(0, 1.52, 2.2);
    slope.rotation.x = LECTERN_TILT;
    desk.add(slope);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 0.1), wood);
    lip.position.set(0, 1.36, 3.06);
    desk.add(lip);
    for (const sx of [-1.1, 1.1]) {
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.35, 1.5), wood);
      wedge.position.set(sx, 1.42, 2.25);
      wedge.rotation.x = LECTERN_TILT;
      desk.add(wedge);
    }

    // soft shadow + gold ring that appear under the pulled book
    this._deskShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 2.8),
      new THREE.MeshBasicMaterial({
        map: softShadowTexture(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    this._deskShadow.rotation.x = -Math.PI / 2;
    this._deskShadow.position.set(0, DESK_TOP + 0.006, 2.75);
    this.scene.add(this._deskShadow);

    this._deskRing = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.45, 48),
      new THREE.MeshBasicMaterial({
        color: '#e6b45c',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this._deskRing.rotation.x = -Math.PI / 2;
    this._deskRing.position.set(0, DESK_TOP + 0.009, 2.75);
    this.scene.add(this._deskRing);
  }

  _buildDust() {
    const count = this.quality.dustCount;
    this._dustFull = count;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 32;
      pos[i * 3 + 1] = 0.2 + Math.random() * 8;
      pos[i * 3 + 2] = -6 + Math.random() * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e8c98a',
      size: 0.05,
      transparent: true,
      opacity: this.quality.name === 'high' ? 0.38 : 0.28,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    this.scene.add(pts);
    this._dust = { pts, geo };
  }

  _buildBackglow() {
    const { c, ctx } = makeCanvas(256, 256);
    const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,170,80,0.22)');
    g.addColorStop(0.5, 'rgba(200,120,50,0.09)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sprite.scale.set(38, 16, 1);
    sprite.position.set(0, 4.2, -6.2);
    this.scene.add(sprite);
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

    // Live quality/profile updates on rotation and resize, without a new renderer.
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
    if (folder !== this._hover) {
      this._setHover(folder);
      this._renderer.domElement.style.cursor = folder ? 'pointer' : 'default';
    }
  };

  _onLeave = () => {
    this._parallaxTarget = { yaw: 0, pitch: 0 };
    this._setHover(null);
  };

  _onClick = (e) => {
    // a click during an animation fast-forwards it instead of picking
    if (this.anim.busy) {
      this.anim.finishAll();
      return;
    }
    if (this._pulled) return;
    const folder = this._pick(e);
    if (folder && this.hooks.onSelectVolume) this.hooks.onSelectVolume(folder);
  };

  _setHover(folder) {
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
    else this.hooks.onHoverVolume({ folder: this._hover, point: this.screenPointOf(this._hover) });
  }

  // ---------------- camera ----------------
  /**
   * Pull a pose back on narrow / portrait screens so the whole shelf wall still
   * reads instead of being cropped at the sides.
   */
  _poseFor(pose) {
    const aspect = this._camera.aspect || 1.6;
    const k = aspect >= 1.5 ? 1 : Math.min(1.7, 1.5 / aspect);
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
    return this.anim
      .add(dur, (k) => {
        this._camBasePos.lerpVectors(pos0, pos1, k);
        this._camera.position.copy(this._camBasePos);
        this._camTarget.lerpVectors(tgt0, tgt1, k);
        this._camera.lookAt(this._camTarget);
      }, easeInOutCubic);
  }

  _focusPose(item) {
    return {
      pos: [item.slot.x * 0.5, 3.4, 8.8],
      target: [item.slot.x * 0.75, item.slot.shelfTop + item.h / 2, -5.0],
    };
  }

  _anchor(item) {
    // centre of the book standing on the lectern, leaning back
    const cos = Math.cos(LECTERN_TILT);
    const sin = Math.sin(LECTERN_TILT);
    return {
      pos: new THREE.Vector3(0, DESK_TOP + 0.03 + cos * (item.h / 2), 3.02 + sin * (item.h / 2)),
      rotX: LECTERN_TILT,
    };
  }

  _fadeDeskProps(shadowOpacity) {
    const s0 = this._deskShadow.material.opacity;
    return this.anim.add(0.3, (k) => {
      this._deskShadow.material.opacity = lerp(s0, shadowOpacity, k);
    }, easeOutCubic);
  }

  // ---------------- the ritual ----------------
  /** 4-stage pull-and-open: slide clear (150ms) -> glide to desk (300ms) -> hinge open (250ms) -> DOM handoff. */
  async pullOutBook(folder) {
    const item = this.items.find((it) => it.vol.folder === folder);
    if (!item || this._pulled) return;
    const ritual = ++this._ritual;
    const stale = () => ritual !== this._ritual;

    this._pulled = item;
    this._setHover(null);

    await this._intro; // never fight the opening dolly for the camera
    if (stale()) return;

    if (this._reducedMotion) {
      item.book3d.snapOpen(this._anchor(item));
      item.group.visible = false;
      this._deskShadow.material.opacity = 0.55;
      await this._camTo(READING_POSE, 0);
      return;
    }

    item.book3d.poseAtShelf(item.slot);
    item.group.visible = false;

    // 0–150ms: volume slides completely clear of its shelf slot
    await item.book3d.slideOut();
    if (stale()) return;
    // 150–450ms: rotate spine-first -> cover-first and glide onto desk as shelf softens
    await Promise.all([
      item.book3d.flyToDesk(this._anchor(item)),
      this._camTo(READING_POSE, 0.3),
      this._fadeDeskProps(0.55),
    ]);
    if (stale()) return;
    // 450–700ms: front cover hinges open with spring momentum
    await item.book3d.open();
  }

  /** Reverse sequence: close cover -> rotate & glide back -> slide into slot. */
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
      this._deskShadow.material.opacity = 0;
      await this._camTo(OVERVIEW_POSE, 0);
      return;
    }

    await item.book3d.close();
    if (stale()) return;
    await Promise.all([
      item.book3d.flyBack(slotPose),
      this._camTo(OVERVIEW_POSE, 0.3),
      this._fadeDeskProps(0),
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

  /** Project a volume's screen-space centre (CSS pixels). */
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

  _resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    this._camera.aspect = aspect;
    // On narrow (portrait / phone) screens widen the vertical FOV so the shelf
    // is not clipped at the sides.
    const BASE_ASPECT = 1.6;
    const BASE_FOV = 45;
    let fov = BASE_FOV;
    if (aspect < BASE_ASPECT) {
      const vHalf = Math.atan(Math.tan((BASE_FOV * Math.PI) / 360) * (BASE_ASPECT / aspect));
      fov = Math.min(68, (vHalf * 360) / Math.PI);
    }
    this._camera.fov = fov;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(w, h);

    if (!this._pulled && !this.anim.busy) {
      const framed = this._poseFor(OVERVIEW_POSE);
      this._camBasePos.set(...framed.pos);
      this._camTarget.set(...framed.target);
    }
  }

  /**
   * Live, non-structural quality update for orientation/resize changes: pixel
   * ratio, dust visibility/count, and idle motion. Never rebuilds the renderer
   * or geometry.
   */
  applyViewportProfile(environment) {
    const quality = selectSceneProfile(environment);
    this.quality = quality;
    this._environment = environment;
    this._reducedMotion = environment.reducedMotion;
    if (this._reducedMotion || environment.coarsePointer) {
      this._parallaxTarget = { yaw: 0, pitch: 0 };
    }

    this._renderer.setPixelRatio(Math.min(environment.devicePixelRatio || 1, quality.maxPixelRatio));

    if (this._dust) {
      this._dust.geo.setDrawRange(0, Math.min(quality.dustCount, this._dustFull || quality.dustCount));
      this._dust.pts.material.opacity =
        quality.name === 'high' ? 0.38 : quality.name === 'balanced' ? 0.28 : 0.16;
    }
  }

  /** Constrain volume hover/selection to a screen rect (mobile header); null restores. */
  setInteractiveRegion(rect) {
    this._interactiveRegion = rect || null;
  }

  /**
   * Live reduced-motion toggle. Turning it on finishes active tweens, disables
   * idle sway & parallax, and skips the intro; turning it off restores eligible
   * motion without replaying the intro.
   */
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
      // entrance: volumes slide into the shelf, staggered
      const p = this._reducedMotion ? 1 : THREE.MathUtils.clamp((t - it.enterDelay) / 0.65, 0, 1);
      const ease = 1 - Math.pow(1 - p, 3);

      // damped spring hover-peek (volume slides forward ~19% and casts shadow)
      const hoverTarget = it.vol.folder === this._hover && !this._pulled ? 1 : 0;
      if (this._reducedMotion) {
        it.hoverK = hoverTarget;
        it.hoverV = 0;
      } else {
        const next = springStep(it.hoverK, it.hoverV, hoverTarget, dt, { stiffness: 185, damping: 21 });
        it.hoverK = next.x;
        it.hoverV = next.v;
      }

      if (it.group.visible) {
        const pulled = this._pulled === it;
        if (!pulled) {
          it.group.position.z = it.slot.z - 0.9 * (1 - ease) + it.hoverK * HOVER_PEEK_DISTANCE;
          it.spineMat.emissiveIntensity = Math.max(0, it.hoverK) * 0.34;
          if (it.peekShadowMat) {
            it.peekShadowMat.opacity = Math.max(0, Math.min(1, it.hoverK)) * 0.55;
          }
        }
      }
    }

    // sconce flicker
    this._sconces.forEach((pt, i) => {
      pt.intensity = 18 + Math.sin(t * 7 + i * 2.3) * 0.8 + Math.sin(t * 13 + i) * 0.4;
    });

    // gold ring pulse while a book is on the desk
    const ringTarget = this._pulled ? 0.42 + 0.16 * Math.sin(t * 2.6) : 0;
    this._deskRing.material.opacity += (ringTarget - this._deskRing.material.opacity) * 0.1;
    this._deskRing.rotation.z += dt * 0.25;

    // dust drift
    if (this._dust && !this._reducedMotion) {
      const pos = this._dust.geo.attributes.position;
      const arr = pos.array;
      for (let i = 0; i < arr.length / 3; i += 2) {
        arr[i * 3 + 1] += dt * 0.02;
        if (arr[i * 3 + 1] > 8) arr[i * 3 + 1] = 0.2;
      }
      pos.needsUpdate = true;
    }

    // Locked front-stage camera with subtle damped cursor parallax (±3deg max)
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
