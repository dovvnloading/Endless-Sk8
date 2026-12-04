import * as THREE from 'three';
import { groundHeight } from './geometry.js';
import { opticsPreset } from './cinematic.js';

const CAPACITY = 120;
const DEPTH = 144;
const hash = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const wrap = (n, d) => ((n % d) + d) % d;

/** One bounded draw call for backlit coastal dust, never a second weather layer. */
export class AtmosphericMotes {
  constructor(scene) {
    this.scene = scene;
    this.positions = new Float32Array(CAPACITY * 3);
    this.seeds = Float32Array.from({ length: CAPACITY }, (_, i) => hash(i + 81));
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('seed', new THREE.BufferAttribute(this.seeds, 1));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, strength: { value: 0 }, pixelRatio: { value: 1 } },
      vertexShader: /* glsl */`
        attribute float seed;
        uniform float time;
        uniform float pixelRatio;
        varying float vAlpha;
        void main() {
          vAlpha = .3 + .7 * pow(.5 + .5 * sin(time * .65 + seed * 37.), 3.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          gl_PointSize = (1.1 + seed * 2.2) * pixelRatio;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float strength;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - .5) * 2.;
          float glow = exp(-r * r * 5.) * (1. - smoothstep(.6, 1., r));
          gl_FragColor = vec4(1.2, .91, .54, glow * vAlpha * strength);
        }
      `,
    });
    this.mesh = new THREE.Points(this.geometry, this.material);
    this.mesh.name = 'Backlit coastal dust';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  update(time, environment, playerZ, settings, pixelRatio = 1) {
    const budget = opticsPreset(settings.quality).motes;
    const strength = (1 - (environment.night || 0)) * (1 - (environment.rain || 0))
      * (1 - (environment.snowfall || 0)) * (1 - (environment.cloud || 0) * .7);
    this.mesh.visible = settings.motion !== false && settings.lensEffects !== false && budget > 0 && strength > .015;
    this.geometry.setDrawRange(0, this.mesh.visible ? budget : 0);
    if (!this.mesh.visible) return;
    this.material.uniforms.time.value = time;
    this.material.uniforms.strength.value = strength * (.29 + (environment.dusk || 0) * .22);
    this.material.uniforms.pixelRatio.value = Math.max(1, Math.min(pixelRatio, 2));
    for (let i = 0; i < budget; i++) {
      // Clear park/road/coast corridors keep dust out of the solid houses.
      const corridor = i % 3;
      const minX = corridor === 0 ? -5.7 : corridor === 1 ? -54 : 39;
      const span = corridor === 0 ? 11.4 : corridor === 1 ? 14 : 18;
      const x = minX + wrap(hash(i + 10) * span + time * .16 + Math.sin(time * .24 + i) * .3, span);
      const z = wrap(hash(i + 230) * DEPTH + time * .12 - playerZ + DEPTH / 2, DEPTH) + playerZ - DEPTH / 2;
      const y = groundHeight(z) + .6 + hash(i + 540) * 7 + Math.sin(time * .3 + i) * .25;
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}
