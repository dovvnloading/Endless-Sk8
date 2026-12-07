import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeight } from './geometry.js';
import { BIRD_COUNT } from './bird-flight.js';

// Five shared, vertex-coloured mesh parts per bird: body and two articulated
// panels on each wing. Keep the miniature city's stepped, faceted silhouette.
const PLUMAGE = [
  { body: '#f4efe4', breast: '#fff8eb', head: '#fff9f1', back: '#c1c8c9',
    inner: '#c6ced0', outer: '#aab4ba', tip: '#34434d', tail: '#eeeae2',
    band: '#d5dada', bill: '#d9a649', eye: '#343e42' },
  { body: '#e2dbce', breast: '#eee5d8', head: '#e7e0d4', back: '#979d9f',
    inner: '#a7a9a8', outer: '#868e94', tip: '#47535c', tail: '#c8c8c0',
    band: '#717e84', bill: '#bf8e4d', eye: '#343e42' },
];

function colour(geometry, hex) {
  const c = new THREE.Color(hex);
  const count = geometry.attributes.position.count;
  const values = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    values[i * 3] = c.r;
    values[i * 3 + 1] = c.g;
    values[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return geometry;
}

function box(w, h, d, x, y, z, hex) {
  return colour(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
}

function panel(side, length, rootChord, tipChord, rootZ, tipZ, thickness, hex) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * side + .5;
    p.setXYZ(i, side * length * u, p.getY(i) * thickness * (1 - u * .35),
      THREE.MathUtils.lerp(rootZ, tipZ, u) +
      p.getZ(i) * THREE.MathUtils.lerp(rootChord, tipChord, u));
  }
  p.needsUpdate = true;
  geometry.computeVertexNormals();
  return colour(geometry, hex);
}

function combine(parts) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  return geometry;
}

function gullGeometry(p) {
  const body = combine([
    box(.35, .27, .62, 0, 0, -.02, p.body),
    box(.27, .095, .50, 0, .12, -.055, p.back),
    box(.29, .24, .28, 0, .015, .26, p.breast),
    box(.25, .24, .28, 0, .10, .40, p.head),
    box(.11, .075, .19, 0, .06, .59, p.bill),
    box(.08, .06, .065, 0, .058, .705, p.bill),
    box(.027, .045, .042, -.126, .145, .455, p.eye),
    box(.027, .045, .042, .126, .145, .455, p.eye),
    box(.29, .07, .25, 0, -.015, -.42, p.tail),
    box(.34, .065, .12, 0, -.015, -.585, p.band),
  ]);
  const wings = [-1, 1].map(side => ({
    side,
    inner: combine([
      panel(side, .56, .40, .31, .02, -.06, .105, p.inner),
      // A narrow scapular feather step reads from the distant overhead view.
      panel(side, .37, .18, .12, -.09, -.145, .065, p.back).translate(0, .043, 0),
    ]),
    outer: combine([
      panel(side, .395, .32, .205, 0, -.09, .083, p.outer),
      panel(side, .25, .205, .055, -.09, -.175, .068, p.tip).translate(side * .39, 0, 0),
    ]),
  }));
  return { body, wings };
}

export function createBirds(scene) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .87, metalness: 0 });
  const templates = PLUMAGE.map(gullGeometry);
  const birds = [];
  for (let i = 0; i < BIRD_COUNT; i++) {
    const geometry = templates[i % 3 === 1 ? 1 : 0];
    const bird = new THREE.Group();
    bird.name = 'Coastal gull ' + (i + 1);
    bird.scale.setScalar([.88, .74, .81, .85, .76, .82][i]);
    bird.add(new THREE.Mesh(geometry.body, material));
    const wings = geometry.wings.map(({ side, inner, outer }) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * .125, .035, .015);
      shoulder.add(new THREE.Mesh(inner, material));
      const wrist = new THREE.Group();
      wrist.position.set(side * .55, 0, -.06);
      wrist.add(new THREE.Mesh(outer, material));
      shoulder.add(wrist);
      bird.add(shoulder);
      return { side, shoulder, wrist };
    });
    bird.userData.wings = wings;
    scene.add(bird);
    birds.push(bird);
  }
  return birds;
}

export function poseBirds(birds, samples) {
  for (let i = 0; i < birds.length; i++) {
    const bird = birds[i], pose = samples[i];
    bird.visible = pose.visible;
    if (!pose.visible) continue;
    bird.position.set(pose.x, groundHeight(pose.z) + pose.altitude, pose.z);
    // Yaw is a world-space heading; pitch and roll remain local to the gull.
    bird.rotation.set(pose.pitch, pose.yaw, pose.bank, 'YXZ');
    for (const { side, shoulder, wrist } of bird.userData.wings) {
      shoulder.rotation.z = side * pose.stroke;
      wrist.rotation.z = side * pose.tip;
      // Sweep the wrist slightly during the power stroke, rather than
      // articulating the entire span like one rigid rectangular plank.
      wrist.rotation.y = side * (.055 + .10 * Math.max(0, -pose.stroke));
    }
  }
}
