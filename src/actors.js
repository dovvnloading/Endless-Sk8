import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_WHEEL_BOTTOM, RAMP, ROAD_GRADE, SKATER_DECK_PIVOT, SKATER_SHOE_DATUM } from './geometry.js';
import { applySurfaceAttributes, createSurfaceMaterial } from './materials.js';

// Each primitive carries its surface response through merging. Glass, rubber,
// paint and metal can share one draw call without sharing the same roughness.
const actorMaterial = createSurfaceMaterial('mixed', { vertexColors: true });
actorMaterial.name = 'Voxel actor surfaces';
const riderMaterial = createSurfaceMaterial('mixed', { vertexColors: true, nightFill: .18 });
riderMaterial.name = 'Readable rider surfaces';
const gold = createSurfaceMaterial('mixed', { vertexColors: true, emissive: '#d58b28', emissiveIntensity: 0.045, emissionDetail: 1 });
gold.name = 'Brushed gold tokens';
const goldDayEmission = new THREE.Color('#d58b28');
const goldNightEmission = new THREE.Color('#ffd582');
export function setCoinLighting(night = 0) {
  const darkness = Number.isFinite(night) ? THREE.MathUtils.clamp(night, 0, 1) : 0;
  gold.emissive.copy(goldDayEmission).lerp(goldNightEmission, darkness);
  gold.emissiveIntensity = .045 + darkness * .9;
}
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

function builder(defaultSurface = 'fabric', defaultOptions = {}) {
  const pieces = [];
  let surface = defaultSurface;
  let surfaceOptions = defaultOptions;
  return {
    surface(kind, options = {}) {
      surface = kind;
      surfaceOptions = options;
      return this;
    },
    box(x, y, z, w, h, d, colour, rx = 0, ry = 0, rz = 0) {
      const geometry = unitBox.clone();
      tempQuaternion.setFromEuler(tempEuler.set(rx, ry, rz));
      tempMatrix.compose(tempPosition.set(x, y, z), tempQuaternion, tempScale.set(w, h, d));
      geometry.applyMatrix4(tempMatrix);
      pieces.push(applySurfaceAttributes(colourGeometry(geometry, colour), surface, surfaceOptions));
      return this;
    },
    geometry(geometry, colour) {
      pieces.push(applySurfaceAttributes(colourGeometry(geometry, colour), surface, surfaceOptions));
      return this;
    },
    finish(material = actorMaterial) {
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
  const deck = builder('wood', { roughness: 0.7 });
  deck.box(0, 0.22, 0, 0.52, 0.09, 1.47, '#f2cd75');
  deck.surface('rubber', { roughness: 0.98 }).box(0, 0.27, 0, 0.48, 0.055, 1.24, '#263b43');
  deck.surface('wood', { roughness: 0.68 }).box(0, 0.245, 0.74, 0.46, 0.075, 0.24, '#ee9d74', -0.2);
  deck.box(0, 0.245, -0.74, 0.46, 0.075, 0.24, '#ee9d74', 0.2);
  deck.surface('paint', { roughness: 0.58, metalness: 0 }).box(0, 0.305, 0.47, 0.47, 0.022, 0.12, '#f7dd83');
  deck.box(0, 0.305, -0.45, 0.47, 0.022, 0.1, '#72bbac');
  for (const z of [-0.5, 0.5]) {
    deck.surface('metal', { roughness: 0.34 }).box(0, 0.16, z, 0.65, 0.09, 0.1, '#b8c1bc');
    deck.box(0, 0.19, z, 0.17, 0.11, 0.19, '#667c7d');
    for (const x of [-0.29, 0.29]) {
      deck.surface('rubber', { roughness: 0.71 }).box(x, 0.12, z, 0.14, 0.22, 0.22, '#faf4d9');
      deck.surface('metal', { roughness: 0.28 }).box(x < 0 ? -0.367 : 0.367, 0.12, z, 0.018, 0.09, 0.09, '#d9926c');
    }
    for (const x of [-0.13, 0.13]) deck.surface('metal', { roughness: 0.25 }).box(x, 0.307, z, 0.025, 0.012, 0.025, '#c9d5cf');
  }
  const boardMesh = deck.finish(riderMaterial);
  boardMesh.geometry.translate(0, -SKATER_DECK_PIVOT, 0);
  board.position.y = SKATER_DECK_PIVOT;
  board.add(boardMesh);
  root.add(board);

  const body = new THREE.Group();
  body.name = 'Skater body';
  body.position.y = SKATER_SHOE_DATUM;
  const feet = new THREE.Group();
  feet.name = 'Skater shoes';
  feet.position.y = SKATER_SHOE_DATUM;
  const shoes = builder();
  const b = builder();
  // A sideways stance, sock stripes, white toe caps and bright little laces.
  for (const [x, z] of [[-0.08, -0.34], [0.07, 0.34]]) {
    shoes.surface('fabric').box(x + 0.055, 0.095, z, 0.4, 0.17, 0.24, '#f8f3e5', 0, 0.13);
    shoes.surface('rubber', { roughness: 0.88 }).box(x + 0.055, 0.025, z, 0.42, 0.045, 0.26, '#e0d4bd', 0, 0.13);
    b.surface('fabric').box(x + 0.05, 0.185, z, 0.15, 0.15, 0.17, '#fff8df');
    b.box(x + 0.05, 0.23, z, 0.157, 0.035, 0.177, '#e47760');
    b.surface('skin').box(x + 0.04, 0.335, z, 0.18, 0.16, 0.19, '#dca777');
    b.surface('fabric').box(x + 0.04, 0.46, z, 0.24, 0.22, 0.29, '#2e797e');
    shoes.surface('fabric').box(x - 0.01, 0.187, z - 0.045, 0.14, 0.018, 0.025, '#a7b5af');
    shoes.box(x - 0.01, 0.187, z + 0.025, 0.14, 0.018, 0.025, '#a7b5af');
  }
  b.box(0.01, 0.55, 0, 0.44, 0.27, 0.66, '#378e8c');
  b.box(0, 0.79, 0, 0.62, 0.4, 0.55, colour);
  b.box(0, 0.595, 0, 0.63, 0.075, 0.56, '#cd695c');
  b.box(0, 1.005, 0, 0.3, 0.07, 0.29, '#f4a587');
  // Tiny sun patch and the raised hoodie hood on the uphill side.
  b.box(0.05, 0.84, 0.286, 0.19, 0.15, 0.02, '#fff0be');
  b.box(0.05, 0.84, 0.299, 0.08, 0.08, 0.014, '#e7ae54');
  b.box(0, 0.98, -0.255, 0.38, 0.15, 0.18, '#f19d80');
  b.surface('skin').box(0, 1.095, 0.02, 0.24, 0.16, 0.26, '#e5b487');
  body.add(b.finish(riderMaterial));

  const head = new THREE.Group();
  head.name = 'Helmet and face';
  head.position.set(0, 1.22, 0.04);
  const h = builder('skin');
  h.box(0, 0.015, 0, 0.48, 0.44, 0.46, '#f1c496');
  h.box(-0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.box(0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.surface('paint', { roughness: 0.3, metalness: 0 }).box(0, 0.2, -0.04, 0.57, 0.26, 0.59, '#f6ce66');
  h.box(0, 0.355, -0.04, 0.43, 0.08, 0.45, '#ffe395');
  h.box(0, 0.085, 0.26, 0.55, 0.08, 0.13, '#dfaf4f');
  h.box(0, 0.405, -0.04, 0.07, 0.025, 0.34, '#ffe9ad');
  for (const x of [-0.155, 0.155]) {
    h.surface('rubber').box(x, 0.37, -0.13, 0.045, 0.025, 0.15, '#dbaa46');
    h.surface('glass').box(x, 0.01, 0.237, 0.085, 0.095, 0.026, '#343d40');
    h.box(x - 0.012, 0.035, 0.254, 0.025, 0.028, 0.012, '#fff7d7');
    h.surface('skin').box(x * 1.14, -0.085, 0.239, 0.08, 0.04, 0.018, '#e79b82');
  }
  h.box(0, -0.115, 0.246, 0.07, 0.024, 0.02, '#9d6455');
  h.surface('fabric').box(-0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  h.box(0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  head.add(h.finish(riderMaterial));
  body.add(head);

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.28, 0.9, 0);
    arm.rotation.z = side * 0.33;
    arm.rotation.x = side * 0.13;
    const a = builder();
    a.box(side * 0.16, -0.08, 0, 0.28, 0.24, 0.26, colour, 0, 0, side * 0.28);
    a.surface('skin').box(side * 0.31, -0.15, 0.04, 0.2, 0.22, 0.23, '#efb58d');
    a.box(side * 0.4, -0.15, 0.04, 0.11, 0.2, 0.25, '#f4c396');
    arm.add(a.finish(riderMaterial));
    body.add(arm);
    arms.push(arm);
  }
  feet.add(shoes.finish(riderMaterial));
  root.add(feet, body);
  root.userData = { board, body, feet, head, leftArm: arms[0], rightArm: arms[1], arms };
  return root;
}

/** Keep the shoes planted when crouching and rotate flips around the deck. */
export function poseSkater(root, { pitch = 0, lean = 0, tuck = false, brake = false,
    landing = 0, flipProgress = 0 } = {}) {
  const {board, body, feet} = root.userData;
  root.rotation.set(pitch, lean * 0.36, -lean * 0.13);
  const progress = THREE.MathUtils.clamp(flipProgress, 0, 1);
  const angle = progress * Math.PI * 2;
  // The deck and wheels sweep up toward the feet during a flip. Lift the
  // shoes and rider over that envelope instead of rotating through them.
  const lift = 0.36 * Math.abs(Math.sin(angle)) + 0.17 * Math.sin(Math.PI * progress);
  board.rotation.z = angle;
  feet.position.y = SKATER_SHOE_DATUM + lift;
  body.position.y = SKATER_SHOE_DATUM + lift;
  body.scale.y = Math.max(0.76, 1 - (tuck ? 0.16 : 0) - (brake ? 0.10 : 0) - landing * 0.12);
}

export function createCar(colour = '#ebbd65', variant = 0) {
  const root = new THREE.Group();
  root.name = ['Little city hatchback', 'Weekend surf wagon', 'Flower delivery van'][Math.abs(variant) % 3];
  const b = builder('paint');
  const style = Math.abs(variant) % 3;
  const paint = new THREE.Color(colour);
  const lighter = paint.clone().lerp(new THREE.Color('#fff4dc'), 0.2);
  const darker = paint.clone().multiplyScalar(0.77);
  const glass = '#233d47';
  const reflection = '#4e737b';
  b.surface('metal', { roughness: 0.66 }).box(0, 0.41, 0, 1.72, 0.25, 3.13, '#344a4e');
  b.surface('paint').box(0, 0.68, 0, 1.89, 0.49, 3.42, paint);
  b.surface('paint').box(0, 0.8, 0.08, 1.78, 0.36, 3.12, lighter);
  b.surface('metal', { roughness: 0.28 }).box(0, 0.62, 1.756, 1.93, 0.14, 0.14, '#e5e2cf');
  b.box(0, 0.62, -1.756, 1.93, 0.14, 0.14, '#e5e2cf');
  b.surface('paint', { roughness: 0.7, metalness: 0 }).box(0, 0.7, 1.84, 0.5, 0.13, 0.02, '#faf4d9');
  b.box(0, 0.67, -1.84, 0.44, 0.12, 0.02, '#faf4d9');
  b.surface('metal', { roughness: 0.43 }).box(0, 0.81, 1.713, 0.64, 0.15, 0.025, '#486267');
  for (const x of [-0.67, 0.67]) {
    b.surface('lamp', { roughness: 0.16 }).box(x, 0.84, 1.717, 0.35, 0.24, 0.04, '#fff3be');
    b.surface('glass', { roughness: 0.16 }).box(x, 0.8, -1.717, 0.3, 0.21, 0.04, '#db6c5c');
    b.box(x, 0.76, -1.742, 0.28, 0.055, 0.015, '#fff0cb');
  }
  for (const x of [-1, 1]) {
    // Chunky octagonal-looking tyres and distinctly visible hubcaps.
    for (const z of [-1.05, 1.05]) {
      b.surface('rubber').box(x * 0.91, 0.37, z, 0.21, 0.62, 0.64, '#293c40');
      b.box(x * 0.91, 0.37, z, 0.24, 0.4, 0.77, '#293c40');
      b.surface('metal', { roughness: 0.24 }).box(x * 1.045, 0.37, z, 0.025, 0.33, 0.36, '#c2c6b9');
      b.box(x * 1.066, 0.37, z, 0.021, 0.14, 0.14, '#6c8081');
    }
    b.surface('paint').box(x * 0.953, 0.65, 0, 0.035, 0.045, 1.15, darker);
    b.surface('paint').box(x * 1.02, 1.05, 0.55, 0.22, 0.14, 0.21, paint);
    b.surface('glass').box(x * 1.14, 1.06, 0.55, 0.02, 0.09, 0.15, reflection);
  }
  if (style === 2) {
    // Tall, square delivery van with a cream cap and little side flower mark.
    b.surface('paint').box(0, 1.25, -0.28, 1.73, 0.83, 2.34, paint);
    b.surface('paint', { roughness: 0.35 }).box(0, 1.68, -0.28, 1.79, 0.12, 2.4, '#f6ead3');
    b.surface('glass').box(0, 1.32, 0.91, 1.43, 0.47, 0.035, glass);
    b.surface('metal', { roughness: 0.33 }).box(0, 1.37, 0.933, 0.055, 0.43, 0.015, '#bdd2c4');
    b.surface('glass').box(-0.34, 1.49, 0.937, 0.58, 0.045, 0.015, reflection);
    for (const side of [-1, 1]) {
      b.surface('glass').box(side * 0.879, 1.34, 0.47, 0.025, 0.41, 0.53, glass);
      b.surface('metal', { roughness: 0.3 }).box(side * 0.899, 1.09, 0.48, 0.02, 0.045, 0.15, '#e5e2cf');
      b.surface('paint', { roughness: 0.42 }).box(side * 0.88, 1.33, -0.69, 0.025, 0.43, 0.55, '#f6ead3');
      b.box(side * 0.9, 1.34, -0.69, 0.02, 0.2, 0.1, '#e89873');
      b.box(side * 0.9, 1.34, -0.69, 0.02, 0.1, 0.24, '#e89873');
      b.box(side * 0.915, 1.34, -0.69, 0.015, 0.075, 0.075, '#f2c965');
    }
    b.surface('paint').box(0, 1.25, -1.47, 0.045, 0.72, 0.02, darker);
    for (const x of [-0.39, 0.39]) b.surface('glass').box(x, 1.43, -1.47, 0.53, 0.26, 0.035, glass);
  } else {
    const cabinLength = style === 1 ? 1.92 : 1.72;
    b.surface('glass').box(0, 1.11, -0.18, 1.6, 0.58, cabinLength, glass);
    b.surface('paint').box(0, 1.43, -0.22, 1.63, 0.14, cabinLength - 0.15, lighter);
    b.surface('glass').box(0, 1.14, 0.77, 1.53, 0.48, 0.08, glass, -0.2);
    b.surface('glass').box(0, 1.26, 0.791, 1.34, 0.055, 0.035, reflection, -0.2);
    b.surface('glass').box(0, 1.12, -1.18, 1.4, 0.34, 0.055, glass, 0.12);
    b.surface('glass').box(0, 1.245, -1.2, 1.29, 0.035, 0.035, reflection, 0.12);
    for (const x of [-1, 1]) {
      b.surface('paint').box(x * 0.807, 1.12, -0.25, 0.04, 0.56, 0.12, paint);
      b.surface('paint').box(x * 0.81, 1.12, 0.64, 0.06, 0.56, 0.09, paint);
      b.surface('paint').box(x * 0.81, 1.12, -1.04, 0.06, 0.56, 0.09, paint);
      b.surface('glass').box(x * 0.83, 1.31, 0.2, 0.018, 0.04, 0.55, reflection);
      b.surface('metal', { roughness: 0.3 }).box(x * 0.953, 0.94, 0.05, 0.035, 0.045, 0.22, '#f1ebd6');
    }
    if (style === 1) {
      for (const z of [-0.85, 0.52]) b.surface('metal', { roughness: 0.42 }).box(0, 1.57, z, 1.65, 0.085, 0.1, '#465c61');
      // A striped surfboard is visible at the user's preferred far overhead view.
      b.surface('paint', { roughness: 0.32, metalness: 0 }).box(0.04, 1.67, -0.13, 0.61, 0.12, 2.75, '#f3e7cb');
      b.box(0.04, 1.67, 1.32, 0.44, 0.12, 0.23, '#f3e7cb');
      b.box(0.04, 1.67, -1.58, 0.45, 0.12, 0.21, '#f3e7cb');
      b.box(0.04, 1.736, -0.13, 0.17, 0.018, 2.78, '#dc826b');
      for (const z of [-0.85, 0.52]) b.surface('fabric').box(0.04, 1.75, z, 0.63, 0.025, 0.05, '#50686c');
    } else {
      b.surface('metal', { roughness: 0.34 }).box(0, 1.513, -0.23, 1.08, 0.018, 0.81, '#e4c8a0');
      b.surface('glass').box(0, 1.527, -0.23, 1, 0.015, 0.73, '#618c90');
      b.surface('glass').box(-0.26, 1.538, -0.23, 0.035, 0.01, 0.68, '#9abbb3');
    }
  }
  const mesh = b.finish();
  // Zero the tire contact plane so the scene can place the car on the road.
  mesh.geometry.translate(0, -CAR_WHEEL_BOTTOM, 0);
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  root.add(mesh);
  root.userData.halfWidth = Math.max(-min.x, max.x);
  root.userData.halfLength = Math.max(-min.z, max.z);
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
  const b = builder('wood');
  const length = RAMP.halfLength * 2;
  const angle = -Math.atan(RAMP.rise / length);
  b.geometry(wedgeGeometry(2.65, length, RAMP.rise), '#b27e4d');
  b.surface('paint', { roughness: 0.6, metalness: 0 }).geometry(wedgeGeometry(0.1, length, RAMP.rise + 0.03, -RAMP.halfWidth + 0.05), '#398d8a');
  b.geometry(wedgeGeometry(0.1, length, RAMP.rise + 0.03, RAMP.halfWidth - 0.05), '#398d8a');
  for (let i = 0; i < 16; i++) {
    const z = -1.88 + i * 0.25;
    const y = (z + 2) * 0.27 + 0.028;
    b.surface('wood').box(0, y, z, 2.61, 0.055, 0.24, i % 3 === 0 ? '#e7be80' : i % 3 === 1 ? '#dcae6f' : '#f0c88e', angle);
    for (const x of [-1.16, 1.16]) b.surface('metal', { roughness: 0.46 }).box(x, y + 0.039, z, 0.033, 0.012, 0.033, '#9d7955');
  }
  b.surface('metal', { roughness: 0.38 }).box(0, 1.093, 2, 2.8, 0.08, 0.11, '#f5e8bd');
  // Road-readable cream chevrons painted onto the inclined deck.
  for (const z of [-0.95, 0.05, 1.05]) {
    for (const side of [-1, 1]) {
      const cx = side * 0.26;
      const cy = (z + 2) * 0.27 + 0.081;
      b.surface('paint', { roughness: 0.83, metalness: 0 }).box(cx, cy, z, 0.16, 0.018, 0.68, '#fff2cb', angle, side * -0.76);
    }
  }
  // Side braces are low enough to never read as crash barriers.
  for (const side of [-1, 1]) {
    b.surface('paint', { roughness: 0.68, metalness: 0 }).box(side * 1.405, 0.36, 0.7, 0.025, 0.17, 1.36, '#64b7a6', -0.35);
    b.box(side * 1.405, 0.67, 1.36, 0.025, 0.18, 0.5, '#f1d487');
  }
  const mesh = b.finish();
  // Shear the ramp to the road grade instead of pitching it: pitching moves
  // the elevated lip forward, invalidating the simulation's horizontal Z.
  mesh.geometry.applyMatrix4(new THREE.Matrix4().set(
    1, 0, 0, 0,
    0, 1, -ROAD_GRADE, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ));
  root.add(mesh);
  root.userData = { halfWidth: RAMP.halfWidth, halfLength: RAMP.halfLength, launchHeight: RAMP.rise + RAMP.deckOffset };
  return root;
}

export function createCoin() {
  const root = new THREE.Group();
  root.name = 'Golden sun token';
  const b = builder('metal', { roughness: 0.23, metalness: 0.95 });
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

/** Little sidewalk neighbors. Their feet are at Y=0 and they face +Z. */
export function createPedestrian(variant = 0) {
  const index = Math.abs(Math.trunc(variant)) % 4;
  const palettes = [
    { shirt: '#de7e67', trousers: '#466779', skin: '#edbc91', hair: '#60483d', accent: '#edc767' },
    { shirt: '#6ea9ba', trousers: '#526e65', skin: '#f1ceaa', hair: '#ad734e', accent: '#f6df9e' },
    { shirt: '#b397c6', trousers: '#437b80', skin: '#a97454', hair: '#3d3934', accent: '#e6c496' },
    { shirt: '#e6bd60', trousers: '#688b78', skin: '#dca47c', hair: '#ddd7c6', accent: '#c97e76' },
  ];
  const p = palettes[index];
  const root = new THREE.Group();
  root.name = ['Neighbor with a backpack', 'Sun-hat stroller', 'Neighbor bringing home groceries', 'Garden walker'][index];
  const b = builder();
  for (const side of [-1, 1]) {
    const z = side * 0.045;
    b.surface('fabric').box(side * 0.105, 0.055, z + 0.03, 0.15, 0.11, 0.24, '#f8efd9');
    b.surface('rubber').box(side * 0.105, 0.018, z + 0.03, 0.16, 0.035, 0.25, '#bcae94');
    b.surface('fabric').box(side * 0.105, 0.16, z, 0.11, 0.11, 0.13, '#f4e9cd');
    b.surface('fabric').box(side * 0.105, 0.325, z, 0.15, 0.29, 0.17, p.trousers);
  }
  b.surface('fabric').box(0, 0.485, 0, 0.36, 0.11, 0.24, p.trousers);
  b.surface('fabric').box(0, 0.67, 0, 0.39, 0.35, 0.27, p.shirt);
  b.box(0, 0.49, 0, 0.4, 0.045, 0.28, new THREE.Color(p.shirt).multiplyScalar(0.9));
  b.surface('skin').box(0, 0.868, 0, 0.15, 0.1, 0.15, p.skin);
  for (const side of [-1, 1]) {
    b.surface('fabric').box(side * 0.245, 0.702, side * -0.02, 0.13, 0.23, 0.19, p.shirt, side * 0.12, 0, side * 0.08);
    b.surface('skin').box(side * 0.255, 0.53, side * -0.04, 0.11, 0.17, 0.14, p.skin);
  }
  b.surface('skin').box(0, 1.055, 0.015, 0.35, 0.33, 0.32, p.skin);
  b.surface('fabric').box(0, 1.23, -0.015, 0.38, 0.11, 0.36, p.hair);
  b.surface('fabric').box(0, 1.125, -0.151, 0.37, 0.24, 0.065, p.hair);
  b.surface('fabric').box(-0.15, 1.17, 0.11, 0.07, 0.14, 0.13, p.hair);
  b.surface('glass').box(-0.075, 1.068, 0.18, 0.043, 0.051, 0.018, '#344344');
  b.box(0.075, 1.068, 0.18, 0.043, 0.051, 0.018, '#344344');
  b.surface('skin').box(0, 0.975, 0.182, 0.056, 0.018, 0.016, '#a36b58');
  b.surface('skin').box(0, 1.023, 0.184, 0.045, 0.04, 0.033, p.skin);
  if (index === 0) {
    b.surface('fabric').box(0, 0.68, -0.218, 0.28, 0.32, 0.16, p.accent);
    b.box(0, 0.605, -0.31, 0.21, 0.11, 0.035, '#d4a758');
    for (const side of [-1, 1]) b.box(side * 0.13, 0.68, 0.145, 0.045, 0.3, 0.018, '#e9c46a');
    b.surface('fabric').box(0, 1.301, -0.02, 0.25, 0.06, 0.27, p.hair);
  } else if (index === 1) {
    b.surface('fabric').box(0, 1.275, 0.015, 0.56, 0.055, 0.53, p.accent);
    b.box(0, 1.35, -0.01, 0.35, 0.12, 0.33, '#f0d795');
    b.box(0, 1.307, -0.01, 0.36, 0.036, 0.34, '#cf9a73');
    b.box(0.08, 0.71, 0.143, 0.1, 0.08, 0.018, '#f4e8ce');
  } else if (index === 2) {
    b.surface('fabric').box(-0.02, 1.31, -0.035, 0.3, 0.12, 0.28, p.hair);
    b.surface('fabric').box(0.12, 1.255, -0.13, 0.2, 0.16, 0.19, p.hair);
    b.surface('fabric').box(0.348, 0.338, -0.035, 0.21, 0.27, 0.22, p.accent);
    b.box(0.348, 0.48, -0.035, 0.16, 0.035, 0.17, '#cfa879');
    b.box(0.292, 0.502, -0.035, 0.025, 0.095, 0.11, '#bda180');
    b.box(0.398, 0.502, -0.035, 0.025, 0.095, 0.11, '#bda180');
    b.surface('foliage').box(0.36, 0.495, -0.07, 0.1, 0.06, 0.1, '#77a477');
    b.box(0.41, 0.488, 0.01, 0.06, 0.1, 0.06, '#d8896c');
  } else {
    b.surface('fabric').box(0, 1.3, -0.04, 0.27, 0.09, 0.28, p.hair);
    b.surface('fabric').box(0, 0.83, 0.157, 0.3, 0.06, 0.025, p.accent);
    b.surface('fabric').box(0.11, 0.74, 0.166, 0.075, 0.17, 0.03, p.accent);
    for (const side of [-1, 1]) b.surface('glass', { roughness: 0.2 }).box(side * 0.075, 1.068, 0.192, 0.081, 0.074, 0.016, '#657c72');
    b.box(0, 1.075, 0.196, 0.07, 0.015, 0.013, '#657c72');
  }
  root.add(b.finish());
  root.userData.variant = index;
  return root;
}

/** A low, long little dachshund with a bright collar and a raised tail. */
export function createDog() {
  const root = new THREE.Group();
  root.name = 'Biscuit the neighborhood dachshund';
  const b = builder('fabric', { roughness: 0.92 });
  const tan = '#c48b56';
  const cream = '#e6ba7d';
  for (const x of [-0.115, 0.115]) {
    for (const z of [-0.22, 0.24]) {
      b.box(x, 0.11, z, 0.11, 0.2, 0.12, tan);
      b.box(x, 0.035, z + 0.035, 0.13, 0.07, 0.18, cream);
    }
  }
  b.box(0, 0.255, 0, 0.32, 0.26, 0.73, tan);
  b.box(0, 0.31, -0.07, 0.28, 0.2, 0.57, '#b97c4d');
  b.box(0, 0.203, 0.235, 0.24, 0.15, 0.22, cream);
  b.box(0, 0.365, 0.325, 0.3, 0.3, 0.29, tan);
  b.box(0, 0.385, 0.495, 0.225, 0.165, 0.23, cream);
  b.surface('skin', { roughness: 0.38 }).box(0, 0.425, 0.618, 0.125, 0.09, 0.065, '#423c35');
  b.surface('fabric', { roughness: 0.92 }).box(-0.175, 0.345, 0.32, 0.085, 0.3, 0.19, '#966442', 0.08, 0, -0.07);
  b.box(0.175, 0.345, 0.32, 0.085, 0.3, 0.19, '#966442', -0.08, 0, 0.07);
  for (const x of [-0.09, 0.09]) {
    b.surface('glass').box(x, 0.449, 0.475, 0.055, 0.064, 0.02, '#313c39');
    b.box(x - 0.008, 0.466, 0.488, 0.018, 0.02, 0.01, '#f9e9c1');
  }
  b.surface('fabric').box(0, 0.285, 0.305, 0.32, 0.065, 0.32, '#6cad9f');
  b.surface('metal', { roughness: 0.28 }).box(0, 0.245, 0.476, 0.063, 0.079, 0.02, '#edc96e');
  b.surface('fabric', { roughness: 0.92 }).box(0, 0.395, -0.43, 0.08, 0.08, 0.3, tan, 0.76);
  b.box(0, 0.49, -0.537, 0.09, 0.085, 0.08, cream);
  const mesh = b.finish();
  mesh.geometry.scale(1, 1, 0.78);
  mesh.geometry.computeBoundingSphere();
  root.add(mesh);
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
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
