// Distance-based, deterministic objectives. No browser or renderer dependency.
// The director never changes traffic, physics, hearts or the course RNG.
const GAP = 15;
const MAX_TIER = 3;
const goal = (kind, label, target) => ({ kind, label, target, value: 0 });

const patterns = [
  t => ({ title: 'Sun trail', window: 135 + t * 20, base: 350,
    goals: [goal('coin', 'Coins', 6 + t * 2)] }),
  t => ({ title: 'Above the road', window: 185 + t * 35, base: 500,
    goals: [goal('ramp-land', 'Ramp landings', 1 + Number(t >= 2))] }),
  t => ({ title: 'Thread the needle', window: 230 + t * 30, base: 650,
    goals: [goal('near-miss', 'Close calls', 1 + Number(t >= 1)), goal('coin', 'Coins', 5 + t)] }),
  t => ({ title: 'Smooth operator', window: 100 + t * 30, base: 500,
    goals: [goal('clean', 'Clean metres', 100 + t * 30)] }),
  t => ({ title: 'Flip & flow', window: 185 + t * 30, base: 600,
    goals: [goal('flip-land', 'Landed flips', 1 + Number(t >= 2)), goal('coin', 'Coins', 7 + t)] }),
  t => ({ title: 'The full line', window: 270 + t * 40, base: 900,
    goals: [goal('ramp-land', 'Ramp landings', 1), goal('near-miss', 'Close calls', 1 + Number(t >= 2)),
      goal('coin', 'Coins', 6 + t * 2)] }),
];

function startChallenge(line, distance) {
  const tier = Math.min(MAX_TIER, Math.floor(line.completed / patterns.length));
  const { title, window, base, goals } = patterns[line.attempt % patterns.length](tier);
  line.active = {
    number: ++line.attempt, title, tier: tier + 1, goals,
    start: distance, deadline: distance + window,
    // Lock in the quoted reward at the start. Never multiply it by combo.
    reward: Math.round(base * (1 + tier * 0.2 + Math.min(line.streak, 3) * 0.25)),
  };
  line.lastResult = null;
}

export function createLineState() {
  const line = { attempt: 0, completed: 0, missed: 0, streak: 0,
    bestStreak: 0, bonus: 0, active: null, lastResult: null, nextAt: 0 };
  startChallenge(line, 0);
  return line;
}

function finish(line, distance, success, reason) {
  const { title, number, reward } = line.active;
  const points = success ? reward : 0;
  if (success) {
    line.completed++;
    line.streak++;
    line.bestStreak = Math.max(line.bestStreak, line.streak);
    line.bonus += points;
  } else {
    line.missed++;
    line.streak = 0;
  }
  line.lastResult = { number, title, success, reason, points };
  line.active = null;
  line.nextAt = distance + GAP;
  return { type: success ? 'line-complete' : 'line-missed', ...line.lastResult };
}

// Call after a settled physics substep, with only events from that step.
// Fatal steps never reach here. Results last for a short distance so braking,
// pausing and frame rate cannot consume the next objective's window.
export function advanceLine(line, distance, events = []) {
  if (!line.active) {
    if (distance >= line.nextAt) {
      startChallenge(line, distance);
      return { type: 'line-start', title: line.active.title };
    }
    return null;
  }
  const active = line.active;
  const clean = active.goals[0].kind === 'clean';
  const hit = events.some(event => event.type === 'hit');
  if (clean && hit) return finish(line, distance, false, 'Collision');
  if (!clean && distance > active.deadline) return finish(line, distance, false, 'Distance limit');

  for (const objective of active.goals) {
    if (objective.kind === 'clean') {
      objective.value = Math.min(objective.target, Math.max(0, distance - active.start));
      continue;
    }
    for (const event of events) {
      const landed = event.type === 'land' && event.clean !== false && !hit;
      if (event.type === objective.kind ||
          (objective.kind === 'ramp-land' && landed && event.origin === 'ramp') ||
          (objective.kind === 'flip-land' && landed && event.kickflip)) {
        objective.value = Math.min(objective.target, objective.value + 1);
      }
    }
  }
  if (active.goals.every(objective => objective.value >= objective.target)) {
    return finish(line, distance, true, 'Completed');
  }
  return null;
}

export function lineProgress(line, distance) {
  const active = line.active;
  if (!active) return { fraction: 0, remaining: Math.max(0, Math.ceil(line.nextAt - distance)) };
  return {
    fraction: active.goals.reduce((sum, item) => sum + item.value / item.target, 0) / active.goals.length,
    remaining: Math.max(0, Math.ceil(active.deadline - distance)),
  };
}
