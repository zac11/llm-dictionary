import test from 'node:test';
import assert from 'node:assert/strict';
import { springStep } from '../src/anim.js';
import { PARALLAX_MAX_DEG, parallaxOffset } from '../src/scene-quality.js';
import { defaultViewMode, normalizeViewMode } from '../src/archive-discovery.js';
import { volumeFinish } from '../src/palette.js';

test('springStep converges smoothly to the hover-peek target without diverging', () => {
  let x = 0;
  let v = 0;
  for (let i = 0; i < 120; i++) {
    ({ x, v } = springStep(x, v, 1, 1 / 60));
  }
  assert.ok(Math.abs(x - 1) < 0.01, `expected x≈1, got ${x}`);
  assert.ok(Math.abs(v) < 0.05, `expected v≈0, got ${v}`);
});

test('parallaxOffset clamps within ±PARALLAX_MAX_DEG and disables under reducedMotion or touch', () => {
  const maxRad = (PARALLAX_MAX_DEG * Math.PI) / 180;
  const edge = parallaxOffset({ x: 5, y: -5 });
  assert.ok(Math.abs(edge.yaw) <= maxRad + 1e-9);
  assert.ok(Math.abs(edge.pitch) <= maxRad + 1e-9);
  assert.deepEqual(parallaxOffset({ x: 1, y: 1 }, { reducedMotion: true }), { yaw: 0, pitch: 0 });
  assert.deepEqual(parallaxOffset({ x: 1, y: 1 }, { coarsePointer: true }), { yaw: 0, pitch: 0 });
});

test('defaultViewMode and normalizeViewMode fall back to list on mobile, reduced motion, or no WebGL', () => {
  assert.equal(defaultViewMode({ width: 1280, webglAvailable: true, reducedMotion: false }), '3d');
  assert.equal(defaultViewMode({ width: 640, webglAvailable: true, reducedMotion: false }), 'list');
  assert.equal(defaultViewMode({ width: 1280, webglAvailable: false, reducedMotion: false }), 'list');
  assert.equal(defaultViewMode({ width: 1280, webglAvailable: true, reducedMotion: true }), 'list');
  assert.equal(normalizeViewMode('3d', { webglAvailable: false }), 'list');
  assert.equal(normalizeViewMode('grid', { webglAvailable: false }), 'grid');
  assert.equal(normalizeViewMode('unknown', { webglAvailable: true }), '3d');
});

test('volumeFinish assigns heritage leather and linen finishes with distinct PBR roughness', () => {
  assert.equal(volumeFinish(0).kind, 'leather');
  assert.equal(volumeFinish(7).kind, 'linen');
  assert.equal(volumeFinish(9).light, true);
  assert.ok(volumeFinish(7).roughness > volumeFinish(0).roughness);
});
