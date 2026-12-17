// Library — the sunlit gallery 3D bookshelf: a single recessed walnut
// shadow-box holding all alphabetical volumes side-by-side in heritage
// leather & bookcloth linen bindings, with damped ±3deg cursor parallax,
// spring hover-peek physics, and the 4-stage pull-and-open ritual.
import * as THREE from 'three';
import { letterColor, volumeFinish } from './palette.js';
import { TweenRunner, easeInOutCubic, easeOutCubic, springStep } from './anim.js';
import { makeSpineTexture, creamTexture, woodTexture, softShadowTexture } from './textures.js';
import { AnimatedBook, W as BOOK_W, SLIDE } from './book3d.js';
import { currentSceneEnvironment, parallaxOffset, selectSceneProfile } from './scene-quality.js';
import { nextVolumeCardState } from './volume-card.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'];

// --- gallery shadow-box layout constants ---
const BOOK_THICKNESS = 0.84;
const BOOK_GAP = 0.035;
const BOOK_HEIGHT = 3.15;
const SHELF_BOTTOM_Y = -1.62;
const SHELF_DEPTH = 2.05;
const SHELF_FRONT_Z = 0.25;
const SLOT_Z = SHELF_FRONT_Z - 0.16 - BOOK_W / 2;

const OVERVIEW_POSE = { pos: [0, 0.05, 11.4], target: [0, -0.05, -0.4] };
const READING_POSE = { pos: [0, 0.2, 6.2], target: [0, -0.05, 2.2] };
const HOVER_PEEK_DISTANCE = BOOK_W * 0.22; // slides ~22% forward out of the shadow-box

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
    this._renderer.toneMappingExposure = 1.08;
    container.appendChild(this._renderer.domElement);

    this.scene = new THREE.Scene();
    // Clean sunlit gallery alabaster wall matching Visual 1
    this.scene.background = new THREE.Color('#f3f0e8');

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
    const initialPose = this._poseFor(OVERVIEW_POSE);
    this._camBasePos = new THREE.Vector3(...initialPose.pos);
    this._camTarget = new THREE.Vector3(...initialPose.target);
    this._camera.position.set(0, 0.25, initialPose.pos[2] + 1.4);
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
    // Bright, natural architectural studio lighting
    this.scene.add(new THREE.HemisphereLight('#fffdf8', '#c8b69e', 1.35));

    const key = new THREE.DirectionalLight('#fff6e8', 1.55);
    key.position.set(4.5, 9.5, 10.5);
    this.scene.add(key);

    // Soft left fill so every spine's cylindrical bevel reads crisply
    const fill = new THREE.DirectionalLight('#f8f2e8', 0.72);
    fill.position.set(-7.5, 3.5, 8.5);
    this.scene.add(fill);

    // Subtle warm top-down shelf accent
    const rim = new THREE.DirectionalLight('#ffe4b8', 0.55);
    rim.position.set(0, 8, 2.5);
    this.scene.add(rim);
  }

  /** Single tight horizontal row of all alphabetical volumes centered in the walnut frame. */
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

  /** Recessed walnut shadow-box shelf frame mounted on the cream gallery wall. */
  _buildShadowBox() {
    const count = this.volumes.length;
    const step = BOOK_THICKNESS + BOOK_GAP;
    const innerW = count * step - BOOK_GAP + 0.36;
    const innerH = BOOK_HEIGHT + 0.38;
    const frameThick = 0.28;
    const outerW = innerW + frameThick * 2;
    const outerH = innerH + frameThick * 2;
    const centerY = SHELF_BOTTOM_Y + innerH / 2;
    const boardZ = SHELF_FRONT_Z - SHELF_DEPTH / 2;

    const walnut = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#5a3a22', plank: 96 }),
      roughness: 0.62,
      metalness: 0.04,
    });
    const walnutInner = new THREE.MeshStandardMaterial({
      map: woodTexture({ base: '#3d2515', plank: 96 }),
      roughness: 0.75,
    });
    const backPanelMat = new THREE.MeshStandardMaterial({
      color: '#1b120b',
      roughness: 0.95,
    });

    const group = new THREE.Group();
    this.scene.add(group);

    const add = (w, h, d, x, y, z, mat = walnut) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    };

    // Bottom, top, left, right walnut boards
    add(outerW, frameThick, SHELF_DEPTH, 0, SHELF_BOTTOM_Y - frameThick / 2, boardZ, walnut);
    add(outerW, frameThick, SHELF_DEPTH, 0, SHELF_BOTTOM_Y + innerH + frameThick / 2, boardZ, walnut);
    add(frameThick, innerH, SHELF_DEPTH, -(innerW / 2 + frameThick / 2), centerY, boardZ, walnutInner);
    add(frameThick, innerH, SHELF_DEPTH, innerW / 2 + frameThick / 2, centerY, boardZ, walnutInner);

    // Deep recessed back panel
    add(innerW + 0.04, innerH + 0.04, 0.14, 0, centerY, SHELF_FRONT_Z - SHELF_DEPTH + 0.07, backPanelMat);

    // Subtle interior shadow lip under the top cornice
    const innerAo = new THREE.Mesh(
      new THREE.PlaneGeometry(innerW, 0.38),
      new THREE.MeshBasicMaterial({ color: '#0d0704', transparent: true, opacity: 0.36, depthWrite: false })
    );
    innerAo.position.set(0, SHELF_BOTTOM_Y + innerH - 0.19, SHELF_FRONT_Z - 0.12);
    group.add(innerAo);

    // Soft gallery wall drop shadow cast behind & beneath the walnut shadow-box
    const wallShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(outerW + 2.4, outerH + 2.0),
      new THREE.MeshBasicMaterial({
        map: softShadowTexture(),
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    );
    wallShadow.position.set(0, centerY - 0.38, SHELF_FRONT_Z - SHELF_DEPTH - 0.04);
    group.add(wallShadow);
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
  _poseFor(pose) {
    const aspect = this._camera.aspect || 1.6;
    const k = aspect >= 1.55 ? 1 : Math.min(1.85, 1.55 / aspect);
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

  _anchor() {
    return {
      pos: new THREE.Vector3(0, -0.05, 2.5),
      rotX: -0.14,
    };
  }

  // ---------------- the ritual ----------------
  /** 4-stage pull-and-open: slide clear (150ms) -> glide forward (300ms) -> hinge open (250ms) -> DOM handoff. */
  async pullOutBook(folder) {
    const item = this.items.find((it) => it.vol.folder === folder);
    if (!item || this._pulled) return;
    const ritual = ++this._ritual;
    const stale = () => ritual !== this._ritual;

    this._pulled = item;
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

    await item.book3d.slideOut();
    if (stale()) return;
    await Promise.all([
      item.book3d.flyToDesk(this._anchor()),
      this._camTo(READING_POSE, 0.3),
    ]);
    if (stale()) return;
    await item.book3d.open();
  }

  /** Reverse sequence: close cover -> rotate & glide back -> slide into shadow-box slot. */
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
      this._camTo(OVERVIEW_POSE, 0.3),
    ]);
    if (stale()) return;
    await item.book3d.slideIn();
    if (stale()) return;
    item.book3d.group.visible = false;
    item.group.position.z = item.slot.z;
    item.group.visible = true;
  }

  overview() {
    return this._camTo(OVERVIEW_POSE, 0.6);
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

  _resize() {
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
      fov = Math.min(62, (vHalf * 360) / Math.PI);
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
          it.group.position.z = it.slot.z - 0.55 * (1 - ease) + it.hoverK * HOVER_PEEK_DISTANCE;
          it.spineMat.emissiveIntensity = Math.max(0, it.hoverK) * 0.24;
          if (it.peekShadowMat) {
            it.peekShadowMat.opacity = Math.max(0, Math.min(1, it.hoverK)) * 0.42;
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
