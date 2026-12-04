import * as THREE from 'three';
import { groundHeight, ROAD_ANGLE, ROAD_SURFACE_HEIGHT, RAMP, rampDeckHeight, carClearanceHeight } from './geometry.js';

export const WEATHER_BUDGETS = Object.freeze({
  high: Object.freeze({ rain: 1152, snow: 768, drift: 96, splashes: 72 }),
  balanced: Object.freeze({ rain: 768, snow: 512, drift: 64, splashes: 48 }),
  performance: Object.freeze({ rain: 384, snow: 256, drift: 24, splashes: 24 }),
});
const MAX = WEATHER_BUDGETS.high;
const DEPTH = 176, HEIGHT = 23;
const wrap = (value, period) => ((value % period) + period) % period;
const hash = (n) => { const value = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return value - Math.floor(value); };

// Only open road, beach and western park corridors contain precipitation.
// Building plots are excluded, preventing flakes passing through roofs/floors.
export function weatherCorridor(index, offset = 0) {
  const choice = hash(index * 5 + 1);
  const [min, max] = choice < .48 ? [-6.2, 6.2] : choice < .77 ? [38.5, 65] : [-65, -39];
  return min + wrap(hash(index * 5 + 2) * (max - min) + offset, max - min);
}

function particleSeed(index) {
  const choice = hash(index * 5 + 1);
  const min = choice < .48 ? -6.2 : choice < .77 ? 38.5 : -65;
  const width = choice < .48 ? 12.4 : choice < .77 ? 26.5 : 26;
  return { min, width, x: hash(index * 5 + 2) * width, z: hash(index * 5 + 3) * DEPTH,
    height: hash(index * 5 + 4) * HEIGHT, speed: hash(index + 100), size: hash(index + 200) };
}

function surfaceHeight(x, z, objects) {
  let height = ROAD_SURFACE_HEIGHT;
  if (x >= 44.6) return -.59;
  if (x >= 42.8) return -.175;
  if (x >= 41.5) return .12;
  if (x > 6.5) return .195;
  if (x < -6.5) return .11;
  for (const object of objects) {
    if (object.collected) continue;
    if (object.type === 'car' && Math.abs(x - object.x) < 1.15 && Math.abs(z - object.z) < 2.2) {
      height = Math.max(height, carClearanceHeight(object.variant) + ROAD_SURFACE_HEIGHT);
    } else if (object.type === 'ramp' && Math.abs(x - object.x) < RAMP.halfWidth && Math.abs(z - object.z) < RAMP.halfLength) {
      height = Math.max(height, rampDeckHeight(z - object.z) + ROAD_SURFACE_HEIGHT);
    }
  }
  return height;
}

function spriteMaterial(size, color) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 }, size: { value: size }, pixelRatio: { value: 1 } },
    transparent: true, depthWrite: false,
    vertexShader: `uniform float size; uniform float pixelRatio; attribute float particleAlpha; varying float vAlpha;
      void main(){vAlpha=particleAlpha; vec4 view=modelViewMatrix*vec4(position,1.0);
      gl_Position=projectionMatrix*view;gl_PointSize=size*pixelRatio;}`,
    fragmentShader: `uniform vec3 color;uniform float opacity;varying float vAlpha;
      void main(){vec2 p=gl_PointCoord-.5;float radius=dot(p,p);
      float alpha=(1.-smoothstep(.04,.25,radius))*opacity*vAlpha;
      if(alpha<.015)discard;gl_FragColor=vec4(color,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}

/** Fixed-capacity weather: at most four additional draw calls. */
export class WeatherEffects {
  constructor(scene) {
    this.scene = scene; this.time = 0; this.windOffset = 0; this.quality = 'balanced';
    this.dummy = new THREE.Object3D();
    // Random phases and corridor assignments never change. Only positions are
    // updated per frame: no random calls or particle allocations while skating.
    this.rainSeeds = Array.from({ length: MAX.rain }, (_, i) => particleSeed(i));
    this.snowSeeds = Array.from({ length: MAX.snow }, (_, i) => particleSeed(i + 4000));
    this.driftSeeds = Array.from({ length: MAX.drift }, (_, i) => particleSeed(i + 10000));
    this.splashSeeds = Array.from({ length: MAX.splashes }, (_, i) => ({ x: hash(i * 11 + 1) * 11.6 - 5.8, z: hash(i * 11 + 2) * DEPTH, phase: hash(i * 11 + 3) }));
    this.rainPositions = new Float32Array(MAX.rain * 6);
    this.rainGeometry = new THREE.BufferGeometry();
    this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainGeometry.setDrawRange(0,0);
    this.rain = new THREE.LineSegments(this.rainGeometry, new THREE.LineBasicMaterial({ color: '#c0d4e1', transparent: true, opacity: .45, depthWrite: false }));
    this.rain.name = 'Wind-blown rain';
    this.snowPositions = new Float32Array(MAX.snow * 3);
    this.snowAlpha = new Float32Array(MAX.snow);
    this.snowGeometry = new THREE.BufferGeometry();
    this.snowGeometry.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.snowGeometry.setAttribute('particleAlpha', new THREE.BufferAttribute(this.snowAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.snowGeometry.setDrawRange(0,0);
    this.snow = new THREE.Points(this.snowGeometry, spriteMaterial(3.3, '#edf6ff'));
    this.snow.name = 'Drifting snow';
    this.drift = new THREE.InstancedMesh(new THREE.PlaneGeometry(.21, .12), new THREE.MeshBasicMaterial({ color: '#e8ab53', side: THREE.DoubleSide, transparent: true, opacity: .8, depthWrite: false }), MAX.drift);
    this.drift.name = 'Seasonal petals and leaves';
    this.drift.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splashes = new THREE.InstancedMesh(new THREE.RingGeometry(.36, .43, 10), new THREE.MeshBasicMaterial({ color: '#cfdeeb', side: THREE.DoubleSide, transparent: true, opacity: .17, depthWrite: false }), MAX.splashes);
    this.splashes.name = 'Road rain ripples';
    this.splashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drift.count=0; this.splashes.count=0;
    this.overlays = [this.rain, this.snow, this.drift, this.splashes];
    for (const mesh of this.overlays) { mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 2; scene.add(mesh); }
  }

  setQuality(quality) { this.quality = Object.hasOwn(WEATHER_BUDGETS, quality) ? quality : 'balanced'; }

  reset() { this.time = 0; this.windOffset = 0; }

  update(dt, state, playerZ, { motion = true, quality = this.quality, active = true, objects = [], pixelRatio = 1 } = {}) {
    this.setQuality(quality);
    const budget = WEATHER_BUDGETS[this.quality];
    const step = active && motion && Number.isFinite(dt) && dt > 0 ? Math.min(dt, .5) : 0;
    this.time += step; this.windOffset += step * state.wind;
    const t = this.time;
    const rainCount = Math.round(budget.rain * state.rain), snowCount = Math.round(budget.snow * state.snowfall);
    const spring = state.seasonWeights?.[0] ?? (state.season === 'spring' ? 1 : 0);
    const autumn = state.seasonWeights?.[2] ?? (state.season === 'autumn' ? 1 : 0);
    const driftCount = Math.round(budget.drift * Math.min(1, spring * .55 + autumn));
    this.rain.visible = motion && rainCount > 0; this.snow.visible = motion && snowCount > 0;
    this.drift.visible = motion && driftCount > 0; this.splashes.visible = motion && rainCount > 0;
    if (!motion) {
      this.rainGeometry.setDrawRange(0,0); this.snowGeometry.setDrawRange(0,0);
      this.drift.count=0; this.splashes.count=0;
      return;
    }
    this.rain.material.opacity = state.rain * (.42 + (state.night || 0) * .12);
    this.rainGeometry.setDrawRange(0, rainCount * 2);
    for (let i = 0; i < rainCount; i++) {
      const seed = this.rainSeeds[i];
      const x = seed.min + wrap(seed.x + this.windOffset * .35, seed.width);
      const z = wrap(seed.z + this.windOffset * .4 - playerZ + DEPTH * .5, DEPTH) + playerZ - DEPTH * .5;
      const floor = surfaceHeight(x, z, objects) + .05;
      const y = floor + wrap(seed.height - t * (18 + seed.speed * 6), HEIGHT - floor);
      const length = .55 + seed.size * .48, offset = i * 6;
      this.rainPositions[offset] = x; this.rainPositions[offset + 1] = groundHeight(z) + y; this.rainPositions[offset + 2] = z;
      this.rainPositions[offset + 3] = x - state.wind * .04; this.rainPositions[offset + 4] = groundHeight(z) + y + length; this.rainPositions[offset + 5] = z - .08;
    }
    if (rainCount) this.rainGeometry.attributes.position.needsUpdate = true;
    this.snow.material.uniforms.opacity.value = .82 * state.snowfall;
    this.snow.material.uniforms.pixelRatio.value = Math.min(2, Math.max(1, pixelRatio));
    this.snowGeometry.setDrawRange(0, snowCount);
    for (let i = 0; i < snowCount; i++) {
      const seed = this.snowSeeds[i];
      const x = seed.min + wrap(seed.x + this.windOffset * .7 + Math.sin(t * .7 + i) * .4, seed.width);
      const z = wrap(seed.z + this.windOffset * .6 + Math.cos(t * .45 + i) * .2 - playerZ + DEPTH * .5, DEPTH) + playerZ - DEPTH * .5;
      const floor = surfaceHeight(x, z, objects) + .04;
      const y = floor + wrap(seed.height - t * (1.2 + seed.speed * 1.2), HEIGHT - floor);
      this.snowPositions[i * 3] = x; this.snowPositions[i * 3 + 1] = groundHeight(z) + y; this.snowPositions[i * 3 + 2] = z;
      this.snowAlpha[i] = (.45 + seed.size * .55) * Math.min(1, (y - floor) / .35);
    }
    if (snowCount) { this.snowGeometry.attributes.position.needsUpdate = true; this.snowGeometry.attributes.particleAlpha.needsUpdate = true; }
    this.drift.count = driftCount;
    this.drift.material.color.set(autumn > spring ? '#df9b43' : '#f6b8c9');
    this.drift.material.opacity = .7 * Math.min(1, spring + autumn);
    for (let i = 0; i < driftCount; i++) {
      const seed = this.driftSeeds[i];
      const x = seed.min + wrap(seed.x + this.windOffset * .4 + Math.sin(t * .8 + i) * 1.1, seed.width);
      const z = wrap(seed.z + t * .45 - playerZ + DEPTH * .5, DEPTH) + playerZ - DEPTH * .5;
      const y = surfaceHeight(x, z, objects) + .08 + wrap(seed.height - t * .62, 6);
      this.dummy.position.set(x, groundHeight(z) + y, z);
      this.dummy.rotation.set(t * .7 + i, t * .6 + i * 3, t + i);
      this.dummy.scale.setScalar(.75 + seed.size * .8); this.dummy.updateMatrix(); this.drift.setMatrixAt(i, this.dummy.matrix);
    }
    if (driftCount) this.drift.instanceMatrix.needsUpdate = true;
    const splashCount = Math.round(budget.splashes * state.rain);
    this.splashes.count = splashCount; this.splashes.material.opacity = state.rain * .2;
    for (let i = 0; i < splashCount; i++) {
      const seed = this.splashSeeds[i], x = seed.x;
      const z = wrap(seed.z - playerZ + DEPTH * .5, DEPTH) + playerZ - DEPTH * .5;
      const phase = wrap(t * 1.8 + seed.phase, 1);
      this.dummy.position.set(x, groundHeight(z) + ROAD_SURFACE_HEIGHT + .015, z);
      this.dummy.rotation.set(-Math.PI / 2 + ROAD_ANGLE, 0, 0);
      const clearRoad = surfaceHeight(x, z, objects) <= ROAD_SURFACE_HEIGHT + .001;
      this.dummy.scale.setScalar(clearRoad ? (.15 + phase * .65) * (1 - phase * phase) : 0);
      this.dummy.updateMatrix(); this.splashes.setMatrixAt(i, this.dummy.matrix);
    }
    if (splashCount) this.splashes.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const mesh of this.overlays) {
      this.scene.remove(mesh);
      if (mesh.isInstancedMesh) mesh.dispose();
      mesh.geometry.dispose();mesh.material.dispose();
    }
  }
}
