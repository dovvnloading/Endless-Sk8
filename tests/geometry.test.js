import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSkater, createCar, createRamp, createCoin, createPedestrian, createDog } from '../src/actors.js';
import { CityWorld } from '../src/world.js';
import { groundHeight, ROAD_SURFACE_HEIGHT, ROAD_GRADE, rampDeckHeight, carClearanceHeight } from '../src/geometry.js';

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
