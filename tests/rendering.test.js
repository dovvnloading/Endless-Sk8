import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SURFACE_TYPES } from '../src/materials.js';
import { CityWorld } from '../src/world.js';
import { createCar, createCoin, createDog, createPedestrian, createRamp, createSkater } from '../src/actors.js';
import { groundHeight } from '../src/geometry.js';
import { createContactTexture, createSkyTexture, SUN_DIRECTION, qualityPreset } from '../src/lighting.js';

function disposeGeometry(root) {
  root.traverse(object => object.geometry?.dispose());
}

function surfaceAt(root, x, z) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, groundHeight(z) + 30, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(root, true)[0];
  assert.ok(hit, `no surface at ${x}, ${z}`);
  return hit.object.geometry.attributes.surface.getX(hit.face.a);
}

test('world and actor batching preserves complete, physically valid surface data', () => {
  const world = new CityWorld(new THREE.Scene());
  const actors = [createSkater(), createRamp(), createCoin(), createDog(),
    ...Array.from({ length: 4 }, (_, i) => createPedestrian(i)),
    ...Array.from({ length: 3 }, (_, i) => createCar('#e9b95e', i))];
  const kinds = new Set(Object.values(SURFACE_TYPES));
  try {
    for (const root of [...world.blocks.values(), ...actors]) root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const { position, surface } = mesh.geometry.attributes;
      assert.ok(surface, `${root.name}: missing merged surface attributes`);
      assert.equal(surface.itemSize, 4);
      assert.equal(surface.count, position.count);
      for (let i = 0; i < surface.count; i++) {
        assert.ok(kinds.has(surface.getX(i)), `${root.name}: invalid surface kind`);
        assert.ok(surface.getY(i) >= 0 && surface.getY(i) <= 1, `${root.name}: invalid roughness`);
        assert.ok(surface.getZ(i) >= 0 && surface.getZ(i) <= 1, `${root.name}: invalid metalness`);
        assert.ok(Number.isFinite(surface.getW(i)) && surface.getW(i) >= 0, `${root.name}: invalid detail strength`);
      }
      // Interpolating discrete material IDs across a triangle produces an
      // unrelated material between its corners. Every primitive must retain
      // a single kind even after hundreds of colored voxels are merged.
      const indices = mesh.geometry.index;
      for (let i = 0; i < indices.count; i += 3) {
        const a = surface.getX(indices.getX(i));
        assert.equal(surface.getX(indices.getX(i + 1)), a);
        assert.equal(surface.getX(indices.getX(i + 2)), a);
      }
    });
  } finally {
    world.dispose();
    actors.forEach(disposeGeometry);
  }
});

test('street, pavement and sea keep their material identity after distant recycling', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene, { behind: 0, ahead: 1 });
  try {
    for (const z of [18, 360018, 18]) {
      world.update(z);
      assert.equal(surfaceAt(scene, 2.7, z), SURFACE_TYPES.asphalt, 'road must remain asphalt');
      assert.equal(surfaceAt(scene, 7.5, z), SURFACE_TYPES.concrete, 'walkway must remain concrete');
      assert.equal(surfaceAt(scene, 55, z), SURFACE_TYPES.water, 'sea must remain water');
    }
  } finally {
    world.dispose();
  }
});

test('each single-batch car separates glass, paint, rubber and metal responses', () => {
  for (let variant = 0; variant < 3; variant++) {
    const car = createCar('#87aaa7', variant);
    try {
      assert.equal(car.children.length, 1, 'material detail must not multiply vehicle draw calls');
      const mesh = car.children[0];
      const attribute = mesh.geometry.attributes.surface;
      const values = new Map();
      for (let i = 0; i < attribute.count; i++) {
        const kind = attribute.getX(i);
        if (!values.has(kind)) values.set(kind, []);
        values.get(kind).push([attribute.getY(i), attribute.getZ(i)]);
      }
      for (const kind of ['glass', 'paint', 'rubber', 'metal']) {
        assert.ok(values.has(SURFACE_TYPES[kind]), `${car.name}: missing ${kind}`);
      }
      const maximumGlassRoughness = Math.max(...values.get(SURFACE_TYPES.glass).map(value => value[0]));
      const minimumRubberRoughness = Math.min(...values.get(SURFACE_TYPES.rubber).map(value => value[0]));
      assert.ok(maximumGlassRoughness < minimumRubberRoughness, 'glass and tires must respond differently to light');
      assert.ok(values.get(SURFACE_TYPES.metal).every(value => value[1] > 0.5), 'metal trim must retain metallic response');
      assert.equal(mesh.material.transparent, false, 'opaque glazing keeps vehicle sorting stable');
    } finally {
      disposeGeometry(car);
    }
  }
});

test('generated HDR sky aligns its brightest reflection with the directional sun', () => {
  const texture = createSkyTexture();
  try {
    const { data, width, height } = texture.image;
    assert.equal(texture.mapping, THREE.EquirectangularReflectionMapping);
    assert.equal(texture.colorSpace, THREE.LinearSRGBColorSpace);
    let brightest = -Infinity, brightPixel = -1;
    for (let i = 0; i < data.length; i += 4) {
      assert.ok(Number.isFinite(data[i]) && Number.isFinite(data[i + 1]) && Number.isFinite(data[i + 2]));
      const luminance = data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722;
      if (luminance > brightest) { brightest = luminance; brightPixel = i / 4; }
    }
    assert.ok(brightest > 1, 'reflection source must retain HDR highlight energy');
    // Inverse of Three.js equirectUv(), not an arbitrary texture-space peak.
    const u = (brightPixel % width + .5) / width;
    const v = (Math.floor(brightPixel / width) + .5) / height;
    const longitude = (u - .5) * Math.PI * 2, latitude = (v - .5) * Math.PI;
    const direction = new THREE.Vector3(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
    assert.ok(direction.dot(SUN_DIRECTION) > .998, 'reflection glint and direct sun disagree');
  } finally {
    texture.dispose();
  }
});

test('contact shadow fades to transparent before the edge of its quad', () => {
  const texture = createContactTexture();
  try {
    const { data, width, height } = texture.image;
    const alpha = (x, y) => data[(y * width + x) * 4 + 3];
    assert.ok(alpha(Math.floor(width / 2), Math.floor(height / 2)) > 220);
    for (let x = 0; x < width; x++) {
      assert.equal(alpha(x, 0), 0);
      assert.equal(alpha(x, height - 1), 0);
    }
    for (let y = 0; y < height; y++) {
      assert.equal(alpha(0, y), 0);
      assert.equal(alpha(width - 1, y), 0);
    }
  } finally {
    texture.dispose();
  }
});

test('rendering tiers reduce costly work monotonically with a safe unknown-tier fallback', () => {
  const high = qualityPreset('high'), balanced = qualityPreset('balanced'), performance = qualityPreset('performance');
  assert.ok(high.pixelRatio >= balanced.pixelRatio && balanced.pixelRatio >= performance.pixelRatio);
  assert.ok(high.shadows > balanced.shadows && balanced.shadows > performance.shadows);
  assert.ok(high.aoScale > balanced.aoScale && balanced.aoScale > performance.aoScale);
  assert.equal(performance.aoScale, 0);
  assert.equal(performance.bloom, false);
  assert.equal(qualityPreset('unknown'), balanced);
});
