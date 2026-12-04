// Climate advances in simulation time, so a paused or hidden game cannot
// silently change its lighting or road conditions.
export const SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
export const WEATHER_TYPES = Object.freeze(['auto', 'clear', 'rain', 'snow', 'fog']);
export const TIMES_OF_DAY = Object.freeze(['cycle', 'day', 'sunset', 'night']);
export const ENVIRONMENT_CONFIG = Object.freeze({ dayLength: 360, seasonLength: 300, weatherLength: 80, startHour: 15.5, maxFrameTime: .5 });
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const wrap = (v, period) => ((v % period) + period) % period;
const smoothstep = (a, b, value) => { const t = clamp((value - a) / (b - a)); return t * t * (3 - 2 * t); };
const approach = (value, target, dt, duration) => target + (value - target) * Math.exp(-dt / duration);
const circularApproach = (value, target, period, dt, duration) => wrap(value + (wrap(target - value + period / 2, period) - period / 2) * (1 - Math.exp(-dt / duration)), period);

// Authored fronts are deterministic and leave a clear opening minute. Automatic
// snowfall is seasonal; an explicit Snow choice is available in every season.
const WEATHER_FRONTS = Object.freeze({
  spring: ['clear', 'rain', 'clear', 'fog', 'clear', 'rain'],
  summer: ['clear', 'clear', 'rain', 'clear', 'fog', 'clear'],
  autumn: ['clear', 'rain', 'fog', 'clear', 'rain', 'clear'],
  winter: ['clear', 'snow', 'clear', 'fog', 'snow', 'clear'],
});
const WEATHER_TARGETS = Object.freeze({
  clear: { rain: 0, snowfall: 0, fog: .035, cloud: .1, wind: .35 },
  rain: { rain: 1, snowfall: 0, fog: .28, cloud: .94, wind: 1.35 },
  snow: { rain: 0, snowfall: 1, fog: .32, cloud: .82, wind: .62 },
  fog: { rain: 0, snowfall: 0, fog: 1, cloud: .68, wind: .16 },
});
// Golden hour needs a low sun that still illuminates the street. At 18:00
// the sun is already on the horizon and the sky has begun blending to night.
const FIXED_HOURS = Object.freeze({ day: 13, sunset: 17.25, night: .5 });

export function formatEnvironmentTime(hour) {
  const minutes = Math.round(wrap(hour, 24) * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export class EnvironmentController {
  constructor(settings = {}) {
    this.settings = { timeOfDay: 'cycle', weather: 'auto', season: 'summer' };
    this.elapsed = 0;
    this.state = {
      elapsed: 0, hour: ENVIRONMENT_CONFIG.startHour, time: ENVIRONMENT_CONFIG.startHour,
      season: 'summer', seasonIndex: 1, seasonWeights: [0, 1, 0, 0], weather: 'clear',
      rain: 0, snowfall: 0, fog: .035, cloud: .1, wind: .35, wetness: 0, snowCover: 0, snow: 0,
      daylight: 1, night: 0, dusk: 0, sunHeight: 1, grip: 1, visibility: 1, temperature: 22,
      timeLabel: '15:30', label: 'Summer · Clear · 15:30',
    };
    this.configure(settings, { immediate: true });
  }

  configure(settings = {}, { immediate = false } = {}) {
    if (TIMES_OF_DAY.includes(settings.timeOfDay)) this.settings.timeOfDay = settings.timeOfDay;
    if (WEATHER_TYPES.includes(settings.weather)) this.settings.weather = settings.weather;
    if (settings.season === 'cycle' || SEASONS.includes(settings.season)) this.settings.season = settings.season;
    this._sample(0, immediate);
    return this.state;
  }

  reset(settings = {}) {
    this.elapsed = 0;
    return this.configure(settings, { immediate: true });
  }

  update(dt, { active = true } = {}) {
    if (!active || !Number.isFinite(dt) || dt <= 0) return this.state;
    const step = Math.min(dt, ENVIRONMENT_CONFIG.maxFrameTime);
    this.elapsed += step;
    this._sample(step, false);
    return this.state;
  }

  _sample(dt, immediate) {
    const state = this.state;
    const seasonTarget = this.settings.season === 'cycle'
      ? (1 + Math.floor(this.elapsed / ENVIRONMENT_CONFIG.seasonLength)) % 4
      : SEASONS.indexOf(this.settings.season);
    state.season = SEASONS[seasonTarget];
    state.seasonIndex = immediate ? seasonTarget : circularApproach(state.seasonIndex, seasonTarget, 4, dt, 3.5);
    // Blend selected palettes directly, without passing through a third season.
    for (let i = 0; i < 4; i++) {
      const targetWeight = i === seasonTarget ? 1 : 0;
      state.seasonWeights[i] = immediate ? targetWeight : approach(state.seasonWeights[i], targetWeight, dt, 3.5);
    }
    const hourTarget = this.settings.timeOfDay === 'cycle'
      ? wrap(ENVIRONMENT_CONFIG.startHour + this.elapsed * 24 / ENVIRONMENT_CONFIG.dayLength, 24)
      : FIXED_HOURS[this.settings.timeOfDay];
    state.hour = immediate ? hourTarget : circularApproach(state.hour, hourTarget, 24, dt, 2.4);
    state.time = state.hour;
    state.sunHeight = Math.sin((state.hour - 6) / 24 * Math.PI * 2);
    state.daylight = smoothstep(-.18, .35, state.sunHeight);
    state.night = 1 - smoothstep(-.18, .12, state.sunHeight);
    state.dusk = (1 - smoothstep(.03, .42, Math.abs(state.sunHeight))) * (1 - state.night * .65);
    const fronts = WEATHER_FRONTS[state.season];
    state.weather = this.settings.weather === 'auto'
      ? fronts[Math.floor(this.elapsed / ENVIRONMENT_CONFIG.weatherLength) % fronts.length]
      : this.settings.weather;
    const target = WEATHER_TARGETS[state.weather];
    for (const field of ['rain', 'snowfall', 'fog', 'cloud', 'wind']) {
      state[field] = immediate ? target[field] : approach(state[field], target[field], dt, field === 'fog' ? 5 : 3);
    }
    const winter = state.seasonWeights[3];
    const snowTarget = Math.max(winter * (state.weather === 'rain' ? .25 : .68), target.snowfall * .94);
    const wetTarget = Math.max(state.rain, state.snowfall * .2, state.fog * .08);
    state.wetness = immediate ? wetTarget : approach(state.wetness, wetTarget, dt, wetTarget > state.wetness ? 3 : 22);
    state.snowCover = immediate ? snowTarget : approach(state.snowCover, snowTarget, dt, snowTarget > state.snowCover ? 6 : 16);
    state.snow = state.snowCover;
    state.grip = clamp(1 - state.wetness * .16 - state.snowCover * .2, .62, 1);
    state.visibility = clamp(1 - state.fog * .52 - state.rain * .12 - state.snowfall * .13 - state.night * .08, .3, 1);
    state.temperature = Math.round(state.seasonWeights.reduce((total, weight, index) => total + weight * [15, 25, 11, -2][index], 0) - state.night * 4 - state.rain * 3 - state.snowfall * 5);
    state.elapsed = this.elapsed;
    state.timeLabel = formatEnvironmentTime(state.hour);
    const weatherLabel = { clear: 'Clear', rain: 'Rain', snow: 'Snow', fog: 'Fog' }[state.weather];
    state.label = `${state.season[0].toUpperCase()}${state.season.slice(1)} · ${weatherLabel} · ${state.timeLabel}`;
  }
}
