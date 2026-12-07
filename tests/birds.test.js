import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BirdFlight, BIRD_COUNT, FLIGHT_BOUNDS } from '../src/bird-flight.js';
import { createBirds, poseBirds } from '../src/birds.js';
import { groundHeight } from '../src/geometry.js';

const copy = samples => samples.map(sample => ({ ...sample }));
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, a + ' != ' + b);

test('gulls fly in world space, follow their velocity and freeze on pause', () => {
  const flight = new BirdFlight();
  const start = copy(flight.update(0, 0));
  assert.deepEqual(flight.update(0, 9), start);
  const next = copy(flight.update(.001, 9));
  for (let i = 0; i < BIRD_COUNT; i++) {
    const vx = next[i].x - start[i].x, vz = next[i].z - start[i].z;
    near(Math.sin(next[i].yaw), vx / Math.hypot(vx, vz), .001);
    near(Math.cos(next[i].yaw), vz / Math.hypot(vx, vz), .001);
  }
  assert.deepEqual(flight.update(0, 9), next);
  assert.deepEqual(flight.update(NaN, 9), next);
  assert.ok(flight.update(1, 9, false).every(b => !b.visible));
  assert.deepEqual(flight.update(0, 9, true), next);
  flight.reset();
  assert.deepEqual(flight.update(0, 0), start);
});

test('formations recycle together outside the view and stay bounded over kilometres', () => {
  const flight = new BirdFlight();
  const samples = flight.update(0, 0);
  let minStroke = Infinity, maxStroke = -Infinity, maxBank = 0;
  for (let i = 0; i < 4500; i++) {
    const riderZ = i * 2;
    assert.equal(flight.update(.1, riderZ), samples);
    assert.equal(samples.length, BIRD_COUNT);
    for (const bird of samples) {
      assert.ok(Object.entries(bird).every(([key, v]) => key === 'visible' || Number.isFinite(v)));
      assert.ok(bird.z - riderZ > FLIGHT_BOUNDS[0] - 5 && bird.z - riderZ < FLIGHT_BOUNDS[1] + 5);
      assert.ok(bird.altitude > 11 && bird.altitude < 17);
      assert.ok(Math.abs(bird.bank) <= .36);
      minStroke = Math.min(minStroke, bird.stroke);
      maxStroke = Math.max(maxStroke, bird.stroke);
      maxBank = Math.max(maxBank, Math.abs(bird.bank));
    }
    for (const i of [0, 3]) {
      for (let j = i + 1; j < i + 3; j++) {
        assert.ok(Math.hypot(samples[i].x - samples[j].x, samples[i].z - samples[j].z) < 7);
      }
    }
  }
  assert.ok(minStroke < -.4 && maxStroke > .65 && maxBank > .05);
});

test('bird motion is deterministic across frame partitions', () => {
  const a = new BirdFlight(), b = new BirdFlight();
  for (let i = 0; i < 100; i++) a.update(.1, i);
  for (let i = 0; i < 200; i++) b.update(.05, i * .5);
  const first = a.update(0, 100), second = b.update(0, 100);
  for (let i = 0; i < BIRD_COUNT; i++) {
    for (const key of Object.keys(first[i])) {
      if (key === 'visible') assert.equal(first[i][key], second[i][key]);
      else near(first[i][key], second[i][key]);
    }
  }
});

test('gulls share bounded geometry, articulate both wings and use local terrain height', () => {
  const scene = new THREE.Scene();
  const birds = createBirds(scene);
  const flight = new BirdFlight();
  const samples = flight.update(.23, 0);
  poseBirds(birds, samples);
  assert.equal(scene.children.length, BIRD_COUNT);
  const geometries = new Set(), materials = new Set();
  for (let i = 0; i < birds.length; i++) {
    const bird = birds[i], sample = samples[i];
    let meshes = 0;
    bird.traverse(o => {
      if (!o.isMesh) return;
      meshes++;
      geometries.add(o.geometry);
      materials.add(o.material);
      assert.equal(o.geometry.attributes.color.count, o.geometry.attributes.position.count);
      assert.ok(o.geometry.attributes.normal.array.every(Number.isFinite));
    });
    assert.equal(meshes, 5);
    near(bird.position.y, groundHeight(sample.z) + sample.altitude);
    const [left, right] = bird.userData.wings;
    near(left.shoulder.rotation.z, -right.shoulder.rotation.z);
    near(left.wrist.rotation.z, -right.wrist.rotation.z);
    assert.ok(Math.abs(left.wrist.position.x) > .5);
    assert.equal(bird.rotation.order, 'YXZ');
  }
  assert.equal(geometries.size, 10);
  assert.equal(materials.size, 1);
  poseBirds(birds, flight.update(1, 0, false));
  assert.ok(birds.every(bird => !bird.visible));
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
});
