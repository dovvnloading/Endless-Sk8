import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The little sculptures are built from individually coloured voxels, then
// batched. A car, including every hubcap and headlamp, is a single draw call.
const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79, metalness: 0.025 });
const gold = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.42 });
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const tempColor = new THREE.Color();
const tempMatrix = new THREE.Matrix4();
const tempQuaternion = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const tempPosition = new THREE.Vector3();
const tempScale = new THREE.Vector3();

function colourGeometry(geometry, colour) {
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  tempColor.set(colour);
  for (let i = 0; i < count; i++) tempColor.toArray(colours, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

function builder() {
  const pieces = [];
  return {
    box(x, y, z, w, h, d, colour, rx = 0, ry = 0, rz = 0) {
      const geometry = unitBox.clone();
      tempQuaternion.setFromEuler(tempEuler.set(rx, ry, rz));
      tempMatrix.compose(tempPosition.set(x, y, z), tempQuaternion, tempScale.set(w, h, d));
      geometry.applyMatrix4(tempMatrix);
      pieces.push(colourGeometry(geometry, colour));
      return this;
    },
    geometry(geometry, colour) {
      pieces.push(colourGeometry(geometry, colour));
      return this;
    },
    finish(material = matte) {
      const geometry = mergeGeometries(pieces, false);
      pieces.forEach((piece) => piece.dispose());
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}

/** Forward is +Z; board and body have independent, useful lean pivots. */
export function createSkater(colour = '#e98066') {
  const root = new THREE.Group();
  root.name = 'Sunny the skater';
  const board = new THREE.Group();
  board.name = 'Skateboard';
  const deck = builder();
  deck.box(0, 0.22, 0, 0.52, 0.09, 1.47, '#f2cd75');
  deck.box(0, 0.27, 0, 0.48, 0.055, 1.24, '#263b43');
  deck.box(0, 0.245, 0.74, 0.46, 0.075, 0.24, '#ee9d74', -0.2);
  deck.box(0, 0.245, -0.74, 0.46, 0.075, 0.24, '#ee9d74', 0.2);
  deck.box(0, 0.305, 0.47, 0.47, 0.022, 0.12, '#f7dd83');
  deck.box(0, 0.305, -0.45, 0.47, 0.022, 0.1, '#72bbac');
  for (const z of [-0.5, 0.5]) {
    deck.box(0, 0.16, z, 0.65, 0.09, 0.1, '#b8c1bc');
    deck.box(0, 0.19, z, 0.17, 0.11, 0.19, '#667c7d');
    for (const x of [-0.29, 0.29]) {
      deck.box(x, 0.12, z, 0.14, 0.22, 0.22, '#faf4d9');
      deck.box(x < 0 ? -0.367 : 0.367, 0.12, z, 0.018, 0.09, 0.09, '#d9926c');
    }
    for (const x of [-0.13, 0.13]) deck.box(x, 0.307, z, 0.025, 0.012, 0.025, '#c9d5cf');
  }
  board.add(deck.finish());
  root.add(board);

  const body = new THREE.Group();
  body.name = 'Skater body';
  body.position.y = 0.31;
  const b = builder();
  // A sideways stance, sock stripes, white toe caps and bright little laces.
  for (const [x, z] of [[-0.08, -0.34], [0.07, 0.34]]) {
    b.box(x + 0.055, 0.095, z, 0.4, 0.17, 0.24, '#f8f3e5', 0, 0.13);
    b.box(x + 0.055, 0.025, z, 0.42, 0.045, 0.26, '#e0d4bd', 0, 0.13);
    b.box(x + 0.05, 0.185, z, 0.15, 0.15, 0.17, '#fff8df');
    b.box(x + 0.05, 0.23, z, 0.157, 0.035, 0.177, '#e47760');
    b.box(x + 0.04, 0.335, z, 0.18, 0.16, 0.19, '#dca777');
    b.box(x + 0.04, 0.46, z, 0.24, 0.22, 0.29, '#2e797e');
    b.box(x - 0.01, 0.187, z - 0.045, 0.14, 0.018, 0.025, '#a7b5af');
    b.box(x - 0.01, 0.187, z + 0.025, 0.14, 0.018, 0.025, '#a7b5af');
  }
  b.box(0.01, 0.55, 0, 0.44, 0.27, 0.66, '#378e8c');
  b.box(0, 0.79, 0, 0.62, 0.4, 0.55, colour);
  b.box(0, 0.595, 0, 0.63, 0.075, 0.56, '#cd695c');
  b.box(0, 1.005, 0, 0.3, 0.07, 0.29, '#f4a587');
  // Tiny sun patch and the raised hoodie hood on the uphill side.
  b.box(0.05, 0.84, 0.286, 0.19, 0.15, 0.02, '#fff0be');
  b.box(0.05, 0.84, 0.299, 0.08, 0.08, 0.014, '#e7ae54');
  b.box(0, 0.98, -0.255, 0.38, 0.15, 0.18, '#f19d80');
  b.box(0, 1.095, 0.02, 0.24, 0.16, 0.26, '#e5b487');
  body.add(b.finish());

  const head = new THREE.Group();
  head.name = 'Helmet and face';
  head.position.set(0, 1.22, 0.04);
  const h = builder();
  h.box(0, 0.015, 0, 0.48, 0.44, 0.46, '#f1c496');
  h.box(-0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.box(0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.box(0, 0.2, -0.04, 0.57, 0.26, 0.59, '#f6ce66');
  h.box(0, 0.355, -0.04, 0.43, 0.08, 0.45, '#ffe395');
  h.box(0, 0.085, 0.26, 0.55, 0.08, 0.13, '#dfaf4f');
  h.box(0, 0.405, -0.04, 0.07, 0.025, 0.34, '#ffe9ad');
  for (const x of [-0.155, 0.155]) {
    h.box(x, 0.37, -0.13, 0.045, 0.025, 0.15, '#dbaa46');
    h.box(x, 0.01, 0.237, 0.085, 0.095, 0.026, '#343d40');
    h.box(x - 0.012, 0.035, 0.254, 0.025, 0.028, 0.012, '#fff7d7');
    h.box(x * 1.14, -0.085, 0.239, 0.08, 0.04, 0.018, '#e79b82');
  }
  h.box(0, -0.115, 0.246, 0.07, 0.024, 0.02, '#9d6455');
  h.box(-0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  h.box(0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  head.add(h.finish());
  body.add(head);

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.28, 0.9, 0);
    arm.rotation.z = side * 0.33;
    arm.rotation.x = side * 0.13;
    const a = builder();
    a.box(side * 0.16, -0.08, 0, 0.28, 0.24, 0.26, colour, 0, 0, side * 0.28);
    a.box(side * 0.31, -0.15, 0.04, 0.2, 0.22, 0.23, '#efb58d');
    a.box(side * 0.4, -0.15, 0.04, 0.11, 0.2, 0.25, '#f4c396');
    arm.add(a.finish());
    body.add(arm);
    arms.push(arm);
  }
  root.add(body);
  root.userData = { board, body, head, leftArm: arms[0], rightArm: arms[1], arms };
  return root;
}

export function createCar(colour = '#ebbd65', variant = 0) {
  const root = new THREE.Group();
  root.name = ['Little city hatchback', 'Weekend surf wagon', 'Flower delivery van'][Math.abs(variant) % 3];
  const b = builder();
  const style = Math.abs(variant) % 3;
  const paint = new THREE.Color(colour);
  const lighter = paint.clone().lerp(new THREE.Color('#fff4dc'), 0.2);
  const darker = paint.clone().multiplyScalar(0.77);
  const glass = '#325b66';
  const reflection = '#83b7ba';
  b.box(0, 0.41, 0, 1.72, 0.25, 3.13, '#344a4e');
  b.box(0, 0.68, 0, 1.89, 0.49, 3.42, paint);
  b.box(0, 0.8, 0.08, 1.78, 0.36, 3.12, lighter);
  b.box(0, 0.62, 1.756, 1.93, 0.14, 0.14, '#e5e2cf');
  b.box(0, 0.62, -1.756, 1.93, 0.14, 0.14, '#e5e2cf');
  b.box(0, 0.7, 1.84, 0.5, 0.13, 0.02, '#faf4d9');
  b.box(0, 0.67, -1.84, 0.44, 0.12, 0.02, '#faf4d9');
  b.box(0, 0.81, 1.713, 0.64, 0.15, 0.025, '#486267');
  for (const x of [-0.67, 0.67]) {
    b.box(x, 0.84, 1.717, 0.35, 0.24, 0.04, '#fff3be');
    b.box(x, 0.8, -1.717, 0.3, 0.21, 0.04, '#db6c5c');
    b.box(x, 0.76, -1.742, 0.28, 0.055, 0.015, '#fff0cb');
  }
  for (const x of [-1, 1]) {
    // Chunky octagonal-looking tyres and distinctly visible hubcaps.
    for (const z of [-1.05, 1.05]) {
      b.box(x * 0.91, 0.37, z, 0.21, 0.62, 0.64, '#293c40');
      b.box(x * 0.91, 0.37, z, 0.24, 0.4, 0.77, '#293c40');
      b.box(x * 1.045, 0.37, z, 0.025, 0.33, 0.36, '#c2c6b9');
      b.box(x * 1.066, 0.37, z, 0.021, 0.14, 0.14, '#6c8081');
    }
    b.box(x * 0.953, 0.65, 0, 0.035, 0.045, 1.15, darker);
    b.box(x * 1.02, 1.05, 0.55, 0.22, 0.14, 0.21, paint);
    b.box(x * 1.14, 1.06, 0.55, 0.02, 0.09, 0.15, reflection);
  }
  if (style === 2) {
    // Tall, square delivery van with a cream cap and little side flower mark.
    b.box(0, 1.25, -0.28, 1.73, 0.83, 2.34, paint);
    b.box(0, 1.68, -0.28, 1.79, 0.12, 2.4, '#f6ead3');
    b.box(0, 1.32, 0.91, 1.43, 0.47, 0.035, glass);
    b.box(0, 1.37, 0.933, 0.055, 0.43, 0.015, '#bdd2c4');
    b.box(-0.34, 1.49, 0.937, 0.58, 0.045, 0.015, reflection);
    for (const side of [-1, 1]) {
      b.box(side * 0.879, 1.34, 0.47, 0.025, 0.41, 0.53, glass);
      b.box(side * 0.899, 1.09, 0.48, 0.02, 0.045, 0.15, '#e5e2cf');
      b.box(side * 0.88, 1.33, -0.69, 0.025, 0.43, 0.55, '#f6ead3');
      b.box(side * 0.9, 1.34, -0.69, 0.02, 0.2, 0.1, '#e89873');
      b.box(side * 0.9, 1.34, -0.69, 0.02, 0.1, 0.24, '#e89873');
      b.box(side * 0.915, 1.34, -0.69, 0.015, 0.075, 0.075, '#f2c965');
    }
    b.box(0, 1.25, -1.47, 0.045, 0.72, 0.02, darker);
    for (const x of [-0.39, 0.39]) b.box(x, 1.43, -1.47, 0.53, 0.26, 0.035, glass);
  } else {
    const cabinLength = style === 1 ? 1.92 : 1.72;
    b.box(0, 1.11, -0.18, 1.6, 0.58, cabinLength, glass);
    b.box(0, 1.43, -0.22, 1.63, 0.14, cabinLength - 0.15, lighter);
    b.box(0, 1.14, 0.77, 1.53, 0.48, 0.08, glass, -0.2);
    b.box(0, 1.26, 0.791, 1.34, 0.055, 0.035, reflection, -0.2);
    b.box(0, 1.12, -1.18, 1.4, 0.34, 0.055, glass, 0.12);
    b.box(0, 1.245, -1.2, 1.29, 0.035, 0.035, reflection, 0.12);
    for (const x of [-1, 1]) {
      b.box(x * 0.807, 1.12, -0.25, 0.04, 0.56, 0.12, paint);
      b.box(x * 0.81, 1.12, 0.64, 0.06, 0.56, 0.09, paint);
      b.box(x * 0.81, 1.12, -1.04, 0.06, 0.56, 0.09, paint);
      b.box(x * 0.83, 1.31, 0.2, 0.018, 0.04, 0.55, reflection);
      b.box(x * 0.953, 0.94, 0.05, 0.035, 0.045, 0.22, '#f1ebd6');
    }
    if (style === 1) {
      for (const z of [-0.85, 0.52]) b.box(0, 1.57, z, 1.65, 0.085, 0.1, '#465c61');
      // A striped surfboard is visible at the user's preferred far overhead view.
      b.box(0.04, 1.67, -0.13, 0.61, 0.12, 2.75, '#f3e7cb');
      b.box(0.04, 1.67, 1.32, 0.44, 0.12, 0.23, '#f3e7cb');
      b.box(0.04, 1.67, -1.58, 0.45, 0.12, 0.21, '#f3e7cb');
      b.box(0.04, 1.736, -0.13, 0.17, 0.018, 2.78, '#dc826b');
      for (const z of [-0.85, 0.52]) b.box(0.04, 1.75, z, 0.63, 0.025, 0.05, '#50686c');
    } else {
      b.box(0, 1.513, -0.23, 1.08, 0.018, 0.81, '#e4c8a0');
      b.box(0, 1.527, -0.23, 1, 0.015, 0.73, '#618c90');
      b.box(-0.26, 1.538, -0.23, 0.035, 0.01, 0.68, '#9abbb3');
    }
  }
  root.add(b.finish());
  root.userData.halfWidth = 1.05;
  root.userData.halfLength = 1.83;
  return root;
}

function wedgeGeometry(width, length, height, offsetX = 0) {
  const x0 = offsetX - width / 2;
  const x1 = offsetX + width / 2;
  const z0 = -length / 2;
  const z1 = length / 2;
  const positions = [
    x0,0,z0, x0,height,z1, x1,height,z1, x0,0,z0, x1,height,z1, x1,0,z0,
    x0,0,z0, x0,0,z1, x0,height,z1,
    x1,0,z0, x1,height,z1, x1,0,z1,
    x0,0,z1, x1,0,z1, x1,height,z1, x0,0,z1, x1,height,z1, x0,height,z1,
    x0,0,z0, x1,0,z0, x1,0,z1, x0,0,z0, x1,0,z1, x0,0,z1,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
  geometry.computeVertexNormals();
  // All batch primitives must share indexed/non-indexed representation.
  const index = Array.from({ length: positions.length / 3 }, (_, i) => i);
  geometry.setIndex(index);
  return geometry;
}

/** The low end is -Z; the launch lip at +Z rises 1.08 world units. */
export function createRamp() {
  const root = new THREE.Group();
  root.name = 'Hand-built neighborhood kicker';
  const b = builder();
  const angle = -Math.atan(1.08 / 4);
  b.geometry(wedgeGeometry(2.65, 4, 1.08), '#b27e4d');
  b.geometry(wedgeGeometry(0.1, 4, 1.11, -1.35), '#398d8a');
  b.geometry(wedgeGeometry(0.1, 4, 1.11, 1.35), '#398d8a');
  for (let i = 0; i < 16; i++) {
    const z = -1.88 + i * 0.25;
    const y = (z + 2) * 0.27 + 0.028;
    b.box(0, y, z, 2.61, 0.055, 0.24, i % 3 === 0 ? '#e7be80' : i % 3 === 1 ? '#dcae6f' : '#f0c88e', angle);
    for (const x of [-1.16, 1.16]) b.box(x, y + 0.039, z, 0.033, 0.012, 0.033, '#9d7955');
  }
  b.box(0, 1.093, 2, 2.8, 0.08, 0.11, '#f5e8bd');
  // Road-readable cream chevrons painted onto the inclined deck.
  for (const z of [-0.95, 0.05, 1.05]) {
    for (const side of [-1, 1]) {
      const cx = side * 0.26;
      const cy = (z + 2) * 0.27 + 0.081;
      b.box(cx, cy, z, 0.16, 0.018, 0.68, '#fff2cb', angle, side * -0.76);
    }
  }
  // Side braces are low enough to never read as crash barriers.
  for (const side of [-1, 1]) {
    b.box(side * 1.405, 0.36, 0.7, 0.025, 0.17, 1.36, '#64b7a6', -0.35);
    b.box(side * 1.405, 0.67, 1.36, 0.025, 0.18, 0.5, '#f1d487');
  }
  root.add(b.finish());
  root.userData = { halfWidth: 1.4, halfLength: 2, launchHeight: 1.08 };
  return root;
}

export function createCoin() {
  const root = new THREE.Group();
  root.name = 'Golden sun token';
  const b = builder();
  const outer = new THREE.CylinderGeometry(0.37, 0.37, 0.14, 8);
  b.geometry(outer, '#e4a744');
  const inner = new THREE.CylinderGeometry(0.285, 0.285, 0.145, 8);
  inner.translate(0, 0.018, 0);
  b.geometry(inner, '#ffda68');
  b.box(0, 0.1, 0, 0.12, 0.02, 0.36, '#fff4b0', 0, -0.35);
  b.box(0, 0.102, 0, 0.32, 0.024, 0.11, '#fff4b0', 0, -0.35);
  root.add(b.finish(gold));
  root.rotation.x = 0.2;
  return root;
}

/** Allocation-free instance drawing; inactive particles are zero-scaled. */
export class ParticleSystem {
  constructor(scene, maxParticles = 350) {
    this.maxParticles = Math.max(1, Math.floor(maxParticles));
    this.cursor = 0;
    this.particles = Array.from({ length: this.maxParticles }, () => ({
      active: false, age: 0, life: 1, size: 0.1, gravity: 5,
      position: new THREE.Vector3(), velocity: new THREE.Vector3(),
      rotation: new THREE.Euler(), spin: new THREE.Vector3(), colour: new THREE.Color(),
    }));
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, transparent: false });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.maxParticles);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'Voxel dust, sparks and confetti';
    this.dummy = new THREE.Object3D();
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.maxParticles; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color('#fff2bc'));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  emit(position, colour, velocity, life, size, gravity) {
    const i = this.cursor++ % this.maxParticles;
    const particle = this.particles[i];
    particle.active = true;
    particle.age = 0;
    particle.life = life;
    particle.size = size;
    particle.gravity = gravity;
    particle.position.copy(position);
    particle.velocity.copy(velocity);
    particle.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    particle.spin.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    particle.colour.set(colour);
    this.mesh.setColorAt(i, particle.colour);
    this.mesh.instanceColor.needsUpdate = true;
  }

  burst(position, colour = '#ffe7a3', count = 20, speed = 3) {
    const velocity = new THREE.Vector3();
    for (let i = 0; i < Math.min(count, this.maxParticles); i++) {
      const a = Math.random() * Math.PI * 2;
      const radius = (0.35 + Math.random() * 0.65) * speed;
      velocity.set(Math.cos(a) * radius, (0.5 + Math.random()) * speed, Math.sin(a) * radius);
      this.emit(position, colour, velocity, 0.55 + Math.random() * 0.7, 0.06 + Math.random() * 0.15, 5.8);
    }
  }

  trail(position, colour = '#f1d3a7', amount = 1) {
    const velocity = new THREE.Vector3();
    for (let i = 0; i < Math.min(amount, 12); i++) {
      velocity.set((Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.5, -0.6 - Math.random() * 0.8);
      this.emit(position, colour, velocity, 0.3 + Math.random() * 0.4, 0.035 + Math.random() * 0.08, 0.7);
    }
  }

  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    let changed = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const particle = this.particles[i];
      if (!particle.active) continue;
      changed = true;
      particle.age += dt;
      if (particle.age >= particle.life) {
        particle.active = false;
        this.dummy.scale.setScalar(0);
      } else {
        particle.velocity.y -= particle.gravity * dt;
        particle.position.addScaledVector(particle.velocity, dt);
        particle.rotation.x += particle.spin.x * dt;
        particle.rotation.y += particle.spin.y * dt;
        particle.rotation.z += particle.spin.z * dt;
        this.dummy.position.copy(particle.position);
        this.dummy.rotation.copy(particle.rotation);
        this.dummy.scale.setScalar(particle.size * Math.min(1, (1 - particle.age / particle.life) * 3));
      }
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
