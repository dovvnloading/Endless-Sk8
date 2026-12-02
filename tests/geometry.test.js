import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSkater, createCar, createRamp, createCoin, createPedestrian, createDog } from '../src/actors.js';
import { CityWorld } from '../src/world.js';
import { groundHeight, ROAD_SURFACE_HEIGHT, ROAD_GRADE, rampDeckHeight, carClearanceHeight, CITY_BLOCK_LENGTH, SIDEWALK_WALK_X } from '../src/geometry.js';

function rayHeight(root, x, z) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, groundHeight(z) + 50, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(root, true)[0];
  assert.ok(hit, `missing surface at ${x}, ${z}`);
  return hit.point.y;
}

test('all actor meshes have finite positions, normals and bounds', () => {
  const actors = [createSkater(), createRamp(), createCoin(), createDog(),
    ...Array.from({ length: 4 }, (_, i) => createPedestrian(i)),
    ...Array.from({ length: 3 }, (_, i) => createCar('#e9b95e', i))];
  for (const actor of actors) {
    actor.traverse((mesh) => {
      if (!mesh.isMesh) return;
      for (const attribute of ['position', 'normal']) {
        assert.ok(mesh.geometry.getAttribute(attribute).array.every(Number.isFinite), actor.name);
      }
      mesh.geometry.computeBoundingBox();
      assert.ok([...mesh.geometry.boundingBox.min.toArray(), ...mesh.geometry.boundingBox.max.toArray()].every(Number.isFinite), actor.name);
      mesh.geometry.dispose();
    });
  }
});

test('car wheels are grounded and collision heights cover every roof variant', () => {
  for (let variant = 0; variant < 4; variant++) {
    const car = createCar('#e9b95e', variant);
    const bounds = new THREE.Box3().setFromObject(car, true);
    assert.ok(Math.abs(bounds.min.y) < 1e-6, car.name);
    const pitchedHeight = bounds.max.y * Math.sqrt(1 + ROAD_GRADE ** 2);
    assert.ok(carClearanceHeight(variant) >= pitchedHeight - 1e-6, car.name);
    assert.ok(carClearanceHeight(variant) - pitchedHeight < 0.03, car.name);
    car.traverse((mesh) => mesh.geometry?.dispose());
  }
});

test('ramp mesh and simulated deck agree at slat centres and the launch lip', () => {
  const ramp = createRamp();
  for (const z of [-1.38, -0.38, 0.62, 1.62, 1.98]) {
    const measured = rayHeight(ramp, 0.8, z) + ROAD_GRADE * z;
    assert.ok(Math.abs(measured - rampDeckHeight(z)) < 0.035, `deck mismatch at ${z}: ${measured}`);
  }
  ramp.traverse((mesh) => mesh.geometry?.dispose());
});

test('ocean is unobstructed, road seams align, and recycled blocks keep their grade', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene, { behind: 0, ahead: 1 });
  try {
    const original = new Set(world.blocks.values());
    function check(start) {
      for (const z of [start + 18, start + 35.99, start + 36.01, start + 54]) {
        assert.ok(Math.abs(rayHeight(scene, 2.7, z) - groundHeight(z) - ROAD_SURFACE_HEIGHT) < 0.02);
        const ocean = rayHeight(scene, 55, z) - groundHeight(z);
        assert.ok(ocean > -0.65 && ocean < -0.55, `ocean obstructed at ${z}: ${ocean}`);
      }
    }
    check(0);
    world.update(72);
    assert.equal(world.blocks.size, 2);
    assert.ok([...world.blocks.values()].every((block) => original.has(block)));
    check(72);
  } finally {
    world.dispose();
  }
});

test('street furniture and tree crowns stay out of the rider and walking corridors', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene);
  try {
    for (const [index, block] of world.blocks) {
      // Solid batch only: paint, paving, gutters and other road overlays are
      // flat geometry. Inspect every actual voxel vertex, including rotation.
      for (const mesh of block.children.filter((child) => child.castShadow)) {
        const positions = mesh.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          const x = Math.abs(positions.getX(i));
          const localZ = positions.getZ(i);
          const y = positions.getY(i) - groundHeight(localZ);
          assert.ok(!(x < 6.5 && y > 0.2), `road intrusion in block ${index}: x=${x}, y=${y}`);
          assert.ok(!(Math.abs(x - SIDEWALK_WALK_X) < 0.35 && y > 0.3 && y < 1.6),
            `walking corridor obstruction in block ${index}: x=${x}, y=${y}`);
        }
      }
      for (const z of [6.7, 11.5, 18.4, 23.2, 30.1, 34.9]) {
        for (const side of [-1, 1]) {
          const worldZ = index * CITY_BLOCK_LENGTH + z;
          const y = rayHeight(block, side * SIDEWALK_WALK_X, worldZ) - groundHeight(worldZ);
          // A lamp head or tree crown can overhang above head height; neither
          // should be used as a ground-height sample. Check near ground below.
          const ray = new THREE.Raycaster(new THREE.Vector3(side * SIDEWALK_WALK_X, groundHeight(worldZ) + 1.6, worldZ), new THREE.Vector3(0, -1, 0));
          const ground = ray.intersectObject(block, true)[0];
          assert.ok(ground && Math.abs(ground.point.y - groundHeight(worldZ) - 0.275) < 0.03,
            `blocked or missing walkway in block ${index} at ${z}, top=${y}`);
        }
      }
    }
  } finally {
    world.dispose();
  }
});

test('multi-block seeks and reset preserve deterministic pooled geometry', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene);
  try {
    const initial = new Map(world.blocks);
    const poolSize = initial.size;
    const slot = (index) => ((index % poolSize) + poolSize) % poolSize;
    const bySlot = new Map([...initial].map(([i, block]) => [slot(i), block]));
    for (const current of [1, 4, 19, 2, -8, 10000, 0]) {
      world.update(current * CITY_BLOCK_LENGTH);
      assert.equal(world.blocks.size, poolSize);
      for (const [index, block] of world.blocks) {
        assert.equal(block, bySlot.get(slot(index)), `pool slot changed at ${index}`);
        assert.equal(block.position.z, index * CITY_BLOCK_LENGTH);
        assert.ok(Math.abs(block.position.y - groundHeight(block.position.z)) < 1e-8);
      }
    }
    for (const [index, block] of initial) assert.equal(world.blocks.get(index), block);
    assert.ok(Math.abs(rayHeight(scene, 2.7, 18) - groundHeight(18) - ROAD_SURFACE_HEIGHT) < 0.02);
  } finally {
    world.dispose();
  }
});
