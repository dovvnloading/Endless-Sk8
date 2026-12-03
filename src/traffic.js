import { COLLISION, footprint, footprintsOverlap } from './collision.js';
import { carClearanceHeight } from './geometry.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function canPlaceSolid(candidate, objects) {
  if (!footprint(candidate)) return true;
  return !objects.some(other => !other.collected && footprintsOverlap(candidate, other, COLLISION.spawnGap));
}

// Traffic runs in the same fixed substeps as the rider. Drivers first select a
// comfortable speed from braking distance/headway. A separate swept constraint
// then guarantees separation even at a frame stall or through a braking queue.
export function stepTraffic(objects, dt, environment = {}, rider = null) {
  const grip = clamp(environment.grip ?? 1, 0.45, 1);
  const visibility = clamp(environment.visibility ?? 1, 0.25, 1);
  const headway = 1.1 + (1 - grip) * 1.8 + (1 - visibility) * 1.2;
  const braking = 4.8 * grip;
  const solids = objects.filter(object => footprint(object));
  const cars = solids.filter(object => object.type === 'car');
  const moves = new Map();
  for (const object of objects) object.previousZ = object.z;

  for (const car of cars) {
    if (!Number.isFinite(car.cruiseSpeed)) car.cruiseSpeed = Number.isFinite(car.speed) ? car.speed : 0;
    const direction = Math.sign(car.cruiseSpeed) || car.direction || 1;
    car.direction = direction;
    const current = Math.max(0, (car.speed || 0) * direction);
    const cruise = Math.abs(car.cruiseSpeed) * (0.72 + visibility * 0.28);
    let desired = cruise;
    const candidates = rider && rider.y < carClearanceHeight(car.variant) ?
      [...solids, { ...rider, type: 'rider', speed: rider.speed || 0 }] : solids;
    for (const other of candidates) {
      if (other === car) continue;
      const body = footprint(other);
      if (Math.abs(car.x - other.x) >= COLLISION.car.halfWidth + body.halfWidth + 0.12) continue;
      const ahead = (other.z - car.z) * direction;
      if (ahead <= 0) continue;
      const gap = ahead - COLLISION.car.halfLength - body.halfLength - COLLISION.trafficGap;
      const leadingSpeed = other.type === 'car' || other.type === 'rider' ? (other.speed || 0) * direction : 0;
      const usableGap = Math.max(0, gap);
      // A stopped object must never be approached faster than the remaining
      // braking distance allows. Moving leaders also retain a time headway.
      const stopSpeed = Math.sqrt(Math.max(0, leadingSpeed) ** 2 + 2 * braking * usableGap);
      const followSpeed = Math.max(0, leadingSpeed + (usableGap - current * headway - 0.55) / headway);
      desired = Math.min(desired, stopSpeed, followSpeed);
      // Settle into a parked queue instead of creeping forever at centimetres
      // per second. A moving leader immediately releases the hold again.
      if (leadingSpeed <= 0.05 && usableGap < 1.2 && current < 0.2) desired = 0;
    }
    const rate = desired < current ? braking : 1.7;
    const speed = current + clamp(desired - current, -rate * dt, rate * dt);
    car.braking = speed < cruise * 0.78 || desired < current - 0.08;
    moves.set(car, direction * speed * dt);
  }

  // A car can only move along its existing lane. Resolve constraints in both
  // directions until a newly stopped leader has propagated to its followers.
  // Every pass only reduces inward travel, so the solution cannot oscillate.
  const ordered = solids.slice().sort((a, b) => a.z - b.z || a.id - b.id);
  for (let pass = 0; pass <= cars.length; pass++) {
    let changed = false;
    for (let i = 0; i < ordered.length; i++) for (let j = i + 1; j < ordered.length; j++) {
      const a = ordered[i], b = ordered[j];
      if (a.type !== 'car' && b.type !== 'car') continue;
      const aa = footprint(a), bb = footprint(b);
      if (Math.abs(a.x - b.x) >= aa.halfWidth + bb.halfWidth + 0.08) continue;
      const da = moves.get(a) || 0, db = moves.get(b) || 0;
      const gap = b.z - a.z - aa.halfLength - bb.halfLength - COLLISION.trafficGap;
      if (da - db <= gap + 1e-10) continue;
      const inwardA = Math.max(0, da), inwardB = Math.max(0, -db);
      const closing = inwardA + inwardB;
      if (closing <= 1e-10) continue;
      const allowance = Math.max(0, gap + Math.max(0, db) + Math.max(0, -da));
      const ratio = Math.min(1, allowance / closing);
      if (inwardA > 0) moves.set(a, da * ratio);
      if (inwardB > 0) moves.set(b, db * ratio);
      changed = true;
    }
    if (!changed) break;
  }
  for (const car of cars) {
    const travel = moves.get(car) || 0;
    if (Math.abs(travel) < Math.abs(car.speed || 0) * dt - 1e-7) car.braking = true;
    car.speed = travel / dt;
    car.z += travel;
  }
}
