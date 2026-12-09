import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_CONFIG, SkateGame } from '../src/game.js';
import { ROAD_ANGLE, RAMP, RAMP_SURFACE_ANGLE, rampDeckHeight, carClearanceHeight, CONE_CLEARANCE_HEIGHT } from '../src/geometry.js';

function advance(game, seconds, input = {}) {
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 1 / 60) {
    game.update(Math.min(1 / 60, seconds - elapsed), input);
  }
}

function isolatedGame(objects = []) {
  const events = [];
  const game = new SkateGame({ onEvent: (event) => events.push(event), seed: 42 });
  game.start();
  game.state.objects = objects;
  game.nextRow = Infinity;
  return { game, events };
}

test('seeded opening and procedural traffic replay exactly after reset', () => {
  const game = new SkateGame({ seed: 12345 });
  const initial = structuredClone(game.state);
  game.start();
  advance(game, 4, { steer: 0.2, tuck: true });
  // The route may include a collision, so progress is not a fixed distance.
  // Replay the entire resulting state to verify determinism through impacts.
  assert.ok(game.state.distance > 0);
  const firstRun = structuredClone(game.state);
  game.reset();
  assert.deepEqual(game.state, initial);
  assert.equal(game.state.phase, 'ready');
  game.start();
  advance(game, 4, { steer: 0.2, tuck: true });
  assert.deepEqual(game.state, firstRun);
});

test('pause freezes all public simulation state and resume requires jump release', () => {
  const { game } = isolatedGame();
  advance(game, 1);
  game.pause();
  const paused = structuredClone(game.state);
  advance(game, 10, { steer: 1, jump: true });
  assert.deepEqual(game.state, paused);
  game.resume();
  game.update(1 / 60, { jump: true });
  assert.equal(game.state.grounded, true);
  game.update(1 / 60, { jump: false });
  game.update(1 / 60, { jump: true });
  assert.equal(game.state.grounded, false);
});

test('ramp follows the deck, launches automatically, and awards a landing', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
  advance(game, 0.4);
  assert.ok(game.state.y > 0, 'rider rides up the ramp deck');
  advance(game, 0.5);
  assert.equal(game.state.grounded, false);
  assert.equal(game.state.ramps, 1);
  assert.ok(game.state.y > 2);
  advance(game, 2);
  assert.equal(game.state.grounded, true);
  assert.equal(events.filter((e) => e.type === 'ramp').length, 1);
  assert.equal(events.filter((e) => e.type === 'land').length, 1);
  assert.ok(events.find((e) => e.type === 'land').points >= 150);
});

test('jump is edge-triggered and exactly one kickflip can be credited per airtime', () => {
  const { game, events } = isolatedGame();
  advance(game, 0.2, { jump: true });
  assert.equal(events.filter((e) => e.type === 'jump').length, 1);
  assert.equal(events.filter((e) => e.type === 'trick').length, 0);
  game.update(0.016, { jump: false });
  game.update(0.016, { jump: true });
  game.update(0.016, { jump: false });
  game.update(0.016, { jump: true });
  assert.equal(events.filter((e) => e.type === 'trick').length, 1);
  advance(game, 1.2, { jump: true });
  assert.equal(events.filter((e) => e.type === 'jump').length, 1);
  assert.equal(game.state.flips, 1);
  assert.ok(events.find((e) => e.type === 'land').kickflip);
});

test('coins score once, advance combos, and are collected with swept motion', () => {
  const objects = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, type: 'coin', x: 0, z: 1 + i * 2, y: 0.85 }));
  const { game, events } = isolatedGame(objects);
  advance(game, 1.3);
  assert.equal(game.state.coins, 6);
  assert.equal(game.state.combo, 2);
  assert.equal(game.state.bestCombo, 2);
  assert.equal(events.filter((e) => e.type === 'coin').length, 6);
  assert.ok(game.state.score > 150);
  advance(game, 1);
  assert.equal(game.state.coins, 6);
});

test('traffic collision costs one heart and grace prevents repeat damage', () => {
  const { game, events } = isolatedGame([
    { id: 1, type: 'car', x: 0, z: 4, speed: -3 },
    { id: 2, type: 'car', x: 0, z: 6, speed: -3 },
  ]);
  advance(game, 0.7);
  assert.equal(game.state.lives, 2);
  assert.ok(game.state.invincible > 0);
  assert.equal(events.filter((e) => e.type === 'hit').length, 1);
  assert.ok(game.state.speed < 8);
});

test('sufficient airborne clearance safely passes over a car', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'car', x: 0, z: 5, speed: 0 }]);
  game.state.grounded = false;
  game.state.y = 3;
  game.state.vy = 6;
  advance(game, 0.8);
  assert.equal(game.state.lives, 3);
  assert.equal(events.filter((e) => e.type === 'hit').length, 0);
  assert.ok(game.state.z > 7.2);
});

test('near-miss awards only once, while direct hit never awards close-call points', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'car', x: 2.45, z: 4, speed: 0 }]);
  advance(game, 1.3);
  assert.equal(game.state.nearMisses, 1);
  assert.equal(events.filter((e) => e.type === 'near-miss').length, 1);
  assert.equal(game.state.lives, 3);
});

test('third impact ends the run and subsequent updates leave it frozen', () => {
  const { game, events } = isolatedGame();
  for (let i = 0; i < 3; i++) {
    game.state.invincible = 0;
    game.state.objects = [{ id: i + 1, type: 'car', x: 0, z: game.state.z + 1, speed: -3 }];
    game.update(0.1);
  }
  assert.equal(game.state.phase, 'crashed');
  assert.equal(game.state.lives, 0);
  assert.equal(events.filter((e) => e.type === 'gameover').length, 1);
  const crashed = structuredClone(game.state);
  advance(game, 5, { steer: 1, jump: true });
  assert.deepEqual(game.state, crashed);
  game.start();
  assert.equal(game.state.lives, 3);
  assert.equal(game.state.distance, 0);
  assert.equal(game.state.phase, 'playing');
});

test('fatal contact publishes settled records and cannot award coins after gameover', () => {
  for (const coinFirst of [true, false]) {
    const records = [];
    const game = new SkateGame({ onEvent: event => {
      records.push({ event, score: game.state.score, distance: game.state.distance, coins: game.state.coins });
    } });
    game.start();
    game.nextRow = Infinity;
    const coin = { id: 1, type: 'coin', x: 0, z: 100.6, y: .85 };
    const car = { id: 2, type: 'car', x: 0, z: 103.62, speed: 0 };
    Object.assign(game.state, {
      lives: 1, z: 100.49, distance: 100.49, score: 200, speed: 24,
      objects: coinFirst ? [coin, car] : [car, coin],
    });

    game.update(1 / 90);

    assert.equal(game.state.phase, 'crashed');
    assert.equal(game.state.score, 201, 'the final contact position contributes to the record');
    assert.equal(game.state.coins, 0, 'a fatal impact ends collectible processing');
    assert.deepEqual(records.map(({ event }) => event.type), ['hit', 'gameover']);
    const published = records.at(-1);
    for (const key of ['score', 'distance', 'coins']) {
      assert.equal(published.event[key], game.state[key], `gameover ${key} matches the final state`);
      assert.equal(published[key], game.state[key], `synchronous record readers see final ${key}`);
    }
  }
});

test('steering remains inside the road, braking slows, and tuck stays bounded', () => {
  const { game } = isolatedGame();
  advance(game, 3, { steer: 1 });
  assert.equal(game.state.x, GAME_CONFIG.riderLimit);
  advance(game, 4, { steer: -1, tuck: true });
  assert.equal(game.state.x, -GAME_CONFIG.riderLimit);
  const tuckedSpeed = game.state.speed;
  advance(game, 2, { brake: true });
  assert.ok(game.state.speed < tuckedSpeed);
  assert.ok(game.state.speed > 5 && game.state.speed < 6.1);
  assert.ok(tuckedSpeed <= GAME_CONFIG.maxSpeed);
});

test('long run keeps object count bounded and every traffic row has an open lane', () => {
  const game = new SkateGame({ seed: 988 });
  game.start();
  let maxObjects = 0;
  let sawCentreTraffic = false;
  for (let i = 0; i < 24000; i++) {
    // Keep the test rider above all traffic to exercise distant generation;
    // invulnerability alone no longer disables physical contact.
    game.state.invincible = 100;
    game.state.y = 10;
    game.state.vy = 0;
    game.state.grounded = false;
    game.update(1 / 60, { tuck: true });
    maxObjects = Math.max(maxObjects, game.state.objects.length);
    for (const car of game.state.objects.filter((o) => o.type === 'car')) {
      assert.ok(Math.abs(car.x) <= 3.4, 'traffic keeps a safe side corridor available');
      if (car.x === 0) sawCentreTraffic = true;
    }
  }
  assert.ok(game.state.distance > 6000);
  assert.ok(maxObjects < 110, `maximum active objects was ${maxObjects}`);
  assert.ok(sawCentreTraffic, 'remaining motionless in the centre must not avoid every hazard');
  assert.ok(game.state.speed <= GAME_CONFIG.maxSpeed);
});

test('invalid or stalled frame times never teleport the rider', () => {
  const { game } = isolatedGame();
  for (const dt of [NaN, Infinity, -1, 0]) game.update(dt);
  assert.equal(game.state.z, 0);
  game.update(90);
  assert.ok(game.state.z > 0 && game.state.z < 1.5);
});

test('ramp support follows the full deck and launches only at the real lip', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
  game.state.z = 6.45;
  game.update(1 / 90);
  assert.equal(game.state.grounded, true, 'old launch point must still be grounded');
  assert.equal(game.state.ramps, 0);
  assert.ok(Math.abs(game.state.y - rampDeckHeight(game.state.z - 5)) < 1e-9);
  assert.equal(game.state.surfacePitch, RAMP_SURFACE_ANGLE);
  while (game.state.z < 7.01) game.update(1 / 90);
  assert.equal(game.state.ramps, 1);
  assert.equal(game.state.grounded, false);
  assert.ok(game.state.y >= rampDeckHeight(RAMP.halfLength));
  assert.equal(game.state.surfacePitch, ROAD_ANGLE);
  assert.equal(events.filter((e) => e.type === 'ramp').length, 1);
});

test('steering off an elevated ramp preserves height and does not award an ollie', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
  game.state.x = RAMP.halfWidth - 0.02;
  game.state.z = 5;
  game.state.velocityX = 8;
  game.state.y = rampDeckHeight(0);
  const startY = game.state.y;
  game.update(1 / 90, { steer: 1 });
  assert.equal(game.state.grounded, false);
  assert.equal(game.state.y, startY);
  advance(game, 0.7, { steer: 1 });
  assert.equal(game.state.grounded, true);
  assert.equal(game.state.y, 0);
  assert.equal(game.state.ramps, 0);
  assert.equal(events.filter((e) => e.type === 'land').length, 0);
});

test('a descending rider can land on the ramp deck rather than through it', () => {
  const { game, events } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
  game.state.z = 4.7;
  game.state.grounded = false;
  game.state.y = rampDeckHeight(-0.3) + 0.025;
  game.state.vy = -2;
  game.update(1 / 90);
  assert.equal(game.state.grounded, true);
  assert.ok(Math.abs(game.state.y - rampDeckHeight(game.state.z - 5)) < 1e-9);
  assert.equal(game.state.surfacePitch, RAMP_SURFACE_ANGLE);
  assert.equal(events.filter((e) => e.type === 'ramp').length, 0);
});

test('vehicle roof variants and full cone height determine vertical clearance', () => {
  function livesAfter(type, variant, y) {
    const { game } = isolatedGame([{ id: 1, type, x: 0, z: 0.5, speed: 0, variant }]);
    game.state.grounded = false;
    game.state.y = y;
    game.state.vy = 0;
    game.update(1 / 90);
    return game.state.lives;
  }
  assert.equal(livesAfter('car', 0, 1.6), 3);
  assert.equal(livesAfter('car', 1, 1.6), 2);
  assert.equal(livesAfter('car', 2, 1.6), 2);
  assert.equal(livesAfter('car', 1, carClearanceHeight(1) + 0.03), 3);
  assert.equal(livesAfter('cone', 0, 0.65), 2);
  assert.equal(livesAfter('cone', 0, CONE_CLEARANCE_HEIGHT + 0.03), 3);
});

test('grounded lateral entry cannot teleport the rider up the ramp wall', () => {
  for (const side of [-1, 1]) {
    const { game } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
    game.state.z = 5.8;
    game.state.x = side * (RAMP.halfWidth + 0.02);
    game.state.velocityX = -side * 8;
    game.update(1 / 90, { steer: -side });
    assert.ok(Math.abs(game.state.x) > RAMP.halfWidth);
    assert.equal(game.state.y, 0);
    assert.equal(game.state.grounded, true);
    advance(game, 0.25, { steer: -side });
    assert.equal(game.state.ramps, 0, 'side approach must not launch at the lip');
  }
});

test('shallow ramp toe remains accessible from the side', () => {
  const { game } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
  game.state.z = 3.03;
  game.state.x = RAMP.halfWidth + 0.02;
  game.state.velocityX = -8;
  game.update(1 / 90, { steer: -1 });
  assert.ok(game.state.x < RAMP.halfWidth);
  assert.equal(game.state.grounded, true);
  assert.ok(game.state.y > 0 && game.state.y < 0.12);
});

test('airborne lateral entry clears the ramp only when above its deck', () => {
  for (const height of [0.2, 1.5]) {
    const { game } = isolatedGame([{ id: 1, type: 'ramp', x: 0, z: 5 }]);
    game.state.z = 5.3;
    game.state.x = RAMP.halfWidth + 0.02;
    game.state.velocityX = -8;
    game.state.grounded = false;
    game.state.y = height;
    game.state.vy = -1;
    game.update(1 / 90, { steer: -1 });
    assert.equal(game.state.x < RAMP.halfWidth, height > rampDeckHeight(0.3));
    assert.equal(game.state.grounded, false);
    assert.ok(game.state.y < height && game.state.y > height - 0.1);
  }
});

test('session telemetry reports peak speed and remaining combo window without changing scoring', () => {
  const objects=Array.from({length:6},(_,i)=>({id:i+1,type:'coin',x:0,z:1+i*2,y:.85}));
  const {game}=isolatedGame(objects);
  assert.equal(game.comboRemaining,0);
  advance(game,1.3);
  assert.equal(game.state.combo,2);
  assert.ok(game.comboRemaining>0 && game.comboRemaining<=1);
  const before=game.comboRemaining;
  game.pause();
  advance(game,2);
  assert.equal(game.comboRemaining,before);
  game.resume();
  advance(game,1,{tuck:true});
  assert.ok(game.comboRemaining<before);
  const peak=game.state.peakSpeed;
  assert.ok(peak>=game.state.speed && peak>10);
  advance(game,8,{brake:true});
  assert.equal(game.comboRemaining,0);
  assert.equal(game.state.combo,1);
  assert.equal(game.state.peakSpeed,peak);
  game.reset();
  assert.equal(game.state.peakSpeed,0);
  assert.equal(game.comboRemaining,0);
});
