import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkateGame, GAME_CONFIG } from '../src/game.js';
import { COLLISION, footprint, footprintsOverlap, sweepBox } from '../src/collision.js';
import { canPlaceSolid, stepTraffic } from '../src/traffic.js';
import { createCar, createSkater, poseSkater, createRamp } from '../src/actors.js';
import { ROAD_ANGLE, SKATER_SCALE, carClearanceHeight } from '../src/geometry.js';

function isolated(objects) {
  const game = new SkateGame({ seed: 42 });
  game.start();
  game.state.objects = objects;
  game.nextRow = Infinity;
  return game;
}

function assertSeparated(objects, label = '') {
  const solid = objects.filter(footprint);
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    if (solid[i].type !== 'car' && solid[j].type !== 'car') continue;
    assert.ok(!footprintsOverlap(solid[i], solid[j]),
      `${label}: ${solid[i].type} ${solid[i].id} intersects ${solid[j].type} ${solid[j].id}`);
  }
}

test('collision footprints contain actual car mirrors, boards, leaning riders and ramp trim', () => {
  function contains(actor, shape, label) {
    const bounds = new THREE.Box3().setFromObject(actor, true);
    assert.ok(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)) <= shape.halfWidth, `${label}: width`);
    assert.ok(Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z)) <= shape.halfLength, `${label}: length`);
  }
  for (let variant = 0; variant < 4; variant++) for (const direction of [0, Math.PI]) {
    const car = createCar('#e9b95e', variant);
    car.rotation.set(ROAD_ANGLE, direction, 0);
    contains(car, COLLISION.car, `car ${variant}`);
    car.traverse(mesh => mesh.geometry?.dispose());
  }
  const skater = createSkater();
  skater.scale.setScalar(SKATER_SCALE);
  for (const lean of [-0.75, 0, 0.75]) {
    poseSkater(skater, { pitch: ROAD_ANGLE, lean });
    contains(skater, COLLISION.rider, `rider lean ${lean}`);
  }
  skater.traverse(mesh => mesh.geometry?.dispose());
  const ramp = createRamp();
  contains(ramp, COLLISION.ramp, 'ramp');
  ramp.traverse(mesh => mesh.geometry?.dispose());
  assert.ok(GAME_CONFIG.riderLimit + COLLISION.rider.halfWidth < GAME_CONFIG.roadHalfWidth);
});

test('swept contact catches crossed boxes and supplies the entry face', () => {
  const front = sweepBox(0, -8, 0, 8, 2, 3);
  assert.equal(front.normalZ, -1);
  assert.ok(front.enter > 0 && front.exit < 1);
  const side = sweepBox(4, 0, 0, 1, 2, 3);
  assert.equal(side.normalX, 1);
  assert.equal(sweepBox(4, -8, 4, 8, 2, 3), null);
});

test('faster followers brake without overlapping a slow leader at irregular frame times', () => {
  for (const direction of [-1, 1]) {
    const cars = [
      { id: 1, type: 'car', x: 0, z: direction * 15, speed: direction * 1.5 },
      { id: 2, type: 'car', x: 0, z: 0, speed: direction * 7 },
      { id: 3, type: 'car', x: 0, z: direction * -12, speed: direction * 9 },
    ];
    let sawBraking = false;
    for (let i = 0; i < 600; i++) {
      stepTraffic(cars, i % 17 ? 1 / 60 : 0.12);
      assertSeparated(cars, `frame ${i}`);
      sawBraking ||= cars.some(car => car.braking);
    }
    assert.ok(sawBraking);
    assert.ok(Math.abs(cars[1].speed) < 2);
    assert.ok(Math.abs(cars[0].z - cars[1].z) > 2 * COLLISION.car.halfLength + 1);
  }
});

test('traffic stops before ramps and cones, including opposing queues', () => {
  for (const obstacle of ['ramp', 'cone']) {
    const objects = [
      { id: 1, type: obstacle, x: 0, z: 20 },
      { id: 2, type: 'car', x: 0, z: 4, speed: 6 },
      { id: 3, type: 'car', x: 0, z: -5, speed: 7 },
      { id: 4, type: 'car', x: 0, z: 36, speed: -6 },
    ];
    for (let i = 0; i < 900; i++) {
      stepTraffic(objects, 1 / 60, { grip: 0.5, visibility: 0.35 });
      assertSeparated(objects);
    }
    assert.ok(objects[1].z < 20 && objects[3].z > 20);
    assert.ok(Math.abs(objects[1].speed) < 0.05);
    assert.ok(Math.abs(objects[3].speed) < 0.05);
  }
  const oncoming = [
    { id: 1, type: 'car', x: 0, z: -10, speed: 9 },
    { id: 2, type: 'car', x: 0, z: 10, speed: -9 },
  ];
  for (let i = 0; i < 300; i++) {
    stepTraffic(oncoming, 0.1);
    assertSeparated(oncoming);
  }
  assert.ok(oncoming[0].z < oncoming[1].z);
});

test('solid placement reserves room for the complete geometry and permits other lanes', () => {
  const existing = [{ id: 1, type: 'car', x: 0, z: 20, speed: 3 }];
  assert.equal(canPlaceSolid({ type: 'ramp', x: 0, z: 22 }, existing), false);
  assert.equal(canPlaceSolid({ type: 'car', x: 0, z: 23 }, existing), false);
  assert.equal(canPlaceSolid({ type: 'car', x: 4, z: 20 }, existing), true);
  assert.equal(canPlaceSolid({ type: 'coin', x: 0, z: 20 }, existing), true);
});

test('damage grace retains solid contact and the rider can steer away from a bumper', () => {
  const car = { id: 1, type: 'car', x: 0, z: 7, speed: 0 };
  const game = isolated([car]);
  for (let i = 0; i < 180; i++) {
    game.update(1 / 60);
    assert.ok(!footprintsOverlap({ ...game.state, type: 'rider' }, car));
  }
  assert.equal(game.state.lives, 2);
  const stoppedDistance = game.state.distance;
  for (let i = 0; i < 30; i++) game.update(1 / 60);
  assert.ok(game.state.distance - stoppedDistance < 0.01, 'pushing against a car must not farm distance');
  for (let i = 0; i < 240; i++) {
    game.update(1 / 60, { steer: -1 });
    assert.ok(!footprintsOverlap({ ...game.state, type: 'rider' }, car));
  }
  assert.ok(game.state.z > car.z + COLLISION.car.halfLength);
  assert.equal(game.state.lives, 2);
});

test('a rider cannot squeeze through a car by steering into the curb', () => {
  const car = { id: 1, type: 'car', x: 3.3, z: 7, speed: 0 };
  const game = isolated([car]);
  game.state.x = GAME_CONFIG.riderLimit;
  for (let i = 0; i < 180; i++) {
    game.update(1 / 60, { steer: 1 });
    assert.ok(!footprintsOverlap({ ...game.state, type: 'rider' }, car));
    assert.ok(game.state.x <= GAME_CONFIG.riderLimit);
  }
  assert.ok(game.state.z < car.z);
});

test('contact with a stopped queue never pushes the rider into a second vehicle', () => {
  const cars = [
    { id: 1, type: 'car', x: 3.25, z: 0, speed: 0 },
    { id: 2, type: 'car', x: 3.25, z: 5.45, speed: 0 },
  ];
  const game = isolated(cars);
  game.state.x = GAME_CONFIG.riderLimit;
  game.state.z = 2.47;
  game.state.speed = 0;
  game.state.invincible = 100;
  for (let i = 0; i < 120; i++) {
    game.update(1 / 60, { steer: -0.2 });
    for (const car of cars) assert.ok(!footprintsOverlap({ ...game.state, type: 'rider' }, car));
  }
});

test('descending boards land on a car roof and may ollie again without passing through it', () => {
  const car = { id: 1, type: 'car', x: 0, z: 4, speed: 0, variant: 1 };
  const game = isolated([car]);
  const roof = carClearanceHeight(1);
  game.state.z = 3;
  game.state.y = roof + 0.03;
  game.state.vy = -3;
  game.state.grounded = false;
  game.update(1 / 60);
  assert.equal(game.state.y, roof);
  assert.equal(game.state.grounded, true);
  assert.equal(game.state.lives, 3);
  game.update(1 / 60, { jump: true });
  assert.ok(game.state.y > roof);
  assert.equal(game.state.grounded, false);
});

test('weather grip lengthens steering response and braking distance predictably', () => {
  function run(grip) {
    const game = isolated([]);
    game.setEnvironment({ grip, visibility: 0.6 });
    game.state.speed = 20;
    for (let i = 0; i < 18; i++) game.update(1 / 60, { brake: true, steer: 1 });
    return game;
  }
  const dry = run(1), wet = run(0.5);
  assert.ok(wet.state.speed > dry.state.speed);
  assert.ok(wet.state.z > dry.state.z);
  assert.ok(wet.state.x < dry.state.x);
  wet.setEnvironment({ grip: NaN, visibility: Infinity });
  assert.deepEqual(wet.environment, { grip: 1, visibility: 1 });
  wet.setEnvironment({ grip: -100, visibility: 5 });
  assert.deepEqual(wet.environment, { grip: 0.45, visibility: 1 });
});

test('several kilometres of generated traffic never intersect static or moving solids', () => {
  for (const seed of [1, 988, 8242026]) {
    const game = new SkateGame({ seed });
    game.setEnvironment({ grip: 0.5, visibility: 0.4 });
    game.start();
    let maximum = 0;
    for (let i = 0; i < 12000; i++) {
      game.state.y = 10;
      game.state.vy = 0;
      game.state.grounded = false;
      game.update(i % 300 ? 1 / 60 : 0.12, { tuck: true });
      maximum = Math.max(maximum, game.state.objects.length);
      assertSeparated(game.state.objects, `seed ${seed}, frame ${i}`);
    }
    assert.ok(game.state.distance > 4000);
    assert.ok(maximum < 110);
  }
});
