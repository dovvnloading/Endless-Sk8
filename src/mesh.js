import * as THREE from 'three';

// Rectangular beam between two endpoints. An intentional overlap at joints
// avoids gaps in segmented scenery such as palm fronds and bicycle frames.
export function createBeamGeometry(start, end, width, height = width, overlap = 0) {
  const length = start.distanceTo(end);
  if (!(length > 0 && width > 0 && height > 0 && overlap >= 0)) {
    throw new RangeError('Beam dimensions must be positive');
  }
  const matrix = new THREE.Matrix4().lookAt(start, end, new THREE.Vector3(0, 1, 0));
  matrix.setPosition(start.clone().add(end).multiplyScalar(0.5));
  return new THREE.BoxGeometry(width, height, length + overlap * 2).applyMatrix4(matrix);
}

// A canopy is a grid of vertical columns. Emit only the exposed intervals
// on shared sides: overlapping voxel boxes used to leave hidden triangles
// and coplanar top patches that flickered when viewed from above.
export function createColumnCanopyGeometry(columns, cellSize, originX = 0, originZ = 0) {
  if (!(cellSize > 0)) throw new RangeError('Canopy cell size must be positive');
  const key = (x, z) => `${x},${z}`;
  const grid = new Map(columns.map((c) => [key(c.x, c.z), c]));
  if (grid.size !== columns.length || !columns.length ||
      columns.some((c) => !(Number.isInteger(c.x) && Number.isInteger(c.z) &&
        Number.isFinite(c.bottom) && Number.isFinite(c.top) && c.top > c.bottom))) {
    throw new RangeError('Canopy columns must be distinct, positive-height grid cells');
  }
  const positions = [], normals = [], colors = [], uvs = [], indices = [];
  const color = new THREE.Color();
  function quad(a, b, c, d, normal, tone, shade = 1) {
    const first = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    color.set(tone).multiplyScalar(shade);
    for (let i = 0; i < 4; i++) {
      normals.push(...normal);
      colors.push(color.r, color.g, color.b);
    }
    uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  for (const cell of columns) {
    const x0 = originX + (cell.x - 0.5) * cellSize, x1 = originX + (cell.x + 0.5) * cellSize;
    const z0 = originZ + (cell.z - 0.5) * cellSize, z1 = originZ + (cell.z + 0.5) * cellSize;
    const {bottom, top, tone} = cell;
    quad([x0,top,z0],[x0,top,z1],[x1,top,z1],[x1,top,z0],[0,1,0],tone);
    quad([x0,bottom,z1],[x0,bottom,z0],[x1,bottom,z0],[x1,bottom,z1],[0,-1,0],tone,0.83);
    const sides = [
      [1,0, (lo,hi) => quad([x1,lo,z0],[x1,hi,z0],[x1,hi,z1],[x1,lo,z1],[1,0,0],tone,0.94)],
      [-1,0, (lo,hi) => quad([x0,lo,z1],[x0,hi,z1],[x0,hi,z0],[x0,lo,z0],[-1,0,0],tone,0.89)],
      [0,1, (lo,hi) => quad([x0,lo,z1],[x1,lo,z1],[x1,hi,z1],[x0,hi,z1],[0,0,1],tone,0.89)],
      [0,-1, (lo,hi) => quad([x1,lo,z0],[x0,lo,z0],[x0,hi,z0],[x1,hi,z0],[0,0,-1],tone,0.89)],
    ];
    for (const [dx, dz, face] of sides) {
      const neighbor = grid.get(key(cell.x + dx, cell.z + dz));
      if (!neighbor || neighbor.top <= bottom || neighbor.bottom >= top) {
        face(bottom, top);
      } else {
        // Keep the sections below and above the neighbor, never the hidden
        // overlap. Adjacent columns with different heights remain stepped.
        if (neighbor.bottom > bottom) face(bottom, neighbor.bottom);
        if (neighbor.top < top) face(neighbor.top, top);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

// Paint, paving joints and water highlights are decals, not cuboids. Build
// just the road-facing surface: no hidden bottom or four useless side faces.
// Elevation is measured vertically above the same grade used by the terrain.
export function createSlopeDecalGeometry(x, y, z, width, depth, grade, tone) {
  if (!(width > 0 && depth > 0)) throw new RangeError('Decal dimensions must be positive');
  const x0 = x - width / 2, x1 = x + width / 2;
  const z0 = z - depth / 2, z1 = z + depth / 2;
  const y0 = y - z0 * grade, y1 = y - z1 * grade;
  const normal = new THREE.Vector3(0, 1, grade).normalize();
  const color = new THREE.Color(tone);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    x0,y0,z0, x0,y1,z1, x1,y1,z1, x1,y0,z0
  ], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(
    Array.from({length:4}, () => normal.toArray()).flat(), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(
    Array.from({length:4}, () => color.toArray()).flat(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0,0,0,1,1,1,1,0],2));
  geometry.setIndex([0,1,2,0,2,3]);
  return geometry;
}
