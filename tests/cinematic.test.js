import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OPTICS_PRESETS, opticsPreset, createOpticsShader, filmShader, updateCinematicUniforms } from '../src/cinematic.js';
import { AtmosphericMotes } from '../src/atmosphere-fx.js';
import { qualityPreset } from '../src/lighting.js';
import { groundHeight } from '../src/geometry.js';
import { SkateScene } from '../src/scene.js';

const clearDay = { night: 0, dusk: 0, rain: 0, snowfall: 0, cloud: .1 };

test('optical tiers have bounded descending budgets and skip costly work on Performance', () => {
  const tiers = ['high', 'balanced', 'performance'].map(opticsPreset);
  for (const key of ['glare', 'ghosts', 'halation', 'grain', 'motes']) {
    const values = tiers.map(tier => tier[key]);
    assert.ok(values.every(value => Number.isFinite(value) && value >= 0), `${key} must remain finite and nonnegative`);
    assert.ok(values[0] >= values[1] && values[1] >= values[2], `${key} must not cost more at a lower tier`);
  }
  for (const key of ['glare', 'ghosts', 'halation', 'motes']) assert.equal(tiers[2][key], 0);
  for (const tier of tiers) assert.ok(Number.isInteger(tier.motes) && tier.motes <= 120);
  for (const quality of ['high', 'balanced', 'performance']) {
    assert.equal(opticsPreset(quality).glare > 0, qualityPreset(quality).bloom,
      'a pass that samples bloom may only run in a tier that produces bloom');
  }
  assert.ok(Object.isFrozen(OPTICS_PRESETS));
  assert.equal(opticsPreset('unknown'), OPTICS_PRESETS.balanced);
});

test('quality and lens toggles never sample disabled or replaced bloom targets', () => {
  const bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), .23, .55, 1.18);
  const optics = createOpticsShader(bloom);
  const film = new ShaderPass(filmShader);
  const highlights = bloom.renderTargetsVertical[0].texture;
  const radiance = bloom.renderTargetsVertical[2].texture;
  const settings = { quality: 'balanced', motion: true, lensEffects: true };
  const renderer = {
    pixelRatio: 1, shadowMap: {}, capabilities: { maxTextureSize: 4096 },
    setPixelRatio(value) { this.pixelRatio = value; },
    getPixelRatio() { return this.pixelRatio; },
  };
  const harness = {
    settings, bloom, optics, film, renderer, ao: {}, sun: new THREE.DirectionalLight(),
    composer: { setPixelRatio() {} },
    resize() { renderer.setPixelRatio(Math.min(window.devicePixelRatio, qualityPreset(settings.quality).pixelRatio)); bloom.setSize(Math.round(640 * renderer.pixelRatio), Math.round(360 * renderer.pixelRatio)); },
  };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: { devicePixelRatio: 2 }, configurable: true });
  try {
    for (const [quality, lensEffects] of [
      ['high', true], ['performance', true], ['balanced', true],
      ['high', false], ['performance', false], ['balanced', false], ['high', true],
    ]) {
      settings.lensEffects = lensEffects;
      SkateScene.prototype.setQuality.call(harness, quality);
      const enabled = qualityPreset(quality).bloom && lensEffects;
      assert.equal(optics.enabled, enabled, 'quality changes must disable stale optics before the next frame');
      updateCinematicUniforms(optics, film, settings, { night: 1, dusk: .4 }, 50);
      assert.equal(optics.enabled, enabled, 'frame updates must not re-enable optics while bloom is disabled');
      assert.equal(film.uniforms.lens.value, lensEffects ? 1 : 0);
      assert.equal(optics.uniforms.highlights.value, highlights);
      assert.equal(optics.uniforms.radiance.value, radiance);
      assert.equal(highlights, bloom.renderTargetsVertical[0].texture,
        'resizing must preserve the live highlight texture reference');
      assert.equal(radiance, bloom.renderTargetsVertical[2].texture);
    }
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete globalThis.window;
    bloom.dispose(); film.dispose();
  }
});

test('reduced motion and pause keep film grain stable without replacing the shader', () => {
  const bloom = new UnrealBloomPass(new THREE.Vector2(64, 64));
  const optics = createOpticsShader(bloom), film = new ShaderPass(filmShader);
  const uniforms = film.uniforms, version = film.material.version;
  const settings = { quality: 'high', motion: false, lensEffects: true };
  try {
    for (const time of [0, .016, 1, 36000]) {
      updateCinematicUniforms(optics, film, settings, clearDay, time);
      assert.equal(film.uniforms.time.value, 0, 'reduced motion must not advance grain noise');
      assert.equal(film.uniforms, uniforms);
      assert.equal(film.material.version, version, 'settings do not require shader recompilation');
    }
    settings.motion = true;
    updateCinematicUniforms(optics, film, settings, clearDay, 42.25);
    const frozen = Object.fromEntries(Object.entries(film.uniforms).map(([key, uniform]) => [key, uniform.value]));
    updateCinematicUniforms(optics, film, settings, clearDay, 42.25);
    assert.deepEqual(Object.fromEntries(Object.entries(film.uniforms).map(([key, uniform]) => [key, uniform.value])), frozen,
      'an unchanged scene clock during pause must not animate grain');
    settings.lensEffects = false;
    updateCinematicUniforms(optics, film, settings, clearDay, 43);
    assert.equal(optics.enabled, false);
    assert.equal(film.uniforms.lens.value, 0, 'the lens switch removes grain and vignette together');
  } finally { bloom.dispose(); film.dispose(); }
});

test('atmospheric motes reuse fixed allocations and stay local to the endless world', () => {
  const scene = new THREE.Scene(), motes = new AtmosphericMotes(scene);
  const positions = motes.positions, seeds = motes.seeds, geometry = motes.geometry, material = motes.material;
  try {
    for (const quality of ['high', 'balanced']) for (const playerZ of [0, 360000, -360000, 0]) {
      motes.update(12000.5, clearDay, playerZ, { quality, motion: true, lensEffects: true }, 4);
      assert.equal(motes.positions, positions);
      assert.equal(motes.seeds, seeds);
      assert.equal(motes.geometry, geometry);
      assert.equal(motes.material, material);
      assert.equal(geometry.attributes.position.array, positions);
      assert.equal(scene.children.length, 1, 'long seeks must not allocate more particle meshes');
      assert.equal(geometry.drawRange.count, opticsPreset(quality).motes);
      assert.equal(material.uniforms.pixelRatio.value, 2, 'particle size respects its high-DPI cap');
      for (let i = 0; i < geometry.drawRange.count; i++) {
        const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
        assert.ok([x, y, z].every(Number.isFinite));
        assert.ok(Math.abs(z - playerZ) <= 72.04, 'motes must follow the rider instead of remaining at the origin');
        assert.ok(Math.abs(x) <= 5.701 || (x >= -54.001 && x <= -39.999) || (x >= 38.999 && x <= 57.001),
          'motes must stay out of building plots');
        const height = y - groundHeight(z);
        assert.ok(height >= .32 && height <= 7.88, `mote height ${height} lost road-grade alignment`);
      }
    }
    assert.equal(material.depthTest, true);
    assert.equal(material.depthWrite, false);
  } finally { motes.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('motes clear their draw range for storms, night, reduced motion and Performance', () => {
  const scene = new THREE.Scene(), motes = new AtmosphericMotes(scene);
  const settings = { quality: 'high', motion: true, lensEffects: true };
  try {
    for (const [environment, overrides] of [
      [{ ...clearDay, rain: 1 }, {}], [{ ...clearDay, snowfall: 1 }, {}],
      [{ ...clearDay, night: 1 }, {}], [clearDay, { motion: false }],
      [clearDay, { lensEffects: false }], [clearDay, { quality: 'performance' }],
    ]) {
      motes.update(1, clearDay, 0, settings);
      assert.equal(motes.mesh.visible, true, 'each transition starts with visible particles');
      assert.ok(motes.geometry.drawRange.count > 0);
      motes.update(2, environment, 0, { ...settings, ...overrides });
      assert.equal(motes.mesh.visible, false);
      assert.equal(motes.geometry.drawRange.count, 0, 'a hidden layer cannot retain a stale draw budget');
    }
  } finally { motes.dispose(); }
});

test('mote geometry and material release their GPU resources on teardown', () => {
  const scene = new THREE.Scene(), motes = new AtmosphericMotes(scene);
  const released = [];
  motes.geometry.addEventListener('dispose', () => released.push('geometry'));
  motes.material.addEventListener('dispose', () => released.push('material'));
  motes.dispose();
  assert.deepEqual(released, ['geometry', 'material']);
  assert.equal(scene.children.length, 0);
});
