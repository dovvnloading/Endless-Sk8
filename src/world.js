import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBeamGeometry, createColumnCanopyGeometry, createSlopeDecalGeometry } from './mesh.js';
import { applySurfaceAttributes, createSurfaceMaterial } from './materials.js';
import { addWorldDetails, districtStyle } from './world-details.js';
import { addStreetMacroDetails } from './street-macro.js';
import { addLotFrontage, addCrossingLanding } from './frontage.js';
import { addDistrictLandmarks, buildInlandLandmark, buildCoastalLandmark, buildDistrictPlaque } from './world-landmarks.js';
import { groundHeight, ROAD_GRADE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT, STREET_TREE_X, STREET_TREE_SCALE, STREET_FURNITURE_X, CITY_BLOCK_LENGTH, sidewalkJointPitch } from './geometry.js';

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
registerSurface('paint', ['#d78e69', '#e3b17c', '#648c81', '#54796e', '#345b56', '#cee0ba', '#d99770', '#456f73', '#7d9482', '#8caf9b', '#8e9bb8', '#e0bb72', '#c28f9e', '#6f8a9c']);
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
    this.landscapeSites = [];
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
      p.setXYZ(i, px, p.getY(i) * h + y + this.levelY + groundHeight(options.slope ? pz : (this.levelZ ?? z)) + (options.crossfall || 0) * (px-x), pz);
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
    const geo = createSlopeDecalGeometry(x, y + this.levelY, z, width, depth, ROAD_GRADE, tone, options);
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
    group.userData.landscapeSites = this.landscapeSites;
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
function specimenTree(b,x,z,r,scale,baseHeight,variant){
  // Six locally coherent tree species using exposed-face column geometry.
  // Street specimens have a narrower crown and high clear trunks so that
  // every species preserves the existing road and pedestrian envelopes.
  const types=[
    {height:4.9,radius:3.0,voxel:.43,shape:'round',tones:['#477b59','#63916a','#80a77c']},
    {height:4.6,radius:2.8,voxel:.43,shape:'round',tones:['#d6a0ae','#e9b2bc','#f0c8c4']},
    {height:6.1,radius:2.0,voxel:.39,shape:'spire',tones:['#466f59','#5f8b6b','#83a483']},
    {height:4.8,radius:3.25,voxel:.45,shape:'umbrella',tones:['#60864d','#8da666','#a2b47b']},
    {height:5.6,radius:2.7,voxel:.41,shape:'conifer',tones:['#3e6b61','#598a77','#78a291']},
    {height:5.2,radius:2.8,voxel:.43,shape:'oval',tones:['#779457','#9fae71','#c4bc81']},
  ];
  const t=types[variant],oldZ=b.levelZ,oldY=b.levelY;
  const h=t.height*scale*between(r,.92,1.08),cell=t.voxel*scale*between(r,.92,1.06);
  const trunk=t.shape==='spire'?.28:.36;
  b.levelZ=z;b.levelY+=baseHeight;
  if(!baseHeight)b.box(x,.08,z,1.15*scale,.20,1.15*scale,'#929b70',{slope:true,surface:'ground'});
  b.box(x,h*.39-.025,z,trunk*scale,h*.78+.05,trunk*scale,C.bark,{surface:'wood'});
  // All columns have a shared interval and the center overlaps the trunk.
  const columns=[],shift=between(r,-.13,.13);
  const low=t.shape==='conifer'?.63:t.shape==='spire'?.62:.69;
  for(let gx=-3;gx<=3;gx++)for(let gz=-3;gz<=3;gz++){
    const radial=Math.hypot(gx+shift,gz)/(t.radius+(gx===0&&gz===0?.15:0));
    if(radial>1)continue;
    const dome=Math.sqrt(Math.max(0,1-radial*radial));
    const height=t.shape==='spire'?.52*dome:t.shape==='conifer'?.49*(1-radial):
      t.shape==='umbrella'?.17*dome:t.shape==='oval'?.39*dome:.30*dome;
    const bottom=h*(low+(t.shape==='umbrella'?.05*(1-dome):.025*(1-dome)));
    const top=Math.max(bottom+.20*scale,h*(.83+height)+between(r,-.035,.035)*h);
    const tone=t.tones[Math.min(2,Math.floor(dome*1.8+r()*.8))];
    columns.push({x:gx,z:gz,bottom,top,tone});
  }
  b.canopy(columns,cell,x,z);
  b.levelZ=oldZ;b.levelY=oldY;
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
function lamp(b, x, z, side, pennant = side > 0 ? '#dc987f' : '#afc0ad') {
  b.box(x, 0.31, z, 0.42, 0.35, 0.42, C.iron, {slope: true});
  b.box(x, 2.1, z, 0.14, 3.8, 0.14, C.iron);
  b.box(x - side * 0.55, 3.98, z, 1.1, 0.14, 0.14, C.iron);
  b.box(x - side * 1.03, 3.86, z, 0.45, 0.21, 0.48, '#f0e1b6', {surface: 'lamp'});
  b.box(x - side * 1.03, 4.0, z, 0.51, 0.1, 0.54, C.iron);
  b.streetLights.push({x: x - side * 1.03, y: 3.75 + groundHeight(z), z});
  // A little hanging pennant makes the neighbourhood feel inhabited.
  b.box(x + side * 0.35, 2.87, z, 0.55, 0.85, 0.05, pennant, {surface:'fabric'});
  b.box(x + side * 0.35, 3.32, z, 0.65, 0.08, 0.08, C.iron);
}
function fence(b, x, z, length, alongX = false, tone = '#e8d7b8') {
  for (let p = -length / 2; p <= length / 2 + 0.02; p += 0.62) {
    b.box(x + (alongX ? p : 0), 0.63, z + (alongX ? 0 : p), 0.13, 1.26, 0.14, tone);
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
function trashBin(b, x, z, variant=0) {
  const palettes=[['#648c81','#54796e'],['#8ba6b1','#5c7a87'],['#c0a475','#99825f'],['#a3a59a','#7d8580']];
  const [body,lid]=palettes[variant%palettes.length];
  b.box(x, 0.56, z, 0.56, 0.9, 0.58, body,{surface:'paint'});
  b.box(x, 1.04, z, 0.65, 0.12, 0.66, lid,{surface:'paint'});
  b.box(x, 0.94, z + 0.3, 0.33, 0.14, 0.04, '#345b56');
  b.box(x, 0.7, z + 0.31, 0.2, 0.24, 0.04, '#cee0ba');
}
function bicycle(b, x, z, side = 1, baseHeight = 0.07, frameColor = '#d99770') {
  const previousLevelY = b.levelY;
  b.levelY += baseHeight - 0.13;
  // Square wheels are an intentional little voxel flourish.
  for (const zz of [-0.55, 0.55]) {
    b.box(x, 0.46, z + zz, 0.13, 0.66, 0.66, '#405b61', {slope: true});
    b.box(x + side * 0.07, 0.46, z + zz, 0.04, 0.45, 0.45, '#b8c0ac');
  }
  b.line(x, 0.45, z - 0.55, x, 0.95, z - 0.2, 0.1, frameColor);
  b.line(x, 0.45, z + 0.55, x, 0.9, z + 0.22, 0.1, frameColor);
  b.line(x, 0.9, z - 0.2, x, 0.9, z + 0.22, 0.1, frameColor);
  b.line(x, 0.45, z - 0.55, x, 0.5, z, 0.09, frameColor);
  b.line(x, 0.5, z, x, 0.9, z + 0.22, 0.09, frameColor);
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
function windowOnZ(b, x, y, wallZ, wide = 1.0, tall = 1.2, direction = 1) {
  b.box(x, y, wallZ + direction * 0.07, wide + 0.22, tall + 0.2, 0.16, '#f3e4cb');
  b.box(x, y, wallZ + direction * 0.16, wide, tall, 0.05, C.window);
  b.box(x - wide * 0.2, y + tall * 0.2, wallZ + direction * 0.19, wide * 0.35, tall * 0.42, 0.04, C.windowLight);
  b.box(x, y, wallZ + direction * 0.21, 0.06, tall, 0.03, '#e6d9c3');
}
function airConditioner(b, x, y, z) {
  b.box(x, y + 0.3, z, 1.05, 0.6, 0.8, '#c9c7ba');
  b.box(x, y + 0.63, z, 0.75, 0.08, 0.57, '#899e9b');
  for (let k = 0; k < 4; k++) b.box(x - 0.33 + k * 0.22, y + 0.68, z, 0.08, 0.045, 0.47, '#becbc0');
}
// District-specific styles coexist with the original cottage/cafe variants.
const ARCHITECTURE_DISTRICTS = [
  [12,14,16,18,17,20,22,25], // Seaside resort and civic landmarks
  [13,18,14,19,17,15,23,22], // Heritage and timber houses
  [15,21,19,17,13,12,24,23], // Arts and covered-market district
  [20,12,21,16,19,13,25,24]  // Garden and modern civic district
];

function architectureVariant(index,lot,side,rear,variation,layoutSeed=0) {
  // Keep familiar cottages and cafes as anchors among the new silhouettes.
  if ((!rear && (variation===0 || variation===6)) || (rear && variation%4===0)) return rear?variation+5:variation;
  const district=((Math.floor(index/2)+(side<0?1:0))%4+4)%4;
  const choices=ARCHITECTURE_DISTRICTS[district];
  return choices[((index*3+lot+(rear?3:0)+(side>0?1:0)+layoutSeed*3)%choices.length+choices.length)%choices.length];
}

function signatureBuilding(b,x,z,r,side,variant) {
  // Positive local U faces the road. All architecture stands on one level
  // datum, on the same sloped pad and within the existing 11.7m lot pitch.
  const w=between(r,5.85,6.65), d=between(r,6.7,7.8);
  const floor=.29, front=x-side*w/2, oldZ=b.levelZ;
  const entries=[];
  const cream='#e9dfc8', stone='#c7bba5', dark='#536b73', glass='#658d98';
  const [wall,accent,trim]=pick(r,[
    ['#e4c3a1','#a76650','#f1dfc3'],['#c7d1c0','#628a83','#eee6d5'],
    ['#e0b6aa','#a26858','#f3dfc4'],['#d9d3bf','#687d87','#f1e6d2'],
    ['#c2ccd2','#71849a','#eae1ce']
  ]);
  const box=(u,y,v,ww,hh,dd,tone,surface='plaster')=>b.box(x-side*u,y,z+v,ww,hh,dd,tone,{surface});
  const slab=(u,v,ww,dd,top,thick,tone=cream,surface='concrete')=>box(u,top-thick/2,v,ww,thick,dd,tone,surface);
  const mass=(u,v,ww,dd,bottom,height,tone=wall,surface='plaster')=>box(u,bottom+height/2,v,ww,height,dd,tone,surface);
  // Every panel embeds slightly into its wall. Thin details remain attached.
  function panel(face,plane,along,y,width,height,tone,surface='paint',thickness=.14){
    const p=thickness*.43;
    if(face==='front'||face==='rear')box(plane+(face==='front'?p:-p),y,along,thickness,height,width,tone,surface);
    else box(along,y,plane+(face==='end+'?p:-p),width,height,thickness,tone,surface);
  }
  function window(face,plane,along,y,width,height,frame=trim,mullion=true){
    panel(face,plane,along,y,width+.15,height+.16,frame,'paint',.12);
    panel(face,plane,along,y,width,height,glass,'window',.19);
    if(mullion)panel(face,plane,along,y,.045,height,frame,'paint',.24);
    panel(face,plane,along,y-height/2-.045,width+.20,.09,frame,'concrete',.26);
  }
  // Rear elevations use economical inset-look panes: the overhead camera
  // should never see an empty box, but rear detailing needs fewer primitives.
  function rearWindow(plane,v,y,width,height,frame=trim){
    panel('rear',plane,v,y,width+.13,height+.13,frame,'paint',.12);
    panel('rear',plane,v,y,width,height,glass,'window',.19);
  }
  function facade(u,v,ww,dd,bottom,height,{rows=2,bays=3,frame=trim,ribbon=false,ends=true,front=true,rear=true}={}){
    const rise=height/rows, gap=dd/bays, ph=Math.min(rise*.57,ribbon?1.05:1.65), pw=Math.min(gap*.69,ribbon?gap*.87:1.5);
    for(let row=0;row<rows;row++){
      const y=bottom+rise*(row+.54);
      if(front)for(let bay=0;bay<bays;bay++){
        if(row===0&&bay===Math.floor(bays/2))continue;
        window('front',u+ww/2,v+(bay-(bays-1)/2)*gap,y,pw,ph,frame,!ribbon);
      }
      if(rear)for(const dir of [-1,1])rearWindow(u-ww/2,v+dir*dd*.24,y,Math.min(dd*.28,1.5),ph,frame);
      if(ends)for(const dir of [-1,1]){
        const n=ww>4?2:1;
        for(let j=0;j<n;j++)window(dir>0?'end+':'end-',v+dir*dd/2,u+(j-(n-1)/2)*ww*.39,y,Math.min(ww/(n+1)*.74,1.4),ph,frame,false);
      }
    }
  }
  function door(plane,v,bottom=floor,width=1,tone=accent){
    entries.push({offset:v,width});
    panel('front',plane,v,bottom+1.05,width+.19,2.18,trim,'concrete',.13);
    panel('front',plane,v,bottom+1.05,width,2.04,tone,'paint',.19);
    panel('front',plane,v,bottom+1.48,width*.74,.84,'#739b9e','window',.24);
    panel('front',plane,v+width*.30,bottom+.96,.07,.12,'#d9b477','metal',.27);
    box(plane+.28,bottom+.035,v,.62,.12,width+.36,stone,'concrete');
  }
  function parapet(u,v,ww,dd,top,tone=trim){
    slab(u,v,ww+.24,dd+.24,top+.17,.20,tone);
    for(const dir of [-1,1]){
      box(u+dir*ww/2,top+.32,v,.14,.38,dd+.12,tone,'concrete');
      box(u,top+.32,v+dir*dd/2,ww,.38,.14,tone,'concrete');
    }
  }
  function roof(u,v,ww,dd,top,tone=accent,axis='v',rise=1.15){
    // A broad terracotta/slate profile reads from the overhead camera without
    // the hundreds of individual tile boxes used by the original cottages.
    const tiers=5, step=rise/tiers;
    for(let i=0;i<tiers;i++){
      const rw=axis==='v'?ww+.38-i*ww/tiers:ww+.38;
      const rd=axis==='v'?dd+.38:dd+.38-i*dd/tiers;
      slab(u,v,rw,rd,top+(i+1)*step,step+.025,tone,'terracotta');
      for(const dir of [-1,1]){
        if(axis==='v')box(u+dir*(rw/2-.05),top+(i+1)*step-.035,v,.10,.10,rd+.02,i%2?stone:tone,'terracotta');
        else box(u,top+(i+1)*step-.035,v+dir*(rd/2-.05),rw+.02,.10,.10,i%2?stone:tone,'terracotta');
      }
    }
    const ridge=top+rise+.10;
    slab(u,v,axis==='v'?ww/tiers+.43:ww+.43,axis==='v'?dd+.43:dd/tiers+.43,ridge,.14,tone,'terracotta');
    // Contrasting chimney and cap, planted directly on the ridge.
    const cu=u+(axis==='u'?ww*.23:0), cv=v+(axis==='v'?dd*.23:0);
    box(cu,ridge+.32,cv,.56,.66,.58,wall,'terracotta');
    box(cu,ridge+.68,cv,.74,.16,.76,cream,'concrete');
    box(cu,ridge+.765,cv,.36,.03,.38,dark,'metal');
  }
  function balcony(plane,v,y,width,reach=.66){
    box(plane+reach*.45,y,v,reach,.16,width,cream,'concrete');
    const outer=plane+reach*.88;
    box(outer,y+.44,v,.09,.76,width-.05,'#78928d','glass');
    box(outer,y+.82,v,.13,.12,width+.06,dark,'metal');
    for(const dir of [-1,1]){
      box(plane+reach*.45,y+.43,v+dir*(width/2-.065),reach,.72,.08,dark,'metal');
      box(outer,y+.43,v+dir*(width/2-.065),.13,.80,.13,dark,'metal');
    }
  }
  function vent(u,v,top){
    box(u,top+.22,v,.82,.44,.68,'#9ba5a0','metal');
    box(u,top+.47,v,.88,.12,.74,dark,'metal');
    for(let i=0;i<3;i++)box(u-.25+i*.25,top+.54,v,.06,.03,.53,'#bbc4b8','metal');
  }
  // Small but legible rooftop objects share the building's level datum
  // and the city batch. No individual textures, meshes or runtime actors.
  function roofGarden(u,v,top,length=1.3){
    box(u,top+.15,v,.66,.32,length,'#ad8069','terracotta');
    box(u,top+.32,v,.58,.06,length-.08,'#746b51','ground');
    for(const dir of [-1,1]){
      box(u,top+.46,v+dir*length*.24,.54,.26,length*.44,'#648761','foliage');
      box(u+.06,top+.62,v+dir*length*.24,.32,.10,length*.27,'#8bb17c','foliage');
    }
  }
  function skylight(u,v,top,width=1.20,length=1.65){
    slab(u,v,width+.20,length+.20,top+.16,.18,cream);
    slab(u,v,width,length,top+.22,.09,'#618995','glass');
    for(const dir of [-1,1])box(u+dir*width*.22,top+.235,v,.055,.04,length,dark,'metal');
  }
  function solar(u,v,top,width=1.55,length=1.05){
    for(const dir of [-1,1])box(u,top+.095,v+dir*length*.31,width,.19,.10,dark,'metal');
    slab(u,v,width,length,top+.25,.10,'#496b85','glass');
    for(let i=1;i<4;i++)box(u-width/2+i*width/4,top+.26,v,.025,.026,length,'#a8b9b5','metal');
  }
  function band(u,v,ww,dd,y,tone=trim){slab(u,v,ww+.12,dd+.12,y+.08,.15,tone);}
  b.box(x,.10,z,w+1.5,.2,d+1.3,'#c9c5ac',{slope:true,flat:true,surface:'concrete'});
  b.levelZ=z;
  const bottom=-ROAD_GRADE*(d+.12)/2-.12;
  box(0,(floor+.25+bottom)/2,0,w+.12,floor+.25-bottom,d+.12,stone,'concrete');
  let h;
  switch(variant){
    case 12:{ // Coastal modernist: recessed upper floor, long sea-view terrace.
      h=5.45;
      const top=floor+2.65, uw=w*.69, ud=d*.82, u=-w*.13;
      mass(0,0,w,d,floor,2.65,'#e7e0d2','concrete');
      facade(0,0,w,d,floor,2.65,{rows:1,ribbon:true,frame:dark});
      door(w/2,0,floor,1.2,dark);
      slab(0,0,w+.28,d+.26,top+.16,.20,'#e8e1d3');
      mass(u,.12,uw,ud,top,h-2.65,wall);
      facade(u,.12,uw,ud,top,h-2.65,{rows:1,ribbon:true,frame:dark});
      window('front',u+uw/2,.12,top+1.5,1.45,1.65,dark,false);
      balcony(u+uw/2,.12,top+.19,ud*.79,.78);
      parapet(u,.12,uw,ud,floor+h);
      vent(u-.6,-ud*.22,floor+h+.17);
      roofGarden(u+uw*.16,ud*.24,floor+h+.17);
      break;
    }
    case 13:{ // Art Deco: vertical pilasters and stepped crown.
      h=7.35;
      mass(0,0,w,d,floor,h-.75,wall);
      facade(0,0,w,d,floor,h-.75,{rows:3,frame:cream});
      for(let i=0;i<4;i++)panel('front',w/2,(i-1.5)*d*.235,floor+(h-.75)/2,.14,h-.75,cream,'concrete',.28);
      band(0,0,w,d,floor+2.35,accent);band(0,0,w,d,floor+h-.75,cream);
      mass(0,0,w*.81,d*.76,floor+h-.75,.75,accent,'concrete');
      slab(0,0,w*.85,d*.80,floor+h+.16,.18,cream);
      mass(0,0,w*.60,d*.43,floor+h+.10,.58,wall);
      slab(0,0,w*.66,d*.49,floor+h+.81,.15,cream);
      door(w/2,0,floor,1.22,accent);
      // Tiny copper roof finial echoes the stepped Deco crown.
      box(0,floor+h+1.03,0,.18,.44,.18,'#8c9d87','metal');
      box(0,floor+h+1.28,0,.29,.12,.29,'#c5b28a','metal');
      break;
    }
    case 14:{ // Paired townhouses with contrasting roof axes and heights.
      const half=d*.49,gap=d*.50;h=5.2;
      for(const dir of [-1,1]){
        const v=dir*gap/2,height=dir<0?3.15:h,ww=dir<0?w*.90:w,u=(w-ww)*.1;
        mass(u,v,ww,half,floor,height,dir<0?accent:wall);
        facade(u,v,ww,half,floor,height,{rows:dir<0?1:2,bays:2,frame:cream});
        door(u+ww/2,v+half*.25,floor,.78,dark);
        band(u,v,ww,half,floor+height-.08,cream);
        roof(u,v,ww,half,floor+height,dir<0?'#7a8c90':'#b97458',dir<0?'u':'v',dir<0?1.05:1.28);
      }
      break;
    }
    case 15:{ // Brick loft: rhythm of masonry bands and twin monitor roofs.
      h=5.55;
      const brick=pick(r,['#ac7965','#b88d72','#bd9381','#9e7367']);
      mass(0,0,w,d,floor,h,brick,'terracotta');
      facade(0,0,w,d,floor,h,{rows:2,frame:dark});
      for(let row=1;row<=5;row++)band(0,0,w,d,floor+row*h/6,'#d1b19a');
      for(const dir of [-1,1]){
        panel('front',w/2,dir*d*.46,floor+h/2,.24,h,cream,'concrete',.19);
        const v=dir*d*.25;
        slab(0,v,w+.25,d*.51,floor+h+.16,.19,dark);
        for(let i=0;i<4;i++){
          const width=w*(1-i*.16);
          slab(-w*.5+width*.5,v,width,d*.48,floor+h+.34+i*.20,.22,'#7a8582','metal');
        }
        panel('front',w*.02,v,floor+h+.77,d*.37,.50,glass,'window',.19);
      }
      door(w/2,0,floor,1.42,dark);
      break;
    }
    case 16:{ // Asymmetric garden villa: cross roof and columned porch.
      h=4.75;
      const wingD=d*.43,wingV=d*.285;
      mass(-w*.04,-d*.08,w*.92,d*.78,floor,h,wall);
      facade(-w*.04,-d*.08,w*.92,d*.78,floor,h,{frame:cream,ends:false});
      roof(-w*.04,-d*.08,w*.92,d*.78,floor+h,'#b77759','v',1.20);
      mass(w*.05,wingV,w*.90,wingD,floor,2.65,accent);
      facade(w*.05,wingV,w*.90,wingD,floor,2.65,{rows:1,bays:2,frame:cream});
      door(w/2,wingV+wingD*.25,floor,.82,dark);
      roof(w*.05,wingV,w*.90,wingD,floor+2.65,'#9b6d55','u',.86);
      const v=-d*.29,plane=w*.42,py=floor+2.40;
      box(plane+.33,py,v,.82,.18,1.7,trim,'wood');
      for(const dir of [-1,1])box(plane+.66,(floor+py)/2,v+dir*.73,.14,py-floor,.14,trim,'wood');
      door(plane,v,floor,.82,accent);
      break;
    }
    case 17:{ // Corner cafe: picture windows, canopy and rooftop office.
      h=3.0;
      mass(0,0,w,d,floor,h,wall);
      for(const dir of [-1,1]){
        window('front',w/2,dir*d*.28,floor+1.35,d*.30,1.7,dark);
        window(dir>0?'end+':'end-',dir*d/2,0,floor+1.36,w*.64,1.67,dark);
        rearWindow(-w/2,dir*d*.24,floor+1.42,d*.26,1.52,dark);
      }
      door(w/2,0,floor,1.1,dark);
      for(let i=0;i<9;i++){
        const v=(i-4)*d*.091,width=d*.091,tone=i%2?cream:accent;
        box(w/2+.46,floor+2.55,v,.98,.14,width,tone,'fabric');
        box(w/2+.92,floor+2.45,v,.13,.22,width,tone,'fabric');
      }
      panel('front',w/2,0,floor+2.82,d*.71,.30,dark,'paint',.17);
      for(let i=0;i<5;i++)panel('front',w/2,(i-2)*d*.10,floor+2.82,d*.055,.14,cream,'paint',.22);
      parapet(0,0,w,d,floor+h,cream);
      mass(-w*.17,-d*.18,w*.48,d*.42,floor+h+.17,1.8,accent);
      window('front',w*.07,-d*.18,floor+h+1.08,1.25,.9,cream,false);
      parapet(-w*.17,-d*.18,w*.48,d*.42,floor+h+1.97,cream);
      vent(-w*.20,d*.26,floor+h+.17);
      roofGarden(w*.23,d*.22,floor+h+.17);
      h+=2;break;
    }
    case 18:{ // Mediterranean arcade: masonry surrounds, shutters and balcony.
      h=5.5;
      mass(0,0,w,d,floor,h,'#e7cfad');
      for(let i=0;i<3;i++){
        const v=(i-1)*d/3;
        window('front',w/2,v,floor+4.05,1.05,1.45,cream);
        for(const dir of [-1,1])panel('front',w/2,v+dir*.70,floor+4.05,.29,1.45,accent,'wood',.20);
        if(i!==1)window('front',w/2,v,floor+1.28,1.37,1.64,dark,false);
        for(const dir of [-1,1]){
          panel('front',w/2,v+dir*.77,floor+1.20,.20,2.4,stone,'concrete',.34);
          panel('front',w/2,v+dir*.57,floor+2.36,.37,.25,stone,'concrete',.34);
        }
        panel('front',w/2,v,floor+2.55,.80,.20,stone,'concrete',.34);
      }
      door(w/2,0,floor,1.1,dark);
      for(const dir of [-1,1])for(let row=0;row<2;row++)window(dir>0?'end+':'end-',dir*d/2,0,floor+1.35+row*2.65,1.4,1.6,cream);
      for(let row=0;row<2;row++)for(const dir of [-1,1])rearWindow(-w/2,dir*d*.25,floor+1.35+row*2.65,1.28,1.52,cream);
      balcony(w/2,0,floor+2.86,d*.72,.68);
      band(0,0,w,d,floor+h-.13,cream);
      roof(0,0,w,d,floor+h,'#b77456','v',1.05);
      break;
    }
    case 19:{ // Bay-window townhouse: projecting bays and roof cornice.
      h=7.1;
      mass(-.12,0,w-.24,d,floor,h,wall);
      // The projected bays supply their own windows; don't waste hidden
      // front glass inside them. Keep only exposed center upper-floor panes.
      facade(-.12,0,w-.24,d,floor,h,{rows:3,frame:cream,front:false});
      for(let row=1;row<3;row++)window('front',w/2-.24,0,floor+1.18+row*2.32,1.35,1.48,cream);
      const plane=w/2-.24;
      for(const dir of [-1,1]){
        const v=dir*d*.27,reach=.40,width=d*.22;
        mass(plane+.02,v,reach,width,floor+.30,h-.56,accent);
        for(let row=0;row<3;row++)window('front',plane+.22,v,floor+1.18+row*2.32,width*.72,1.48,cream);
        slab(plane+.02,v,reach+.16,width+.18,floor+h-.14,.22,cream);
      }
      door(plane,0,floor,1,dark);
      for(let i=1;i<3;i++)band(-.12,0,w-.24,d,floor+i*2.37,cream);
      parapet(-.12,0,w-.24,d,floor+h);
      vent(-w*.23,d*.22,floor+h+.17);
      skylight(w*.13,-d*.24,floor+h+.17);
      break;
    }
    case 20:{ // Boutique hotel: stepped penthouse and continuous balcony.
      h=8.65;
      const base=5.65,top=floor+base,uw=w*.78,ud=d*.86,u=-w*.10;
      mass(0,0,w,d,floor,base,'#d6d3c4','concrete');
      facade(0,0,w,d,floor,base,{ribbon:true,frame:dark});
      door(w/2,0,floor,1.35,dark);
      balcony(w/2,0,floor+2.9,d*.78,.65);
      slab(0,0,w+.25,d+.22,top+.12,.20,cream);
      mass(u,0,uw,ud,top,h-base,wall);
      facade(u,0,uw,ud,top,h-base,{rows:1,ribbon:true,frame:dark});
      window('front',u+uw/2,0,top+1.5,1.55,1.7,dark,false);
      balcony(u+uw/2,0,top+.14,ud*.78,.66);
      parapet(u,0,uw,ud,floor+h);
      mass(u-.34,0,uw*.43,ud*.42,floor+h+.14,.82,accent);
      slab(u-.34,0,uw*.48,ud*.47,floor+h+1.05,.18,cream);
      solar(u-.34,0,floor+h+1.05);
      roofGarden(u+uw*.27,ud*.27,floor+h+.17,1.05);
      break;
    }
    case 21:{ // Civic gallery: sunshade fins, clerestory and offset wing.
      h=5.85;
      const mainD=d*.70,v=-d*.15,wingD=d*.30,wingV=d*.35;
      mass(-.08,v,w-.16,mainD,floor,h,wall);
      facade(-.08,v,w-.16,mainD,floor,h,{frame:dark,ribbon:true});
      mass(0,wingV,w,wingD,floor,3.1,accent);
      window('front',w/2,wingV,floor+1.68,wingD*.80,1.85,dark,false);
      parapet(0,wingV,w,wingD,floor+3.1,cream);
      const plane=w/2-.16;
      door(plane,v,floor,1.3,dark);
      panel('front',plane,v,floor+h-.65,mainD*.88,.64,glass,'window',.19);
      for(let i=0;i<6;i++)panel('front',plane,v+(i-2.5)*mainD*.17,floor+4.23,.095,2.78,accent,'wood',.40);
      slab(-.08,v,w+.12,mainD+.22,floor+h+.2,.24,cream);
      mass(-.5,v,w*.55,mainD*.78,floor+h+.18,.68,dark,'concrete');
      slab(-.5,v,w*.60,mainD*.82,floor+h+1.0,.18,cream);
      skylight(-.5,v,floor+h+1.0);
      break;
    }
    case 22:{ // Coastal clockhouse: a low station wing and civic clock tower.
      h=8.8;
      mass(0,0,w,d,floor,3.1,'#dccbb0','concrete');
      facade(0,0,w,d,floor,3.1,{rows:1,frame:dark});
      door(w/2,0,floor,1.42,dark);
      parapet(0,0,w,d,floor+3.1,cream);
      const tw=w*.49,td=d*.38,u=-w*.08,base=floor+3.24;
      mass(u,0,tw,td,base,h-3.24,wall);
      for(const dir of [-1,1]){
        window(dir>0?'end+':'end-',dir*td/2,u,base+1.24,tw*.43,1.3,cream,false);
        const face=dir>0?'end+':'end-',plane=dir*td/2;
        panel(face,plane,u,floor+h-1.15,1.38,1.38,dark,'concrete',.14);
        panel(face,plane,u,floor+h-1.15,1.08,1.08,cream,'paint',.22);
        panel(face,plane,u,floor+h-.98,.08,.39,dark,'metal',.30);
        panel(face,plane,u+.14,floor+h-1.15,.36,.08,dark,'metal',.30);
      }
      const plane=u+tw/2, cy=floor+h-1.15;
      panel('front',plane,0,cy,1.52,1.52,dark,'concrete',.14);
      panel('front',plane,0,cy,1.18,1.18,cream,'paint',.22);
      panel('front',plane,0,cy+.19,.09,.42,dark,'metal',.31);
      panel('front',plane,.17,cy,.42,.09,dark,'metal',.31);
      rearWindow(u-tw/2,0,base+1.6,1.2,1.8,cream);
      band(u,0,tw,td,floor+h-.18,cream);
      roof(u,0,tw,td,floor+h,'#718d8b','u',.8);
      roofGarden(w*.28,d*.30,floor+3.27,1.0);
      break;
    }
    case 23:{ // Timber townhouse: deep eaves, lattice windows and tiled roof.
      h=5.3;
      mass(0,0,w,d,floor,2.65,'#c6a17b','wood');
      mass(-w*.05,0,w*.88,d*.91,floor+2.65,2.65,wall);
      const plane=w/2,upper=w*.39;
      for(const dir of [-1,1]){
        window('front',plane,dir*d*.29,floor+1.42,d*.30,1.68,dark);
        window('front',upper,dir*d*.24,floor+4.02,d*.29,1.44,dark,false);
        rearWindow(-w/2,dir*d*.24,floor+1.42,1.5,1.4,dark);
        rearWindow(-w*.49,dir*d*.24,floor+4.02,1.5,1.4,dark);
        for(let i=0;i<3;i++)panel('front',upper,dir*d*.24+(i-1)*d*.065,floor+4.02,.07,1.48,'#765b49','wood',.27);
        window(dir>0?'end+':'end-',dir*d*.455,0,floor+4.05,1.62,1.48,dark,false);
        panel('front',plane,dir*d*.43,floor+1.42,.15,2.45,'#795e49','wood',.25);
      }
      door(plane,0,floor,1.22,dark);
      for(let i=0;i<4;i++){
        const reach=.74-i*.12;
        slab(plane+reach*.36,0,reach,d+.30,floor+2.65+i*.09,.11,'#697e81','terracotta');
      }
      roof(-w*.05,0,w*.88,d*.91,floor+h,'#687d85','v',1.03);
      break;
    }
    case 24:{ // Covered market: low glass clerestory and long pavilion roof.
      h=3.55;
      mass(0,0,w,d,floor,h,'#d9c7ad','concrete');
      for(const dir of [-1,1]){
        window('front',w/2,dir*d*.30,floor+1.63,d*.33,2.13,dark,false);
        window(dir>0?'end+':'end-',dir*d/2,0,floor+1.63,w*.69,2.13,dark,false);
        rearWindow(-w/2,dir*d*.26,floor+1.63,d*.32,2.05,dark);
      }
      door(w/2,0,floor,1.52,dark);
      for(let i=0;i<5;i++)panel('front',w/2,(i-2)*d*.205,floor+1.77,.12,3.36,accent,'concrete',.24);
      const top=floor+h;
      slab(0,0,w+.38,d+.38,top+.18,.21,'#768e89','metal');
      mass(0,0,w*.66,d*.86,top+.17,.52,accent,'metal');
      for(const dir of [-1,1])for(let i=0;i<4;i++){
        const v=(i-1.5)*d*.205;
        panel(dir>0?'front':'rear',dir*w*.33,v,top+.44,d*.18,.38,glass,'glass',.18);
      }
      slab(0,0,w*.72,d*.91,top+.83,.16,'#768e89','metal');
      for(let i=0;i<3;i++){
        const v=(i-1)*d*.25;
        skylight(0,v,top+.83,w*.52,d*.19);
      }
      break;
    }
    case 25:{ // Courtyard library: U-shaped masses around a planted forecourt.
      h=5.8;
      const backW=w*.43,backU=-w*.285,wingD=d*.25;
      mass(backU,0,backW,d,floor,h,wall);
      facade(backU,0,backW,d,floor,h,{rows:2,frame:dark,bays:3});
      door(backU+backW/2,0,floor,1.3,dark);
      parapet(backU,0,backW,d,floor+h,cream);
      for(const dir of [-1,1]){
        const v=dir*d*.375,height=dir<0?3.35:4.35;
        mass(w*.215,v,w*.57,wingD,floor,height,dir<0?accent:wall);
        window('front',w/2,v,floor+1.62,wingD*.65,1.63,cream,false);
        window(dir>0?'end+':'end-',dir*d/2,w*.21,floor+1.63,w*.37,1.54,cream,false);
        parapet(w*.215,v,w*.57,wingD,floor+height,cream);
        roofGarden(w*.22,v,floor+height+.17,wingD*.60);
      }
      // Courtyard paving and low seating are fixed to the foundation top.
      const deck=floor+.25;
      slab(w*.215,0,w*.57,d*.49,deck+.09,.12,'#ddd3b7');
      for(const dir of [-1,1]){
        roofGarden(w*.24,dir*d*.16,deck+.09,1.05);
        box(w*.36,deck+.26,dir*d*.12,.67,.34,.28,'#b99872','wood');
      }
      skylight(backU,0,floor+h+.17,1.10,1.85);
      break;
    }
  }
  b.levelZ=oldZ;
  return {w,d,h,front,padEdge:Math.abs(front)-.75,padBack:Math.abs(x)+w/2+.75,
    padHeight:.20,faceEdge:Math.abs(front),entries};
}

function building(b, x, z, r, side, variant = 0) {
  if (variant >= 12) return signatureBuilding(b, x, z, r, side, 12 + (variant - 12) % 14);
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
  // The overhead camera sees both the street and garden elevations.
  // Finish the previously blank backs and uphill ends of original cottages
  // without perturbing the RNG or expanding the building's lot.
  const rear = x + side * w / 2;
  for (const dz of [-d * .26, d * .26]) {
    windowOnX(b, rear, yy + h - 1.12, z + dz, side, .98, 1.12);
    if (floors === 2) windowOnX(b, rear, yy + 1.32, z + dz, side, .94, 1.08);
  }
  for (const dx of [-w * .27, w * .27]) {
    windowOnZ(b, x + dx, yy + h - 1.15, z - d / 2, .98, 1.12, -1);
    if (floors === 2) windowOnZ(b, x + dx, yy + 1.40, z - d / 2, .94, 1.08, -1);
  }
  // Downpipes attach to the rear wall, including the foundation.
  for (const dz of [-d * .42, d * .42]) {
    b.box(rear + side * .045, yy + h * .5, z + dz, .15, h, .12, '#8e9891', {surface:'metal'});
    for (const height of [.64, h - .35])
      b.box(rear + side * .055, yy + height, z + dz, .20, .12, .20, '#b8beb0', {surface:'metal'});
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
  return {w,d,h,front,padEdge:Math.abs(front)-.95,padBack:Math.abs(x)+w/2+.95,
    padHeight:.21,faceEdge:Math.abs(front),entries:[{offset:0,width:shop?1.4:1.25}]};
}

function lotBoundary(b,x,z,variant){
  // Four distinct garden edges with the same footprint as the old fence.
  if(variant===0){fence(b,x,z,8.8,false);return;}
  if(variant===1){
    b.box(x,.34,z,.30,.66,8.65,'#d5c8af',{slope:true,surface:'concrete'});
    b.box(x,.70,z,.43,.12,8.82,'#ede2c9',{slope:true,surface:'concrete'});
    for(const dz of [-4.23,0,4.23]){
      b.box(x,.59,z+dz,.50,1.25,.48,'#c4b6a0',{surface:'concrete'});
      b.box(x,1.26,z+dz,.61,.13,.60,'#ede2c9',{surface:'concrete'});
    }
  }else if(variant===2){
    b.box(x,.14,z,.40,.30,8.7,'#a09f82',{slope:true,surface:'concrete'});
    for(let i=0;i<12;i++){
      const height=.64+(i%3)*.08;
      b.box(x,.26+height/2,z+(i-5.5)*.71,.59,height,.78,i%2?'#77986d':'#658961',{slope:true,surface:'foliage'});
    }
  }else{
    for(let i=0;i<14;i++)b.box(x,.57,z+(i-6.5)*.63,.10,1.14,.085,'#536b73',{surface:'metal'});
    for(const y of [.24,.99])b.box(x,y,z,.12,.075,8.65,'#536b73',{slope:true,surface:'metal'});
    for(const dz of [-4.25,4.25])b.box(x,.62,z+dz,.29,1.24,.29,'#d6c9ae',{surface:'concrete'});
  }
}

function sceneryVariant(index,lot,side,salt,count) {
  // Independent of other scenery RNG: edits to flowers cannot reshuffle parks.
  return ((index*5+lot*3+(side<0?2:0)+salt)%count+count)%count;
}

function landscape(b,x,z,r,zone,variant) {
  b.landscapeSites.push({zone,variant});
  const dimensions={park:[8.2,8.7],garden:[7.6,8.3],coast:[3.8,5.7],inland:[10.6,8.5]};
  const [w,d]=dimensions[zone], oldZ=b.levelZ;
  const stone='#d5c8ad', dark='#536b73', wood='#bb966c', cream='#ede2c9';
  const fabric=pick(r,['#d6947e','#87aa9e','#d4af64','#8d9cab']);
  // A thin sloped apron connects a level, low terrace to the terrain.
  // The support reaches beneath the uphill edge instead of hovering above it.
  const ground=zone==='coast'?.195:zone==='inland'?.11:.07;
  b.box(x,ground-.025,z,w+.12,.055,d+.12,stone,{slope:true,flat:true,surface:'concrete'});
  b.levelZ=z;
  const floor=ground+ROAD_GRADE*d*.5+.075, bottom=ground-ROAD_GRADE*d*.5-.08;
  const put=(u,y,v,ww,hh,dd,tone,surface='concrete',options={})=>
    b.box(x+u,y,z+v,ww,hh,dd,tone,{surface,...options});
  const slab=(u,v,ww,dd,top,thick,tone,surface='concrete')=>
    put(u,top-thick/2,v,ww,thick,dd,tone,surface);
  const baseTone=zone==='coast'?'#d8c6a8':zone==='garden'?'#9baf83':'#c8c3a4';
  put(0,(floor+bottom)/2,0,w,floor-bottom,d,baseTone,zone==='garden'?'grass':'concrete');
  function tile(u,v,ww,dd,tone,surface='concrete'){slab(u,v,ww,dd,floor+.035,.045,tone,surface);}
  function green(u,v,ww,dd,tall=.35){
    slab(u,v,ww,dd,floor+.16,.18,'#b3aa88');
    slab(u,v,ww-.09,dd-.09,floor+.20,.09,'#746b51','ground');
    for(const dir of [-1,1]){
      put(u,floor+.20+tall*.45,v+dir*dd*.22,ww*.83,tall,dd*.43,pick(r,['#64875f','#799b6d','#96aa76']),'foliage');
      put(u+ww*.09,floor+.20+tall*.95,v+dir*dd*.22,ww*.44,tall*.18,dd*.26,'#91aa79','foliage');
    }
  }
  function flowers(u,v,ww,dd){
    green(u,v,ww,dd,.17);
    for(let i=0;i<4;i++)put(u+(i%2?-.19:.19)*ww,floor+.43,v+(i-1.5)*dd*.20,.16,.14,.16,
      pick(r,['#e8a2a2','#efca83','#e3c4db','#f6e4bd']),'foliage');
  }
  function seat(u,v,length=1.8,back=true,turn=false){
    // Seat and support boxes use a shared level datum and a fixed footprint.
    const p=(dx,y,dz,ww,hh,dd,tone,surface)=>turn?
      put(u+dz,y,v+dx,dd,hh,ww,tone,surface):put(u+dx,y,v+dz,ww,hh,dd,tone,surface);
    p(0,floor+.49,0,.62,.12,length,wood,'wood');
    for(const dir of [-1,1])p(0,floor+.22,dir*length*.34,.48,.44,.14,dark,'metal');
    if(back){
      for(const dir of [-1,1])p(-.27,floor+.72,dir*length*.34,.12,.52,.12,dark,'metal');
      p(-.29,floor+.86,0,.10,.23,length,wood,'wood');
    }
  }
  function pergola(u,v,ww,dd,h=2.6,striped=false){
    for(const dx of [-1,1])for(const dz of [-1,1]){
      put(u+dx*(ww/2-.12),floor+h*.5,v+dz*(dd/2-.12),.16,h,.16,wood,'wood');
    }
    for(const dir of [-1,1])put(u+dir*(ww/2-.12),floor+h-.025,v,.20,.22,dd,wood,'wood');
    for(let i=0;i<7;i++){
      const p=v+(i-3)*dd/7;
      put(u,floor+h+.07,p,ww+.12,.13,striped?dd/7+.015:dd/13,
        striped?(i%2?cream:fabric):wood,striped?'fabric':'wood');
    }
  }
  function fountain(u,v,size=2.3){
    slab(u,v,size,size,floor+.27,.27,stone);
    slab(u,v,size-.26,size-.26,floor+.34,.09,'#75a6a7','water');
    for(const dir of [-1,1]){
      put(u+dir*(size/2-.075),floor+.39,v,.15,.20,size,cream);
      put(u,floor+.39,v+dir*(size/2-.075),size-.28,.20,.15,cream);
    }
    put(u,floor+.68,v,.30,.70,.30,stone);
    slab(u,v,.87,.87,floor+1.13,.15,cream);
    slab(u,v,.66,.66,floor+1.18,.07,'#8db5b1','water');
    put(u,floor+1.37,v,.08,.40,.08,'#a4c7c5','water');
  }
  function sculpture(u,v){
    slab(u,v,1.25,1.25,floor+.22,.22,cream);
    put(u,floor+.73,v,.48,1.06,.48,'#889d94','metal');
    put(u+.15,floor+1.25,v,.92,.26,.28,'#b7a16f','metal');
    put(u+.51,floor+1.54,v,.23,.78,.25,'#b7a16f','metal');
    put(u+.12,floor+1.95,v,.96,.22,.25,'#b7a16f','metal');
    put(u-.30,floor+1.68,v,.20,.60,.25,'#b7a16f','metal');
  }
  function picnic(u,v){
    put(u,floor+.77,v,1.10,.15,1.85,wood,'wood');
    for(const dir of [-1,1]){
      put(u,floor+.35,v+dir*.66,.13,.70,1.64,dark,'metal',{rotation:Math.PI/2});
      put(u+dir*.89,floor+.47,v,.37,.13,1.85,wood,'wood');
      for(const q of [-1,1])put(u+dir*.89,floor+.205,v+q*.64,.16,.41,.16,dark,'metal');
    }
  }
  function court(u,v,ww,dd){
    tile(u,v,ww,dd,'#769b8b','paint');
    const line='#eee2c6';
    for(const dir of [-1,1]){
      slab(u+dir*(ww/2-.13),v,.055,dd-.23,floor+.045,.02,line,'paint');
      slab(u,v+dir*(dd/2-.13),ww-.23,.055,floor+.045,.02,line,'paint');
    }
    slab(u,v,ww-.23,.055,floor+.045,.02,line,'paint');
    // A low net and two posts suggest a small community racquet court.
    for(const dir of [-1,1])put(u+dir*(ww/2-.22),floor+.60,v,.12,1.18,.12,dark,'metal');
    put(u,floor+.52,v,ww-.44,.82,.07,'#a7b4a7','metal');
    put(u,floor+.96,v,ww-.34,.08,.12,cream,'fabric');
  }
  function greenhouse(u,v,ww=2.7,dd=3.8){
    slab(u,v,ww,dd,floor+.18,.18,stone);
    const h=1.70;
    // Glazed wall panels are deliberately opaque stylized glass, no extra
    // transparent sorting or material draw calls.
    put(u,floor+.18+h/2,v,ww,h,dd,'#91bab8','glass');
    for(const dir of [-1,1]){
      for(let i=0;i<3;i++)put(u+dir*(ww/2+.03),floor+.18+h/2,v+(i-1)*dd*.39,.10,h+.10,.10,cream,'metal');
      for(let i=0;i<3;i++)put(u+(i-1)*ww*.39,floor+.18+h/2,v+dir*(dd/2+.03),.10,h+.10,.10,cream,'metal');
    }
    for(let i=0;i<4;i++)slab(u,v,ww+.18-i*ww*.20,dd+.16,floor+.18+h+(i+1)*.16,.18,'#779f9f','glass');
    slab(u,v,ww*.39,dd+.19,floor+.18+h+.70,.12,cream,'metal');
    put(u,floor+.91,v+dd/2+.055,.75,1.42,.12,'#557e80','paint');
  }
  function play(u,v){
    // Climbing tower, striped slide, ladder and seesaw, all within the park.
    tile(u,v,4.5,5.4,'#cfad82','rubber');
    for(const dx of [-1,1])for(const dz of [-1,1])put(u+dx*.68,floor+1.0,v+dz*.66,.16,2.0,.16,dark,'metal');
    slab(u,v,1.6,1.6,floor+1.30,.16,wood,'wood');
    slab(u,v,1.8,1.8,floor+2.12,.18,fabric,'paint');
    for(let i=0;i<6;i++)put(u,floor+.13+i*.20,v-1.65+i*.15,.68,.23,.25,'#d49b5d','paint');
    // Each slide step overlaps its neighbor, starting at the platform.
    for(let i=0;i<5;i++)put(u,floor+1.19-i*.20,v+.81+i*.27,.68,.24,.39,'#7faaa4','paint');
    put(u+1.57,floor+.30,v-.55,.16,.60,.18,dark,'metal');
    put(u+1.57,floor+.62,v-.55,.20,.12,1.58,'#dba86b','wood');
    for(const dir of [-1,1])put(u+1.57,floor+.72,v-.55+dir*.68,.36,.15,.26,fabric,'paint');
  }
  // A second set of destinations uses the same bounded lots and terraces.
  // All pieces share the city batch, even on the detailed alternate bank.
  function kiosk(u,v,ww,dd,theme=fabric){
    slab(u,v,ww,dd,floor+.14,.14,stone);
    put(u,floor+.84,v,ww*.83,1.42,dd*.82,wood,'wood');
    put(u+ww*.43,floor+1.11,v,.10,.61,dd*.59,'#668f98','window');
    slab(u,v,ww+.20,dd+.20,floor+1.65,.17,theme,'paint');
    for(let i=0;i<5;i++)put(u+ww*.43+.23,floor+1.50,v+(i-2)*dd*.155,.56,.12,dd*.155,i%2?cream:theme,'fabric');
    put(u+ww*.43+.08,floor+.73,v,.24,.12,dd*.72,cream,'wood');
  }
  function gazebo(u,v,ww,dd){
    slab(u,v,ww+.20,dd+.20,floor+.19,.19,wood,'wood');
    const top=floor+2.50;
    for(const dx of [-1,1])for(const dz of [-1,1])
      put(u+dx*(ww/2-.13),floor+1.32,v+dz*(dd/2-.13),.18,2.30,.18,cream,'wood');
    slab(u,v,ww+.38,dd+.38,top,.20,fabric,'terracotta');
    for(let i=1;i<=3;i++)slab(u,v,(ww+.38)*(1-i*.21),(dd+.38)*(1-i*.21),top+i*.19,.21,fabric,'terracotta');
    put(u,top+.66,v,.18,.22,.18,cream,'metal');
    seat(u,v,Math.min(dd*.66,2.6),false);
  }
  function raisedBed(u,v,ww,dd,kind){
    slab(u,v,ww,dd,floor+.24,.26,wood,'wood');
    slab(u,v,ww-.12,dd-.12,floor+.30,.10,'#7d7059','ground');
    for(let i=0;i<3;i++){
      const p=v+(i-1)*dd*.27;
      put(u,floor+.43,p,ww*.68,.28,dd*.19,kind===0?'#819b5f':'#527f58','foliage');
      put(u+(i%2?-.14:.14)*ww,floor+.58,p,ww*.23,.14,dd*.13,
        kind===0?'#b7c778':kind===1?'#dd9a73':'#d1b0c7',kind===1?'paint':'foliage');
    }
  }
  function gameTable(u,v,checker=true){
    put(u,floor+.36,v,.27,.72,.27,dark,'metal');
    slab(u,v,1.35,1.35,floor+.82,.13,wood,'wood');
    if(checker)for(let i=0;i<4;i++)for(let j=0;j<4;j++){
      slab(u+(i-1.5)*.22,v+(j-1.5)*.22,.216,.216,floor+.837,.02,(i+j)%2?'#6e8278':cream,'paint');
    }
    for(const dir of [-1,1])seat(u+dir*1.08,v,.85,false);
  }
  function stage(u,v,ww,dd){
    slab(u,v,ww,dd,floor+.31,.31,wood,'wood');
    const top=floor+.31;
    for(const dx of [-1,1])for(const dz of [-1,1])
      put(u+dx*(ww/2-.16),top+1.18,v+dz*(dd/2-.15),.17,2.36,.17,dark,'metal');
    slab(u,v,ww+.22,dd+.22,top+2.48,.16,fabric,'fabric');
    for(const dir of [-1,1])put(u+dir*(ww*.39),top+.49,v+dd*.29,.40,.98,.36,dark,'paint');
    put(u,top+.56,v-.32,.09,1.12,.09,dark,'metal');
    put(u,top+1.14,v-.32,.14,.12,.14,dark,'metal');
    slab(u,v-dd*.5-.17,ww*.55,.42,floor+.16,.16,stone);
  }
  function hoop(u,v,ww,dd){
    tile(u,v,ww,dd,'#b7816d','paint');
    for(const dir of [-1,1]){
      slab(u+dir*(ww/2-.13),v,.055,dd-.22,floor+.045,.025,cream,'paint');
      slab(u,v+dir*(dd/2-.13),ww-.22,.055,floor+.045,.025,cream,'paint');
    }
    slab(u,v,ww-.22,.055,floor+.045,.025,cream,'paint');
    const postV=v+dd*.37;
    put(u,floor+1.40,postV,.15,2.80,.15,dark,'metal');
    put(u,floor+2.54,postV-.06,1.22,.78,.12,cream,'paint');
    put(u,floor+2.32,postV-.34,.56,.08,.56,'#b76f52','metal');
    put(u,floor+2.32,postV-.16,.18,.08,.25,'#b76f52','metal');
    for(const dx of [-1,1])put(u+dx*.20,floor+2.15,postV-.34,.045,.28,.055,cream,'fabric');
  }
  function rockery(u,v,ww,dd){
    tile(u,v,ww,dd,'#d3c4a5','ground');
    for(let i=0;i<5;i++){
      const a=(i/5)*Math.PI*2,h=.22+i*.08;
      put(u+Math.cos(a)*ww*.28,floor+h*.49,v+Math.sin(a)*dd*.27,
        .61+i*.09,h,.54+i*.08,i%2?'#a8a69a':'#949f98','concrete');
    }
    green(u,v,.9,1.05,.33);
  }
  if(zone==='park'&&variant>=6){
    switch(variant-6){
      case 0: // Chess and games square
        tile(0,0,6.9,7.2,'#ded2bb');gameTable(0,-1.9);gameTable(0,1.9);
        break;
      case 1: // Music pavilion
        stage(0,1.6,5.1,3.0);for(const v of [-2.4,-1.1])seat(0,v,3.6,false,true);
        flowers(-2.9,2.7,1.05,1.1);break;
      case 2: // Neighborhood basketball half-court
        hoop(0,0,5.8,7.1);seat(3.4,0,1.8,false);break;
      case 3: // Victorian-style bandstand and flower beds
        gazebo(0,0,3.5,3.8);for(const dir of [-1,1])flowers(dir*2.6,dir*2.6,1.4,1.7);break;
      case 4: // Outdoor book and coffee market
        kiosk(-1.9,1.4,2.25,2.25,'#819e91');kiosk(1.7,1.4,2.1,2.25,'#c58c75');
        picnic(0,-2.1);flowers(-2.8,-2.3,1.10,1.55);break;
      default: // Quiet gravel courtyard and ornamental stones
        rockery(-1.8,.2,2.9,6.4);rockery(1.8,.2,2.9,6.4);
        seat(0,-3.0,2.0,true,true);break;
    }
  }else if(zone==='garden'&&variant>=4){
    switch(variant-4){
      case 0: // Kitchen garden in timber raised beds
        for(const u of [-2.4,0,2.4])for(const v of [-2.05,2.05])raisedBed(u,v,1.32,3.1,Math.abs(Math.round(u/2.4))%3);
        break;
      case 1: // Garden shop and potting bench
        kiosk(-1.65,-1.7,2.65,2.75,'#91a58b');raisedBed(1.65,-1.7,2.4,2.8,0);
        flowers(-1.65,1.8,2.35,2.6);raisedBed(1.65,1.8,2.4,2.6,2);break;
      case 2: // Rock and herb garden
        tile(0,0,1.2,7.4,cream);for(const u of [-2.1,2.1])for(const v of [-2.0,2.0])rockery(u,v,2.55,2.9);
        break;
      default: // Orchard-style rows with a central picnic table
        for(const u of [-2.65,2.65])for(const v of [-2.7,0,2.7])green(u,v,1.15,1.4,1.03);
        picnic(0,0);break;
    }
  }else if(zone==='coast'&&variant>=6){
    switch(variant-6){
      case 0: // Ice cream booth
        kiosk(-.5,0,2.0,2.9,'#d99a8c');seat(.9,1.8,1.3,false);break;
      case 1: // Open-air coastal reading nook
        gazebo(0,0,2.7,3.1);flowers(0,2.15,2.3,.85);break;
      case 2: // Fresh fish stand
        kiosk(-.45,-.45,2.0,3.35,'#819ea6');
        for(const v of [-1.5,0,1.5])raisedBed(1.1,v,.70,1.1,0);break;
      case 3: // Wave-pattern mosaic and public seating
        for(let i=0;i<9;i++)tile((i%3-1)*.26,(i-4)*.5,2.5,.49,i%2?'#8faeb0':'#e2d4b7');
        seat(-1.02,0,3.2,true);flowers(.9,1.85,1.05,1.25);break;
      case 4: // Outdoor board-game lounge
        gameTable(0,0);flowers(0,2.02,2.8,.82);break;
      default: // Mini coastal rock garden
        rockery(0,0,3.25,4.4);seat(0,2.25,1.8,false,true);break;
    }
  }else if(zone==='inland'&&variant>=6){
    switch(variant-6){
      case 0: // Amphitheater with tiered timber seating
        stage(0,2.25,6.3,2.65);
        for(let i=0;i<3;i++){
          const v=-.3-i*1.1,top=floor+.25+i*.16;
          slab(0,v,7.4,.8,top,top-floor,stone);
          slab(0,v-.04,6.9,.40,top+.12,.13,wood,'wood');
        }
        break;
      case 1: // Botanical market with two greenhouses
        greenhouse(-2.55,0,3.6,5.9);greenhouse(2.55,0,3.6,5.9);seat(0,0,1.5,false);break;
      case 2: // Picnic meadow and shade pavilions
        gazebo(-2.6,0,3.7,3.9);gazebo(2.6,0,3.7,3.9);
        flowers(0,2.7,1.35,1.5);flowers(0,-2.7,1.35,1.5);break;
      case 3: // Sports garden with small half-court and chess table
        hoop(-2.1,0,5.4,6.8);gameTable(3.2,0,false);break;
      case 4: // Rock garden and stepped pond
        slab(0,0,5.6,4.1,floor+.18,.18,stone);
        slab(0,0,5.25,3.75,floor+.22,.07,'#7fa9a7','water');
        for(const u of [-3.9,3.9])rockery(u,0,2.0,5.9);
        for(let i=0;i<5;i++)slab((i-2)*.96,.15,.70,.70,floor+.34,.14,cream);
        break;
      default: // Outdoor art fair
        kiosk(-3.0,1.7,2.7,2.7,'#b98da3');kiosk(3.0,1.7,2.7,2.7,'#a5ad84');
        sculpture(0,0);for(const u of [-3.0,3.0])seat(u,-2.3,2.1,false);
        break;
    }
  }else if(zone==='park'){
    switch(variant%6){
      case 0: // Fountain square
        tile(0,0,w*.88,d*.84,'#ded2bb');fountain(0,0,2.55);
        for(const dir of [-1,1]){seat(dir*2.45,0,2.25);flowers(dir*2.65,dir*2.85,1.15,1.65);}
        break;
      case 1: // Play garden
        play(0,0);seat(-2.85,-2.9,1.5);green(2.75,2.95,1.25,1.5,.55);flowers(-2.75,2.8,1.15,1.6);
        break;
      case 2: // Reading garden
        pergola(0,-.8,4.5,4.6);seat(-1.35,-.8,2.5);seat(1.35,-.8,2.5);
        flowers(-2.8,2.8,1.3,1.65);flowers(2.8,2.8,1.3,1.65);tile(0,2.7,2.7,1.3,'#e5d8ba');
        break;
      case 3: // Neighborhood racquet court
        court(0,0,5.7,7.2);seat(3.4,0,1.9,false);break;
      case 4: // Sculpture garden
        tile(0,0,3.2,7.1,'#e2d6b9');sculpture(0,-.3);
        for(const dir of [-1,1]){green(dir*2.6,0,1.5,4.8,.62);seat(0,dir*3.1,1.8,true,true);}
        break;
      default: // Picnic green
        tile(0,0,6.7,7.0,'#9caf80','grass');
        picnic(-1.9,-1.9);picnic(1.9,1.9);flowers(2.7,-2.7,1.2,1.5);green(-2.7,2.7,1.2,1.5,.64);
        break;
    }
  } else if(zone==='garden'){
    switch(variant%4){
      case 0: // Ordered allotment beds
        for(const u of [-2.4,0,2.4])for(const v of [-2.0,2.0])green(u,v,1.35,3.20,.39);
        break;
      case 1: // Community greenhouse and potting beds
        greenhouse(-1.8,0,2.65,5.0);green(1.65,-2.1,2.3,2.7,.35);flowers(1.65,1.8,2.3,2.7);break;
      case 2: // Formal parterre garden
        tile(0,0,1.25,d*.87,'#e7dbc0');tile(0,0,w*.85,1.25,'#e7dbc0');
        for(const u of [-2.1,2.1])for(const v of [-2.1,2.1])flowers(u,v,2.2,2.3);
        fountain(0,0,1.1);break;
      default: // Shared backyard gathering space
        pergola(0,0,4.6,4.5);picnic(0,0);
        for(const dir of [-1,1])green(dir*2.8,dir*2.8,1.1,1.9,.52);break;
    }
  } else if(zone==='coast'){
    switch(variant%6){
      case 0: // Seaside shaded lounge
        pergola(0,0,3.25,4.7,2.6,true);seat(.75,0,2.7,false);flowers(-.95,1.45,.75,1.3);break;
      case 1: // Surfboard rental stand
        put(-.43,floor+.66,0,1.6,1.32,2.2,'#c6a17b','wood');
        slab(-.43,0,1.75,2.4,floor+1.38,.12,cream);
        for(let i=0;i<5;i++){
          put(.55,floor+1.05,(i-2)*.43,.16,2.02,.34,pick(r,['#d48e79','#78a9ae','#e1b968','#b1a1c1']),'paint');
          put(.46,floor+.24,(i-2)*.43,.35,.17,.39,dark,'metal');
        }
        put(.45,floor+.36,0,.46,.23,2.35,wood,'wood');break;
      case 2: // Ocean-view boardwalk seating
        for(let i=0;i<10;i++)tile(0,(i-4.5)*.49,3.45,.46,i%2?'#b99673':'#cbaa84','wood');
        seat(-.68,0,3.2,true);flowers(1.05,1.72,.90,1.25);break;
      case 3: // Coastal public art
        sculpture(0,0);seat(0,-1.8,1.8,true,true);green(0,1.8,1.6,.82,.39);break;
      case 4: // Beach picnic kiosk
        pergola(0,0,3.25,4.8,2.65,true);picnic(0,0);break;
      default: // Small lookout garden
        fountain(0,0,1.65);for(const dir of [-1,1])flowers(0,dir*1.95,2.0,.85);break;
    }
  } else {
    switch(variant%6){
      case 0: // Botanical park and fountain
        tile(0,0,8.9,6.8,'#e0d3b5');fountain(0,0,3.1);
        for(const dir of [-1,1]){flowers(dir*3.5,0,1.45,4.9);seat(0,dir*2.8,2.2,true,true);}
        break;
      case 1: // Recreation ground
        court(-2.4,0,5.0,7.1);play(2.65,0);break;
      case 2: // Covered picnic grove
        pergola(0,0,7.5,5.8,2.9);picnic(-2,0);picnic(2,0);
        flowers(0,-3.4,2.4,1.05);flowers(0,3.4,2.4,1.05);break;
      case 3: // Formal hedge walks
        tile(0,0,9.5,7.5,'#dfd3b7');
        for(const dir of [-1,1]){
          green(dir*3.55,0,1.5,6.0,.93);
          green(dir*1.35,dir*1.85,2.4,1.3,.58);
          seat(dir*1.9,-dir*2.5,1.55,true,true);
        }
        sculpture(0,0);break;
      case 4: // Reflecting pool and viewing decks
        tile(0,0,8.5,6.3,'#dfd1b2');
        slab(0,0,6.1,3.8,floor+.18,.18,stone);
        slab(0,0,5.8,3.5,floor+.22,.07,'#80aba7','water');
        for(const dir of [-1,1]){seat(dir*3.8,0,2.7);green(0,dir*2.8,4.9,.85,.40);}
        for(let i=0;i<5;i++)slab((i-2)*.95,.3,.76,.56,floor+.35,.15,cream);
        break;
      default: // Conservatory
        greenhouse(-2.15,0,3.7,6.2);green(2.4,-2.1,3.6,2.4,.45);
        flowers(2.4,1.7,3.6,2.6);seat(.25,0,1.5);break;
    }
  }
  b.levelZ=oldZ;
}

function shoreFeature(b,z,r,variant){
  // Twelve shoreline compositions occupy the narrow near-water strip; the
  // offshore sea remains clear. The boardwalk supports extend below water.
  const oldZ=b.levelZ;b.levelZ=z;
  const deck=.15, wood='#bda17d', trim='#e8d9be', iron='#536b73';
  const accent=pick(r,['#d78f75','#8aa99a','#d9bb79','#8a9eaf']);
  const put=(x,y,v,w,h,d,tone,surface='concrete')=>b.box(x,y,z+v,w,h,d,tone,{surface});
  const slab=(x,v,w,d,top,thick,tone,surface='concrete')=>put(x,top-thick/2,v,w,thick,d,tone,surface);
  function pile(x,v,top=deck,wide=.24){
    put(x,(top-.88)/2,v,wide,top+.88,wide,iron,'wood');
  }
  function platform(x,v,w,d,top=deck){
    slab(x,v,w,d,top,.16,wood,'wood');
    for(const dx of [-1,1])for(const dz of [-1,1])pile(x+dx*(w/2-.24),v+dz*(d/2-.24),top);
    for(let i=1;i<Math.ceil(w/.48);i++){
      const at=x-w/2+i*w/Math.ceil(w/.48);
      slab(at,v,.028,d,top+.012,.018,'#8e7861','wood');
    }
  }
  function rail(x,v,w,d,top=deck){
    for(const dz of [-1,1]){
      put(x,top+.68,v+dz*(d/2-.09),w,.12,.13,trim,'wood');
      for(const dx of [-1,0,1])put(x+dx*(w/2-.12),top+.34,v+dz*(d/2-.09),.12,.68,.12,iron,'metal');
    }
  }
  function ladder(x,v){
    for(const dz of [-1,1])put(x,.03,v+dz*.31,.10,1.25,.10,iron,'metal');
    for(let i=0;i<4;i++)put(x,-.43+i*.23,v,.12,.08,.64,trim,'metal');
  }
  function umbrella(x,v,top){
    put(x,top+.91,v,.10,1.82,.10,iron,'metal');
    for(let i=0;i<3;i++)slab(x,v,1.85-i*.55,1.85-i*.55,top+1.84+i*.12,.14,i%2?trim:accent,'fabric');
  }
  function lounger(x,v,top){
    for(const dz of [-1,1])put(x,top+.12,v+dz*.49,.58,.24,.13,iron,'metal');
    slab(x,v,.64,1.44,top+.28,.13,accent,'fabric');
    put(x,top+.46,v-.55,.64,.38,.28,trim,'fabric');
  }
  function buoy(x,v,tone){
    put(x,-.61,v,.29,.33,.29,tone,'paint');
    put(x,-.39,v,.17,.12,.17,trim,'paint');
  }
  function access(){
    platform(43.15,0,3.7,2.25,deck);
    rail(43.15,0,3.7,2.25,deck);
  }
  switch(variant){
    case 0: // Fishing jetty with bench, end rail and ladder.
      access();platform(48.0,0,6.25,2.25);rail(48.0,0,6.25,2.25);
      platform(51.3,0,1.5,3.25);
      put(51.88,deck+.35,0,.13,.70,3.05,iron,'metal');
      for(const v of [-1.32,0,1.32])put(51.88,deck+.35,v,.15,.70,.15,iron,'metal');
      ladder(51.95,.70);
      put(50.92,deck+.19,-.72,.63,.37,.59,'#8fa49b','paint');
      break;
    case 1: // Marina finger dock with cleats, fenders and colored buoys.
      access();platform(47.0,0,4.2,2.35);
      platform(49.0,0,1.45,5.7);
      for(const v of [-2.5,-1,1,2.5]){
        put(49.0,deck+.24,v,.22,.48,.22,iron,'wood');
        put(49.53,deck-.09,v,.18,.44,.40,'#4a5b5a','rubber');
      }
      ladder(49.8,-1.8);
      for(const v of [-3.4,3.4]){buoy(51.1,v,accent);buoy(52.4,v*.85,'#e4c46e');}
      break;
    case 2: // Beach club: sandy terrace, umbrellas and paired loungers.
      access();
      slab(46.35,0,4.0,5.4,-.05,.78,'#dfc69d','ground');
      for(const v of [-1.45,1.45]){
        umbrella(46.4,v,-.05);lounger(45.48,v,-.05);lounger(47.30,v,-.05);
      }
      for(let i=0;i<3;i++)slab(48.15+i*.30,0,.34,1.8,-.12-i*.18,.19,'#c9b48e');
      break;
    case 3: // Lifeguard lookout and rescue equipment.
      access();platform(46.5,0,3.25,3.8);
      for(const dx of [-1,1])for(const dz of [-1,1]){
        pile(46.5+dx*.88,dz*.94,deck+1.05,.17);
      }
      slab(46.5,0,2.3,2.65,deck+1.10,.18,wood,'wood');
      put(46.5,deck+1.87,0,2.04,1.55,2.15,trim,'plaster');
      for(const v of [-.64,.64])put(47.55,deck+2.05,v,.10,.72,.59,'#638c98','window');
      put(46.5,deck+2.05,1.12,1.30,.72,.11,'#638c98','window');
      slab(46.5,0,2.55,2.68,deck+2.78,.21,accent,'paint');
      for(let i=0;i<6;i++)put(44.45+i*.18,deck+.095+i*.18,0,.34,.21,.65,wood,'wood');
      put(48.11,deck+.36,0,.16,.72,1.05,'#d98b69','paint');
      put(48.21,deck+.49,0,.05,.10,.90,trim,'paint');
      break;
    case 4: // Tidal rock garden, stone stepping path and tide pool.
      access();
      slab(46.1,0,4.5,4.7,-.19,.72,'#c4b19a','ground');
      slab(46.6,0,2.45,2.8,-.15,.10,'#75a8a5','water');
      for(const v of [-1.6,1.6])for(let i=0;i<5;i++){
        const h=between(r,.30,.72);
        put(44.8+i*.73,-.19+h*.38,v+(i%2?.18:-.12),between(r,.62,.97),h,between(r,.65,1.05),
          pick(r,['#aaa797','#b9b39e','#8d9995']),'concrete');
      }
      for(let i=0;i<4;i++)slab(48.5+i*.63,0,.50,.68,-.17-i*.10,.55-i*.09,'#b6b0a0');
      break;
    case 5: // Harbor beacon at the end of a broad viewing platform.
      access();platform(47.5,0,5.8,2.35);rail(47.5,0,5.8,2.35);
      platform(50.2,0,2.7,3.4);
      slab(50.2,0,1.55,1.55,deck+.24,.24,trim);
      for(let i=0;i<4;i++)put(50.2,deck+.24+(i+.5)*.50,0,1.14,.50,1.14,
        i%2?trim:'#d28c77','paint');
      slab(50.2,0,1.40,1.40,deck+2.39,.18,iron,'metal');
      put(50.2,deck+2.62,0,.97,.49,.97,'#eed7a1','lamp');
      for(const dx of [-1,1])for(const dz of [-1,1])put(50.2+dx*.48,deck+2.61,dz*.48,.08,.50,.08,iron,'metal');
      slab(50.2,0,1.38,1.38,deck+2.97,.20,iron,'metal');
      slab(50.2,0,.82,.82,deck+3.12,.18,accent,'paint');
      break;
    case 6: // Open kayak rental shed and launch ramp
      access();platform(47.1,0,4.6,4.0);
      for(const dx of [-1,1])for(const v of [-1.5,1.5])put(46.8+dx*1.35,deck+1.0,v,.16,2.0,.16,wood,'wood');
      for(const v of [-1.5,1.5])put(46.8,deck+2.02,v,3.0,.14,.16,iron,'metal');
      for(let i=0;i<7;i++)slab(46.8,(i-3)*.48,3.18,.49,deck+2.15,.14,i%2?trim:accent,'fabric');
      for(const v of [-.85,.15,1.15]){
        put(47.0,deck+.22,v,1.9,.44,.18,iron,'metal');
        put(47.0,deck+.53,v,2.35,.28,.52,accent,'paint');
        put(47.0,deck+.66,v,.63,.05,.35,'#526b73','rubber');
      }
      for(let i=0;i<4;i++)slab(49.6+i*.30,0,.36,1.30,deck-.10-i*.16,.19,wood,'wood');
      break;
    case 7: // Tidal bathing pool with deck chairs
      access();
      slab(46.65,0,4.6,5.7,-.11,.87,'#d2c1a5','concrete');
      slab(46.9,0,2.8,3.5,-.06,.09,'#80b4ae','water');
      for(const v of [-1.82,1.82])put(46.9,.02,v,3.02,.20,.18,trim);
      for(const x of [45.42,48.38])put(x,.02,0,.18,.20,3.7,trim);
      for(const v of [-1.1,1.1])lounger(44.85,v,-.11);
      ladder(48.36,.6);break;
    case 8: // Stone breakwater and tiny navigational marker
      access();
      slab(47.8,0,6.9,2.55,-.10,.90,'#a8a99b','concrete');
      for(const v of [-1.1,1.1])for(let i=0;i<7;i++){
        const h=between(r,.38,.68);
        put(44.7+i*.92,-.10+h*.40,v,.88,h,.85,pick(r,['#949d96','#b1afa0','#b9b5a4']));
      }
      slab(47.8,0,6.6,1.02,.08,.18,'#d7ccb1','concrete');
      put(50.70,.63,0,.48,1.10,.48,iron,'metal');
      put(50.70,1.27,0,.62,.22,.62,'#d3a274','lamp');
      slab(50.70,0,.72,.72,1.46,.20,iron,'metal');
      break;
    case 9: // Small waterside pavilion
      access();platform(47.5,0,5.4,4.2);
      for(const dx of [-1,1])for(const v of [-1.45,1.45])put(47.7+dx*1.52,deck+1.14,v,.19,2.28,.19,trim,'wood');
      slab(47.7,0,3.5,3.5,deck+2.34,.18,accent,'terracotta');
      for(let i=1;i<=3;i++)slab(47.7,0,3.5-i*.68,3.5-i*.68,deck+2.34+i*.17,.19,accent,'terracotta');
      for(const v of [-1,1]){
        put(47.7,deck+.24,v,2.2,.48,.18,iron,'metal');
        put(47.7,deck+.54,v,2.45,.14,.47,wood,'wood');
      }
      break;
    case 10: // Beach volleyball terrace
      access();slab(46.9,0,4.5,6.0,-.05,.80,'#e1c99e','ground');
      for(const x of [44.95,48.85])slab(x,0,.05,5.35,-.035,.025,trim,'paint');
      for(const v of [-2.65,2.65])slab(46.9,v,3.9,.05,-.035,.025,trim,'paint');
      for(const x of [45.0,48.8])put(x,.92,0,.13,1.94,.13,iron,'metal');
      put(46.9,1.32,0,3.80,.95,.065,'#9baea4','metal');
      put(46.9,1.81,0,3.85,.10,.10,trim,'fabric');
      for(let i=0;i<7;i++)put(45.15+i*.58,1.31,0,.032,.96,.075,trim,'fabric');
      break;
    default: // Fisherman's landing and equipment hut
      access();platform(47.4,0,5.5,3.8);
      put(46.65,-.01+deck+.78,-.45,2.15,1.57,2.1,wood,'wood');
      put(47.77,deck+1.10,-.45,.12,.58,1.35,'#6e929b','window');
      slab(46.65,-.45,2.45,2.40,deck+1.70,.18,accent,'terracotta');
      for(let i=1;i<4;i++)slab(46.65,-.45,2.45,2.4-i*.49,deck+1.70+i*.15,.17,accent,'terracotta');
      for(const v of [-1.15,0,1.15]){
        put(48.7,deck+.22,v,.68,.44,.66,'#a18a6e','wood');
        put(48.7,deck+.46,v,.70,.075,.69,trim,'wood');
      }
      ladder(50.05,.9);break;
  }
  b.levelZ=oldZ;
}

function neighborhoodProp(b,x,z,r,variant){
  const oldZ=b.levelZ;b.levelZ=z;
  const floor=.07, wood='#ba9974', iron='#536b73', cream='#e9dfc8';
  const accent=pick(r,['#d38e79','#8aa99a','#cfac68','#8e9db3']);
  const box=(u,y,v,w,h,d,t,s='paint')=>b.box(x+Math.sign(x)*u,floor+y,z+v,w,h,d,t,{surface:s});
  switch(variant){
    case 0: // Newspaper and magazine cabinet
      box(0,.58,0,.67,1.16,.90,accent);
      box(0,1.20,0,.76,.13,1.0,iron);
      box(-.355,.82,0,.06,.49,.65,'#7195a0','window');
      for(let i=0;i<3;i++)box(-.39,.82,(i-1)*.20,.045,.32,.16,cream);
      break;
    case 1: // Mailbox with collection slot
      box(0,.52,0,.24,1.04,.24,iron,'metal');
      box(0,1.18,0,.63,.59,.77,accent);
      box(0,1.49,0,.67,.08,.82,cream);
      box(-.33,1.23,0,.05,.08,.48,iron,'metal');
      box(-.33,1.08,0,.06,.13,.29,cream);
      break;
    case 2: // Drinking fountain
      box(0,.46,0,.42,.94,.40,cream,'concrete');
      box(0,.97,0,.73,.15,.68,iron,'metal');
      box(0,1.05,0,.53,.06,.49,'#a4b9b4','metal');
      box(-.16,1.12,.14,.09,.15,.10,iron,'metal');
      break;
    case 3: // Neighborhood wayfinding sign
      box(0,.95,0,.12,1.90,.12,iron,'metal');
      box(0,1.75,0,.15,.29,1.23,accent);
      box(0,1.42,-.15,.15,.25,1.05,cream);
      for(const v of [-.36,0,.36])box(-.09,1.75,v,.04,.12,.23,cream);
      box(-.09,1.42,-.22,.04,.10,.52,iron);
      break;
    case 4: // Bulletin board
      for(const v of [-.48,.48])box(0,.90,v,.12,1.8,.12,wood,'wood');
      box(0,1.28,0,.15,.82,1.15,wood,'wood');
      box(-.09,1.28,0,.06,.68,1.03,'#b8b4a2','concrete');
      for(let i=0;i<3;i++)box(-.13,1.27,(i-1)*.31,.04,.43,.22,i%2?accent:cream);
      box(0,1.75,0,.30,.14,1.30,iron,'metal');
      break;
    default: // Crate flower display
      box(0,.28,0,.76,.57,1.12,wood,'wood');
      box(0,.61,0,.84,.13,1.2,cream,'wood');
      for(const v of [-.37,0,.37]){
        box(0,.78,v,.29,.23,.29,accent,'terracotta');
        box(0,.94,v,.24,.15,.24,'#64865f','foliage');
        box(0,1.05,v,.21,.10,.21,pick(r,['#e4a7a5','#ebcf84','#d7b7d8']),'foliage');
      }
      break;
  }
  b.levelZ=oldZ;
}

// QA/modeling interface: return the unmerged primitives for the same
// assemblies used by the city. Callers own and must dispose these geometries.
export function createCityGeometrySample(kind, {seed = 42, variant = 0, side = 1} = {}) {
  const b = new Batch(0), r = rng(seed);
  let surfaceHeight = 0.07;
  switch (kind) {
    case 'building': building(b,side*15,18,r,side,variant); break;
    case 'shore': surfaceHeight=.195; shoreFeature(b,18,r,variant); break;
    case 'landmark-inland': surfaceHeight=.11; buildInlandLandmark(b,18,variant,districtStyle(variant)); break;
    case 'landmark-coast': surfaceHeight=-.605; buildCoastalLandmark(b,18,variant,districtStyle(variant)); break;
    case 'district-plaque': surfaceHeight=.11; buildDistrictPlaque(b,18,districtStyle(variant)); break;
    case 'streetProp': neighborhoodProp(b,side*20.8,18,r,variant); break;
    case 'boundary': lotBoundary(b,side*19.2,18,variant); break;
    case 'park': landscape(b,side*14.5,18,r,'park',variant); break;
    case 'garden': landscape(b,side*26.2,18,r,'garden',variant); break;
    case 'coast': surfaceHeight=.195; landscape(b,39.0,18,r,'coast',variant); break;
    case 'inland': surfaceHeight=.11; landscape(b,-49,18,r,'inland',variant); break;
    case 'palm': surfaceHeight=0.195; palm(b,40.3,18,r,0.95); break;
    case 'bench': surfaceHeight=0.195; bench(b,38.2,18,0,surfaceHeight); break;
    case 'bicycle': bicycle(b,side*10.2,18,side,surfaceHeight); break;
    case 'market': marketStall(b,side*11.1,18,r,side); break;
    case 'table': surfaceHeight=0.17; table(b,side*17,18,r,true,surfaceHeight); break;
    case 'tree': surfaceHeight=0.455; tree(b,side*STREET_TREE_X,18,r,STREET_TREE_SCALE,false,surfaceHeight); break;
    case 'specimen': surfaceHeight=.455; specimenTree(b,side*STREET_TREE_X,18,r,STREET_TREE_SCALE,surfaceHeight,variant); break;
    case 'planter': planter(b,side*10.3,18,r,0.45); break;
    case 'lamp': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; lamp(b,side*STREET_FURNITURE_X,18,side); break;
    case 'trash': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; trashBin(b,side*8.7,18); break;
    case 'hydrant': surfaceHeight=SIDEWALK_SURFACE_HEIGHT; hydrant(b,side*STREET_FURNITURE_X,18); break;
    default: throw new Error('Unknown city geometry sample: '+kind);
  }
  return {parts:[...b.solid,...b.flat],surfaceHeight};
}

function makeBlock(index, material, flatMaterial, layoutSeed = 0) {
  const r = rng((index + 9328) * 7919 + layoutSeed * 0x6a09e667);
  const b = new Batch(index * BLOCK);
  const frontages=[];
  // Broad ground slab and subtle mosaic lawn. The sloping geometry meets
  // exactly across chunk seams; architecture remains individually upright.
  // Stop the land at the seawall (X=41.5). A full-width slab would cover
  // the lower beach and ocean, regardless of their materials or lighting.
  b.box(-13.75, -0.46, 18, 110.5, 0.85, BLOCK, C.grass, {slope: true, flat: true});
  for (const side of [-1, 1]) {
    b.box(side * 21, 0.035, 18, 23.3, 0.07, BLOCK, '#91a66f', {slope: true, flat: true});
    const paving=['#bdbbb0','#c8bfaf','#c0c4bb','#c9b6a6','#c7c5b7','#b5b9b1'];
    const pavingTone=paving[sceneryVariant(index,0,side,1,paving.length)];
    b.box(side * 7.85, SIDEWALK_SURFACE_HEIGHT - 0.125, 18, 2.7, 0.25, BLOCK, pavingTone, {slope: true, flat: true,surface:'concrete'});
    if ((index % 3 + 3) % 3 === 1) {
      // Depressed curb at the marked crossing. The walking plane stays
      // exactly where the pedestrian/dog simulation expects it.
      for(const [a,c,top] of [[0,.65,.405],[.65,2.95,SIDEWALK_SURFACE_HEIGHT],[2.95,BLOCK,.405]])
        b.box(side*6.58,top-.165,(a+c)/2,.22,.33,c-a,C.curb,{slope:true,flat:true});
    } else {
      b.box(side * 6.58, 0.24, 18, 0.22, 0.33, BLOCK, C.curb, {slope: true, flat: true});
    }
    b.box(side * 9.25, 0.17, 18, 0.2, 0.24, BLOCK, '#e0d7bc', {slope: true, flat: true});
    // Fine paving joints, not a large checkerboard texture.
    const jointPitch=sidewalkJointPitch(index,side);
    for(let z=jointPitch/2;z<BLOCK;z+=jointPitch)
      b.surface(side*7.9,SIDEWALK_SURFACE_HEIGHT+.006,z,2.5,.024,'#abae9d',{surface:'concrete'});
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
  // Retain the exact old RNG advancement so existing buildings and trees
  // keep their seed-dependent positions and choices. The new wear layer
  // has its own stream and replaces the old 135 speckles and utility cuts.
  for (let i = 0; i < 135 * 5; i++) r();
  addStreetMacroDetails(b, index, layoutSeed);
  // Flush directional chevrons and small lane-edge inlays distinguish
  // neighborhoods without distracting from obstacle silhouettes.
  for(const side of [-1,1]){
    const detailZ=9+((index+layoutSeed*3+(side>0?3:0))%5+5)%5*4;
    for(let i=0;i<3;i++){
      const x=side*(5.18+i*.17),z=detailZ+i*.21;
      b.surface(x,ROAD_SURFACE_HEIGHT+.014,z,.15,.18,'#dedbc6',{surface:'paint',roughness:.79,metalness:0});
    }
    b.surface(side*5.63,ROAD_SURFACE_HEIGHT+.014,detailZ-.75,.10,.66,'#e2d5ac',{surface:'paint',roughness:.79,metalness:0});
  }
  // A regularly spaced, quiet pedestrian crossing.
  if ((index % 3 + 3) % 3 === 1) {
    // Four painted crossing treatments across the two scenery banks. All
    // use the original road surface and never change the collision mesh.
    const crossing=((Math.floor(index/3)+layoutSeed*2)%4+4)%4;
    const marking=(x,z,w,d,tone='#eae4cb')=>b.surface(x,ROAD_SURFACE_HEIGHT+.019,z,w,d,tone,
      {surface:'paint',roughness:.79,metalness:0});
    if(crossing===0||crossing===2){
      const pitch=crossing===0?1.05:.82;
      for(let x=-5.2;x<5.7;x+=pitch)marking(x,1.8,crossing===0?.64:.45,crossing===0?2.4:1.98);
    }else{
      for(const z of [.72,2.88])marking(0,z,11.05,.13);
      for(let x=-5.2;x<5.7;x+=crossing===1?1.4:1.05){
        if(crossing===1)marking(x,1.8,.46,1.95);
        else for(const z of [1.33,2.27])marking(x,z,.57,.69);
      }
    }
    for (const side of [-1, 1]) {
      addCrossingLanding(b,side);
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
      // One public space per pooled block (plus the original pocket parks).
      // Keep the architecture mix while making all six park layouts visible.
      const phase=((index%4)+4)%4;
      const extraPark=phase!==1 && side===(index%2===0?-1:1) && k===(index%2===0?1:2);
      let front,rear;
      if (variation === 5 || extraPark) {
        const siteRandom = rng((index+7731)*9137+k*523+side*31+layoutSeed*7879);
        landscape(b, side*14.5, z, siteRandom, 'park', ((index+(variation===5&&side>0?2:0))%6+6)%6+layoutSeed*6);
        front={park:true,padEdge:14.5-8.2/2,padBack:14.5+8.2/2+.06,
          padHeight:.07+ROAD_GRADE*8.7/2+.075,faceEdge:14.5-8.2/2,entries:[{offset:0,width:1.55}]};
      } else {
        const house = building(b, x, z, r, side, architectureVariant(index, k, side, false, variation,layoutSeed));
        front=house;
        if (variation % 3 === 1) {
          const bikes=['#d99770','#648c81','#8e9bb8','#e0bb72','#c28f9e','#6f8a9c'];
          bicycle(b,side*10.2,z+house.d*.3,side,10.2>=Math.abs(house.front)-.95?.21:.07,
            bikes[sceneryVariant(index,k,side,2,bikes.length)]);
        }
        if (variation === 0 || variation === 6) marketStall(b, side * 11.1, z + 5.35, r, side);
        if (variation % 3 === 0) table(b, side * 20.7, z + 0.6, r, true);
        else neighborhoodProp(b,side*20.8,z-.3,rng((index+1979)*6133+k*181+side*23+layoutSeed*7879),
          sceneryVariant(index,k,side,layoutSeed+3,6));
        lotBoundary(b,side*19.2,z,sceneryVariant(index,k,side,3,4));
      }
      // Street tree in a tiled planter, deliberately beside rather than over the
      // racing line. Its canopy becomes a readable repeating rhythm overhead.
      const tz = z + 4.8;
      // Put fixtures on the outer edge, with a solid sloped planter base
      // and a trunk seated on its soil. Leave the curb-side walking path free.
      const planterTones=['#ddd2b3','#c5c7b2','#d7b79d','#c6c5be'];
      b.box(side * STREET_TREE_X,0.225,tz,1.25,0.37,1.35,
        planterTones[sceneryVariant(index,k,side,5,planterTones.length)],{slope:true,surface:'concrete'});
      b.box(side * STREET_TREE_X, 0.43, tz, 1.02, 0.05, 1.12, '#8c9470', {slope: true});
      const species=sceneryVariant(index,k,side,0,6);
      specimenTree(b,side*STREET_TREE_X,tz,rng((index+3179)*4729+k*313+side*79),STREET_TREE_SCALE,.455,species);
      if (k !== 1) {
        const banners=['#dc987f','#afc0ad','#d4af64','#a9a0bc','#789d86','#9bb0ba'];
        lamp(b,side*STREET_FURNITURE_X,z-2.6,side,banners[sceneryVariant(index,k,side,4,banners.length)]);
      }
      if (k === 1) { trashBin(b,side*8.7,z-3.8,sceneryVariant(index,k,side,1,4)); hydrant(b, side * STREET_FURNITURE_X, z - 3.0); }
      // A parallel second row of homes and cottage gardens.
      const rearX = side * between(r, 25.8, 26.8);
      if (variation === 2 || variation === 8) {
        const gardenRandom = rng((index+5911)*8747+k*821+side*37+layoutSeed*7879);
        landscape(b,rearX,z,gardenRandom,'garden',((Math.floor(index/2)+(side>0?2:0))%4+4)%4+layoutSeed*4);
        rear={padEdge:Math.abs(rearX)-7.6/2-.06};
      } else {
        rear=building(b, rearX, z, r, side, architectureVariant(index, k, side, true, variation,layoutSeed));
      }
      specimenTree(b,side*21.4,z+4.7,r,between(r,.85,1.16),0,sceneryVariant(index,k,side,3,6));
      shrub(b, side * 20.7, z - 3.5, r, 0.65);
      // Retain the three random draws per old flower so other architecture
      // and tree choices remain identical. Structured beds replace the scatter.
      for(let i=0;i<15;i++)r();
      frontages.push({index,bank:layoutSeed,side,lot:k,z,front,rear,palette:districtStyle(index,layoutSeed)});
    }
    // Service lane and ornamental roadside hedges.
    b.box(side * 33.7, SERVICE_LANE_SURFACE_HEIGHT - 0.05, 18, 3.8, 0.1, BLOCK, '#777f81', {slope: true, flat: true});
    for (let z = 1; z < BLOCK; z += 4) b.surface(side * 33.7, SERVICE_LANE_SURFACE_HEIGHT + 0.006, z, 0.08, 1.15, '#d6d8bb', {surface: 'paint', roughness: .79, metalness: 0});
    b.box(side * 31.6, 0.16, 18, 0.28, 0.24, BLOCK, '#d8d2b6', {slope: true, flat: true});
  }
  // Inspect the actual low solid footprints before placing gardens. This
  // excludes existing trees, porches, fences, bicycles and furniture.
  const occupied=[];
  for(const geo of b.solid){
    geo.computeBoundingBox();
    const {min,max}=geo.boundingBox;
    if(max.x<-23||min.x>23|| (min.x>-9.35&&max.x<9.35))continue;
    if(min.y+ROAD_GRADE*min.z>1.0)continue;
    occupied.push([min.x,max.x,min.z,max.z]);
  }
  const clear=(x,z,w,d)=>!occupied.some(([x0,x1,z0,z1])=>
    x+w/2+.035>x0&&x-w/2-.035<x1&&z+d/2+.035>z0&&z-d/2-.035<z1);
  const frontageSites=frontages.map(site=>addLotFrontage(b,site,clear));
  // On the seaward side, a little promenade and luminous turquoise water.
  b.box(39.0, 0.12, 18, 5.0, 0.15, BLOCK, '#e7d9b8', {slope: true, flat: true});
  b.box(42.2, -0.13, 18, 1.4, 0.5, BLOCK, '#d1ba94', {slope: true, flat: true});
  b.box(43.7, -0.4, 18, 1.8, 0.45, BLOCK, '#e2c99e', {slope: true, flat: true});
  b.box(56.8, -0.68, 18, 25.5, 0.15, BLOCK, '#477f83', {slope: true, flat: true});
  b.box(45.2, -0.63, 18, 1.1, 0.07, BLOCK, '#83b5ad', {slope: true, flat: true});
  b.box(46.6, -0.623, 18, 1.8, 0.05, BLOCK, '#629e9a', {slope: true, flat: true});
  for (let i = 0; i < 35; i++) b.surface(between(r, 45.5, 68), -0.588 + (i % 3 ? 0 : 0.003), between(r, 0.1, 35.9), between(r, 0.3, 2.5), 0.09, i % 3 ? '#96c2ba' : '#afcfc4');
  for (const z of [4,32]) {
    palm(b,40.3,z,r,between(r,.84,1.06));
    bench(b,38.2,z+(z===4?2.3:-2.3),0,.195);
  }
  const coastRandom = rng((index+4237)*7219+layoutSeed*7879);
  landscape(b,39.0,13,coastRandom,'coast',sceneryVariant(index,0,1,0,6)+layoutSeed*6);
  landscape(b,39.0,23,coastRandom,'coast',sceneryVariant(index,1,1,1,6)+layoutSeed*6);
  for (let z = 3; z < BLOCK; z += 10) b.box(41.4, 0.65, z, 0.14, 1.0, 0.14, '#a9b3a0');
  // The rail opens at the center of each block to a different shoreline
  // destination. End posts keep the access gaps visually intentional.
  for(const z of [8,28])b.box(41.4,1.13,z,.08,.10,16,'#b5c0aa',{slope:true});
  for(const z of [16,20])b.box(41.4,.65,z,.14,1.0,.14,'#a9b3a0');
  shoreFeature(b,18,rng((index+7819)*4261+layoutSeed*7879),sceneryVariant(index,0,1,layoutSeed*3,6)+layoutSeed*6);
  // The inland edge is a terraced, tree-filled park, not empty background.
  b.box(-49, 0.06, 18, 26, 0.1, BLOCK, '#859e63', {slope: true, flat: true});
  b.box(-39.0, 0.13, 18, 2.2, 0.13, BLOCK, '#dbcfae', {slope: true, flat: true});
  for (const z of [3,30]) {
    specimenTree(b,-44.3+between(r,-2,2),z,r,between(r,1.05,1.35),0,sceneryVariant(index,z,1,2,6));
    specimenTree(b,-53+between(r,-2,2),z+3,r,between(r,1.1,1.45),0,sceneryVariant(index,z,-1,4,6));
    shrub(b, -40.5, z + 2.7, r, 0.9);
    bench(b, -40.5, z + 5.2, Math.PI, 0.11);
    for (let i = 0; i < 6; i++) flower(b, between(r, -50, -42), z + between(r, -3, 3), r, 0.11);
  }
  // A central inland destination creates a recognizable neighborhood vista.
  landscape(b,-49,18,rng((index+8363)*6397+layoutSeed*7879),'inland',sceneryVariant(index,0,-1,3,6)+layoutSeed*6);
  // Garden paths and low retaining walls close the composition on both sides.
  for (let z = 0; z < BLOCK; z += 18) {
    b.box(-49, 0.13, z + 8, 16, 0.08, 1.1, '#c9c59a', {slope: true, flat: true});
    b.box(-58, 0.55, z + 8, 0.4, 0.9, 15, '#b8b995', {slope: true});
  }
  addWorldDetails(b,index,layoutSeed);
  addDistrictLandmarks(b,index,layoutSeed);
  const group = b.build(material, flatMaterial);
  group.name = `Sunnyvale block ${index}`;
  group.userData.blockIndex = index;
  group.userData.originalBlockIndex = index;
  group.userData.frontageSites=frontageSites;
  return group;
}

export const DISTRICT_TOUR_MASKS=Object.freeze([
  0,63,21,42,9,54,36,27,3,60,18,45,12,51,33,30,
]);
export function districtBankForTurn(turn,slot){
  const n=((turn%DISTRICT_TOUR_MASKS.length)+DISTRICT_TOUR_MASKS.length)%DISTRICT_TOUR_MASKS.length;
  return (DISTRICT_TOUR_MASKS[n]>>>slot)&1;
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
    // Two banks are built once, not while skating. Only the active bank is
    // attached to the fixed pool of groups; the other bank holds geometry.
    // The game opts into two banks; isolated fixtures use one by default.
    this.layoutCycles=options.layoutCycles===2?2:1;
    this.mixDistricts=options.mixDistricts===true&&this.layoutCycles===2&&this.behind+this.ahead+1===6;
    this.layoutBanks=new Map();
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
        const banks=this.layoutBanks.get(block);
        const turn=Math.floor((index-block.userData.originalBlockIndex)/poolSize);
        const variant=this.mixDistricts?districtBankForTurn(turn,slot(index)):
          ((turn%this.layoutCycles)+this.layoutCycles)%this.layoutCycles;
        if(block.userData.layoutVariant!==variant){
          const bank=banks[variant];
          block.children.forEach((mesh,i)=>{mesh.geometry=bank.geometries[i];});
          block.userData.streetLights=bank.streetLights;
          block.userData.landscapeSites=bank.landscapeSites;
          block.userData.frontageSites=bank.frontageSites;
          block.userData.layoutVariant=variant;
        }
        block.position.set(0, groundHeight(index * BLOCK), index * BLOCK);
        block.userData.blockIndex = index;
        block.name = `Sunnyvale block ${index}`;
      } else {
        block = makeBlock(index, this.material, this.flatMaterial);
        const snapshot=group=>({
          geometries:group.children.map(mesh=>mesh.geometry),
          streetLights:group.userData.streetLights,
          landscapeSites:group.userData.landscapeSites,
          frontageSites:group.userData.frontageSites,
        });
        const banks=[snapshot(block)];
        for(let variant=1;variant<this.layoutCycles;variant++){
          const alternate=makeBlock(index,this.material,this.flatMaterial,variant);
          banks.push(snapshot(alternate));
        }
        this.layoutBanks.set(block,banks);
        block.userData.layoutVariant=0;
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
    }
    // Dispose every geometry in both banks exactly once, including the bank
    // that is not currently attached to a live mesh.
    const geometries=new Set();
    for(const banks of this.layoutBanks.values())
      for(const bank of banks)for(const geometry of bank.geometries)geometries.add(geometry);
    for(const geometry of geometries)geometry.dispose();
    this.layoutBanks.clear();
    this.blocks.clear();
    this.material.dispose();
    this.flatMaterial.dispose();
  }
}
