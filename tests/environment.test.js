import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EnvironmentController, ENVIRONMENT_CONFIG, SEASONS, formatEnvironmentTime } from '../src/environment.js';
import { WeatherEffects, WEATHER_BUDGETS, weatherCorridor } from '../src/weather.js';
import { groundHeight, carClearanceHeight } from '../src/geometry.js';

function advance(environment, seconds, dt = 1 / 60) {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) environment.update(dt);
  return environment.state;
}

test('climate defaults are a readable summer afternoon and options are validated', () => {
  const environment = new EnvironmentController();
  assert.equal(environment.state.season, 'summer');
  assert.equal(environment.state.weather, 'clear');
  assert.ok(environment.state.daylight > .99);
  assert.ok(environment.state.rain === 0 && environment.state.snowfall === 0);
  assert.equal(environment.state.timeLabel, '15:30');
  environment.configure({ season: 'invalid', weather: null, timeOfDay: '__proto__' });
  assert.deepEqual(environment.settings, { timeOfDay: 'cycle', weather: 'auto', season: 'summer' });
  assert.equal(formatEnvironmentTime(24), '00:00');
  assert.equal(formatEnvironmentTime(-.5), '23:30');
});

test('manual climate presets blend, while pause and invalid updates freeze all state', () => {
  const environment = new EnvironmentController();
  environment.configure({ timeOfDay: 'night', weather: 'snow', season: 'winter' });
  assert.equal(environment.state.snowfall, 0, 'manual changes should not flash instantly');
  advance(environment, 40);
  assert.ok(environment.state.night > .99);
  assert.ok(environment.state.snowfall > .99);
  assert.ok(environment.state.snowCover > .9);
  assert.ok(environment.state.grip < .83 && environment.state.grip >= .62);
  const frozen = structuredClone(environment.state);
  for (const dt of [0, -1, Infinity, NaN]) environment.update(dt);
  environment.update(1, { active: false });
  assert.deepEqual(environment.state, frozen);
  assert.ok(environment.state.seasonWeights[3] > .99);
  assert.ok(Math.abs(environment.state.seasonWeights.reduce((a, b) => a + b, 0) - 1) < 1e-10);
});

test('manual choices can be previewed immediately while the climate clock stays paused', () => {
  const environment = new EnvironmentController();
  environment.configure({ timeOfDay: 'night', weather: 'rain', season: 'autumn' }, { immediate: true });
  assert.equal(environment.state.elapsed, 0);
  assert.equal(environment.state.hour, .5);
  assert.equal(environment.state.night, 1);
  assert.equal(environment.state.rain, 1);
  assert.deepEqual(environment.state.seasonWeights, [0, 0, 1, 0]);
  environment.reset({ weather: 'snow', season: 'winter', timeOfDay: 'day' });
  assert.equal(environment.state.snowfall, 1);
  assert.equal(environment.state.hour, 13);
});

test('weather is deterministic and bounded through repeated cycles and resets', () => {
  const a = new EnvironmentController({ season: 'cycle' });
  const b = new EnvironmentController({ season: 'cycle' });
  for (let i = 0; i < 8000; i++) {
    a.update(.25); b.update(.25);
    assert.ok(SEASONS.includes(a.state.season));
    for (const key of ['rain', 'snowfall', 'fog', 'wetness', 'snowCover', 'daylight', 'night', 'grip', 'visibility']) {
      assert.ok(Number.isFinite(a.state[key]) && a.state[key] >= 0 && a.state[key] <= 1, `${key} left physical bounds`);
    }
  }
  assert.deepEqual(a.state, b.state);
  a.reset(); b.reset();
  assert.deepEqual(a.state, b.state);
  assert.equal(a.state.elapsed, 0);
  assert.equal(a.state.season, 'summer');
});

test('automatic winter fronts produce snow and summer fronts produce rain', () => {
  const winter = new EnvironmentController({ season: 'winter' });
  advance(winter, ENVIRONMENT_CONFIG.weatherLength + 30, .25);
  assert.equal(winter.state.weather, 'snow');
  assert.ok(winter.state.snowfall > .99);
  const summer = new EnvironmentController({ season: 'summer' });
  advance(summer, ENVIRONMENT_CONFIG.weatherLength * 2 + 30, .25);
  assert.equal(summer.state.weather, 'rain');
  assert.ok(summer.state.rain > .99);
  assert.equal(summer.state.snowfall, 0);
});

test('wet pavement dries gradually after rain and manual snow works in summer', () => {
  const environment = new EnvironmentController({ season: 'summer', weather: 'rain' });
  assert.ok(environment.state.wetness > .95);
  environment.configure({ weather: 'clear' });
  advance(environment, 5);
  assert.ok(environment.state.wetness > .6, 'roads should not instantly dry');
  advance(environment, 180, .25);
  assert.ok(environment.state.wetness < .02);
  environment.configure({ weather: 'snow' });
  advance(environment, 40);
  assert.ok(environment.state.snowfall > .99 && environment.state.snowCover > .9);
});

test('precipitation excludes roof plots and fixed buffers remain bounded over distant travel', () => {
  const scene = new THREE.Scene();
  const effects = new WeatherEffects(scene);
  const environment = new EnvironmentController({ season: 'autumn', weather: 'rain' });
  try {
    for (let i = 0; i < 1000; i++) {
      const x = weatherCorridor(i, i * .27);
      assert.ok(Math.abs(x) <= 6.2 || x >= 38.5 || x <= -39, `particle crossed a roof plot at ${x}`);
    }
    const rainArray = effects.rainGeometry.attributes.position.array;
    for (const quality of ['high', 'balanced', 'performance']) {
      for (const z of [0, 100, 200000, 200040]) {
        effects.update(.1, environment.state, z, { quality });
        assert.equal(effects.rainGeometry.attributes.position.array, rainArray, 'weather must reuse the fixed buffer');
        assert.equal(effects.rainGeometry.drawRange.count, WEATHER_BUDGETS[quality].rain * 2);
        for (let i = 0; i < effects.rainGeometry.drawRange.count; i += 2) {
          const position = effects.rainGeometry.attributes.position, particleZ = position.getZ(i);
          assert.ok(Math.abs(particleZ - z) <= 88.01);
          const height = position.getY(i) - groundHeight(particleZ);
          assert.ok(height > -.56 && height < 24, `invalid falling height ${height}`);
          if (Math.abs(position.getX(i)) < 6.5) assert.ok(height > .08, 'road rain must stop above the asphalt');
        }
      }
    }
    const time = effects.time;
    effects.update(.5, environment.state, 200040, { active: false });
    assert.equal(effects.time, time);
    effects.update(.5, environment.state, 200040, { motion: false });
    assert.ok(effects.overlays.every(mesh => !mesh.visible));
    assert.equal(effects.time, time);
  } finally { effects.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('snow and seasonal particles honor quality budgets without spawning new geometry', () => {
  const scene = new THREE.Scene();
  const effects = new WeatherEffects(scene);
  const snow = new EnvironmentController({ weather: 'snow', season: 'winter' }).state;
  const autumn = new EnvironmentController({ weather: 'clear', season: 'autumn' }).state;
  try {
    for (const quality of ['high', 'balanced', 'performance']) {
      effects.update(.1, snow, 0, { quality });
      assert.equal(effects.snowGeometry.drawRange.count, WEATHER_BUDGETS[quality].snow);
      assert.equal(effects.rainGeometry.drawRange.count, 0);
      effects.update(.1, autumn, 0, { quality });
      assert.equal(effects.drift.count, WEATHER_BUDGETS[quality].drift);
      assert.equal(effects.snowGeometry.drawRange.count, 0);
      assert.equal(scene.children.length, 4);
    }
  } finally { effects.dispose(); }
});

test('rainfall stops on car roofs and road ripples do not show through vehicles', () => {
  const scene = new THREE.Scene(), effects = new WeatherEffects(scene);
  const rain = new EnvironmentController({ weather:'rain' }).state;
  try {
    effects.update(0,rain,0,{quality:'performance'});
    const matrix = new THREE.Matrix4();
    effects.splashes.getMatrixAt(0,matrix);
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    const car = {type:'car',x:position.x,z:position.z,variant:1};
    effects.update(0,rain,0,{quality:'performance',objects:[car]});
    effects.splashes.getMatrixAt(0,matrix);
    assert.equal(new THREE.Vector3().setFromMatrixScale(matrix).length(),0,'a covered road patch must have no ripple');
    let checked = 0;
    const drops = effects.rainGeometry.attributes.position;
    for(let i=0;i<effects.rainGeometry.drawRange.count;i+=2){
      if(Math.abs(drops.getX(i)-car.x)<1.15&&Math.abs(drops.getZ(i)-car.z)<2.2){
        checked++;
        assert.ok(drops.getY(i)-groundHeight(drops.getZ(i))>=carClearanceHeight(1)+.1,'rain cannot fall inside the roof');
      }
    }
    assert.ok(checked>0,'fixture must cover actual rain drops');
  } finally { effects.dispose(); }
});
