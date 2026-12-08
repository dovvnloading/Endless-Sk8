// The line director observes the generated course; it never consumes its RNG,
// spawns objects, changes controls, or directs the player toward moving cars.
const MAX_TIER = 3;
const FEEDBACK_TIME = 2.6;
const EPSILON = 1e-6;
const goal = (kind, label, target) => ({ kind, label, target, value: 0 });

const patterns = [
  t => ({ title: 'Sun trail', window: 110 + t * 18, base: 350,
    goals: [goal('coin', 'Coins', 5 + t)] }),
  t => ({ title: 'Above the road', window: 145 + t * 30, base: 500,
    goals: [goal('ramp-land', 'Ramp landings', 1 + Number(t >= 2))] }),
  t => ({ title: 'Thread the needle', window: 165 + t * 25, base: 550,
    goals: [goal('pass', 'Clean passes', 2 + t), goal('coin', 'Coins', 3 + t)] }),
  t => ({ title: 'Smooth operator', window: 150 + t * 35, base: 450,
    goals: [goal('clean', 'Clean metres', 80 + t * 20)] }),
  t => ({ title: 'Flip & flow', window: 140 + t * 25, base: 550,
    goals: [goal('flip-land', 'Landed flips', 1 + Number(t >= 2)), goal('coin', 'Coins', 4 + t)] }),
  t => ({ title: 'The full line', window: 190 + t * 35, base: 800,
    goals: [goal('ramp-land', 'Ramp landings', 1), goal('pass', 'Clean passes', 2 + t),
      goal('coin', 'Coins', 4 + t)] }),
];

// Forecast only generated, usable opportunities. The car estimate is a
// conservative closing-distance estimate, not a prediction of driver AI.
export function forecastLine(course) {
  const coins = [], ramps = [], passes = [];
  const speed = Math.max(6, course.speed || 10);
  for (const object of course.objects || []) {
    const ahead = object.z - course.z;
    if (object.type === 'coin' && !object.collected && ahead >= 3 && ahead <= 108 &&
        (object.y ?? .85) <= 2.25) coins.push(ahead);
    if (object.type === 'ramp' && !object.passed && ahead >= 5 && ahead <= 105) ramps.push(ahead);
    if (object.type === 'car' && !object.linePassed && !object.lineTouched && !object.hit && ahead >= 5) {
      const closing = speed - (object.speed || 0);
      if (closing <= 0) continue;
      const intercept = (ahead + 4) * speed / closing;
      if (intercept <= 115) passes.push(intercept);
    }
  }
  for (const items of [coins, ramps, passes]) items.sort((a,b) => a-b);
  return { coin: coins, 'ramp-land': ramps, pass: passes };
}

function eligible(plan, forecast) {
  return plan.goals.every(g => !forecast[g.kind] || forecast[g.kind].length >= g.target);
}

function choosePlan(line, distance, course) {
  const tier = Math.min(MAX_TIER, Math.floor(line.completed / 5));
  // A purpose-built introduction: four of five opening ground coins leave
  // time to read the ramp at 29 m, even if the fifth coin is missed.
  if (line.attempt === 0) return { index: 0, tier: 0, title: 'Sun trail',
    window: 95, base: 250, goals: [goal('coin', 'Coins', 4)] };
  const forecast = course ? forecastLine(course) : null;
  let selected;
  for (let offset = 0; offset < patterns.length; offset++) {
    const index = (line.cursor + offset) % patterns.length;
    const plan = patterns[index](tier);
    if (index === line.lastPattern && forecast) continue;
    if (!forecast || eligible(plan, forecast)) {
      selected = { ...plan, index, tier };
      break;
    }
  }
  // Clean distance is always available, even on a custom empty course.
  selected ??= { ...patterns[3](tier), index: 3, tier };
  // Reserve space to steer, actually land a ramp (rather than just reach it),
  // and finish a pass. No deadline is silently shortened after activation.
  if (forecast) for (const g of selected.goals) {
    const opportunity = forecast[g.kind]?.[g.target - 1];
    if (opportunity !== undefined) {
      const margin = g.kind === 'ramp-land' ? 48 : g.kind === 'pass' ? 30 : 20;
      selected.window = Math.max(selected.window, Math.ceil(opportunity + margin));
    }
  }
  return selected;
}

function startChallenge(line, distance, course) {
  const { index, tier, title, window, base, goals } = choosePlan(line, distance, course);
  const reward = Math.round(base * (1 + tier * .2 + Math.min(line.streak, 3) * .25));
  line.cursor = (index + 1) % patterns.length;
  line.lastPattern = index;
  line.active = {
    number: ++line.attempt, title, tier: tier + 1, goals,
    start: distance, deadline: distance + window,
    goldDeadline: distance + window * .75,
    reward, goldBonus: Math.round(reward * .2),
    cleanFrom: distance, touched: false,
  };
}

export function createLineState() {
  const line = { attempt: 0, cursor: 0, lastPattern: -1, completed: 0, missed: 0,
    golds: 0, streak: 0, bestStreak: 0, bonus: 0, active: null, lastResult: null };
  startChallenge(line, 0, null);
  return line;
}

function finish(line, distance, success, reason, course, completedAt = distance) {
  const { title, number, reward, goldBonus, goldDeadline, touched } = line.active;
  const gold = success && !touched && completedAt <= goldDeadline + EPSILON;
  const points = success ? reward + (gold ? goldBonus : 0) : 0;
  if (success) {
    line.completed++;
    line.streak++;
    line.bestStreak = Math.max(line.bestStreak, line.streak);
    line.bonus += points;
    if (gold) line.golds++;
  } else {
    line.missed++;
    line.streak = 0;
  }
  line.lastResult = { number, title, success, reason, points, gold,
    until: (course?.elapsed ?? 0) + FEEDBACK_TIME };
  // The new line is playable immediately. The result is an independent
  // presentation ribbon, not a gap in gameplay. Each step belongs to one line.
  startChallenge(line, distance, course);
  return { type: success ? 'line-complete' : 'line-missed', ...line.lastResult };
}

// Events carry the rider's settled progress at the actual pickup/pass/landing,
// not the object's centre. This makes the last fraction of a metre playable.
export function advanceLine(line, distance, events = [], course = null) {
  const a = line.active;
  const at = e => Number.isFinite(e.atDistance) ? e.atDistance : distance;
  const inWindow = e => at(e) >= a.start - EPSILON && at(e) <= a.deadline + EPSILON;
  const valid = events.filter(inWindow).sort((a,b) => at(a) - at(b));
  const contacts = valid.filter(e => e.type === 'hit' || e.type === 'line-contact');
  if (contacts.length) {
    a.touched = true;
    a.cleanFrom = Math.max(a.cleanFrom, ...contacts.map(at));
  }
  const progressDistance = Math.min(distance, a.deadline);
  let completedAt = a.start;
  for (const objective of a.goals) {
    if (objective.kind === 'clean') {
      objective.value = Math.min(objective.target, Math.max(0, progressDistance - a.cleanFrom));
      if (objective.value + EPSILON >= objective.target) completedAt = Math.max(completedAt, a.cleanFrom + objective.target);
      continue;
    }
    if (objective.value >= objective.target) continue;
    for (const e of valid) {
      const landed = e.type === 'land' && e.clean === true && !contacts.length;
      if ((objective.kind === 'coin' && e.type === 'coin') ||
          (objective.kind === 'pass' && e.type === 'line-pass') ||
          (objective.kind === 'ramp-land' && landed && e.origin === 'ramp') ||
          (objective.kind === 'flip-land' && landed && e.kickflip)) {
        objective.value = Math.min(objective.target, objective.value + 1);
        if (objective.value >= objective.target) {
          completedAt = Math.max(completedAt, at(e));
          break;
        }
      }
    }
  }
  if (a.goals.every(g => g.value + EPSILON >= g.target)) {
    // Use the capped deadline on a crossing step; an in-window event remains
    // valid even when the physics step ends just outside the window.
    return finish(line, distance, true, 'Completed', course, completedAt);
  }
  if (distance >= a.deadline) return finish(line, distance, false, 'Distance limit', course);
  return null;
}

export function lineProgress(line, distance) {
  const a = line.active;
  return {
    fraction: a.goals.reduce((sum, g) => sum + g.value / g.target, 0) / a.goals.length,
    remaining: Math.max(0, Math.ceil(a.deadline - distance)),
    goldRemaining: a.touched ? 0 : Math.max(0, Math.ceil(a.goldDeadline - distance)),
  };
}

// One static route cue, never a moving-car target. Prefer the next ramp if a
// ramp landing is needed; otherwise point to a reachable low coin. No RNG.
export function lineCue(line, course) {
  if (!line?.active) return null;
  const needed = kind => line.active.goals.some(g => g.kind === kind && g.value < g.target);
  if (course.grounded === false && needed('ramp-land')) return null;
  const types = needed('ramp-land') ? ['ramp', ...(needed('coin') ? ['coin'] : [])] :
    needed('coin') ? ['coin'] : [];
  for (const type of types) {
    let nearest = null;
    for (const o of course.objects || []) {
      if (o.type !== type || o.collected || o.passed ||
          (type === 'coin' && (o.y ?? .85) > 2.25)) continue;
      const z = o.z - (type === 'ramp' ? 2.25 : 0);
      const ahead = z - course.z;
      // Never light a target beyond the window. Ramp cues also reserve the
      // approximate travel needed to land, using the current downhill speed.
      const landing = type === 'ramp' ? 4 + Math.max(6, course.speed || 10) * 1.45 : 0;
      const budget = line.active.deadline - (course.distance ?? course.z);
      if (ahead < -1 || ahead > 68 || ahead + landing > budget) continue;
      // Don't advertise a last-second lateral cut that the rider cannot make.
      // Align with the static pickup tolerance and reserve reaction distance.
      if (Number.isFinite(course.x)) {
        const speed = Math.max(6, course.speed || 10);
        const steerTime = Math.max(0, ahead / speed - .15);
        const tolerance = type === 'ramp' ? 1.4 : .88;
        if (Math.abs(o.x - course.x) > tolerance + steerTime * 7) continue;
      }
      if (!nearest || z < nearest.z) nearest = { kind: type, x: o.x, z, objectId: o.id };
    }
    if (nearest) return nearest;
  }
  return null;
}
