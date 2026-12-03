import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBeamGeometry, createColumnCanopyGeometry, createSlopeDecalGeometry } from './mesh.js';
import { applySurfaceAttributes, createSurfaceMaterial } from './materials.js';
import { groundHeight, ROAD_GRADE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT, STREET_TREE_X, STREET_TREE_SCALE, STREET_FURNITURE_X, CITY_BLOCK_LENGTH } from './geometry.js';

// Everything is built as real geometry. Each city block is merged into two
// meshes, so little roof tiles, flowers and window frames do not cost draw calls.
export { groundHeight };
const BLOCK = CITY_BLOCK_LENGTH;
const C = {
  road: '#61676a', roadDark: '#535b5d', roadLight: '#7b8283',
  grass: '#7f925f', grassLight: '#95a76a', grassDark: '#6e8355',
  curb: '#d4cdbc', pavement: '#bdbbb0', tile: '#d2cbbd',
  bark: '#7e6853', wood: '#b98b66', woodLight: '#d9af7f',
  leaves: ['#487858', '#5b895e', '#649269', '#78a270', '#8bb17c'],
  leafDark: '#40775b', window: '#668e98', windowLight: '#769da4',
  iron: '#486268', white: '#fff0d7', pink: '#eea498',
  roof: ['#b87558', '#a96750', '#c38864', '#8b9fa1', '#6f8c8f'],
  walls: ['#efbf9e', '#cfb9cf', '#9dc8bc', '#e9c77f', '#e4b2a5', '#b4c9d0', '#e6dcc0'],
};

// Exact palette-to-surface associations preserve all existing geometry and
// seeded choices. Ambiguous colors (cloth trim, road paint) have explicit
// primitive overrides below, so appearance never depends on RGB heuristics.
const surfaceKinds = new Map();
function registerSurface(kind, tones) { for (const tone of tones) surfaceKinds.set(tone, kind); }
registerSurface('asphalt', [C.road, C.roadDark, C.roadLight, '#777f81']);
registerSurface('grass', [C.grass, C.grassLight, C.grassDark, '#91a66f', '#9daf7a', '#a0b17e', '#859e63']);
registerSurface('ground', ['#929b70', '#746b51', '#8c9470', '#997c5c', '#e2c99e']);
registerSurface('concrete', [C.curb, C.pavement, C.tile, '#c9c5ac', '#dad2b7', '#e0d7bc', '#babda7', '#bebea8', '#e3d5b5', '#ddd2b3', '#d8d2b6', '#e7d9b8', '#d1ba94', '#dbcfae', '#c9c59a', '#b8b995', '#d5ccb2']);
registerSurface('terracotta', [...C.roof, '#cb9170', '#a5664f', '#bb8674', '#dba083']);
registerSurface('concrete', ['#8b9fa1', '#6f8c8f', '#9ab4b3', '#6d898e']);
registerSurface('wood', [C.bark, C.wood, C.woodLight, '#b7976d', '#e8d7b8', '#f2e3c8', '#cda27b', '#aa9372', '#c59b73', '#e2c69b', '#b09070', '#a58a61', '#b99d78', '#b79571', '#d3b68b', '#b99572']);
registerSurface('foliage', [...C.leaves, C.leafDark, '#72946a', '#749b68', '#8d9c70', '#90b77d', '#83ad78', '#5e966d', '#d7a5ad', '#e9b3bd', '#f2c5ca', '#ecc0bb']);
registerSurface('metal', [C.iron, '#b8c0ac', '#536d70', '#a4b3a0', '#c9c7ba', '#899e9b', '#becbc0', '#abc0b7', '#7c9786', '#a9b3a0', '#b5c0aa', '#536b73', '#95a29b', '#efd68e']);
registerSurface('window', [C.window, C.windowLight, '#739497', '#72939b']);
registerSurface('glass', ['#507e8b']);
registerSurface('rubber', ['#405b61', '#526b65', '#586a69']);
registerSurface('paint', ['#d78e69', '#e3b17c', '#648c81', '#54796e', '#345b56', '#cee0ba', '#d99770', '#456f73', '#7d9482', '#8caf9b']);
registerSurface('fabric', ['#dc987f', '#afc0ad', '#e6b381', '#a8c0ad', '#de9a90', '#d48368', '#789d86', '#d4af64', '#87aa9e', '#d88e79', '#d6947e']);
registerSurface('water', ['#477f83', '#83b5ad', '#629e9a', '#96c2ba', '#afcfc4']);
const surfaceForTone = tone => surfaceKinds.get(tone) || 'plaster';

function tileFiringVariation(x, z) {
  // Stable per existing tile, without consuming the procedural city's RNG.
  let n = Math.imul(Math.round(x * 1000), 73856093) ^ Math.imul(Math.round(z * 1000), 19349663);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return 1 + (((n ^ (n >>> 16)) >>> 0) / 4294967295 - .5) * .22;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function between(r, a, b) { return a + r() * (b - a); }
function pick(r, list) { return list[Math.floor(r() * list.length)]; }
const colorCache = new Map();
function color(value) {
  if (!colorCache.has(value)) colorCache.set(value, new THREE.Color(value));
  return colorCache.get(value);
}
const boxTemplate = new THREE.BoxGeometry(1, 1, 1);

class Batch {
  constructor(zOrigin) {
    this.origin = zOrigin;
    this.levelZ = null;
    this.levelY = 0;
    this.solid = [];
    this.flat = [];
    this.streetLights = [];
  }
  box(x, y, z, w, h, d, tone, options = {}) {
    const geo = boxTemplate.clone();
    const p = geo.attributes.position;
    const cols = new Float32Array(p.count * 3);
    const co = color(tone);
    const surfaceKind = options.surface || surfaceForTone(tone);
    const firing = surfaceKind === 'terracotta' && h < .15 && Math.max(w, d) < 1
      ? tileFiringVariation(x, z) : 1;
    const rotation = options.rotation || 0;
    const cs = Math.cos(rotation), sn = Math.sin(rotation);
    for (let i = 0; i < p.count; i++) {
      const xx = p.getX(i) * w, zz = p.getZ(i) * d;
      const px = xx * cs + zz * sn + x;
      const pz = zz * cs - xx * sn + z;
      p.setXYZ(i, px, p.getY(i) * h + y + this.levelY + groundHeight(options.slope ? pz : (this.levelZ ?? z)), pz);
      // Lighting supplies face contrast; retain only gentle underside tint.
      const face = Math.floor(i / 4);
      const f = (face === 3 ? 0.95 : 1) * firing;
      cols[i * 3] = co.r * f;
      cols[i * 3 + 1] = co.g * f;
      cols[i * 3 + 2] = co.b * f;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    applySurfaceAttributes(geo, surfaceKind, options);
    geo.computeVertexNormals();
    (options.flat ? this.flat : this.solid).push(geo);
  }
  line(ax, ay, az, bx, by, bz, thickness, tone, width = thickness, overlap = 0) {
    const start = new THREE.Vector3(ax, ay + this.levelY + groundHeight(this.levelZ ?? az), az);
    const end = new THREE.Vector3(bx, by + this.levelY + groundHeight(this.levelZ ?? bz), bz);
    const geo = createBeamGeometry(start, end, width, thickness, overlap);
    const p = geo.attributes.position;
    const c = color(tone), cols = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) cols.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    applySurfaceAttributes(geo, surfaceForTone(tone));
    this.solid.push(geo);
  }
  surface(x, y, z, width, depth, tone, options = {}) {
    const geo = createSlopeDecalGeometry(x, y + this.levelY, z, width, depth, ROAD_GRADE, tone);
    this.flat.push(applySurfaceAttributes(geo, options.surface || surfaceForTone(tone), options));
  }
  canopy(columns, cellSize, x, z) {
    const geo = createColumnCanopyGeometry(columns, cellSize, x, z);
    geo.translate(0, this.levelY + groundHeight(this.levelZ ?? z), 0);
    applySurfaceAttributes(geo, 'foliage');
    this.solid.push(geo);
  }
  build(material, flatMaterial) {
    const group = new THREE.Group();
    group.position.set(0, groundHeight(this.origin), this.origin);
    group.userData.streetLights = this.streetLights;
    for (const [parts, mat, casts] of [[this.solid, material, true], [this.flat, flatMaterial, false]]) {
      if (!parts.length) continue;
      const geometry = mergeGeometries(parts, false);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);
      for (const part of parts) part.dispose();
    }
    return group;
  }
}

function flower(b, x, z, r, y = 0.07) {
  const tone = pick(r, ['#ed9e97', '#edbe67', '#e7a6b9', '#f5dec0', '#bbabd1']);
  b.box(x, y + 0.17, z, 0.06, 0.34, 0.06, '#72946a');
  b.box(x, y + 0.32, z, 0.25, 0.12, 0.25, tone);
  b.box(x, y + 0.4, z, 0.11, 0.07, 0.11, '#f2d683');
}
function planter(b, x, z, r, size = 0.75, y = 0.07) {
  const previousLevelZ = b.levelZ;
  b.levelZ ??= z;
  b.box(x, y + 0.20, z, size, 0.60, size, '#bb8674');
  b.box(x, y + 0.52, z, size + 0.1, 0.15, size + 0.1, '#dba083');
  b.box(x, y + 0.6, z, size - 0.1, 0.06, size - 0.1, '#746b51');
  b.box(x - 0.12, y + 0.76, z, size * 0.5, 0.33, size * 0.75, '#749b68');
  const spread = Math.min(0.22, (size - 0.1) / 2 - 0.035);
  for (let i = 0; i < 3; i++) flower(b, x + between(r, -spread, spread), z + between(r, -spread, spread), r, y + 0.55);
  b.levelZ = previousLevelZ;
}
function shrub(b, x, z, r, size = 1, y = 0.07) {
  b.box(x, y + size * 0.36, z, size * 1.7, size * 0.83, size * 1.1, pick(r, C.leaves));
  b.box(x + size * 0.2, y + size * 0.85, z, size * 1.15, size * 0.45, size * 0.9, pick(r, C.leaves.slice(2)));
}
function tree(b, x, z, r, scale = 1, flowering = false, baseHeight = 0) {
  // The trunk, branches and crown form one upright sculpture. Only the
  // petals on the ground need their own local slope elevations.
  const previousLevelZ = b.levelZ, previousLevelY = b.levelY;
  b.levelZ = z;
  b.levelY += baseHeight;
  const h = between(r, 3.9, 5.7) * scale;
  const s = between(r, 1.35, 1.9) * scale;
  if (!baseHeight) b.box(x, 0.115, z, s * 1.3, 0.31, s * 1.3, '#929b70', {slope: true});
  b.box(x, h * 0.38 - 0.025, z, 0.38 * scale, h * 0.76 + 0.05, 0.38 * scale, C.bark);
  b.box(x + 0.45 * scale, h * 0.58, z, scale, 0.26 * scale, 0.29 * scale, C.bark);
  const palette = flowering ? ['#d7a5ad', '#e9b3bd', '#f2c5ca', '#ecc0bb'] : C.leaves;
  // An irregular rounded crown of small voxel columns gives sunlight dozens
  // of facets to catch, rather than a stack of broad square platforms.
  const voxel = s * 0.49;
  const offsetX = between(r, -0.2, 0.2), offsetZ = between(r, -0.2, 0.2);
  const columns = [];
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    const radius = (gx + offsetX) ** 2 * 0.92 + (gz + offsetZ) ** 2 * 1.12;
    if (radius > 8.2 + r() * 1.0) continue;
    const dome = Math.sqrt(Math.max(0, 1 - radius / 10.5));
    const top = Math.round((h * 0.77 + dome * h * 0.35 + between(r, -0.1, 0.18) * scale) / (0.32 * scale)) * 0.32 * scale;
    const bottom = h * 0.62 + (1 - dome) * 0.28;
    const lightness = Math.max(0, Math.min(palette.length - 1, Math.floor(dome * 2.6 + r() * 1.4)));
    columns.push({x: gx, z: gz, bottom, top, tone: palette[lightness]});
    if (r() < 0.16 && radius < 5.5) b.box(x + gx * voxel + voxel * 0.1,
      top + 0.10 * scale, z + gz * voxel, voxel * 0.55, 0.24 * scale,
      voxel * 0.6, palette[Math.min(lightness + 1, palette.length - 1)]);
  }
  b.canopy(columns, voxel, x, z);
  b.levelZ = previousLevelZ;
  b.levelY = previousLevelY;
  if (flowering) for (let i = 0; i < 7; i++) {
    // Preserve the seeded variation while avoiding petals buried in paving
    // or scattered into the road from the street planters.
    const px = x + between(r, -2.5, 2.5), pz = z + between(r, -2.4, 2.4);
    if (baseHeight && Math.abs(px) < 6.75) continue;
    const surface = baseHeight && Math.abs(px) < 9.2 ? SIDEWALK_SURFACE_HEIGHT : 0.17;
    b.surface(px, surface + 0.012, pz, 0.1, 0.14, '#efc1c3');
  }
}
function palm(b, x, z, r, scale = 1) {
  const previousLevelZ = b.levelZ, previousLevelY = b.levelY;
  b.levelZ = z;
  b.levelY += 0.195;
  const h = between(r, 4.8, 6.5) * scale;
  b.box(x, h / 2 - 0.03, z, 0.34 * scale, h + 0.06, 0.34 * scale, '#b7976d');
  b.box(x, h + 0.12 * scale, z, 0.43 * scale, 0.48 * scale, 0.43 * scale, '#8d9c70');
  b.box(x, h + 0.38 * scale, z, 0.8 * scale, 0.46 * scale, 0.8 * scale, '#90b77d');
  const profile = [[0,0.32],[0.65,0.58],[1.3,0.43],[1.95,0.02],[2.6,-0.52]];
  const widths = [0.72,0.67,0.53,0.35];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2 + 0.15;
    const dx = Math.cos(a), dz = Math.sin(a);
    for (let j = 0; j < profile.length - 1; j++) {
      const [r0,y0] = profile[j], [r1,y1] = profile[j+1];
      b.line(x+dx*r0*scale,h+y0*scale,z+dz*r0*scale,
        x+dx*r1*scale,h+y1*scale,z+dz*r1*scale,
        0.22*scale,j < 2 ? '#83ad78' : '#5e966d',widths[j]*scale,0.065*scale);
    }
  }
  b.levelZ = previousLevelZ;
  b.levelY = previousLevelY;
}
function bench(b, x, z, rotation = 0, baseHeight = 0.07) {
  const previousLevelZ = b.levelZ, previousLevelY = b.levelY;
  b.levelZ ??= z;
  b.levelY += baseHeight - 0.13;
  const put = (dx, y, dz, w, h, d, tone) => {
    const cs = Math.cos(rotation), sn = Math.sin(rotation);
    b.box(x + dx * cs + dz * sn, y, z + dz * cs - dx * sn, w, h, d, tone, {rotation});
  };
  for (let i = 0; i < 3; i++) put(-0.3 + i * 0.3, 0.65, 0, 0.22, 0.12, 1.8, C.woodLight);
  for (let i = 0; i < 2; i++) put(-0.43, 0.95 + i * 0.25, 0, 0.12, 0.18, 1.8, C.wood);
  for (const z1 of [-0.65, 0.65]) {
    put(0, 0.30, z1, 0.72, 0.61, 0.12, C.iron);
    put(-0.43, 0.77, z1, 0.12, 0.9, 0.12, C.iron);
  }
  b.levelZ = previousLevelZ;
  b.levelY = previousLevelY;
}
function lamp(b, x, z, side) {
  b.box(x, 0.31, z, 0.42, 0.35, 0.42, C.iron, {slope: true});
  b.box(x, 2.1, z, 0.14, 3.8, 0.14, C.iron);
  b.box(x - side * 0.55, 3.98, z, 1.1, 0.14, 0.14, C.iron);
  b.box(x - side * 1.03, 3.86, z, 0.45, 0.21, 0.48, '#f0e1b6', {surface: 'lamp'});
  b.box(x - side * 1.03, 4.0, z, 0.51, 0.1, 0.54, C.iron);
  b.streetLights.push({x: x - side * 1.03, y: 3.75 + groundHeight(z), z});
  // A little hanging pennant makes the neighbourhood feel inhabited.
  b.box(x + side * 0.35, 2.87, z, 0.55, 0.85, 0.05, side > 0 ? '#dc987f' : '#afc0ad');
  b.box(x + side * 0.35, 3.32, z, 0.65, 0.08, 0.08, C.iron);
}
function fence(b, x, z, length, alongX = false, tone = '#e8d7b8') {
  for (let p = -length / 2; p <= length / 2 + 0.02; p += 0.62) {
    b.box(x + (alongX ? p : 0), 0.7, z + (alongX ? 0 : p), 0.13, 1.12, 0.14, tone);
    b.box(x + (alongX ? p : 0), 1.29, z + (alongX ? 0 : p), 0.16, 0.12, 0.17, '#f2e3c8');
  }
  for (const y of [0.48, 0.98]) b.box(x, y, z, alongX ? length : 0.11, 0.12, alongX ? 0.11 : length, tone, {slope: true});
}
function hydrant(b, x, z) {
  b.box(x, 0.49, z, 0.32, 0.65, 0.32, '#d78e69');
  b.box(x, 0.84, z, 0.4, 0.12, 0.4, '#e3b17c');
  b.box(x, 0.56, z, 0.65, 0.17, 0.22, '#d78e69');
  b.box(x, 0.95, z, 0.19, 0.12, 0.19, '#d78e69');
}
function trashBin(b, x, z) {
  b.box(x, 0.56, z, 0.56, 0.9, 0.58, '#648c81');
  b.box(x, 1.04, z, 0.65, 0.12, 0.66, '#54796e');
  b.box(x, 0.94, z + 0.3, 0.33, 0.14, 0.04, '#345b56');
  b.box(x, 0.7, z + 0.31, 0.2, 0.24, 0.04, '#cee0ba');
}
function bicycle(b, x, z, side = 1, baseHeight = 0.07) {
  const previousLevelY = b.levelY;
  b.levelY += baseHeight - 0.13;
  // Square wheels are an intentional little voxel flourish.
  for (const zz of [-0.55, 0.55]) {
    b.box(x, 0.46, z + zz, 0.13, 0.66, 0.66, '#405b61', {slope: true});
    b.box(x + side * 0.07, 0.46, z + zz, 0.04, 0.45, 0.45, '#b8c0ac');
  }
  b.line(x, 0.45, z - 0.55, x, 0.95, z - 0.2, 0.1, '#d99770');
  b.line(x, 0.45, z + 0.55, x, 0.9, z + 0.22, 0.1, '#d99770');
  b.line(x, 0.9, z - 0.2, x, 0.9, z + 0.22, 0.1, '#d99770');
  b.line(x, 0.45, z - 0.55, x, 0.5, z, 0.09, '#d99770');
  b.line(x, 0.5, z, x, 0.9, z + 0.22, 0.09, '#d99770');
  b.box(x, 1.03, z - 0.2, 0.27, 0.1, 0.26, '#586a69');
  b.line(x,0.9,z+0.22,x,1.14,z+0.25,0.08,'#536d70',0.08,0.02);
  b.box(x, 1.14, z + 0.25, 0.48, 0.08, 0.08, '#536d70');
  b.levelY = previousLevelY;
}
function table(b, x, z, r, umbrella = true, baseHeight = 0.07) {
  const previousLevelZ = b.levelZ, previousLevelY = b.levelY;
  b.levelZ ??= z;
  b.levelY += baseHeight - 0.1;
  b.box(x, 0.50, z, 0.16, 1.14, 0.16, C.wood);
  b.box(x, 1.12, z, 1.32, 0.13, 1.32, C.woodLight);
  for (const d of [-1, 1]) {
    b.box(x + d * 1.05, 0.55, z, 0.58, 0.12, 0.58, '#cda27b');
    b.box(x + d * 1.25, 0.85, z, 0.1, 0.67, 0.58, '#cda27b');
    b.box(x + d * 1.05, 0.3, z, 0.1, 0.5, 0.1, C.iron);
  }
  b.box(x + 0.25, 1.26, z + 0.2, 0.16, 0.16, 0.16, '#f8ead7');
  if (umbrella) {
    b.box(x, 1.7, z, 0.08, 3.05, 0.08, '#aa9372');
    const tone = pick(r, ['#e6b381', '#a8c0ad', '#de9a90']);
    b.box(x, 2.9, z, 2.8, 0.16, 2.8, tone, {surface: 'fabric'});
    b.box(x, 3.05, z, 2.12, 0.16, 2.12, '#f2e3bd', {surface: 'fabric'});
    b.box(x, 3.2, z, 1.38, 0.17, 1.38, tone, {surface: 'fabric'});
    b.box(x, 3.36, z, 0.65, 0.17, 0.65, '#f2e3bd', {surface: 'fabric'});
  }
  b.levelZ = previousLevelZ;
  b.levelY = previousLevelY;
}
function marketStall(b, x, z, r, side = 1) {
  // An off-road produce cart with tiny fruit crates under a striped canopy.
  const previousLevelZ = b.levelZ;
  b.levelZ = z;
  const canopy = pick(r, ['#d48368', '#789d86', '#d4af64']);
  b.box(x, 0.72, z, 1.55, 1.0, 1.28, '#c59b73');
  b.box(x, 1.28, z, 1.76, 0.14, 1.45, '#e2c69b');
  for (const dz of [-0.57, 0.57]) {
    b.box(x, 0.32, z + dz, 1.65, 0.10, 0.10, C.iron, {slope: true});
    for (const dx of [-1, 1]) {
      b.box(x + dx * 0.81, 0.32, z + dz, 0.2, 0.5, 0.5, '#526b65', {slope: true});
      b.box(x + dx * 0.92, 0.32, z + dz, 0.04, 0.25, 0.25, '#a4b3a0', {slope: true});
    }
  }
  for (const dx of [-0.72, 0.72]) for (const dz of [-0.55, 0.55]) b.box(x + dx, 1.83, z + dz, 0.09, 1.17, 0.09, '#b09070');
  for (let i = 0; i < 7; i++) {
    b.box(x - 0.9 + i * 0.3, 2.45, z, 0.3, 0.15, 1.85, i % 2 ? '#f4e2bb' : canopy, {surface: 'fabric'});
    b.box(x - 0.9 + i * 0.3, 2.29, z + 0.88, 0.3, 0.22, 0.1, i % 2 ? '#f4e2bb' : canopy, {surface: 'fabric'});
  }
  const fruit = ['#d98a63', '#d6b955', '#8aaa70'];
  for (let row = 0; row < 3; row++) {
    b.box(x - 0.5 + row * 0.5, 1.42, z, 0.45, 0.19, 0.96, '#a58a61');
    for (let k = 0; k < 4; k++) b.box(x - 0.5 + row * 0.5, 1.58, z - 0.32 + k * 0.22, 0.23, 0.21, 0.2, fruit[row]);
  }
  b.levelZ = previousLevelZ;
}
function windowOnX(b, wallX, y, z, side, wide = 1.06, tall = 1.25) {
  b.box(wallX + side * 0.07, y, z, 0.13, tall + 0.24, wide + 0.2, '#f0e5ce');
  b.box(wallX + side * 0.16, y + 0.02, z, 0.055, tall, wide, C.window);
  b.box(wallX + side * 0.2, y + tall * 0.19, z - wide * 0.24, 0.035, tall * 0.44, wide * 0.39, C.windowLight);
  b.box(wallX + side * 0.2, y, z, 0.04, 0.065, wide, '#e5dcc7');
  b.box(wallX + side * 0.2, y, z, 0.04, tall, 0.065, '#e5dcc7');
  b.box(wallX + side * 0.18, y - tall / 2 - 0.09, z, 0.36, 0.12, wide + 0.27, '#e2cbb0');
}
function windowOnZ(b, x, y, wallZ, wide = 1.0, tall = 1.2) {
  b.box(x, y, wallZ + 0.07, wide + 0.22, tall + 0.2, 0.16, '#f3e4cb');
  b.box(x, y, wallZ + 0.16, wide, tall, 0.05, C.window);
  b.box(x - wide * 0.2, y + tall * 0.2, wallZ + 0.19, wide * 0.35, tall * 0.42, 0.04, C.windowLight);
  b.box(x, y, wallZ + 0.21, 0.06, tall, 0.03, '#e6d9c3');
}
function airConditioner(b, x, y, z) {
  b.box(x, y + 0.3, z, 1.05, 0.6, 0.8, '#c9c7ba');
  b.box(x, y + 0.63, z, 0.75, 0.08, 0.57, '#899e9b');
  for (let k = 0; k < 4; k++) b.box(x - 0.33 + k * 0.22, y + 0.68, z, 0.08, 0.045, 0.47, '#becbc0');
}
function building(b, x, z, r, side, variant = 0) {
  const w = between(r, 5.3, 7.6), d = between(r, 6.3, 8.4);
  const floors = r() < 0.72 ? 2 : 1;
  const h = floors === 2 ? between(r, 4.5, 5.7) : between(r, 2.7, 3.4);
  const wall = pick(r, C.walls), roof = pick(r, C.roof);
  const front = x - side * w / 2;
  const yy = 0.24;
  const shop = variant % 3 === 0;
  b.box(x, 0.11, z, w + 1.9, 0.2, d + 1.7, '#c9c5ac', {slope: true, flat: true});
  // Keep the upright building and all its architectural details on one
  // elevation. The pad follows the street, while the level plinth extends
  // below the lowest ground point so no downhill foundation is suspended.
  const previousLevelZ = b.levelZ;
  b.levelZ = z;
  b.box(x, yy + h / 2, z, w, h, d, wall);
  const plinthBottom = -ROAD_GRADE * (d + 0.14) / 2 - 0.1;
  const plinthTop = yy + 0.49;
  b.box(x, (plinthTop + plinthBottom) / 2, z, w + 0.14, plinthTop - plinthBottom, d + 0.14, '#dad2b7');
  b.box(x, yy + h - 0.14, z, w + 0.18, 0.18, d + 0.18, '#f4e1c2');
  if (floors === 2) b.box(x, yy + 2.55, z, w + 0.13, 0.14, d + 0.13, '#ead9be');
  for (let k = 0; k < 3; k++) {
    const wz = z + (k - 1) * d * 0.29;
    if (floors === 2 || (!shop && k !== 1)) windowOnX(b, front, yy + h - 1.1, wz, -side, 1.06, 1.14);
    if (!shop && floors === 2 && k !== 1) windowOnX(b, front, yy + 1.35, wz, -side, 0.95, 1.12);
  }
  for (const dx of [-w * 0.29, w * 0.29]) {
    windowOnZ(b, x + dx, yy + h - 1.15, z + d / 2);
    if (floors === 2) windowOnZ(b, x + dx, yy + 1.4, z + d / 2);
  }
  b.box(front - side * 0.1, yy + 1.12, z, 0.2, 2.15, 1.1, shop ? '#456f73' : '#7d9482');
  b.box(front - side * 0.20, yy + 1.52, z, 0.04, 0.75, 0.75, '#739497');
  b.box(front - side * 0.22, yy + 0.95, z + 0.36, 0.06, 0.1, 0.06, '#efd68e');
  b.box(front - side * 0.4, yy + 0.05, z, 0.8, 0.18, 1.45, '#e5d6ba');
  b.box(front - side * 0.7, yy - 0.01, z, 0.6, 0.12, 1.8, '#dfcfb1');
  // Varied silhouettes: tiny stepped tile roofs or lived-in roof terraces.
  if (variant % 4 !== 1) {
    const tiers = 5;
    const crossGable = variant % 4 === 2;
    const slate = roof === '#8b9fa1' || roof === '#6f8c8f';
    const tileLight = slate ? '#9ab4b3' : '#cb9170';
    const tileDark = slate ? '#6d898e' : '#a5664f';
    for (let i = 0; i < tiers; i++) {
      const rw = w + 0.8 - i * (w / tiers);
      const rd = d + 0.8 - i * (d / tiers);
      b.box(x, yy + h + 0.1 + i * 0.24, z,
        crossGable ? w + 0.65 : rw, 0.25,
        crossGable ? rd : d + 0.65, roof);
      const length = crossGable ? w : d;
      for (let t = -length / 2; t < length / 2 + 0.2; t += 0.67) {
        if (crossGable) {
          b.box(x + t, yy + h + 0.245 + i * 0.24, z - rd / 2 + 0.05, 0.55, 0.06, 0.16, tileLight);
          b.box(x + t, yy + h + 0.245 + i * 0.24, z + rd / 2 - 0.05, 0.55, 0.06, 0.16, tileDark);
        } else {
          b.box(x - rw / 2 + 0.05, yy + h + 0.245 + i * 0.24, z + t, 0.16, 0.06, 0.55, tileLight);
          b.box(x + rw / 2 - 0.05, yy + h + 0.245 + i * 0.24, z + t, 0.16, 0.06, 0.55, tileDark);
        }
      }
    }
    b.box(x, yy + h + 1.25, z,
      crossGable ? w + 0.75 : w * 0.13, 0.18,
      crossGable ? d * 0.13 : d + 0.75, tileLight);
    b.box(x + w * 0.28, yy + h + 0.85, z + d * 0.27, 0.65, 1.25, 0.7, '#d3b8a0');
    b.box(x + w * 0.28, yy + h + 1.5, z + d * 0.27, 0.85, 0.18, 0.9, '#ecd1b4');
    b.box(x + w * 0.28, yy + h + 1.6, z + d * 0.27, 0.43, 0.04, 0.48, '#7b7770');
    // Seat the skylight on the highest roof tier under its entire footprint
    // rather than burying it inside higher stepped tiles.
    const sx = -w * 0.30, sz = -d * 0.25;
    let skylightTop = 0.225;
    for (let i = 0; i < tiers; i++) {
      const hw = (crossGable ? w + 0.65 : w + 0.8 - i * w / tiers) / 2;
      const hd = (crossGable ? d + 0.8 - i * d / tiers : d + 0.65) / 2;
      if (Math.abs(sx) - 0.55 <= hw && Math.abs(sz) - 0.7 <= hd) skylightTop = 0.225 + i * 0.24;
    }
    const mountTop = skylightTop + 0.10;
    b.box(x + sx, yy + h + mountTop / 2, z + sz, 1.1, mountTop, 1.4, '#e0cbb5');
    b.box(x + sx, yy + h + mountTop + 0.035, z + sz, 0.9, 0.08, 1.2, '#72939b');
  } else {
    b.box(x, yy + h + 0.1, z, w + 0.5, 0.23, d + 0.5, '#d5ccb2');
    for (const dx of [-w / 2, w / 2]) b.box(x + dx, yy + h + 0.4, z, 0.18, 0.48, d + 0.2, '#f1dfc5');
    for (const dz of [-d / 2, d / 2]) b.box(x, yy + h + 0.4, z + dz, w, 0.48, 0.18, '#f1dfc5');
    airConditioner(b, x + w * 0.26, yy + h + 0.21, z + d * 0.29);
    airConditioner(b, x + w * 0.26, yy + h + 0.21, z + d * 0.12);
    if (variant % 8 === 1) {
      for (let i = 0; i < 2; i++) {

        const panelX = x - w * 0.21, panelZ = z - d * 0.2 + i * 1.45;
        for (const dz of [-0.4, 0.4]) b.box(panelX, yy + h + 0.25, panelZ + dz, 1.65, 0.1, 0.1, C.iron);
        b.box(panelX, yy + h + 0.34, panelZ, 1.85, 0.11, 1.15, '#507e8b');
        for (let k = 0; k < 4; k++) b.box(panelX - 0.7 + k * 0.46, yy + h + 0.402, panelZ, 0.035, 0.02, 1.1, '#abc0b7');
      }
    } else {
      // Slatted pergola, striped deck chairs, and plants on a tiny roof terrace.
      const px = x - w * 0.2, pz = z - d * 0.1, py = yy + h + 0.24;
      b.box(px, py + 0.04, pz, 2.3, 0.08, 3.0, '#b99d78');
      for (const dx of [-1, 1]) for (const dz of [-1.3, 1.3]) b.box(px + dx, py + 0.87, pz + dz, 0.11, 1.74, 0.11, '#b79571');
      for (const dx of [-1, 1]) b.box(px + dx, py + 1.72, pz, 0.15, 0.16, 2.85, '#b79571');
      for (let k = 0; k < 7; k++) b.box(px, py + 1.77, pz - 1.35 + k * 0.45, 2.5, 0.11, 0.18, '#d3b68b');
      for (const dx of [-0.55, 0.55]) {
        for (const dz of [-0.2,0.8]) b.box(px + dx, py + 0.11, pz + dz, 0.44, 0.12, 0.12, '#b79571');
        b.box(px + dx, py + 0.2, pz + 0.3, 0.55, 0.14, 1.3, '#f1dec0');
        b.box(px + dx, py + 0.29, pz + 0.3, 0.24, 0.045, 1.23, '#d6947e');
        b.box(px + dx, py + 0.4, pz - 0.25, 0.55, 0.42, 0.13, '#f1dec0');
      }
      planter(b, px - 0.7, pz + 1.1, r, 0.45, py);
    }
    planter(b, x - w * 0.35, z + d * 0.32, r, 0.65, yy + h + 0.23);
    // Roof access stairwell.
    b.box(x + w * 0.26, yy + h + 0.70, z - d * 0.25, 1.4, 1.0, 1.7, wall);
    b.box(x + w * 0.26, yy + h + 1.24, z - d * 0.25, 1.6, 0.12, 1.9, '#ede0c6');
  }
  if (shop) {
    // Striped cloth awnings and big glazed storefronts.
    const awningColor = variant % 2 ? '#87aa9e' : '#d88e79';
    for (let k = 0; k < 9; k++) {
      b.box(front - side * 0.73, yy + 2.53, z - d * 0.38 + k * d * 0.095, 1.5, 0.18, d * 0.095, k % 2 ? '#f3e5c8' : awningColor, {surface: 'fabric'});
      b.box(front - side * 1.43, yy + 2.35, z - d * 0.38 + k * d * 0.095, 0.12, 0.26, d * 0.095, k % 2 ? '#f3e5c8' : awningColor, {surface: 'fabric'});
    }
    for (const dz of [-d * 0.27, d * 0.27]) windowOnX(b, front, yy + 1.3, z + dz, -side, 1.7, 1.55);
    b.box(front - side * 1.50, yy + 2.35, z, 0.08, 0.25, d * 0.68, '#6a8c7c');
    for (let k = 0; k < 7; k++) b.box(front - side * 1.55, yy + 2.35, z - d * 0.24 + k * d * 0.08, 0.04, 0.13, d * 0.035, '#f5dfb4');
    b.levelZ = previousLevelZ; // Free-standing props follow the local ground.
    planter(b, front - side * 1.2, z - d * 0.44, r, 0.6);
    planter(b, front - side * 1.2, z + d * 0.44, r, 0.6);
    // Café sandwich board.
    b.box(front - side * 1.6, 0.585, z + 2.3, 0.19, 1.13, 0.72, '#b99572');
    b.box(front - side * 1.70, 0.68, z + 2.3, 0.03, 0.75, 0.51, '#52716a');
    b.box(front - side * 1.72, 0.82, z + 2.3, 0.02, 0.045, 0.34, '#e9e2bb');
    b.box(front - side * 1.72, 0.66, z + 2.3, 0.02, 0.035, 0.26, '#e9e2bb');
  } else {
    b.levelZ = previousLevelZ;
    planter(b, front - side * 0.7, z - 1.15, r, 0.68);
    planter(b, front - side * 0.7, z + 1.15, r, 0.68);
    b.levelZ = z;
    if (floors === 2 && r() < 0.5) {
      b.box(front - side * 0.5, yy + 2.75, z, 1.1, 0.15, 2.8, '#e7d6b7');
      for (let k = 0; k < 7; k++) b.box(front - side * 0.95, yy + 3.15, z - 1.2 + k * 0.4, 0.06, 0.72, 0.06, '#7c9786');
      b.box(front - side * 0.95, yy + 3.52, z, 0.08, 0.07, 2.8, '#7c9786');
    }
  }
  b.levelZ = previousLevelZ;
  return {w, d, h, front};
}

// QA/modeling interface: return the unmerged primitives for the same
// assemblies used by the city. Callers own and must dispose these geometries.
export function createCityGeometrySample(kind, {seed = 42, variant = 0, side = 1} = {}) {
  const b = new Batch(0), r = rng(seed);
  let surfaceHeight = 0.07;
  switch (kind) {
    case 'building': building(b,side*15,18,r,side,variant); break;
    case 'palm': surfaceHeight=0.195; palm(b,40.3,18,r,0.95); break;
    case 'bench': surfaceHeight=0.195; bench(b,38.2,18,0,surfaceHeight); break;
    case 'bicycle': bicycle(b,side*10.2,18,side,surfaceHeight); break;
    case 'market': marketStall(b,side*11.1,18,r,side); break;
    case 'table': surfaceHeight=0.17; table(b,side*17,18,r,true,surfaceHeight); break;
    case 'tree': surfaceHeight=0.455; tree(b,side*STREET_TREE_X,18,r,STREET_TREE_SCALE,false,surfaceHeight); break;
    case 'planter': planter(b,side*10.3,18,r,0.45); break;
    case 'lamp': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; lamp(b,side*STREET_FURNITURE_X,18,side); break;
    case 'trash': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; trashBin(b,side*8.7,18); break;
    case 'hydrant': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; hydrant(b,side*STREET_FURNITURE_X,18); break;
    default: throw new Error('Unknown city geometry sample: '+kind);
  }
  return {parts:[...b.solid,...b.flat],surfaceHeight};
}

function makeBlock(index, material, flatMaterial) {
  const r = rng((index + 9328) * 7919);
  const b = new Batch(index * BLOCK);
  // Broad ground slab and subtle mosaic lawn. The sloping geometry meets
  // exactly across chunk seams; architecture remains individually upright.
  // Stop the land at the seawall (X=41.5). A full-width slab would cover
  // the lower beach and ocean, regardless of their materials or lighting.
  b.box(-13.75, -0.46, 18, 110.5, 0.85, BLOCK, C.grass, {slope: true, flat: true});
  for (const side of [-1, 1]) {
    b.box(side * 21, 0.035, 18, 23.3, 0.07, BLOCK, '#91a66f', {slope: true, flat: true});
    b.box(side * 7.85, SIDEWALK_SURFACE_HEIGHT - 0.125, 18, 2.7, 0.25, BLOCK, C.pavement, {slope: true, flat: true});
    b.box(side * 6.58, 0.24, 18, 0.22, 0.33, BLOCK, C.curb, {slope: true, flat: true});
    b.box(side * 9.25, 0.17, 18, 0.2, 0.24, BLOCK, '#e0d7bc', {slope: true, flat: true});
    // Fine paving joints, not a large checkerboard texture.
    for (let z = 0; z < BLOCK; z += 1.2) b.surface(side * 7.9, SIDEWALK_SURFACE_HEIGHT + 0.006, z, 2.5, 0.024, '#babda7');
    b.surface(side * 7.82, SIDEWALK_SURFACE_HEIGHT + 0.009, 18, 0.023, BLOCK, '#bebea8');
  }
  b.box(0, ROAD_SURFACE_HEIGHT - 0.08, 18, 13.0, 0.16, BLOCK, C.road, {slope: true, flat: true});
  // Narrow gutters anchor the street in the miniature world.
  for (const side of [-1, 1]) {
    b.surface(side * 6.2, ROAD_SURFACE_HEIGHT + 0.005, 18, 0.32, BLOCK, C.roadDark);
    b.surface(side * 5.82, ROAD_SURFACE_HEIGHT + 0.012, 18, 0.08, BLOCK, '#d7d7c0', {surface: 'paint', roughness: .79, metalness: 0});
    for (let z = 3; z < BLOCK; z += 15) {
      b.surface(side * 6.15, ROAD_SURFACE_HEIGHT + 0.014, z, 0.42, 0.65, '#536b73');
      for (let i = 0; i < 4; i++) b.surface(side * 6.15, ROAD_SURFACE_HEIGHT + 0.018, z - 0.23 + i * 0.15, 0.35, 0.045, '#95a29b');
    }
  }
  for (let z = 0; z < BLOCK; z += 6) {
    b.surface(-0.12, ROAD_SURFACE_HEIGHT + 0.012, z + 1.5, 0.10, 2.65, '#e5c991', {surface: 'paint', roughness: .79, metalness: 0});
    b.surface(0.12, ROAD_SURFACE_HEIGHT + 0.012, z + 1.5, 0.10, 2.65, '#e5c991', {surface: 'paint', roughness: .79, metalness: 0});
  }
  for (let i = 0; i < 135; i++) {
    const x = between(r, -5.6, 5.6), z = between(r, 0.1, 35.9);
    const width = between(r, 0.025, 0.09), depth = between(r, 0.04, 0.13);
    const light = r() > 0.4;
    b.surface(x, ROAD_SURFACE_HEIGHT + (light ? 0.006 : 0.003), z, width, depth, light ? C.roadLight : C.roadDark);
  }
  // Flush utility covers and patched asphalt add human-scale wear without
  // adding obstacles, new draw calls or a repeating oversized texture.
  const detailRandom = rng((index + 4013) * 3571);
  const coverX = detailRandom() < .5 ? -4.9 : 4.9;
  const coverZ = 8 + detailRandom() * 18;
  b.surface(coverX, ROAD_SURFACE_HEIGHT + .009, coverZ, .93, 1.12, '#536b73', {roughness: .74});
  b.surface(coverX, ROAD_SURFACE_HEIGHT + .011, coverZ, .79, .98, '#899e9b', {roughness: .79});
  for (let i = 0; i < 6; i++) b.surface(coverX, ROAD_SURFACE_HEIGHT + .013, coverZ - .37 + i * .15,
    .62, .025, '#536b73', {roughness: .74});
  for (let i = 0; i < 3; i++) {
    const patchX = (detailRandom() < .5 ? -1 : 1) * (4.6 + detailRandom() * .8);
    const patchZ = 3 + detailRandom() * 30;
    b.surface(patchX, ROAD_SURFACE_HEIGHT + .004, patchZ, .36 + detailRandom() * .68,
      .6 + detailRandom() * 1.3, C.roadDark, {roughness: .86});
  }
  // A regularly spaced, quiet pedestrian crossing.
  if ((index % 3 + 3) % 3 === 1) {
    for (let x = -5.2; x < 5.7; x += 1.05) b.surface(x, ROAD_SURFACE_HEIGHT + 0.020, 1.8, 0.64, 2.4, '#eae4cb', {surface: 'paint', roughness: .79, metalness: 0});
    for (const side of [-1, 1]) {
      b.box(side * 6.7, 0.25, 1.8, 0.4, 0.1, 2.3, '#e5ba7f', {slope: true, flat: true});
      // Signs belong in the fixture strip. The old curb-side post crossed
      // the dog path and the outside edge of a pedestrian's grocery bag.
      b.box(side * STREET_FURNITURE_X, 1.35, 2.6, 0.09, 2.5, 0.09, C.iron);
      b.box(side * STREET_FURNITURE_X, 2.4, 2.6, 0.13, 0.65, 0.65, '#8caf9b');
      b.box(side * (STREET_FURNITURE_X - .09), 2.42, 2.6, 0.025, 0.4, 0.4, '#f0e0b4');
    }
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const z = 6.7 + k * 11.7;
      const x = side * between(r, 14.2, 15.4);
      const variation = ((index * 3 + k + (side > 0 ? 2 : 0)) % 12 + 12) % 12;
      if (variation === 5) {
        // A leafy pocket park breaks the building rhythm.
        b.box(side * 14.5, 0.11, z, 9.3, 0.12, 9.8, '#9daf7a', {slope: true, flat: true});
        b.box(side * 13.1, 0.2, z, 7.7, 0.12, 1.4, '#e3d5b5', {slope: true, flat: true});
        tree(b, side * 16.4, z - 2.6, r, 1.0, true);
        tree(b, side * 12.8, z + 3.1, r, 0.82);
        bench(b, side * 13, z + 1.7, side < 0 ? Math.PI : 0, 0.17);
        table(b, side * 17, z + 2.5, r, true, 0.17);
        for (let i = 0; i < 12; i++) flower(b, side * between(r, 10.2, 18.4), z + between(r, -4, 4), r, 0.17);
      } else {
        const house = building(b, x, z, r, side, variation);
        if (variation % 3 === 1) bicycle(b, side * 10.2, z + house.d * 0.3, side, 10.2 >= Math.abs(house.front) - 0.95 ? 0.21 : 0.07);
        if (variation === 0 || variation === 6) marketStall(b, side * 11.1, z + 5.35, r, side);
        if (variation % 3 === 0) table(b, side * 20.7, z + 0.6, r, true);
        fence(b, side * 19.2, z, 8.8, false);
      }
      // Street tree in a tiled planter, deliberately beside rather than over the
      // racing line. Its canopy becomes a readable repeating rhythm overhead.
      const tz = z + 4.8;
      // Put fixtures on the outer edge, with a solid sloped planter base
      // and a trunk seated on its soil. Leave the curb-side walking path free.
      b.box(side * STREET_TREE_X, 0.225, tz, 1.25, 0.37, 1.35, '#ddd2b3', {slope: true});
      b.box(side * STREET_TREE_X, 0.43, tz, 1.02, 0.05, 1.12, '#8c9470', {slope: true});
      tree(b, side * STREET_TREE_X, tz, r, STREET_TREE_SCALE, variation === 6, 0.455);
      if (k !== 1) lamp(b, side * STREET_FURNITURE_X, z - 2.6, side);
      if (k === 1) { trashBin(b, side * 8.7, z - 3.8); hydrant(b, side * STREET_FURNITURE_X, z - 3.0); }
      // A parallel second row of homes and cottage gardens.
      const rearX = side * between(r, 25.8, 26.8);
      if (variation === 2 || variation === 8) {
        b.box(rearX, 0.13, z, 8, 0.15, 9.8, '#a0b17e', {slope: true, flat: true});
        for (let row = 0; row < 3; row++) {
          b.box(rearX - 2.1 + row * 2.1, 0.24, z, 1.3, 0.3, 6.5, '#997c5c', {slope: true});
          for (let f = 0; f < 7; f++) shrub(b, rearX - 2.1 + row * 2.1, z - 2.6 + f * 0.85, r, 0.38, 0.3);
        }
        fence(b, rearX, z - 4.8, 8, true);
      } else {
        building(b, rearX, z, r, side, variation + 5);
      }
      tree(b, side * 21.4, z + 4.7, r, between(r, 0.8, 1.02), variation === 7);
      shrub(b, side * 20.7, z - 3.5, r, 0.65);
      // Tiny ground details provide depth when the camera catches them.
      for (let i = 0; i < 5; i++) flower(b, side * between(r, 19.8, 22.5), z + between(r, -4, 4), r);
    }
    // Service lane and ornamental roadside hedges.
    b.box(side * 33.7, SERVICE_LANE_SURFACE_HEIGHT - 0.05, 18, 3.8, 0.1, BLOCK, '#777f81', {slope: true, flat: true});
    for (let z = 1; z < BLOCK; z += 4) b.surface(side * 33.7, SERVICE_LANE_SURFACE_HEIGHT + 0.006, z, 0.08, 1.15, '#d6d8bb', {surface: 'paint', roughness: .79, metalness: 0});
    b.box(side * 31.6, 0.16, 18, 0.28, 0.24, BLOCK, '#d8d2b6', {slope: true, flat: true});
  }
  // On the seaward side, a little promenade and luminous turquoise water.
  b.box(39.0, 0.12, 18, 5.0, 0.15, BLOCK, '#e7d9b8', {slope: true, flat: true});
  b.box(42.2, -0.13, 18, 1.4, 0.5, BLOCK, '#d1ba94', {slope: true, flat: true});
  b.box(43.7, -0.4, 18, 1.8, 0.45, BLOCK, '#e2c99e', {slope: true, flat: true});
  b.box(56.8, -0.68, 18, 25.5, 0.15, BLOCK, '#477f83', {slope: true, flat: true});
  b.box(45.2, -0.63, 18, 1.1, 0.07, BLOCK, '#83b5ad', {slope: true, flat: true});
  b.box(46.6, -0.623, 18, 1.8, 0.05, BLOCK, '#629e9a', {slope: true, flat: true});
  for (let i = 0; i < 35; i++) b.surface(between(r, 45.5, 68), -0.588 + (i % 3 ? 0 : 0.003), between(r, 0.1, 35.9), between(r, 0.3, 2.5), 0.09, i % 3 ? '#96c2ba' : '#afcfc4');
  for (let z = 4; z < BLOCK; z += 10) {
    palm(b, 40.3, z, r, 0.95);
    bench(b, 38.2, z + 2.3, 0, 0.195);
  }
  for (let z = 3; z < BLOCK; z += 10) b.box(41.4, 0.65, z, 0.14, 1.0, 0.14, '#a9b3a0');
  b.box(41.4, 1.13, 18, 0.08, 0.1, BLOCK, '#b5c0aa', {slope: true});
  // The inland edge is a terraced, tree-filled park, not empty background.
  b.box(-49, 0.06, 18, 26, 0.1, BLOCK, '#859e63', {slope: true, flat: true});
  b.box(-39.0, 0.13, 18, 2.2, 0.13, BLOCK, '#dbcfae', {slope: true, flat: true});
  for (let z = 3; z < BLOCK; z += 10) {
    tree(b, -44.3 + between(r, -2, 2), z, r, between(r, 0.95, 1.3), r() < 0.25);
    tree(b, -53 + between(r, -2, 2), z + 3, r, between(r, 1.1, 1.45), r() < 0.25);
    shrub(b, -40.5, z + 2.7, r, 0.9);
    bench(b, -40.5, z + 5.2, Math.PI, 0.11);
    for (let i = 0; i < 6; i++) flower(b, between(r, -50, -42), z + between(r, -3, 3), r, 0.11);
  }
  // Garden paths and low retaining walls close the composition on both sides.
  for (let z = 0; z < BLOCK; z += 18) {
    b.box(-49, 0.13, z + 8, 16, 0.08, 1.1, '#c9c59a', {slope: true, flat: true});
    b.box(-58, 0.55, z + 8, 0.4, 0.9, 15, '#b8b995', {slope: true});
  }
  const group = b.build(material, flatMaterial);
  group.name = `Sunnyvale block ${index}`;
  group.userData.blockIndex = index;
  group.userData.originalBlockIndex = index;
  return group;
}

export class CityWorld {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.blocks = new Map();
    this.material = createSurfaceMaterial('mixed', { vertexColors: true, worldSpace: true });
    this.flatMaterial = createSurfaceMaterial('mixed', { vertexColors: true, worldSpace: true });
    this.behind = options.behind ?? 2;
    this.ahead = options.ahead ?? 3;
    this.lastIndex = null;
    this.update(0);
  }
  update(playerZ, dt = 0) {
    const current = Math.floor(playerZ / BLOCK);
    if (current === this.lastIndex) return;
    this.lastIndex = current;
    const poolSize = this.behind + this.ahead + 1;
    const slot = (index) => ((index % poolSize) + poolSize) % poolSize;
    const available = new Map();
    for (const [index, group] of this.blocks) {
      if (index >= current - this.behind && index <= current + this.ahead) continue;
      available.set(slot(index), group);
      this.blocks.delete(index);
    }
    for (let index = current - this.behind; index <= current + this.ahead; index++) {
      if (this.blocks.has(index)) continue;
      let block = available.get(slot(index));
      if (block) {
        // Assign stable pool slots even after skips, backwards seeks or a
        // restart. Geometry is local to each block, so translating both axes
        // restores the exact grade without accumulating offsets.
        block.position.set(0, groundHeight(index * BLOCK), index * BLOCK);
        block.userData.blockIndex = index;
        block.name = `Sunnyvale block ${index}`;
      } else {
        block = makeBlock(index, this.material, this.flatMaterial);
        this.scene.add(block);
      }
      this.blocks.set(index, block);
    }
  }
  // These positions follow the actual pooled block transform, including
  // long-distance seeks, rather than assuming a separately repeated layout.
  getStreetLights(playerZ = 0, radius = 100) {
    const lights = [];
    for (const block of this.blocks.values()) {
      for (const light of block.userData.streetLights) {
        const z = light.z + block.position.z;
        if (Math.abs(z - playerZ) <= radius) lights.push({x: light.x, y: light.y + block.position.y, z});
      }
    }
    return lights;
  }
  dispose() {
    for (const group of this.blocks.values()) {
      this.scene.remove(group);
      group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    this.blocks.clear();
    this.material.dispose();
    this.flatMaterial.dispose();
  }
}
