/**
 * The simulation has no renderer or browser dependencies. Distances are metres,
 * time is seconds, and +z is downhill. Rendering can sample `state` every frame.
 */
import { ROAD_ANGLE, RAMP, RAMP_SURFACE_ANGLE, rampDeckHeight, CAR_STYLE_COUNT } from './geometry.js';
import { COLLISION, footprint, obstacleHeight, sweepBox } from './collision.js';
import { canPlaceSolid, stepTraffic } from './traffic.js';
import { createLineState, advanceLine } from './line-challenges.js';

export const GAME_CONFIG = Object.freeze({
  roadHalfWidth: 6.5,
  riderLimit: 5.44,
  gravity: 17.5,
  maxSpeed: 24,
  maxFrameTime: 0.12,
  physicsStep: 1 / 90,
  horizon: 132,
  invincibility: 2.6,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;

function randomGenerator(seed) {
  let n = seed >>> 0;
  return () => {
    n += 0x6d2b79f5;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The deck occupies the same horizontal footprint as the rendered wedge.
function rampSurfaceAt(objects, x, z) {
  let support = null;
  for (const ramp of objects) {
    if (ramp.type !== 'ramp' || Math.abs(x - ramp.x) > RAMP.halfWidth) continue;
    const localZ = z - ramp.z;
    if (localZ < -RAMP.halfLength || localZ > RAMP.halfLength) continue;
    const height = rampDeckHeight(localZ);
    if (!support || height > support.height) support = { height };
  }
  return support;
}

// A rider may roll onto the shallow front of the deck, but cannot teleport
// upwards through its vertical side. Test the boundary crossing itself so a
// diagonal approach cannot bypass the side or trigger a phantom lip launch.
function constrainRampSide(state, previous, dt) {
  const deltaX = state.x - previous.x;
  for (const ramp of state.objects) {
    if (ramp.type !== 'ramp') continue;
    const side = Math.sign(previous.x - ramp.x);
    if (Math.abs(previous.x - ramp.x) <= RAMP.halfWidth) continue;
    const edge = ramp.x + side * (RAMP.halfWidth + COLLISION.board.halfWidth);
    // The deck/axles have width. A centre point just outside the wedge must
    // not let half the board travel through its vertical side as it rises.
    let t = 0;
    if (Math.abs(previous.x - ramp.x) > RAMP.halfWidth + COLLISION.board.halfWidth) {
      if (Math.abs(deltaX) < 1e-8) continue;
      t = (edge - previous.x) / deltaX;
      if (t < 0 || t > 1) continue;
    } else if (Math.abs(state.x - ramp.x) >= RAMP.halfWidth + COLLISION.board.halfWidth) {
      continue;
    }
    const localZ = mix(previous.z, state.z, t) - ramp.z;
    if (localZ < -RAMP.halfLength || localZ >= RAMP.halfLength) continue;
    const elapsed = dt * t;
    const crossingY = state.grounded ? previous.y :
      previous.y + state.vy * elapsed - 0.5 * GAME_CONFIG.gravity * elapsed * elapsed;
    // Allow a small, wheel-sized step at the shallow toe of the ramp.
    if (crossingY + 0.12 >= rampDeckHeight(localZ)) continue;
    state.x = edge + side * COLLISION.skin;
    state.velocityX = 0;
    break;
  }
}

export class SkateGame {
  constructor({ onEvent = () => {}, seed = 8242026 } = {}) {
    this.onEvent = onEvent;
    this.seed = seed >>> 0;
    this.environment = { grip: 1, visibility: 1 };
    this.reset();
  }

  get state() {
    return this._state;
  }

  get comboRemaining() { return clamp(this.chainTimer / 7, 0, 1); }

  setEnvironment({ grip = 1, visibility = 1 } = {}) {
    this.environment.grip = Number.isFinite(grip) ? clamp(grip, 0.45, 1) : 1;
    this.environment.visibility = Number.isFinite(visibility) ? clamp(visibility, 0.25, 1) : 1;
  }

  reset() {
    this.random = randomGenerator(this.seed);
    this.nextId = 1;
    this.nextRow = 111;
    this.row = 0;
    this.bonusScore = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.jumpHeld = false;
    this.suppressJumpUntilRelease = false;
    this.hasFlipped = false;
    this.airOrigin = '';
    this.impactSlowdown = 0;
    this.airDamaged = false;
    this.lineEvents = [];
    this._state = {
      phase: 'ready',
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      velocityX: 0,
      speed: 0,
      peakSpeed: 0,
      distance: 0,
      score: 0,
      coins: 0,
      combo: 1,
      bestCombo: 1,
      airTime: 0,
      totalAirTime: 0,
      lives: 3,
      invincible: 0,
      trick: '',
      grounded: true,
      surfacePitch: ROAD_ANGLE,
      nearMisses: 0,
      ramps: 0,
      flips: 0,
      elapsed: 0,
      line: createLineState(),
      objects: [],
    };
    this._openingRun();
    this._populate();
    return this._state;
  }

  start() {
    if (this._state.phase === 'playing') return;
    if (this._state.phase === 'paused') return this.resume();
    if (this._state.phase === 'crashed') this.reset();
    this._state.phase = 'playing';
    this._state.speed = 10;
    this._state.peakSpeed = 10;
    this.jumpHeld = false;
  }

  pause() {
    if (this._state.phase !== 'playing') return;
    this._state.phase = 'paused';
    this.suppressJumpUntilRelease = true;
  }

  resume() {
    if (this._state.phase !== 'paused') return;
    this._state.phase = 'playing';
    this.suppressJumpUntilRelease = true;
  }

  update(dt, input = {}) {
    if (this._state.phase !== 'playing' || !Number.isFinite(dt) || dt <= 0) return;
    const elapsed = Math.min(dt, GAME_CONFIG.maxFrameTime);
    const jump = Boolean(input.jump);
    if (!jump) this.suppressJumpUntilRelease = false;
    if (jump && !this.jumpHeld && !this.suppressJumpUntilRelease) this._jump();
    this.jumpHeld = jump;
    const steer = Number.isFinite(input.steer) ? clamp(input.steer, -1, 1) : 0;
    const controls = { steer, brake: Boolean(input.brake), tuck: Boolean(input.tuck) };
    const steps = Math.ceil(elapsed / GAME_CONFIG.physicsStep);
    const step = elapsed / steps;
    for (let i = 0; i < steps && this._state.phase === 'playing'; i++) {
      this._step(step, controls);
    }
    this._populate();
  }

  _emit(type, details = {}) {
    const s = this._state;
    const event = { type, x: s.x, z: s.z, y: s.y, atDistance: Math.max(s.distance, s.z), ...details };
    if (type === 'coin' || type === 'land' || type === 'near-miss' || type === 'hit') this.lineEvents.push(event);
    this.onEvent(event);
  }

  _add(type, x, z, details = {}) {
    const object = { id: this.nextId++, type, x, z, variant: 0, ...(type==='car'?{autonomous:true}:{}), ...details };
    // The moving queue may have reached a future row before it is generated.
    // Reserve full visible footprints rather than spawning inside traffic.
    if (!canPlaceSolid(object, this._state.objects)) return null;
    this._state.objects.push(object);
    return object;
  }

  _coins(x, from, count = 4, spacing = 3.4, height = 0.85) {
    for (let i = 0; i < count; i++) {
      this._add('coin', x, from + i * spacing, { y: height });
    }
  }

  _openingRun() {
    this._coins(0, 10, 5, 3.6);
    this._add('ramp', 0, 29);
    this._add('coin', 0, 33.4, { y: 2.0 });
    this._add('coin', 0, 37.0, { y: 4.0 });
    this._add('coin', 0, 40.6, { y: 4.1 });
    this._add('coin', 0, 44.2, { y: 2.4 });
    this._add('car', 3.3, 20, { speed: 2.5, direction: 1, color: '#e9b95e', variant: 1 });
    this._add('car', -3.3, 55, { speed: -2.2, direction: -1, color: '#ef8d79', variant: 0 });
    this._coins(2.8, 63, 4, 3.5);
    this._add('ramp', 3.0, 88);
    this._coins(3.0, 91, 4, 3.5, 2.9);
    this._add('cone', -5.0, 59, { variant: 0 });
    this._add('cone', -5.0, 62.5, { variant: 0 });
  }

  _populate() {
    const s = this._state;
    while (this.nextRow < s.z + GAME_CONFIG.horizon) {
      const z = this.nextRow;
      const difficulty = Math.min(1, z / 1700);
      const occupiedSide = this.random() < 0.5 ? -1 : 1;
      const centreLane = this.row > 1 && this.random() < 0.26;
      const lane = centreLane ? 0 : occupiedSide * 3.25;
      const colors = ['#eeb461', '#e38b79', '#7eaeb3', '#c0b1d2', '#f1e7cd', '#80b7a3'];
      const speed = occupiedSide < 0 && !centreLane ? -(2.0 + this.random() * 2.4) : 2.8 + this.random() * 2.1;
      this._add('car', lane, z, {
        speed,
        direction: Math.sign(speed),
        color: colors[Math.floor(this.random() * colors.length)],
        variant: Math.floor(this.random() * CAR_STYLE_COUNT),
      });

      // One traffic lane per row always leaves room to carve around it. Coins
      // lead into the open lane; ramps never share a row with a blocking car.
      const safeLane = -occupiedSide * 3.05;
      if (this.row % 3 === 1) {
        const ramp = this._add('ramp', safeLane, z + 3.5);
        this._coins(safeLane, z - 6, 3, 2.8);
        this._coins(safeLane, z + 8.5, 4, 3.5, ramp ? 2.9 : 0.85);
      } else {
        const coinLane = this.row % 4 === 0 && !centreLane ? 0 : safeLane;
        this._coins(coinLane, z - 4, 4, 3.4);
      }
      if (this.row % 4 === 2) {
        this._add('cone', occupiedSide * 5.25, z + 5);
        this._add('cone', occupiedSide * 5.25, z + 8);
      }
      this.nextRow += 23 - difficulty * 6 + this.random() * 8;
      this.row++;
    }
    s.objects = s.objects.filter((o) => o.z > s.z - 23 && o.z < s.z + 215);
  }

  _jump() {
    const s = this._state;
    if (s.grounded) {
      s.grounded = false;
      s.vy = 8.6;
      s.airTime = 0;
      s.trick = 'OLLIE';
      this.hasFlipped = false;
      this.airOrigin = 'ollie';
      this.airDamaged = false;
      this._emit('jump', { label: 'OLLIE' });
    } else if (!this.hasFlipped && s.y > 0.3 && s.vy > -5.5) {
      this.hasFlipped = true;
      s.flips++;
      s.trick = 'KICKFLIP';
      this._emit('trick', { label: 'KICKFLIP', points: 0 });
    }
  }

  _launchRamp(ramp) {
    const s = this._state;
    ramp.passed = true;
    s.grounded = false;
    s.y = rampDeckHeight(RAMP.halfLength);
    s.surfacePitch = ROAD_ANGLE;
    s.vy = 11.8 + s.speed * 0.035;
    s.airTime = 0;
    s.ramps++;
    s.trick = 'BIG AIR';
    this.hasFlipped = false;
    this.airOrigin = 'ramp';
    this.airDamaged = false;
    this._emit('ramp', { label: 'BIG AIR', objectId: ramp.id });
  }

  _land(height = 0) {
    const s = this._state;
    s.y = height;
    s.vy = 0;
    s.grounded = true;
    const label = this.hasFlipped ? 'KICKFLIP LANDED' : this.airOrigin === 'ramp' ? 'SWEET LANDING' : 'CLEAN OLLIE';
    const base = this.hasFlipped ? 300 : this.airOrigin === 'ramp' ? 150 : this.airOrigin === 'ollie' ? 35 : 0;
    // Rolling off the side of a ramp is a physical fall, not a scored ollie.
    if (base) {
      const points = this._reward(base, this.hasFlipped ? 4 : 2);
      this._emit('land', { label, points, airTime: s.airTime, kickflip: this.hasFlipped,
        origin: this.airOrigin, clean: !this.airDamaged });
    }
    s.airTime = 0;
    s.trick = '';
    this.hasFlipped = false;
    this.airOrigin = '';
  }

  _reward(base, chainGain = 1) {
    const s = this._state;
    const points = base * s.combo;
    this.bonusScore += points;
    this.chain += chainGain;
    this.chainTimer = 7;
    s.combo = Math.min(8, 1 + Math.floor(this.chain / 5));
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    s.score = Math.floor(s.distance * 2 + this.bonusScore);
    return points;
  }

  _hit(object) {
    const s = this._state;
    object.hit = true;
    if (!s.grounded) this.airDamaged = true;
    s.lives--;
    s.invincible = GAME_CONFIG.invincibility;
    s.speed = Math.max(3.5, s.speed * 0.4);
    s.velocityX *= -0.3;
    this.impactSlowdown = 0.9;
    s.combo = 1;
    this.chain = 0;
    this.chainTimer = 0;
    this._emit('hit', { label: s.lives ? 'SHAKE IT OFF' : 'WHAT A RIDE', objectId: object.id, lives: s.lives });
    if (s.lives <= 0) {
      s.phase = 'crashed';
      s.speed = 0;
    }
  }

  _resolveSolidContacts(previous) {
    const s = this._state;
    const resolved = new Set();
    // Find the earliest swept contact, then recheck the remaining path after
    // sliding along that face. Four contacts bound the work in a crowded row.
    for (let iteration = 0; iteration < 4; iteration++) {
      let first = null;
      for (const object of s.objects) {
        if (resolved.has(object) || (object.type !== 'car' && object.type !== 'cone')) continue;
        const body = footprint(object);
        const halfWidth = body.halfWidth + COLLISION.rider.halfWidth;
        const halfLength = body.halfLength + COLLISION.rider.halfLength;
        const contact = sweepBox(previous.x - (object.previousX ?? object.x), previous.z - object.previousZ,
          s.x - object.x, s.z - object.z, halfWidth, halfLength);
        if (!contact) continue;
        const height = obstacleHeight(object);
        const lowest = Math.min(mix(previous.y, s.y, contact.enter), mix(previous.y, s.y, contact.exit));
        const atRoof = object.type === 'car' && previous.y >= height - 1e-6 && s.y <= height + 1e-6;
        if (lowest >= height && !atRoof) continue;
        if (!first || contact.enter < first.contact.enter) first = { object, contact, halfWidth, halfLength, height };
      }
      if (!first) break;
      const { object, contact, halfWidth, halfLength, height } = first;
      resolved.add(object);
      if (object.type === 'car') object.lineTouched = true;
      // A descending board meets a roof from above. It can ride off or ollie
      // again; it must never fall through the cabin during the grace period.
      const overRoof = Math.abs(s.x - object.x) < halfWidth && Math.abs(s.z - object.z) < halfLength;
      if (object.type === 'car' && previous.y >= height - 1e-6 && s.y <= height && overRoof) {
        this._land(height);
        s.surfacePitch = ROAD_ANGLE;
        continue;
      }
      // A solid contact counts even during the heart-loss grace period.
      // A supported roof landing above is not a damaging side/bumper hit.
      this.lineEvents.push({ type: 'line-contact', atDistance: Math.max(s.distance, mix(previous.z, s.z, contact.enter)) });
      if (!s.grounded) this.airDamaged = true;
      if (contact.normalX) {
        const outside = object.x + contact.normalX * (halfWidth + COLLISION.skin);
        const bodyEdge = object.x + contact.normalX * halfWidth;
        if (Math.abs(bodyEdge) < GAME_CONFIG.riderLimit) {
          s.x = clamp(outside, -GAME_CONFIG.riderLimit, GAME_CONFIG.riderLimit);
          if (s.velocityX * contact.normalX < 0) s.velocityX *= -0.12;
        } else {
          // There is no room between the vehicle and curb: stay behind its
          // bumper instead of clamping the rider inside the side of the car.
          contact.normalZ = Math.sign(previous.z - object.previousZ) || -1;
          s.z = object.z + contact.normalZ * (halfLength + COLLISION.skin);
          s.velocityX = 0;
        }
      } else {
        s.z = object.z + contact.normalZ * (halfLength + COLLISION.skin);
      }
      if (!object.hit && s.invincible <= 0) this._hit(object);
      if (contact.normalZ < 0) s.speed = Math.min(s.speed, Math.max(0, object.speed || 0));
      if (s.phase === 'crashed') break;
    }
    // At a corner shared by two vehicles, resolving the second face can put
    // the rider back into the first one. Pick the nearest free contact point
    // from the local rectangle boundaries only when that conflict occurs.
    // Usually the previous position is already the valid, closest solution.
    const solids = s.objects.filter(object =>
      (object.type === 'car' || object.type === 'cone') && s.y < obstacleHeight(object));
    const clearAt = (x, z) => solids.every(object => {
      const body = footprint(object);
      return Math.abs(x - object.x) >= body.halfWidth + COLLISION.rider.halfWidth ||
        Math.abs(z - object.z) >= body.halfLength + COLLISION.rider.halfLength;
    });
    if (clearAt(s.x, s.z)) return;
    const xs = [s.x, previous.x, -GAME_CONFIG.riderLimit, GAME_CONFIG.riderLimit];
    const zs = [s.z, previous.z];
    for (const object of solids) {
      if (Math.abs(object.z - s.z) > 10) continue;
      const body = footprint(object);
      for (const sign of [-1, 1]) {
        const x = object.x + sign * (body.halfWidth + COLLISION.rider.halfWidth + COLLISION.skin);
        if (Math.abs(x) <= GAME_CONFIG.riderLimit) xs.push(x);
        zs.push(object.z + sign * (body.halfLength + COLLISION.rider.halfLength + COLLISION.skin));
      }
    }
    let nearest = null;
    for (const x of xs) for (const z of zs) {
      const distance = (x - s.x) ** 2 + (z - s.z) ** 2;
      if ((!nearest || distance < nearest.distance) && clearAt(x, z)) nearest = { x, z, distance };
    }
    if (nearest) {
      s.x = nearest.x;
      s.z = nearest.z;
      s.velocityX = 0;
      s.speed = 0;
    }
  }

  _step(dt, input) {
    const s = this._state;
    this.lineEvents.length = 0;
    const previous = { x: s.x, z: s.z, y: s.y, distance: s.distance };
    s.elapsed += dt;
    s.invincible = Math.max(0, s.invincible - dt);
    this.impactSlowdown = Math.max(0, this.impactSlowdown - dt);
    this.chainTimer = Math.max(0, this.chainTimer - dt);
    if (this.chainTimer === 0 && s.grounded) {
      this.chain = 0;
      s.combo = 1;
    }

    let targetSpeed = Math.min(21, 10 + s.distance / 95);
    if (input.tuck && !input.brake) targetSpeed += 3;
    if (input.brake) targetSpeed = 5.8;
    if (this.impactSlowdown > 0) targetSpeed = 6;
    targetSpeed = Math.min(GAME_CONFIG.maxSpeed, targetSpeed);
    const grip = this.environment.grip;
    s.speed += (targetSpeed - s.speed) * (1 - Math.exp(-dt * (input.brake ? 5 * grip : 1.5)));
    s.peakSpeed = Math.max(s.peakSpeed, s.speed);

    const steeringSpeed = (input.brake ? 7.1 : 8.6) * (s.grounded ? 1 : 0.83);
    const targetX = input.steer * steeringSpeed;
    // Wet/snowy surfaces lengthen the response and braking distance without
    // random sideways forces or removing the player's ability to steer.
    s.velocityX += (targetX - s.velocityX) * (1 - Math.exp(-dt * 10 * (s.grounded ? grip : 1)));
    s.x += s.velocityX * dt;
    if (Math.abs(s.x) > GAME_CONFIG.riderLimit) {
      s.x = Math.sign(s.x) * GAME_CONFIG.riderLimit;
      s.velocityX = 0;
    }
    s.z += s.speed * dt;

    constrainRampSide(s, previous, dt);
    const support = rampSurfaceAt(s.objects, s.x, s.z);
    s.surfacePitch = ROAD_ANGLE;
    if (!s.grounded) {
      const previousSupport = rampSurfaceAt(s.objects, previous.x, previous.z);
      s.y += s.vy * dt - 0.5 * GAME_CONFIG.gravity * dt * dt;
      s.vy -= GAME_CONFIG.gravity * dt;
      s.airTime += dt;
      s.totalAirTime += dt;
      if (support && s.vy <= 0 && s.y <= support.height &&
          previous.y >= (previousSupport?.height ?? support.height)) {
        this._land(support.height);
        s.surfacePitch = RAMP_SURFACE_ANGLE;
      } else if (s.y <= 0) {
        this._land();
      }
    } else {
      // Test the swept position at the actual lip, including lateral motion.
      for (const ramp of s.objects) {
        if (ramp.type !== 'ramp' || ramp.passed) continue;
        const lip = ramp.z + RAMP.halfLength;
        if (previous.z < ramp.z - RAMP.halfLength || previous.z > lip || s.z < lip) continue;
        const t = clamp((lip - previous.z) / (s.z - previous.z || 1), 0, 1);
        if (Math.abs(mix(previous.x, s.x, t) - ramp.x) > RAMP.halfWidth) continue;
        this._launchRamp(ramp);
        // Finish the substep in the air rather than delaying gravity a frame.
        const remaining = dt * (1 - t);
        s.y += s.vy * remaining - 0.5 * GAME_CONFIG.gravity * remaining * remaining;
        s.vy -= GAME_CONFIG.gravity * remaining;
        s.airTime += remaining;
        s.totalAirTime += remaining;
        break;
      }
      if (s.grounded) {
        if (support) {
          s.y = support.height;
          s.surfacePitch = RAMP_SURFACE_ANGLE;
        } else if (previous.y > 0) {
          // The deck no longer supports the rider. Fall continuously instead
          // of teleporting from its elevated surface back to the asphalt.
          s.grounded = false;
          s.y = previous.y;
          s.vy = 0;
          s.airTime = 0;
          this.hasFlipped = false;
          this.airOrigin = 'drop';
          this.airDamaged = false;
        } else {
          s.y = 0;
        }
      }
    }

    stepTraffic(s.objects, dt, this.environment, s, previous);
    this._resolveSolidContacts(previous);
    s.distance = Math.max(s.distance, s.z);
    s.score = Math.floor(s.distance * 2 + this.bonusScore);
    // End-screen listeners save records synchronously. Publish only after
    // contact separation and the final distance/score have settled, and do
    // not award collectibles after the fatal impact in this substep.
    if (s.phase === 'crashed') {
      this._emit('gameover', { label: 'WHAT A RIDE', score: s.score, distance: s.distance, coins: s.coins });
      return;
    }

    for (const object of s.objects) {
      if (object.collected || object.type === 'ramp') continue;
      const x0 = previous.x - (object.previousX ?? object.x);
      const x1 = s.x - object.x;
      const z0 = previous.z - object.previousZ;
      const z1 = s.z - object.z;
      // A clean pass is credited at full longitudinal clearance, not the
      // centre of the car. Mark it once, even after braking or a recrossing.
      if (object.type === 'car' && !object.linePassed) {
        const clear = footprint(object).halfLength + COLLISION.rider.halfLength + COLLISION.skin;
        if (z0 < -clear) object.lineApproached = true;
        if (object.lineApproached && z1 >= clear) {
          object.linePassed = true;
          if (!object.lineTouched && !object.hit) {
            const t = clamp((clear - z0) / (z1 - z0 || 1), 0, 1);
            this.lineEvents.push({ type: 'line-pass', objectId: object.id,
              atDistance: Math.max(previous.distance, mix(previous.z, s.z, t)) });
          }
        }
      }
      if (Math.min(Math.abs(z0), Math.abs(z1)) > 5 && z0 * z1 > 0) continue;

      if (object.type === 'coin') {
        const contact = sweepBox(x0, z0, x1, z1, 0.88, 0.85);
        if (!contact) continue;
        const riderY = mix(previous.y, s.y, (contact.enter + contact.exit) / 2) + 0.75;
        if (Math.abs(riderY - (object.y ?? 0.85)) > 1.5) continue;
        object.collected = true;
        s.coins++;
        const points = this._reward(25);
        this._emit('coin', { x: object.x, z: object.z, y: object.y ?? 0.85, points, objectId: object.id,
          atDistance: Math.max(previous.distance, mix(previous.z, s.z, (contact.enter + contact.exit) / 2)) });
        continue;
      }

      const isCar = object.type === 'car';
      if (isCar && z0 < 0 && z1 >= 0 && !object.passed) {
        object.passed = true;
        const t = clamp(-z0 / (z1 - z0 || 1), 0, 1);
        const clearance = Math.abs(mix(x0, x1, t));
        if (!object.hit && s.invincible <= 0 && clearance > footprint(object).halfWidth + COLLISION.rider.halfWidth + 0.04 && clearance < footprint(object).halfWidth + COLLISION.rider.halfWidth + 0.85 && s.y < 1.2) {
          s.nearMisses++;
          const points = this._reward(75, 2);
          this._emit('near-miss', { label: 'CLOSE CALL', points, objectId: object.id });
        }
      }
      if (s.phase === 'crashed') break;
    }

    const lineEvent = advanceLine(s.line, s.distance, this.lineEvents, s);
    if (lineEvent) {
      if (lineEvent.type === 'line-complete') {
        this.bonusScore += lineEvent.points;
        s.score = Math.floor(s.distance * 2 + this.bonusScore);
      }
      const { type, ...details } = lineEvent;
      this._emit(type, details);
    }
  }
}
