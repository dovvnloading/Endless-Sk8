// Small deterministic, renderer-independent flight simulation. Birds follow
// world-space paths, recycling entire formations only beyond the camera.
const TAU = Math.PI * 2;
export const BIRD_COUNT = 6;
export const FLIGHT_BOUNDS = Object.freeze([-88,120]);
const FLOCKS = [
  {
    "x": 12,
    "sweep": 7,
    "turn": 0.24,
    "phase": 0.12,
    "z": 16,
    "speed": 7.4,
    "altitude": 12.8
  },
  {
    "x": 33,
    "sweep": 12,
    "turn": 0.19,
    "phase": 2.1,
    "z": 38,
    "speed": -5.8,
    "altitude": 14.2
  }
];
const FORMATION = [[0,0],[-2.7,-2.6],[3.1,-4.2]];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wrap = (value, period) => ((value % period) + period) % period;
const smoothstep = (lo, hi, value) => {
  const u = clamp((value - lo) / (hi - lo), 0, 1);
  return u * u * (3 - 2 * u);
};

export class BirdFlight {
  constructor() {
    this.samples = Array.from({ length: BIRD_COUNT }, () => ({
      x: 0, z: 0, altitude: 0, yaw: 0, pitch: 0, bank: 0,
      stroke: .12, tip: -.08, visible: true,
    }));
    this.reset();
  }

  reset() {
    this.elapsed = 0;
  }

  update(dt, riderZ, motion = true) {
    if (!motion) {
      // Optional wildlife must not move across the view in reduced-motion mode.
      for (const bird of this.samples) bird.visible = false;
      return this.samples;
    }
    if (Number.isFinite(dt) && dt > 0) this.elapsed += Math.min(dt, .25);
    const t = this.elapsed;
    const [behind, ahead] = FLIGHT_BOUNDS;
    const span = ahead - behind;
    for (let i = 0; i < BIRD_COUNT; i++) {
      const flock = FLOCKS[Math.floor(i / 3)];
      const rank = i % 3;
      const [offsetX, offsetZ] = FORMATION[rank];
      const direction = Math.sign(flock.speed);
      const phase = i * 2.399963;
      const turn = t * flock.turn + flock.phase;
      const wander = t * .83 + phase;
      const spacing = t * .55 + phase;
      const climb = t * .31 + flock.phase + rank * .55;
      const beat = TAU * (t * (1.75 + rank * .13) + i * .237);
      // Each gull eases between powered wingbeats and extended-wing glides.
      const power = smoothstep(-.3, .55, Math.sin(t * .76 + phase * .71));
      const stroke = .13 + (.055 + power * .65) * Math.sin(beat);
      const tip = -.08 + power * (.32 * Math.sin(beat - .85) - .10);
      const centerZ = riderZ + behind + wrap(flock.z + t * flock.speed - riderZ - behind, span);
      const vx = flock.sweep * flock.turn * Math.cos(turn) + .48 * .83 * Math.cos(wander);
      const vz = flock.speed + .34 * .55 * Math.cos(spacing);
      const ax = -flock.sweep * flock.turn ** 2 * Math.sin(turn) - .48 * .83 ** 2 * Math.sin(wander);
      const az = -.34 * .55 ** 2 * Math.sin(spacing);
      const yawRate = (vz * ax - vx * az) / (vx * vx + vz * vz);
      const bird = this.samples[i];
      bird.x = flock.x + flock.sweep * Math.sin(turn) + offsetX + .48 * Math.sin(wander);
      bird.z = centerZ + direction * offsetZ + .34 * Math.sin(spacing);
      bird.altitude = flock.altitude + .95 * Math.sin(climb) + rank * .27 +
        power * .045 * Math.sin(beat - .7);
      bird.yaw = Math.atan2(vx, vz);
      bird.pitch = -Math.atan2(.95 * .31 * Math.cos(climb), Math.hypot(vx, vz)) -
        power * .035 * Math.sin(beat);
      bird.bank = clamp(-yawRate * 2.8, -.36, .36);
      bird.stroke = stroke;
      bird.tip = tip;
      bird.visible = true;
    }
    return this.samples;
  }
}
