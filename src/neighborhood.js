import { SIDEWALK_WALK_X, SIDEWALK_DOG_X } from './geometry.js';

// The pavement is too narrow for two people (especially shopping bags) to
// pass safely. Each side has a walking direction and people match the pace
// of the person ahead. Positions live in world space, never camera space.
export const PEDESTRIAN = Object.freeze({ halfWidth: .48, halfLength: .42, gap: .55 });
export const DOG = Object.freeze({ halfWidth: .24, halfLength: .55, lead: 1.4 });
export const PARKED_CAR = Object.freeze({ x: 33.7, spacing: 38, halfLength: 1.92 });
const BEHIND = 110, AHEAD = 150;

export class NeighborhoodLife {
  constructor() { this.reset(); }

  reset(playerZ = 0) {
    this.pedestrians = Array.from({ length: 10 }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      return { id:i, side, direction:side, x:side * SIDEWALK_WALK_X,
        z:playerZ - 82 + Math.floor(i / 2) * 48 + (side > 0 ? 9 : 0),
        speed:0, desiredSpeed:.48 + ((i * 7) % 5) * .065,
        stride:i * 1.7, hasDog:i === 2 };
    });
    this.parkedCars = Array.from({ length: 8 }, (_, i) => ({
      id:i, side:i % 2 ? 1 : -1, x:(i % 2 ? 1 : -1) * PARKED_CAR.x,
      z:playerZ - 65 + Math.floor(i / 2) * PARKED_CAR.spacing + (i % 2 ? 14 : 0),
    }));
    return this;
  }

  update(dt, playerZ, { active = true, motion = true } = {}) {
    if (!Number.isFinite(playerZ)) return this;
    const step = active && motion && Number.isFinite(dt) ? Math.max(0, Math.min(dt, .12)) : 0;
    // Recycle only beyond the view. Find a clear spot before showing anyone;
    // a restart or large seek cannot stack all the neighbors at one point.
    for (const person of this.pedestrians) {
      if (person.z >= playerZ - BEHIND && person.z <= playerZ + AHEAD) continue;
      let candidate = person.z < playerZ - BEHIND ? playerZ + 130 : playerZ - 92;
      while (this.pedestrians.some(other => other !== person && other.side === person.side &&
          Math.abs(other.z - candidate) < 5)) candidate += person.z < playerZ - BEHIND ? -7 : 7;
      person.z = candidate;
      person.speed = 0;
    }
    for (const side of [-1, 1]) {
      const lane = this.pedestrians.filter(p => p.side === side).sort((a,b) => side * (b.z - a.z));
      let leader = null;
      for (const person of lane) {
        const space = leader ? Math.max(0, side * (leader.z - person.z) -
          PEDESTRIAN.halfLength * 2 - PEDESTRIAN.gap -
          (person.hasDog ? DOG.lead + DOG.halfLength - PEDESTRIAN.halfLength + .07 : 0)) : Infinity;
        const travel = Math.min(person.desiredSpeed * step, space);
        person.z += side * travel;
        // Preserve the gait pose while paused or motion is disabled. Zeroing
        // speed here made the renderer snap every walking person upright.
        if (step > 0) person.speed = travel / step;
        person.stride += travel * 7;
        leader = person;
      }
    }
    const owner = this.pedestrians.find(p => p.hasDog);
    this.dog = { x:owner.side * SIDEWALK_DOG_X, z:owner.z + owner.direction * DOG.lead,
      direction:owner.direction, stride:owner.stride, speed:owner.speed };
    for (const car of this.parkedCars) {
      if (car.z >= playerZ - BEHIND && car.z <= playerZ + AHEAD) continue;
      let candidate = playerZ + 135;
      while (this.parkedCars.some(other => other !== car && other.side === car.side &&
          Math.abs(other.z - candidate) < PARKED_CAR.spacing)) candidate -= PARKED_CAR.spacing;
      car.z = candidate;
    }
    return this;
  }
}
