import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSkater, poseSkater, createCar, createRamp, createCoin, createPedestrian, createDog, PEDESTRIAN_STYLES } from '../src/actors.js';
import { CityWorld, createCityGeometrySample, DISTRICT_TOUR_MASKS, districtBankForTurn } from '../src/world.js';
import { HarborTraffic, HARBOR_BOUNDS, HARBOR_ROUTES, HARBOR_WATER_HEIGHT } from '../src/harbor.js';
import { createBeamGeometry, createColumnCanopyGeometry, createSlopeDecalGeometry } from '../src/mesh.js';
import { groundHeight, ROAD_SURFACE_HEIGHT, ROAD_GRADE, rampDeckHeight, carClearanceHeight, CITY_BLOCK_LENGTH, SIDEWALK_WALK_X, ROAD_ANGLE, RAMP_SURFACE_ANGLE, SKATER_SCALE, SKATER_DECK_PIVOT, skaterContactOffset } from '../src/geometry.js';

function rayHeight(root, x, z) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, groundHeight(z) + 50, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(root, true)[0];
  assert.ok(hit, `missing surface at ${x}, ${z}`);
  return hit.point.y;
}

test('all actor meshes have finite positions, normals and bounds', () => {
  const actors = [createSkater(), createRamp(), createCoin(), createDog(),
    ...Array.from({ length: PEDESTRIAN_STYLES }, (_, i) => createPedestrian(i)),
    ...Array.from({ length: 4 }, (_, i) => createCar('#e9b95e', i))];
  for (const actor of actors) {
    actor.traverse((mesh) => {
      if (!mesh.isMesh) return;
      for (const attribute of ['position', 'normal']) {
        assert.ok(mesh.geometry.getAttribute(attribute).array.every(Number.isFinite), actor.name);
      }
      mesh.geometry.computeBoundingBox();
      assert.ok([...mesh.geometry.boundingBox.min.toArray(), ...mesh.geometry.boundingBox.max.toArray()].every(Number.isFinite), actor.name);
      mesh.geometry.dispose();
    });
  }
});

test('car wheels are grounded and collision heights cover every roof variant', () => {
  for (let variant = 0; variant < 4; variant++) {
    const car = createCar('#e9b95e', variant);
    const bounds = new THREE.Box3().setFromObject(car, true);
    assert.ok(Math.abs(bounds.min.y) < 1e-6, car.name);
    const pitchedHeight = bounds.max.y * Math.sqrt(1 + ROAD_GRADE ** 2);
    assert.ok(carClearanceHeight(variant) >= pitchedHeight - 1e-6, car.name);
    assert.ok(carClearanceHeight(variant) - pitchedHeight < 0.03, car.name);
    car.traverse((mesh) => mesh.geometry?.dispose());
  }
});

test('ramp mesh and simulated deck agree at slat centres and the launch lip', () => {
  const ramp = createRamp();
  for (const z of [-1.38, -0.38, 0.62, 1.62, 1.98]) {
    const measured = rayHeight(ramp, 0.8, z) + ROAD_GRADE * z;
    assert.ok(Math.abs(measured - rampDeckHeight(z)) < 0.035, `deck mismatch at ${z}: ${measured}`);
  }
  ramp.traverse((mesh) => mesh.geometry?.dispose());
});

test('ocean is unobstructed, road seams align, and recycled blocks keep their grade', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene, { behind: 0, ahead: 1 });
  try {
    const original = new Set(world.blocks.values());
    function check(start) {
      for (const z of [start + 18, start + 35.99, start + 36.01, start + 54]) {
        assert.ok(Math.abs(rayHeight(scene, 2.7, z) - groundHeight(z) - ROAD_SURFACE_HEIGHT) < 0.02);
        const ocean = rayHeight(scene, 55, z) - groundHeight(z);
        assert.ok(ocean > -0.65 && ocean < -0.55, `ocean obstructed at ${z}: ${ocean}`);
      }
    }
    check(0);
    world.update(72);
    assert.equal(world.blocks.size, 2);
    assert.ok([...world.blocks.values()].every((block) => original.has(block)));
    check(72);
  } finally {
    world.dispose();
  }
});

test('street furniture and tree crowns stay out of the rider and walking corridors', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene);
  try {
    for (const [index, block] of world.blocks) {
      // Solid batch only: paint, paving, gutters and other road overlays are
      // flat geometry. Inspect every actual voxel vertex, including rotation.
      for (const mesh of block.children.filter((child) => child.castShadow)) {
        const positions = mesh.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          const x = Math.abs(positions.getX(i));
          const localZ = positions.getZ(i);
          const y = positions.getY(i) - groundHeight(localZ);
          assert.ok(!(x < 6.5 && y > 0.2), `road intrusion in block ${index}: x=${x}, y=${y}`);
          assert.ok(!(Math.abs(x - SIDEWALK_WALK_X) < 0.35 && y > 0.3 && y < 1.6),
            `walking corridor obstruction in block ${index}: x=${x}, y=${y}`);
        }
      }
      for (const z of [6.7, 11.5, 18.4, 23.2, 30.1, 34.9]) {
        for (const side of [-1, 1]) {
          const worldZ = index * CITY_BLOCK_LENGTH + z;
          const y = rayHeight(block, side * SIDEWALK_WALK_X, worldZ) - groundHeight(worldZ);
          // A lamp head or tree crown can overhang above head height; neither
          // should be used as a ground-height sample. Check near ground below.
          const ray = new THREE.Raycaster(new THREE.Vector3(side * SIDEWALK_WALK_X, groundHeight(worldZ) + 1.6, worldZ), new THREE.Vector3(0, -1, 0));
          const ground = ray.intersectObject(block, true)[0];
          assert.ok(ground && Math.abs(ground.point.y - groundHeight(worldZ) - 0.275) < 0.03,
            `blocked or missing walkway in block ${index} at ${z}, top=${y}`);
        }
      }
    }
  } finally {
    world.dispose();
  }
});

test('full pedestrian, dog and parked-car envelopes remain free of solid scenery along every block', () => {
  const world = new CityWorld(new THREE.Scene());
  // Envelopes include groceries, arm width, the dog's offset, wing mirrors
  // and vehicle roofs. Inspect triangles, not only vertices: a wide face may
  // cross a corridor even when all of its vertices lie outside the path.
  const corridors = [
    {name: 'pedestrian and dog', minX: 6.77, maxX: 7.89, minY: .325, maxY: 1.75},
    {name: 'service-lane car', minX: 32.53, maxX: 34.87, minY: .13, maxY: 1.95},
  ];
  try {
    for (const [blockIndex, block] of world.blocks) for (const mesh of block.children) {
      if (!mesh.castShadow) continue;
      const positions = mesh.geometry.attributes.position, indices = mesh.geometry.index;
      for (let i = 0; i < indices.count; i += 3) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let corner = 0; corner < 3; corner++) {
          const vertex = indices.getX(i + corner);
          const x = Math.abs(positions.getX(vertex));
          const y = positions.getY(vertex) - groundHeight(positions.getZ(vertex));
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
        for (const corridor of corridors) {
          assert.ok(maxX <= corridor.minX || minX >= corridor.maxX || maxY <= corridor.minY || minY >= corridor.maxY,
            `${corridor.name} obstruction in block ${blockIndex}: x=${minX}..${maxX}, y=${minY}..${maxY}`);
        }
      }
    }
  } finally { world.dispose(); }
});

test('street light anchors follow pooled geometry through long seeks and restart', () => {
  const world = new CityWorld(new THREE.Scene());
  try {
    for (const z of [0, 34567, -722, 0]) {
      world.update(z);
      const lights = world.getStreetLights(z, 90);
      assert.ok(lights.length >= 16 && lights.length <= 24);
      for (const light of lights) {
        assert.ok(Math.abs(light.z - z) <= 90);
        assert.ok(Math.abs(Math.abs(light.x) - 7.57) < 1e-8);
        assert.ok(Math.abs(light.y - groundHeight(light.z) - 3.75) < 1e-8);
      }
    }
  } finally { world.dispose(); }
});

test('multi-block seeks and reset preserve deterministic pooled geometry', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene);
  try {
    const initial = new Map(world.blocks);
    const poolSize = initial.size;
    const slot = (index) => ((index % poolSize) + poolSize) % poolSize;
    const bySlot = new Map([...initial].map(([i, block]) => [slot(i), block]));
    for (const current of [1, 4, 19, 2, -8, 10000, 0]) {
      world.update(current * CITY_BLOCK_LENGTH);
      assert.equal(world.blocks.size, poolSize);
      for (const [index, block] of world.blocks) {
        assert.equal(block, bySlot.get(slot(index)), `pool slot changed at ${index}`);
        assert.equal(block.position.z, index * CITY_BLOCK_LENGTH);
        assert.ok(Math.abs(block.position.y - groundHeight(block.position.z)) < 1e-8);
      }
    }
    for (const [index, block] of initial) assert.equal(world.blocks.get(index), block);
    assert.ok(Math.abs(rayHeight(scene, 2.7, 18) - groundHeight(18) - ROAD_SURFACE_HEIGHT) < 0.02);
  } finally {
    world.dispose();
  }
});

function checkTriangles(geometry, name) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const indices = geometry.getIndex();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const cross = new THREE.Vector3(), edge = new THREE.Vector3(), n = new THREE.Vector3();
  const count = indices ? indices.count : position.count;
  assert.equal(count % 3, 0, name);
  for (let i = 0; i < count; i += 3) {
    const ia = indices ? indices.getX(i) : i;
    const ib = indices ? indices.getX(i+1) : i+1;
    const ic = indices ? indices.getX(i+2) : i+2;
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    cross.subVectors(b,a).cross(edge.subVectors(c,a));
    assert.ok(cross.lengthSq() > 1e-16, `${name}: degenerate triangle ${i/3}`);
    n.fromBufferAttribute(normal, ia);
    assert.ok(cross.dot(n) > 0, `${name}: reversed face or invalid normal ${i/3}`);
  }
}

test('canopy columns omit internal faces, preserve steps and have outward winding', () => {
  const a = {x:0,z:0,bottom:0,top:2,tone:'#76a67b'};
  const b = {x:1,z:0,bottom:0,top:2,tone:'#528d69'};
  const equal = createColumnCanopyGeometry([a,b],1);
  assert.equal(equal.index.count / 3, 20, 'two adjacent boxes need 10 exterior quads, not 12');
  checkTriangles(equal,'equal canopy');
  const stepped = createColumnCanopyGeometry([a,{...b,bottom:0.5,top:3}],1);
  assert.equal(stepped.index.count / 3,24);
  checkTriangles(stepped,'stepped canopy');
  const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const mesh = new THREE.Mesh(equal, material);
  const hits = new THREE.Raycaster(new THREE.Vector3(-2,1,0.1),new THREE.Vector3(1,0,0)).intersectObject(mesh);
  assert.equal(hits.length,2,'ray should cross only the two external sides');
  equal.dispose(); stepped.dispose(); material.dispose();
});

test('connected sloped beams contain their shared endpoint with correct normals', () => {
  const joint = new THREE.Vector3(0.65,0.58,0.15);
  const beams = [createBeamGeometry(new THREE.Vector3(0,0.32,0),joint,0.72,0.22,0.065),
    createBeamGeometry(joint,new THREE.Vector3(1.3,0.43,0.3),0.67,0.22,0.065)];
  const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  for (const beam of beams) {
    checkTriangles(beam,'frond beam');
    const mesh = new THREE.Mesh(beam,material);
    for (const direction of [new THREE.Vector3(0,1,0),new THREE.Vector3(1,0,0),new THREE.Vector3(0,0,1)]) {
      const hits = new THREE.Raycaster(joint,direction).intersectObject(mesh);
      assert.ok(hits.length > 0 && hits[0].distance > 0.01,'joint must be inside both adjacent beams');
    }
    beam.dispose();
  }
  material.dispose();
});

test('skater wheel contact stays on the road or ramp while steering', () => {
  const skater = createSkater();
  skater.scale.setScalar(SKATER_SCALE);
  const vertex = new THREE.Vector3();
  for (const pitch of [ROAD_ANGLE,RAMP_SURFACE_ANGLE]) for (const lean of [-0.75,0,0.75]) {
    poseSkater(skater,{pitch,lean,tuck:true,brake:true,landing:0.2});
    skater.position.y = skaterContactOffset(pitch,skater.rotation.z);
    skater.updateMatrixWorld(true);
    let min = Infinity;
    const mesh = skater.userData.board.children[0];
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      vertex.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
      min = Math.min(min,vertex.y + Math.tan(pitch)*vertex.z);
    }
    assert.ok(Math.abs(min) < 1e-6,`wheel plane mismatch: ${min}`);
  }
  skater.traverse((mesh) => mesh.geometry?.dispose());
});

test('crouching keeps shoes planted and kickflip rotates about deck without hitting shoes', () => {
  const skater = createSkater();
  const {board,body,feet} = skater.userData;
  poseSkater(skater);
  const shoeY = new THREE.Box3().setFromObject(feet,true).min.y;
  poseSkater(skater,{tuck:true,brake:true,landing:0.25});
  assert.ok(body.scale.y < 1);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(feet,true).min.y - shoeY) < 1e-7);
  for (const progress of [0.125,0.25,0.375,0.5,0.625,0.75,0.875]) {
    poseSkater(skater,{flipProgress:progress});
    assert.equal(board.position.y,SKATER_DECK_PIVOT);
    const deckTop = new THREE.Box3().setFromObject(board,true).max.y;
    const shoeBottom = new THREE.Box3().setFromObject(feet,true).min.y;
    assert.ok(shoeBottom > deckTop - 0.01,`flip clipping at ${progress}: shoe ${shoeBottom}, board ${deckTop}`);
  }
  poseSkater(skater);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(feet,true).min.y-shoeY)<1e-7);
  skater.traverse((mesh) => mesh.geometry?.dispose());
});

test('city and actor primitives have no degenerate or reversed triangles', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene);
  const actors = [createSkater(),createRamp(),createCoin(),createDog(),
    ...Array.from({length:PEDESTRIAN_STYLES},(_,i)=>createPedestrian(i)),
    ...Array.from({length:4},(_,i)=>createCar('#e9b95e',i))];
  try {
    for (const actor of [...world.blocks.values(),...actors]) actor.traverse((mesh) => {
      if (mesh.isMesh) checkTriangles(mesh.geometry,actor.name);
    });
  } finally {
    world.dispose();
    for (const actor of actors) actor.traverse((mesh) => mesh.geometry?.dispose());
  }
});

test('slope decals emit exactly two upward triangles with no hidden sides', () => {
  const decal = createSlopeDecalGeometry(2,ROAD_SURFACE_HEIGHT+0.01,18,0.5,2,ROAD_GRADE,'#e5c991');
  assert.equal(decal.index.count,6);
  assert.equal(decal.attributes.position.count,4);
  checkTriangles(decal,'road marking');
  const normal = new THREE.Vector3().fromBufferAttribute(decal.attributes.normal,0);
  assert.ok(Math.abs(normal.y - Math.cos(ROAD_ANGLE)) < 1e-6);
  const mesh = new THREE.Mesh(decal,new THREE.MeshBasicMaterial());
  assert.ok(Math.abs(rayHeight(mesh,2,18)-groundHeight(18)-ROAD_SURFACE_HEIGHT-0.01)<1e-6);
  assert.equal(new THREE.Raycaster(new THREE.Vector3(2,groundHeight(18)-1,18),new THREE.Vector3(0,1,0)).intersectObject(mesh).length,0);
  decal.dispose(); mesh.material.dispose();
});

test('initial city geometry stays within the triangle, vertex and batch budgets', () => {
  const world = new CityWorld(new THREE.Scene());
  try {
    let triangles=0, vertices=0, meshes=0;
    for (const block of world.blocks.values()) for (const mesh of block.children) {
      triangles += mesh.geometry.index.count/3;
      vertices += mesh.geometry.attributes.position.count;
      meshes++;
    }
    assert.equal(meshes,12);
    assert.ok(triangles<265000,`city triangle budget exceeded: ${triangles}`);
    assert.ok(vertices<530000,`city vertex budget exceeded: ${vertices}`);
  } finally { world.dispose(); }
});

function assertGroundedComponents(kind, options) {
  const {parts,surfaceHeight} = createCityGeometrySample(kind,options);
  const bounds = parts.map(part=>{
    part.computeBoundingBox();
    return part.boundingBox.clone().expandByScalar(0.0005);
  });
  // AABB overlap is deliberately a conservative connectivity test: an
  // isolated bounding box proves a gap, while an overlapping box is only
  // a potential contact. It is not a full triangle/solid intersection test.
  const parent=parts.map((_,i)=>i);
  function find(i) {
    while(parent[i]!==i) {parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  try {
    for(let i=0;i<parts.length;i++) for(let j=i+1;j<parts.length;j++) {
      if(bounds[i].intersectsBox(bounds[j])) parent[find(i)]=find(j);
    }
    const components=new Map();
    for(let i=0;i<parts.length;i++) {
      const key=find(i), p=parts[i].attributes.position;
      let min=components.get(key) ?? Infinity;
      for(let j=0;j<p.count;j++) min=Math.min(min,p.getY(j)+ROAD_GRADE*p.getZ(j));
      components.set(key,min);
    }
    for(const height of components.values()) {
      assert.ok(height<=surfaceHeight+0.02,
        `${kind} variant ${options.variant}, seed ${options.seed}, side ${options.side}: isolated component ${(height-surfaceHeight).toFixed(3)}m above support`);
    }
  } finally { for(const part of parts) part.dispose(); }
}

test('building variants have no isolated elevated primitive assemblies', () => {
  for(const seed of [42,431,8242026]) for(let variant=0;variant<26;variant++) for(const side of [-1,1]) {
    assertGroundedComponents('building',{seed,variant,side});
  }
});

test('scenery parts form grounded assemblies on either roadside', () => {
  for(const kind of ['palm','bench','bicycle','market','table','tree','planter','lamp','trash','hydrant']) {
    for(const side of [-1,1]) assertGroundedComponents(kind,{seed:42,variant:0,side});
  }
});


test('new architecture families have distinct silhouettes, stable geometry and safe footprints', () => {
  const signatures = new Set();
  const heights = [];
  for (let variant = 12; variant < 26; variant++) {
    const {parts} = createCityGeometrySample('building', {seed:42, variant, side:1});
    const repeat = createCityGeometrySample('building', {seed:42, variant, side:1});
    try {
      assert.ok(parts.length <= 120, `building ${variant} exceeds its primitive budget`);
      assert.equal(parts.length, repeat.parts.length);
      const bounds = new THREE.Box3();
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        part.computeBoundingBox();
        bounds.union(part.boundingBox);
        assert.deepEqual(part.attributes.position.array, repeat.parts[i].attributes.position.array);
        assert.ok(part.attributes.position.array.every(Number.isFinite));
        assert.ok(part.attributes.surface.array.every(Number.isFinite));
      }
      const roofHeight = bounds.max.y - groundHeight(18);
      heights.push(roofHeight);
      signatures.add(`${parts.length}:${roofHeight.toFixed(2)}`);
      assert.ok(bounds.min.x > 9.25 && bounds.max.x < 19.4, `building ${variant} crosses its lot`);
      assert.ok(bounds.min.z > 12.5 && bounds.max.z < 23.5, `building ${variant} crosses its lot`);
    } finally {
      for (const part of [...parts, ...repeat.parts]) part.dispose();
    }
  }
  assert.equal(signatures.size, 14, 'all fourteen building families must have distinct silhouettes');
  assert.ok(Math.max(...heights) - Math.min(...heights) > 4, 'skyline needs low and tall buildings');
});


test('all forty-four landscape layouts are grounded and fit their designated scenery zones', () => {
  const zones = [
    ['park',12,9.7,19.1], ['garden',8,21.9,30.5],
    ['coast',12,36.9,41.1], ['inland',12,-55,-43],
  ];
  for (const [kind,count,minX,maxX] of zones) {
    for (const seed of [42,431,8242026]) for(let variant=0;variant<count;variant++) {
      for(const side of kind==='park'||kind==='garden'?[-1,1]:[1]) {
        assertGroundedComponents(kind,{seed,variant,side});
        const {parts}=createCityGeometrySample(kind,{seed,variant,side});
        try {
          assert.ok(parts.length <= 60, `${kind} ${variant}: too many primitives`);
          for(const p of parts){
            p.computeBoundingBox();
            const bounds=p.boundingBox;
            const low=side===1?minX:-maxX,high=side===1?maxX:-minX;
            assert.ok(bounds.min.x >= low && bounds.max.x <= high, `${kind} ${variant}: X bounds`);
            assert.ok(bounds.min.z >= 12.5 && bounds.max.z <= 23.5, `${kind} ${variant}: Z bounds`);
            assert.ok(p.attributes.position.array.every(Number.isFinite));
            assert.ok(p.attributes.surface.array.every(Number.isFinite));
          }
        } finally {for(const p of parts)p.dispose();}
      }
    }
  }
});

test('all four lot-boundary styles form grounded assemblies', () => {
  for(const side of [-1,1])for(let variant=0;variant<4;variant++) {
    assertGroundedComponents('boundary',{seed:42,variant,side});
  }
});

test('every scenery layout occurs in the initial city pool and survives recycling', () => {
  const world = new CityWorld(new THREE.Scene());
  try {
    function coverage() {
      const result={park:new Set(),garden:new Set(),coast:new Set(),inland:new Set()};
      for(const block of world.blocks.values())for(const {zone,variant} of block.userData.landscapeSites) {
        result[zone].add(variant);
      }
      return Object.fromEntries(Object.entries(result).map(([zone,variants])=>[zone,[...variants].sort((a,b)=>a-b)]));
    }
    const expected={park:[0,1,2,3,4,5],garden:[0,1,2,3],coast:[0,1,2,3,4,5],inland:[0,1,2,3,4,5]};
    assert.deepEqual(coverage(),expected);
    world.update(123456);
    assert.deepEqual(coverage(),expected);
    world.update(0);
    assert.deepEqual(coverage(),expected);
  }finally {world.dispose();}
});

test('all ten neighbors have unique identities and remain within the walking envelope', () => {
  const names=new Set();
  for(let variant=0;variant<PEDESTRIAN_STYLES;variant++){
    const actor=createPedestrian(variant);
    try {
      names.add(actor.name);
      assert.equal(actor.userData.variant,variant);
      const bounds=new THREE.Box3().setFromObject(actor);
      assert.ok(bounds.min.x>=-.48 && bounds.max.x<=.48,actor.name);
      assert.ok(bounds.min.z>=-.42 && bounds.max.z<=.42,actor.name);
      assert.ok(bounds.min.y>=-.002 && bounds.max.y<=1.45,actor.name);
      assert.equal(actor.children.length,1,'one batched mesh per neighbor');
    }finally{actor.traverse(o=>{if(o.isMesh)o.geometry.dispose();});}
  }
  assert.equal(names.size,10);
});

test('six specimen tree species are grounded, distinct and keep the skating corridor clear', () => {
  const silhouettes=new Set();
  for(const seed of [42,431,8242026])for(let variant=0;variant<6;variant++)for(const side of [-1,1]){
    assertGroundedComponents('specimen',{seed,variant,side});
    const {parts}=createCityGeometrySample('specimen',{seed,variant,side});
    try{
      const bounds=new THREE.Box3();
      for(const part of parts){
        part.computeBoundingBox();
        bounds.union(part.boundingBox);
        assert.ok(part.attributes.position.array.every(Number.isFinite));
        assert.ok(part.attributes.surface.array.every(Number.isFinite));
        const pos=part.attributes.position;
        for(let i=0;i<pos.count;i++){
          const x=Math.abs(pos.getX(i)),y=pos.getY(i)-groundHeight(pos.getZ(i));
          assert.ok(x>6.5,'tree entered skating lane');
          if(x<7.89)assert.ok(y>1.75,'crown entered walking envelope');
        }
      }
      if(seed===42 && side===1)silhouettes.add((bounds.max.y-bounds.min.y).toFixed(2)+':'+(bounds.max.x-bounds.min.x).toFixed(2));
    }finally{for(const part of parts)part.dispose();}
  }
  assert.equal(silhouettes.size,6);
});

test('alternate city bank doubles the route cycle without adding active meshes or regenerating geometry', () => {
  const scene=new THREE.Scene(),world=new CityWorld(scene,{layoutCycles:2});
  const all=new Set();
  const initial=new Map([...world.blocks].map(([index,group])=>[index,{
    group,geometries:group.children.map(mesh=>mesh.geometry),
  }]));
  const disposal=new Map();
  try {
    for(const banks of world.layoutBanks.values()) {
      assert.equal(banks.length,2);
      for(const bank of banks)for(const geometry of bank.geometries)all.add(geometry);
    }
    assert.equal(all.size,24,'twelve block templates, two meshes each');
    for(const geometry of all){
      disposal.set(geometry,0);
      geometry.addEventListener('dispose',()=>disposal.set(geometry,disposal.get(geometry)+1));
    }
    const count=initial.size;
    world.update(count*CITY_BLOCK_LENGTH);
    assert.equal(scene.children.length,6);
    let vertices=0,triangles=0,meshes=0;
    for(const [index,group] of world.blocks) {
      const start=initial.get(index-count);
      assert.equal(group,start.group);
      assert.equal(group.userData.layoutVariant,1);
      assert.equal(group.children.length,2);
      group.children.forEach((mesh,i)=>{
        assert.notEqual(mesh.geometry,start.geometries[i]);
        assert.ok(all.has(mesh.geometry));
        triangles+=mesh.geometry.index.count/3;
        vertices+=mesh.geometry.attributes.position.count;
        meshes++;
        checkTriangles(mesh.geometry,'alternate city bank');
        if(!mesh.castShadow)return;
        const p=mesh.geometry.attributes.position,indices=mesh.geometry.index;
        const corridors=[
          {minX:0,maxX:6.5,minY:.20,maxY:Infinity},
          {minX:6.77,maxX:7.89,minY:.325,maxY:1.75},
          {minX:32.53,maxX:34.87,minY:.13,maxY:1.95},
        ];
        for(let t=0;t<indices.count;t+=3){
          let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
          for(let k=0;k<3;k++){
            const id=indices.getX(t+k),x=Math.abs(p.getX(id)),y=p.getY(id)-groundHeight(p.getZ(id));
            minX=Math.min(minX,x);maxX=Math.max(maxX,x);
            minY=Math.min(minY,y);maxY=Math.max(maxY,y);
          }
          for(const q of corridors)assert.ok(maxX<=q.minX||minX>=q.maxX||maxY<=q.minY||minY>=q.maxY,
            'alternate bank corridor obstruction');
        }
      });
    }
    assert.equal(meshes,12);
    assert.ok(triangles<265000 && vertices<530000,'alternate bank geometry budget');
    assert.ok(Math.abs(rayHeight(scene,2.7,count*CITY_BLOCK_LENGTH+18)-groundHeight(count*CITY_BLOCK_LENGTH+18)-ROAD_SURFACE_HEIGHT)<.02);
    for(const z of [count*CITY_BLOCK_LENGTH+18,count*CITY_BLOCK_LENGTH+35.99]){
      const ocean=rayHeight(scene,55,z)-groundHeight(z);
      assert.ok(ocean>-.65&&ocean<-.55,'alternate bank obstructs offshore sea');
    }
    world.update(count*2*CITY_BLOCK_LENGTH);
    for(const [index,group] of world.blocks) {
      const start=initial.get(index-count*2);
      assert.equal(group,start.group);
      assert.equal(group.userData.layoutVariant,0);
      group.children.forEach((mesh,i)=>assert.equal(mesh.geometry,start.geometries[i]));
    }
    world.update(-100000);
    assert.equal(scene.children.length,6);
    for(const group of world.blocks.values())for(const mesh of group.children)assert.ok(all.has(mesh.geometry));
    world.update(0);
    for(const [index,group] of world.blocks) {
      assert.equal(group,initial.get(index).group);
      group.children.forEach((mesh,i)=>assert.equal(mesh.geometry,initial.get(index).geometries[i]));
    }
  }finally{world.dispose();}
  assert.equal(scene.children.length,0);
  for(const count of disposal.values())assert.equal(count,1,'release both banks once');
});

test('twelve shoreline destinations and six neighborhood props are grounded and safely bounded', () => {
  for(const seed of [42,431,8242026])for(let variant=0;variant<12;variant++){
    for(const kind of variant<6?['shore','streetProp']:['shore'])for(const side of kind==='shore'?[1]:[-1,1]){
      assertGroundedComponents(kind,{seed,variant,side});
      const {parts}=createCityGeometrySample(kind,{seed,variant,side});
      try{
        assert.ok(parts.length<=70,kind);
        for(const p of parts){
          p.computeBoundingBox();
          const bounds=p.boundingBox;
          assert.ok(p.attributes.position.array.every(Number.isFinite));
          assert.ok(p.attributes.surface.array.every(Number.isFinite));
          const [low,high]=kind==='shore'?[41,53]:side===1?[20,21.6]:[-21.6,-20];
          assert.ok(bounds.min.x>=low-1e-5&&bounds.max.x<=high+1e-5,kind+' crosses its zone');
          assert.ok(bounds.min.z>=13&&bounds.max.z<=23,kind+' crosses its lot');
        }
      }finally{parts.forEach(p=>p.dispose());}
    }
  }
});

test('harbor fleet has five bounded craft, deterministic recycling and reduced motion support', () => {
  const scene=new THREE.Scene(),harbor=new HarborTraffic(scene);
  const geometryIds=new Set(),names=new Set();
  function snapshot(){
    return harbor.craft.map(root=>[...root.position.toArray(),...root.rotation.toArray().slice(0,3),
      root.userData.craft.position.y,root.userData.craft.rotation.x,root.userData.craft.rotation.z]);
  }
  try{
    assert.equal(harbor.craft.length,5);
    for(const root of harbor.craft){
      names.add(root.name);
      assert.equal(root.children.length,2);
      root.traverse(o=>{
        if(!o.isMesh)return;
        geometryIds.add(o.geometry.id);
        assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
        assert.ok(o.geometry.attributes.normal.array.every(Number.isFinite));
        assert.ok(o.geometry.attributes.surface.array.every(Number.isFinite));
        checkTriangles(o.geometry,root.name);
      });
    }
    assert.equal(names.size,5);
    const initial=snapshot();
    harbor.update(.1,0,true);
    assert.notDeepEqual(snapshot(),initial);
    const paused=snapshot();
    harbor.update(0,0,true);
    assert.deepEqual(snapshot(),paused);
    harbor.update(.25,0,false);
    assert.deepEqual(snapshot(),paused);
    assert.ok(harbor.craft.every(root=>!root.userData.wake.visible));
    for(const z of [0,50,123456,-10000,0]){
      for(let i=0;i<5;i++)harbor.update(.25,z,true);
      const bounds=harbor.craft.map((root,i)=>{
        assert.ok(root.position.z>=z+HARBOR_BOUNDS[0]&&root.position.z<z+HARBOR_BOUNDS[1]);
        assert.ok(Math.abs(root.position.x-HARBOR_ROUTES[i].x)<=.15);
        assert.ok(Math.abs(root.position.y-groundHeight(root.position.z)-HARBOR_WATER_HEIGHT)<1e-8);
        root.traverse(o=>{if(o.isMesh)assert.ok(geometryIds.has(o.geometry.id));});
        const box=new THREE.Box3().setFromObject(root,true);
        assert.ok(box.min.x>53&&box.max.x<69.55,root.name+' strays outside sea lane');
        return box;
      });
      for(let i=1;i<bounds.length;i++)assert.ok(bounds[i-1].max.x<bounds[i].min.x,'shipping lanes overlap');
    }
    harbor.reset();
    assert.deepEqual(snapshot(),initial);
  }finally{
    for(const root of harbor.craft)root.traverse(o=>{if(o.isMesh)o.geometry.dispose();});
  }
});


test('mixed district tours create sixteen deterministic arrangements with the original mesh pool',()=>{
  const scene=new THREE.Scene(), world=new CityWorld(scene,{layoutCycles:2,mixDistricts:true});
  try{
    const initial=new Map([...world.blocks].map(([i,g])=>[i,{group:g,geometry:g.children.map(m=>m.geometry)}]));
    const count=initial.size, span=count*CITY_BLOCK_LENGTH;
    const seen=new Set();
    assert.equal(DISTRICT_TOUR_MASKS.length,16);
    for(let turn=0;turn<16;turn++){
      world.update(turn*span);
      const signature=[...world.blocks].sort((a,b)=>a[0]-b[0]).map(([i,g])=>{
        const origin=i-turn*count;
        const slot=((i%count)+count)%count;
        const variant=districtBankForTurn(turn,slot);
        assert.equal(g,initial.get(origin).group);
        assert.equal(g.userData.layoutVariant,variant);
        assert.equal(g.children.length,2);
        g.children.forEach((m,j)=>assert.equal(m.geometry,world.layoutBanks.get(g)[variant].geometries[j]));
        return variant;
      }).join('');
      assert.ok(!seen.has(signature),'district arrangement repeated early');
      seen.add(signature);
      assert.equal(scene.children.length,6);
      assert.equal([...world.blocks.values()].reduce((s,g)=>s+g.children.length,0),12);
      const triangles=[...world.blocks.values()].flatMap(g=>g.children).reduce((s,m)=>s+m.geometry.index.count/3,0);
      assert.ok(triangles<265000,'mixed district triangle budget');
    }
    assert.equal(seen.size,16);
    world.update(16*span);
    for(const [i,g] of world.blocks)assert.equal(g.userData.layoutVariant,0);
    world.update(-19*span+CITY_BLOCK_LENGTH*.7);
    for(const [i,g] of world.blocks){
      const slot=((i%count)+count)%count;
      const turn=Math.floor((i-g.userData.originalBlockIndex)/count);
      assert.equal(g.userData.layoutVariant,districtBankForTurn(turn,slot));
    }
    world.update(0);
    for(const [i,g] of world.blocks){
      assert.equal(g,initial.get(i).group);
      g.children.forEach((m,j)=>assert.equal(m.geometry,initial.get(i).geometry[j]));
    }
  }finally{world.dispose();}
});

test('harbor weather increases chop smoothly and keeps every craft inside its offshore lane',()=>{
  const harbor=new HarborTraffic(new THREE.Scene());
  try{
    const calm={wind:.35,rain:0},rough={wind:1.35,rain:1};
    harbor.update(.25,0,true,rough);
    assert.ok(harbor.chop>0&&harbor.chop<1);
    for(let i=0;i<80;i++){
      harbor.update(.25,i*8,true,rough);
      const bounds=harbor.craft.map(g=>new THREE.Box3().setFromObject(g,true));
      for(let j=0;j<bounds.length;j++){
        assert.ok(bounds[j].min.x>53&&bounds[j].max.x<69.55);
        if(j)assert.ok(bounds[j-1].max.x<bounds[j].min.x,'rough weather shipping lanes overlap');
        const wake=harbor.craft[j].userData.wake;
        assert.ok(wake.scale.x>0&&wake.scale.x<=1.000001);
        assert.ok(wake.scale.z>0&&wake.scale.z<=1.000001);
      }
    }
    const chop=harbor.chop, time=harbor.elapsed;
    assert.ok(chop>.95&&chop<=1);
    harbor.update(.25,640,false,calm);
    assert.equal(harbor.chop,chop);
    assert.equal(harbor.elapsed,time);
    assert.ok(harbor.craft.every(g=>!g.userData.wake.visible));
    harbor.update(.25,640,true,calm);
    assert.ok(harbor.chop<chop&&harbor.chop>0);
    harbor.reset();
    assert.equal(harbor.chop,0);
  }finally{
    for(const root of harbor.craft)root.traverse(o=>{if(o.isMesh)o.geometry.dispose();});
  }
});


test('park and harbor landmarks are grounded, distinct and stay in their reserved scenery strips',()=>{
  for(const [kind,minX,maxX,minZ,maxZ] of [
    ['landmark-inland',-57.55,-55.15,16.30,19.70],
    ['landmark-coast',46.65,51.35,15.9,20.1],
  ]){
    const signatures=new Set();
    for(let variant=0;variant<6;variant++){
      assertGroundedComponents(kind,{seed:42,variant});
      const {parts}=createCityGeometrySample(kind,{variant});
      const again=createCityGeometrySample(kind,{variant});
      try{
        assert.ok(parts.length<90,kind+' primitive budget');
        const heights=[];
        for(let i=0;i<parts.length;i++){
          const part=parts[i];part.computeBoundingBox();
          const a=part.boundingBox;
          assert.ok(a.min.x>=minX&&a.max.x<=maxX,kind+' X bounds');
          assert.ok(a.min.z>=minZ&&a.max.z<=maxZ,kind+' Z bounds');
          checkTriangles(part,kind);
          assert.deepEqual(part.attributes.position.array,again.parts[i].attributes.position.array);
          heights.push([a.min.y.toFixed(3),a.max.y.toFixed(3)]);
        }
        signatures.add(JSON.stringify(heights));
      }finally{for(const part of [...parts,...again.parts])part.dispose();}
    }
    assert.equal(signatures.size,6,kind+' silhouettes');
  }
});

test('district mosaic plaques have six distinct inscriptions and stay flush with their stone supports',()=>{
  const signatures=new Set();
  for(let variant=0;variant<6;variant++){
    const {parts}=createCityGeometrySample('district-plaque',{variant});
    try{
      assert.ok(parts.length<75);
      signatures.add(parts.slice(1).map(p=>Array.from(p.attributes.position.array).join(',')).join(';'));
      for(const p of parts){
        p.computeBoundingBox();
        const a=p.boundingBox;
        assert.ok(a.min.x>=-57.36&&a.max.x<=-55.34);
        assert.ok(a.min.z>=16.30&&a.max.z<=19.70);
        checkTriangles(p,'district plaque');
        for(let i=0;i<p.attributes.position.count;i++){
          const y=p.attributes.position.getY(i)-groundHeight(p.attributes.position.getZ(i));
          assert.ok(y>=.089&&y<=.276,'plaque height');
        }
      }
    }finally{parts.forEach(p=>p.dispose());}
  }
  assert.equal(signatures.size,6);
});
