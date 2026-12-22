// Canvas-generated textures shared by the shelf books and the animated book.
import * as THREE from 'three';
import { letterColor } from './palette.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

export function cssColor(hex, alpha = 1) {
  const col = new THREE.Color(hex);
  return `rgba(${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(
    col.b * 255
  )}, ${alpha})`;
}

export function softShadowTexture() {
  const { c, ctx } = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** Rounded-rectangle shadow for the floor under a boxy piece of furniture. */
export function contactShadowTexture() {
  const { c, ctx } = makeCanvas(512, 256);
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 48;
  // Draw off-canvas so only the blurred shadow lands on the texture
  ctx.shadowOffsetX = 1024;
  ctx.fillRect(70 - 1024, 60, 372, 136);
  return new THREE.CanvasTexture(c);
}

export function creamTexture() {
  const { c, ctx } = makeCanvas(64, 64);
  ctx.fillStyle = '#e6d9bb';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(120,100,70,0.22)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 64; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 64);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Simple plank wood texture for the shelf unit, desk and floor. */
export function woodTexture({ base = '#4a3423', dark = '#33231500', plank = 128, w = 512, h = 512, horizontal = true } = {}) {
  const { c, ctx } = makeCanvas(w, h);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // grain strokes
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * h;
    const alpha = 0.04 + Math.random() * 0.08;
    ctx.strokeStyle = Math.random() > 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,220,170,${alpha * 0.7})`;
    ctx.lineWidth = 0.6 + Math.random() * 1.6;
    ctx.beginPath();
    const wobble = 4 + Math.random() * 10;
    if (horizontal) {
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + (Math.random() - 0.5) * wobble, w * 0.7, y + (Math.random() - 0.5) * wobble, w, y);
    } else {
      const x = Math.random() * w;
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (Math.random() - 0.5) * wobble, h * 0.3, x + (Math.random() - 0.5) * wobble, h * 0.7, x, h);
    }
    ctx.stroke();
  }

  // plank seams
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 3;
  for (let p = plank; p < (horizontal ? h : w); p += plank) {
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(0, p);
      ctx.lineTo(w, p);
    } else {
      ctx.moveTo(p, 0);
      ctx.lineTo(p, h);
    }
    ctx.stroke();
  }

  // warm vignette
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Front-cover design for a dictionary volume (portrait). */
export function makeCoverTexture({ label, letters, count, c1, c2, roman }) {
  const W = 512;
  const H = 700;
  const { c, ctx } = makeCanvas(W, H);

  const base = new THREE.Color(c1).lerp(new THREE.Color(c2), 0.5).multiplyScalar(0.58);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.22);
  const deep = base.clone().multiplyScalar(0.55);

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, cssColor(base.getStyle()));
  grad.addColorStop(0.55, cssColor(light.getStyle()));
  grad.addColorStop(1, cssColor(deep.getStyle()));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.22, W / 2, H / 2, H * 0.72);
  vignette.addColorStop(0, 'rgba(255,255,255,0)');
  vignette.addColorStop(1, 'rgba(20,8,4,0.42)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  // gold double border
  ctx.strokeStyle = 'rgba(245,210,138,0.95)';
  ctx.lineWidth = 8;
  ctx.strokeRect(26, 26, W - 52, H - 52);
  ctx.strokeStyle = 'rgba(245,210,138,0.35)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(44, 44, W - 88, H - 88);

  ctx.fillStyle = 'rgba(245,210,138,0.85)';
  ctx.font = '600 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('✦  THE AI DICTIONARY  ✦', W / 2, 96);

  // big range label — shrunk until it sits inside the gold border
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#f9ecd6';
  let labelSize = 240;
  ctx.font = `600 ${labelSize}px Georgia, "Times New Roman", serif`;
  while (labelSize > 110 && ctx.measureText(label).width > W - 130) {
    labelSize -= 10;
    ctx.font = `600 ${labelSize}px Georgia, "Times New Roman", serif`;
  }
  ctx.fillText(label, W / 2, H * 0.46);
  ctx.shadowBlur = 0;

  // letter chips row
  const chipY = H * 0.68;
  const chipGap = 132;
  const chipR = 60;
  letters.forEach((ch, i) => {
    const cx = W / 2 + (i - (letters.length - 1) / 2) * chipGap;
    const col = new THREE.Color(letterColor(ch));
    ctx.beginPath();
    ctx.arc(cx, chipY, chipR, 0, Math.PI * 2);
    ctx.fillStyle = cssColor(col.getStyle(), 0.16);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = cssColor(col.getStyle(), 0.9);
    ctx.stroke();
    ctx.font = '600 64px Georgia, serif';
    ctx.fillStyle = '#fff8ea';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, cx, chipY + 3);
  });

  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 32px Georgia, serif';
  ctx.fillStyle = 'rgba(249,236,214,0.85)';
  ctx.fillText(`V O L U M E  ${roman}`, W / 2, H - 118);
  ctx.font = 'italic 500 26px Georgia, serif';
  ctx.fillStyle = 'rgba(249,236,214,0.62)';
  ctx.fillText(`${count} ${count === 1 ? 'TERM' : 'TERMS'} · TheAIDictionary`, W / 2, H - 76);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Narrow spine design seen while the volume stands on the shelf. */
export function makeSpineTexture({ label, letters, count, c1, c2, roman, finish = 'leather', baseColor = null, lightSpine = false }) {
  const W = 256;
  const H = 900;
  const { c, ctx } = makeCanvas(W, H);

  const base = baseColor
    ? new THREE.Color(baseColor)
    : new THREE.Color(c1).lerp(new THREE.Color(c2), 0.5).multiplyScalar(0.46);
  const highlight = base.clone().lerp(new THREE.Color('#fff5e0'), lightSpine ? 0.14 : 0.16);
  const edge = base.clone().multiplyScalar(lightSpine ? 0.68 : 0.42);

  // Realistic rounded leather spine cylinder shading
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, cssColor(edge.getStyle()));
  grad.addColorStop(0.15, cssColor(base.getStyle()));
  grad.addColorStop(0.42, cssColor(highlight.getStyle()));
  grad.addColorStop(0.82, cssColor(base.getStyle()));
  grad.addColorStop(1, cssColor(edge.getStyle()));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Antique head & tail aging patina
  const patina = ctx.createLinearGradient(0, 0, 0, H);
  patina.addColorStop(0, 'rgba(12,6,2,0.28)');
  patina.addColorStop(0.08, 'rgba(0,0,0,0)');
  patina.addColorStop(0.92, 'rgba(0,0,0,0)');
  patina.addColorStop(1, 'rgba(12,6,2,0.34)');
  ctx.fillStyle = patina;
  ctx.fillRect(0, 0, W, H);

  // Procedural woven parchment bookcloth vs pebbled calfskin morocco grain
  if (finish === 'linen') {
    ctx.fillStyle = lightSpine ? 'rgba(92,70,42,0.065)' : 'rgba(255,248,235,0.045)';
    for (let y = 0; y < H; y += 5) ctx.fillRect(0, y, W, 1);
    ctx.fillStyle = lightSpine ? 'rgba(72,54,32,0.06)' : 'rgba(0,0,0,0.05)';
    for (let x = 0; x < W; x += 5) ctx.fillRect(x, 0, 1, H);
  } else {
    let seed = (label.charCodeAt(0) * 131 + (letters[1]?.charCodeAt(0) || 65) * 17) >>> 0;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2200; i++) {
      const gx = next() * W;
      const gy = next() * H;
      const r = 0.8 + next() * 1.6;
      ctx.fillStyle = next() > 0.5 ? 'rgba(255,240,210,0.045)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(gx, gy, r, r);
    }
  }

  // Metallic gold-leaf tooling gradient (or antique bronze on pale vellum)
  const foilGrad = ctx.createLinearGradient(16, 0, W - 16, 0);
  if (lightSpine) {
    foilGrad.addColorStop(0, '#6e522d');
    foilGrad.addColorStop(0.45, '#4b3519');
    foilGrad.addColorStop(1, '#7a5d35');
  } else {
    foilGrad.addColorStop(0, '#9c712c');
    foilGrad.addColorStop(0.32, '#ebd08a');
    foilGrad.addColorStop(0.54, '#fbf0ca');
    foilGrad.addColorStop(0.84, '#d1a34e');
    foilGrad.addColorStop(1, '#8c6222');
  }

  const drawFoilRule = (y, h = 2, inset = 14, alpha = 0.85) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = lightSpine ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.45)';
    ctx.fillRect(inset, y + 1.5, W - inset * 2, h);
    ctx.fillStyle = foilGrad;
    ctx.fillRect(inset, y, W - inset * 2, h);
    ctx.restore();
  };

  // Sculpted raised leather hub cords with gilt flanking fillets
  const drawHub = (y) => {
    const cg = ctx.createLinearGradient(0, y - 9, 0, y + 12);
    cg.addColorStop(0, 'rgba(0,0,0,0.34)');
    cg.addColorStop(0.28, lightSpine ? 'rgba(255,250,238,0.26)' : 'rgba(255,235,198,0.18)');
    cg.addColorStop(0.55, 'rgba(0,0,0,0.06)');
    cg.addColorStop(1, 'rgba(0,0,0,0.44)');
    ctx.fillStyle = cg;
    ctx.fillRect(0, y - 9, W, 21);
    drawFoilRule(y - 12, 1.8, 12, 0.72);
    drawFoilRule(y + 12, 1.8, 12, 0.72);
  };

  // Ornate Victorian diamond filigree fleur-de-lis medallion
  const drawMedallion = (cy, size = 26) => {
    const cx = W / 2;
    ctx.save();
    ctx.strokeStyle = foilGrad;
    ctx.fillStyle = foilGrad;
    ctx.lineWidth = 2;
    ctx.globalAlpha = lightSpine ? 0.65 : 0.78;

    // Outer diamond
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx + size * 0.76, cy);
    ctx.lineTo(cx, cy + size);
    ctx.lineTo(cx - size * 0.76, cy);
    ctx.closePath();
    ctx.stroke();

    // Inner diamond + 4 cardinal trefoil dots
    const inner = size * 0.44;
    ctx.beginPath();
    ctx.moveTo(cx, cy - inner);
    ctx.lineTo(cx + inner * 0.76, cy);
    ctx.lineTo(cx, cy + inner);
    ctx.lineTo(cx - inner * 0.76, cy);
    ctx.closePath();
    ctx.fill();

    for (const [dx, dy] of [
      [0, -size - 7],
      [0, size + 7],
      [-size * 0.76 - 6, 0],
      [size * 0.76 + 6, 0],
    ]) {
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // Head & tail decorative gilt frames
  drawFoilRule(24, 4, 10, 0.92);
  drawFoilRule(34, 2, 14, 0.78);
  drawFoilRule(H - 38, 2, 14, 0.78);
  drawFoilRule(H - 28, 4, 10, 0.92);

  // 5 British Museum raised spine hubs dividing the spine into heirloom panels
  drawHub(188);
  drawHub(392);
  drawHub(544);
  drawHub(696);
  drawHub(830);

  // Panel 1 (top): Ornate gold diamond filigree medallion
  drawMedallion(106, 26);

  // Panel 2 (hero title compartment): Roman numeral stacked above serif range (A–B)
  ctx.textAlign = 'center';
  ctx.font = '500 34px Georgia, "Times New Roman", serif';
  if (lightSpine) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText(roman, W / 2, 258);
    ctx.fillStyle = '#4e3920';
    ctx.fillText(roman, W / 2, 256);
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText(roman, W / 2, 258);
    ctx.fillStyle = foilGrad;
    ctx.fillText(roman, W / 2, 256);
  }

  const rangeText = `${letters[0]}–${letters[1]}`;
  ctx.font = '600 70px Georgia, "Times New Roman", serif';
  if (lightSpine) {
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillText(rangeText, W / 2, 338);
    ctx.fillStyle = '#312314';
    ctx.fillText(rangeText, W / 2, 336);
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(rangeText, W / 2, 339);
    ctx.fillStyle = foilGrad;
    ctx.fillText(rangeText, W / 2, 336);
  }

  // Panels 3, 4, 5: Ornate gilt medallions + subtle entry count in bottom panel
  drawMedallion(468, 24);
  drawMedallion(620, 24);
  drawMedallion(756, 20);

  ctx.font = '600 15px Inter, system-ui, sans-serif';
  ctx.fillStyle = lightSpine ? 'rgba(58,42,24,0.62)' : 'rgba(241,214,154,0.62)';
  ctx.fillText(`${count} ${count === 1 ? 'ENTRY' : 'ENTRIES'}`, W / 2, 804);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Spine of a background "filler" book — leather gradient, raised hub bands,
 * a gilt title and gentle shelf wear, so the shelf reads as real books rather
 * than coloured boxes. `horizontal` renders a wide strip for books lying
 * flat in a stack (spine along the long edge).
 */
export function fillerSpineTexture({ base = '#6b3f2e', title = '', horizontal = false, rand = Math.random } = {}) {
  const W = horizontal ? 512 : 128;
  const H = horizontal ? 96 : 512;
  const { c, ctx } = makeCanvas(W, H);

  const baseCol = new THREE.Color(base);
  const light = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.12);
  const deep = baseCol.clone().multiplyScalar(0.5);

  // edges darker than the centre → the spine looks rounded
  const grad = horizontal
    ? ctx.createLinearGradient(0, 0, 0, H)
    : ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, cssColor(deep.getStyle()));
  grad.addColorStop(0.5, cssColor(light.getStyle()));
  grad.addColorStop(1, cssColor(deep.getStyle()));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // grain streaks running along the spine
  for (let i = 0; i < 60; i++) {
    const a = 0.03 + rand() * 0.06;
    ctx.strokeStyle = rand() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,235,200,${a * 0.8})`;
    ctx.lineWidth = 0.6 + rand();
    ctx.beginPath();
    if (horizontal) {
      const y = rand() * H;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y + (rand() - 0.5) * 6);
    } else {
      const x = rand() * W;
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (rand() - 0.5) * 6, H);
    }
    ctx.stroke();
  }

  const gilt = 'rgba(220,188,125,0.66)';
  const giltDim = 'rgba(220,188,125,0.28)';

  // raised hub bands (highlight ridge + shadow + faint gilt rule)
  const bands = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < bands; i++) {
    const p = (i + 1) / (bands + 1) + (rand() - 0.5) * 0.06;
    if (horizontal) {
      const x = W * p;
      ctx.fillStyle = 'rgba(255,240,210,0.16)';
      ctx.fillRect(x - 4, 0, 5, H);
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(x + 1, 0, 3, H);
      ctx.fillStyle = giltDim;
      ctx.fillRect(x - 7, 0, 1.5, H);
    } else {
      const y = H * p;
      ctx.fillStyle = 'rgba(255,240,210,0.16)';
      ctx.fillRect(0, y - 4, W, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(0, y + 1, W, 3);
      ctx.fillStyle = giltDim;
      ctx.fillRect(0, y - 7, W, 1.5);
    }
  }

  // gilt title — rotated along upright spines, horizontal on flat stacks
  if (title) {
    ctx.fillStyle = gilt;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 2;
    if (horizontal) {
      let size = 36;
      ctx.font = `600 ${size}px Georgia, serif`;
      while (size > 14 && ctx.measureText(title).width > W - 70) {
        size -= 2;
        ctx.font = `600 ${size}px Georgia, serif`;
      }
      ctx.fillText(title, W / 2, H / 2 + 2);
    } else {
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(Math.PI / 2);
      let size = 30;
      ctx.font = `600 ${size}px Georgia, serif`;
      while (size > 12 && ctx.measureText(title).width > H * 0.72) {
        size -= 2;
        ctx.font = `600 ${size}px Georgia, serif`;
      }
      ctx.fillText(title.toUpperCase(), 0, 0);
      ctx.restore();
    }
    ctx.shadowBlur = 0;
  }

  // small gilt ornament + rules near the tail
  ctx.strokeStyle = giltDim;
  ctx.fillStyle = gilt;
  if (horizontal) {
    ctx.beginPath();
    ctx.moveTo(W - 34, H / 2 - 8);
    ctx.lineTo(W - 24, H / 2);
    ctx.lineTo(W - 34, H / 2 + 8);
    ctx.lineTo(W - 44, H / 2);
    ctx.closePath();
    ctx.fill();
  } else {
    const y = H * 0.88;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(26, y - 22);
    ctx.lineTo(W - 26, y - 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2, y - 8);
    ctx.lineTo(W / 2 + 9, y);
    ctx.lineTo(W / 2, y + 8);
    ctx.lineTo(W / 2 - 9, y);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(26, y + 22);
    ctx.lineTo(W - 26, y + 22);
    ctx.stroke();
  }

  // shelf-wear vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Ruled cream page used on the page block and the loose pages. */
export function makePageTexture({ letters }) {
  const W = 512;
  const H = 700;
  const { c, ctx } = makeCanvas(W, H);

  ctx.fillStyle = '#f3e9d2';
  ctx.fillRect(0, 0, W, H);

  // faint ruled lines
  ctx.strokeStyle = 'rgba(120,95,60,0.18)';
  ctx.lineWidth = 1.5;
  for (let y = 110; y < H - 60; y += 34) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(W - 56, y);
    ctx.stroke();
  }

  // watermark letters
  ctx.textAlign = 'center';
  ctx.font = '600 190px Georgia, serif';
  ctx.fillStyle = 'rgba(120,95,60,0.12)';
  ctx.fillText(letters.join('·'), W / 2, H / 2 + 60);

  // header rule + running title
  ctx.font = 'italic 500 24px Georgia, serif';
  ctx.fillStyle = 'rgba(120,95,60,0.4)';
  ctx.fillText('TheAIDictionary · AI Engineering', W / 2, 56);
  ctx.strokeStyle = 'rgba(120,95,60,0.35)';
  ctx.beginPath();
  ctx.moveTo(56, 74);
  ctx.lineTo(W - 56, 74);
  ctx.stroke();

  // page-edge vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(90,60,25,0.22)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
