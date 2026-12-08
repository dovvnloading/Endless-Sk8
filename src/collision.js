import { RAMP, carClearanceHeight, CONE_CLEARANCE_HEIGHT } from './geometry.js';

// Metres, including mirrors, the pitched car body and the skater's board/arms.
// Keep these conservative: contact should happen before visible meshes overlap.
export const COLLISION = Object.freeze({
  car: Object.freeze({ halfWidth: 1.16, halfLength: 1.92 }),
  rider: Object.freeze({ halfWidth: 1.02, halfLength: 1.05 }),
  board: Object.freeze({ halfWidth: 0.68, halfLength: 1.05 }),
  cone: Object.freeze({ halfWidth: 0.36, halfLength: 0.40 }),
  ramp: Object.freeze({ halfWidth: RAMP.halfWidth + 0.025, halfLength: RAMP.halfLength + 0.06 }),
  skin: 0.012,
  trafficGap: 0.3,
  spawnGap: 1.1,
});

// Cars turn on the sloping road. Reserve a conservative box covering every
// permitted yaw, including mirrors and front/rear corners, from spawn time.
export const MAX_DRIVER_YAW = .17;
export const AUTONOMOUS_CAR = Object.freeze({halfWidth:1.50,halfLength:2.15});
export function carYaw(car) {
  return (car.direction<0?Math.PI:0)+Math.min(MAX_DRIVER_YAW,Math.max(-MAX_DRIVER_YAW,car.driver?.yaw||0));
}
export function footprint(object) {
  if(object.type==='car'&&object.autonomous)return AUTONOMOUS_CAR;
  return COLLISION[object.type] ?? null;
}

export function footprintsOverlap(a, b, padding = 0) {
  const aa = footprint(a), bb = footprint(b);
  return !!aa && !!bb &&
    Math.abs(a.x - b.x) < aa.halfWidth + bb.halfWidth + padding &&
    Math.abs(a.z - b.z) < aa.halfLength + bb.halfLength + padding;
}

export function obstacleHeight(object) {
  return object.type === 'car' ? carClearanceHeight(object.variant) :
    object.type === 'cone' ? CONE_CLEARANCE_HEIGHT : 0;
}

// Swept relative motion against a Minkowski-expanded horizontal box. The
// contact normal supplies a solid response, including initial penetration.
export function sweepBox(x0, z0, x1, z1, halfWidth, halfLength) {
  let enter = 0, exit = 1, normalX = 0, normalZ = 0;
  for (const [origin, delta, halfSize, axis] of [
    [x0, x1 - x0, halfWidth, 'x'],
    [z0, z1 - z0, halfLength, 'z'],
  ]) {
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(origin) > halfSize) return null;
      continue;
    }
    let near = (-halfSize - origin) / delta;
    let far = (halfSize - origin) / delta;
    if (near > far) [near, far] = [far, near];
    if (near > enter) {
      enter = near;
      normalX = axis === 'x' ? -Math.sign(delta) : 0;
      normalZ = axis === 'z' ? -Math.sign(delta) : 0;
    }
    exit = Math.min(exit, far);
    if (enter > exit) return null;
  }
  if (normalX === 0 && normalZ === 0) {
    // A loaded/custom state may start inside a collider. Separate along the
    // nearest face instead of letting invincibility turn it into a ghost.
    if (halfWidth - Math.abs(x0) < halfLength - Math.abs(z0)) {
      normalX = Math.sign(x0) || -Math.sign(x1 - x0) || 1;
    } else {
      normalZ = Math.sign(z0) || -Math.sign(z1 - z0) || -1;
    }
  }
  return { enter, exit, normalX, normalZ };
}
