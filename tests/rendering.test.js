import { carYaw } from '../src/collision.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WebGLMaterials } from 'three/src/renderers/webgl/WebGLMaterials.js';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { SURFACE_TYPES, createSurfaceMaterial, setSurfaceEnvironment, setSurfaceSky } from '../src/materials.js';
import { NightLights } from '../src/night-lights.js';
import { CityWorld } from '../src/world.js';
import { createCar, createCoin, createDog, createPedestrian, createRamp, createSkater } from '../src/actors.js';
import { groundHeight, ROAD_ANGLE, ROAD_SURFACE_HEIGHT } from '../src/geometry.js';
import { createContactTexture, createSkyTexture, SUN_DIRECTION, qualityPreset, skyBlendForEnvironment, orientSkyToLight } from '../src/lighting.js';

function disposeGeometry(root) {
  root.traverse(object => object.geometry?.dispose());
}

function surfaceAt(root, x, z) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, groundHeight(z) + 30, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(root, true)[0];
  assert.ok(hit, `no surface at ${x}, ${z}`);
  return hit.object.geometry.attributes.surface.getX(hit.face.a);
}

test('world and actor batching preserves complete, physically valid surface data', () => {
  const world = new CityWorld(new THREE.Scene());
  const actors = [createSkater(), createRamp(), createCoin(), createDog(),
    ...Array.from({ length: 4 }, (_, i) => createPedestrian(i)),
    ...Array.from({ length: 4 }, (_, i) => createCar('#e9b95e', i))];
  const kinds = new Set(Object.values(SURFACE_TYPES));
  try {
    for (const root of [...world.blocks.values(), ...actors]) root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const { position, surface } = mesh.geometry.attributes;
      assert.ok(surface, `${root.name}: missing merged surface attributes`);
      assert.equal(surface.itemSize, 4);
      assert.equal(surface.count, position.count);
      for (let i = 0; i < surface.count; i++) {
        assert.ok(kinds.has(surface.getX(i)), `${root.name}: invalid surface kind`);
        assert.ok(surface.getY(i) >= 0 && surface.getY(i) <= 1, `${root.name}: invalid roughness`);
        assert.ok(surface.getZ(i) >= 0 && surface.getZ(i) <= 1, `${root.name}: invalid metalness`);
        assert.ok(Number.isFinite(surface.getW(i)) && surface.getW(i) >= 0, `${root.name}: invalid detail strength`);
      }
      // Interpolating discrete material IDs across a triangle produces an
      // unrelated material between its corners. Every primitive must retain
      // a single kind even after hundreds of colored voxels are merged.
      const indices = mesh.geometry.index;
      for (let i = 0; i < indices.count; i += 3) {
        const a = surface.getX(indices.getX(i));
        assert.equal(surface.getX(indices.getX(i + 1)), a);
        assert.equal(surface.getX(indices.getX(i + 2)), a);
      }
    });
  } finally {
    world.dispose();
    actors.forEach(disposeGeometry);
  }
});

test('street, pavement and sea keep their material identity after distant recycling', () => {
  const scene = new THREE.Scene();
  const world = new CityWorld(scene, { behind: 0, ahead: 1 });
  try {
    for (const z of [18, 360018, 18]) {
      world.update(z);
      assert.equal(surfaceAt(scene, 2.7, z), SURFACE_TYPES.asphalt, 'road must remain asphalt');
      assert.equal(surfaceAt(scene, 7.5, z), SURFACE_TYPES.concrete, 'walkway must remain concrete');
      assert.equal(surfaceAt(scene, 55, z), SURFACE_TYPES.water, 'sea must remain water');
    }
  } finally {
    world.dispose();
  }
});

test('each single-batch car separates glass, paint, rubber and metal responses', () => {
  for (let variant = 0; variant < 4; variant++) {
    const car = createCar('#87aaa7', variant);
    try {
      assert.equal(car.children.length, 1, 'material detail must not multiply vehicle draw calls');
      const mesh = car.children[0];
      const attribute = mesh.geometry.attributes.surface;
      const values = new Map();
      for (let i = 0; i < attribute.count; i++) {
        const kind = attribute.getX(i);
        if (!values.has(kind)) values.set(kind, []);
        values.get(kind).push([attribute.getY(i), attribute.getZ(i)]);
      }
      for (const kind of ['glass', 'paint', 'rubber', 'metal']) {
        assert.ok(values.has(SURFACE_TYPES[kind]), `${car.name}: missing ${kind}`);
      }
      const maximumGlassRoughness = Math.max(...values.get(SURFACE_TYPES.glass).map(value => value[0]));
      const minimumRubberRoughness = Math.min(...values.get(SURFACE_TYPES.rubber).map(value => value[0]));
      assert.ok(maximumGlassRoughness < minimumRubberRoughness, 'glass and tires must respond differently to light');
      assert.ok(values.get(SURFACE_TYPES.metal).every(value => value[1] > 0.5), 'metal trim must retain metallic response');
      assert.equal(mesh.material.transparent, false, 'opaque glazing keeps vehicle sorting stable');
    } finally {
      disposeGeometry(car);
    }
  }
});

test('generated HDR sky aligns its brightest reflection with the directional sun', () => {
  const texture = createSkyTexture();
  try {
    const { data, width, height } = texture.image;
    assert.equal(texture.mapping, THREE.EquirectangularReflectionMapping);
    assert.equal(texture.colorSpace, THREE.LinearSRGBColorSpace);
    let brightest = -Infinity, brightPixel = -1;
    for (let i = 0; i < data.length; i += 4) {
      assert.ok(Number.isFinite(data[i]) && Number.isFinite(data[i + 1]) && Number.isFinite(data[i + 2]));
      const luminance = data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722;
      if (luminance > brightest) { brightest = luminance; brightPixel = i / 4; }
    }
    assert.ok(brightest > 1, 'reflection source must retain HDR highlight energy');
    // Inverse of Three.js equirectUv(), not an arbitrary texture-space peak.
    const u = (brightPixel % width + .5) / width;
    const v = (Math.floor(brightPixel / width) + .5) / height;
    const longitude = (u - .5) * Math.PI * 2, latitude = (v - .5) * Math.PI;
    const direction = new THREE.Vector3(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
    assert.ok(direction.dot(SUN_DIRECTION) > .998, 'reflection glint and direct sun disagree');
  } finally {
    texture.dispose();
  }
});

test('contact shadow fades to transparent before the edge of its quad', () => {
  const texture = createContactTexture();
  try {
    const { data, width, height } = texture.image;
    const alpha = (x, y) => data[(y * width + x) * 4 + 3];
    assert.ok(alpha(Math.floor(width / 2), Math.floor(height / 2)) > 220);
    for (let x = 0; x < width; x++) {
      assert.equal(alpha(x, 0), 0);
      assert.equal(alpha(x, height - 1), 0);
    }
    for (let y = 0; y < height; y++) {
      assert.equal(alpha(0, y), 0);
      assert.equal(alpha(width - 1, y), 0);
    }
  } finally {
    texture.dispose();
  }
});

test('rendering tiers reduce costly work monotonically with a safe unknown-tier fallback', () => {
  const high = qualityPreset('high'), balanced = qualityPreset('balanced'), performance = qualityPreset('performance');
  assert.ok(high.pixelRatio >= balanced.pixelRatio && balanced.pixelRatio >= performance.pixelRatio);
  assert.ok(high.shadows > balanced.shadows && balanced.shadows > performance.shadows);
  assert.ok(high.aoScale > balanced.aoScale && balanced.aoScale > performance.aoScale);
  assert.equal(performance.aoScale, 0);
  assert.equal(performance.bloom, false);
  assert.equal(qualityPreset('unknown'), balanced);
});

test('environment transitions update shared uniforms without replacing materials or shaders', () => {
  const road = createSurfaceMaterial('asphalt', {worldSpace: true});
  const city = createSurfaceMaterial('mixed', {worldSpace: true, vertexColors: true});
  const compile = material => {
    const shader = {uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);
    return shader;
  };
  const roadShader = compile(road), cityShader = compile(city);
  const programKey = city.customProgramCacheKey(), version = city.version;
  try {
    assert.equal(roadShader.uniforms.surfaceWeather, cityShader.uniforms.surfaceWeather);
    assert.equal(roadShader.uniforms.surfaceSeasons, cityShader.uniforms.surfaceSeasons);
    setSurfaceEnvironment({wetness: .6, snow: .3, night: .8, season: 'autumn'});
    assert.deepEqual(roadShader.uniforms.surfaceWeather.value.toArray(), [.6, .3, .8]);
    assert.deepEqual(cityShader.uniforms.surfaceSeasons.value.toArray(), [0, 0, 1, 0]);
    setSurfaceEnvironment({seasonWeights: [.5, 0, .5, 1]});
    assert.deepEqual(cityShader.uniforms.surfaceSeasons.value.toArray(), [.25, 0, .25, .5]);
    setSurfaceEnvironment({wetness: Infinity, snow: 3, night: -1, season: 'invalid'});
    assert.deepEqual(roadShader.uniforms.surfaceWeather.value.toArray(), [0, 1, 0]);
    assert.deepEqual(cityShader.uniforms.surfaceSeasons.value.toArray(), [0, 1, 0, 0]);
    assert.equal(city.version, version, 'weather changes must not trigger shader recompilation');
    assert.equal(city.customProgramCacheKey(), programKey);
    assert.equal(roadShader.uniforms.surfaceNoise.value, cityShader.uniforms.surfaceNoise.value,
      'seasonal detail must retain one shared texture');
  } finally {
    setSurfaceEnvironment();
    road.dispose(); city.dispose();
  }
});

test('night lighting distinguishes architectural windows, solar glass and street lamps in the same batches', () => {
  const world = new CityWorld(new THREE.Scene());
  try {
    const found = new Set();
    for (const block of world.blocks.values()) for (const mesh of block.children) {
      for (const id of mesh.geometry.attributes.surface.array.filter((_, i) => i % 4 === 0)) found.add(id);
    }
    assert.ok(found.has(SURFACE_TYPES.window), 'windows need their own lit surface semantic');
    assert.ok(found.has(SURFACE_TYPES.glass), 'solar glass should remain reflective instead of emitting light');
    assert.ok(found.has(SURFACE_TYPES.lamp), 'street lamps need their own emissive surface semantic');
    assert.equal([...world.blocks.values()].reduce((count, block) => count + block.children.length, 0), 12);
  } finally { world.dispose(); }
});

test('both diffuse and glossy IBL blend cached skies through shared uniforms', () => {
  const materials = [createSurfaceMaterial('asphalt'),createSurfaceMaterial('mixed',{vertexColors:true})];
  const shaders = materials.map(material=>{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);return shader;
  });
  const texture = new THREE.Texture(), version=materials[0].version;
  try {
    assert.equal(shaders[0].uniforms.surfaceSkySecondary,shaders[1].uniforms.surfaceSkySecondary);
    assert.equal(shaders[0].uniforms.surfaceSkyBlend,shaders[1].uniforms.surfaceSkyBlend);
    setSurfaceSky(texture,.4);
    assert.equal(shaders[0].uniforms.surfaceSkySecondary.value,texture);
    assert.equal(shaders[1].uniforms.surfaceSkyBlend.value,.4);
    for(const shader of shaders){
      assert.match(shader.fragmentShader,/sampleSurfaceSky\( envMapRotation \* worldNormal, 1\.0 \)/);
      assert.match(shader.fragmentShader,/sampleSurfaceSky\( envMapRotation \* reflectVec, roughness \)/);
      assert.match(shader.fragmentShader,/textureCubeUV\(surfaceSkySecondary, direction, roughness\)/);
    }
    setSurfaceSky(texture,Infinity);
    assert.equal(shaders[0].uniforms.surfaceSkyBlend.value,0);
    setSurfaceSky(null,.5);
    assert.equal(shaders[0].uniforms.surfaceSkyBlend.value,0);
    assert.equal(materials[0].version,version,'sky blending must not recompile materials');
  } finally { setSurfaceSky(null);texture.dispose();materials.forEach(material=>material.dispose()); }
});

test('cached sky weights stay continuous across sunset and nighttime handoffs', () => {
  const weights = height=>{
    const sky=skyBlendForEnvironment({sunHeight:height,night:1-THREE.MathUtils.smoothstep(height,-.18,.12)});
    const result={day:0,sunset:0,night:0};
    result[sky.from]+=1-sky.blend;result[sky.to]+=sky.blend;
    return result;
  };
  assert.deepEqual(weights(1),{day:1,sunset:0,night:0});
  assert.deepEqual(weights(.12),{day:0,sunset:1,night:0});
  assert.deepEqual(weights(-1),{day:0,sunset:0,night:1});
  for(const boundary of [.45,.12,-.18]){
    const before=weights(boundary-1e-5),after=weights(boundary+1e-5);
    for(const phase of ['day','sunset','night'])assert.ok(Math.abs(before[phase]-after[phase])<1e-6,`${phase} jumps at ${boundary}`);
  }
});

test('the actual r180 PMREM uniform transform aligns reflections with the moving light', () => {
  const material=new THREE.MeshStandardMaterial(),texture=new THREE.Texture();
  texture.isRenderTargetTexture=true;
  const properties=WebGLProperties(),rotation=new THREE.Euler(),quaternion=new THREE.Quaternion();
  const uniforms=THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms);
  Object.assign(properties.get(material),{envMap:texture,envMapRotation:rotation});
  const engine=WebGLMaterials({},properties);
  try {
    for(const hour of [0,6,9,13,15.5,18,23]){
      const angle=(hour-6)/12*Math.PI;
      const direction=new THREE.Vector3(Math.cos(angle)*.8,Math.max(.25,Math.sin(angle)),.43).normalize();
      orientSkyToLight(rotation,direction,quaternion);
      engine.refreshMaterialUniforms(uniforms,material,1,1);
      const sampled=direction.clone().applyMatrix3(uniforms.envMapRotation.value);
      assert.ok(sampled.distanceTo(SUN_DIRECTION)<1e-12,`misaligned HDR disc at ${hour}:00`);
    }
  } finally { material.dispose();texture.dispose();properties.dispose(); }
});

test('night lights disappear from the performance shader budget and brake lamps stay on the pitched car', () => {
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const world={getStreetLights:()=>Array.from({length:8},(_,i)=>({x:i%2?7.57:-7.57,y:3.75,z:i*8}))};
  const cars=[{type:'car',x:3.25,z:24,direction:1,braking:true},{type:'car',x:-3.25,z:32,direction:-1,braking:true}];
  try {
    lights.update({night:0,fog:.035},world,cars,24,'balanced');
    assert.ok(lights.points.every(light=>!light.visible));
    assert.ok(!lights.pools.visible&&!lights.beams.visible);
    assert.equal(lights.brakes.count,4,'braking feedback should remain visible during daytime');
    lights.update({night:1},world,cars,24,'balanced');
    assert.equal(lights.points.filter(light=>light.visible).length,4);
    assert.ok(lights.pools.visible&&lights.beams.visible);
    lights.update({night:1},world,cars,24,'performance');
    assert.equal(lights.points.filter(light=>light.visible).length,0,'intensity zero does not remove a light from the shader');
    const matrix=new THREE.Matrix4();
    for(let i=0;i<cars.length;i++)for(let sideIndex=0;sideIndex<2;sideIndex++){
      const car=cars[i],side=sideIndex?1:-1;
      lights.brakes.getMatrixAt(i*2+sideIndex,matrix);
      const center=new THREE.Vector3().setFromMatrixPosition(matrix);
      const expected=new THREE.Vector3(side*.67,.74,-1.742).applyEuler(new THREE.Euler(ROAD_ANGLE,car.direction<0?Math.PI:0,0));
      expected.add(new THREE.Vector3(car.x,groundHeight(car.z)+ROAD_SURFACE_HEIGHT,car.z));
      assert.ok(center.distanceTo(expected)<2e-6,'brake light detached from its actual lens transform');
    }
  } finally { lights.dispose(); }
  assert.equal(scene.children.length,0);
});

test('paired headlight beams follow both traffic directions and braking is brighter than tail lights',()=>{
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const cars=[{type:'car',x:3.25,z:24,direction:1,braking:true},{type:'car',x:-3.25,z:32,direction:-1,braking:false}];
  try {
    lights.update({night:1}, {getStreetLights:()=>[]},cars,24,'balanced');
    assert.equal(lights.beams.count,4);
    assert.equal(lights.brakes.count,4);
    const matrix=new THREE.Matrix4();
    for(let i=0;i<cars.length;i++){
      for(let j=0;j<2;j++){
        lights.beams.getMatrixAt(i*2+j,matrix);
        const center=new THREE.Vector3().setFromMatrixPosition(matrix);
        const car=cars[i],side=j===0?-1:1;
        assert.ok(Math.abs(center.x-(car.x+side*.67))<2e-6);
        assert.ok(Math.abs(center.z-(car.z+car.direction*6.15))<3e-6);
      }
    }
    const bright=new THREE.Color(),dim=new THREE.Color();
    lights.brakes.getColorAt(0,bright);lights.brakes.getColorAt(2,dim);
    assert.ok(bright.r>dim.r&&bright.g>dim.g);
    lights.update({night:0}, {getStreetLights:()=>[]},cars,24,'balanced');
    assert.equal(lights.beams.count,0);
    assert.equal(lights.brakes.count,2);
    const many=Array.from({length:40},(_,i)=>({...cars[i%2],z:24+i}));
    lights.update({night:1}, {getStreetLights:()=>[]},many,24,'balanced');
    assert.equal(lights.beams.count,48);
    assert.ok(lights.brakes.count<=48);
  }finally{lights.dispose();}
});

test('brake lamps, headlights and turn indicators rotate with autonomous steering and blink while signalling',()=>{
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const car={type:'car',x:1.6,z:24,direction:1,braking:true,driver:{yaw:-.14,signal:-1}};
  const world={getStreetLights:()=>[]};
  try{
    lights.update({night:1},world,[car],24,'balanced',.1);
    assert.equal(lights.beams.count,2);
    assert.equal(lights.brakes.count,4);
    const matrix=new THREE.Matrix4(),yaw=carYaw(car);
    for(let i=0;i<2;i++){
      const side=i===0?-1:1;
      lights.beams.getMatrixAt(i,matrix);
      const center=new THREE.Vector3().setFromMatrixPosition(matrix);
      assert.ok(Math.abs(center.x-(car.x+side*.67*Math.cos(yaw)+6.15*Math.sin(yaw)))<3e-6);
      assert.ok(Math.abs(center.z-(car.z+6.15*Math.cos(yaw)-side*.67*Math.sin(yaw)))<3e-6);
      lights.brakes.getMatrixAt(i,matrix);
      const lens=new THREE.Vector3().setFromMatrixPosition(matrix);
      const expected=new THREE.Vector3(side*.67,.74,-1.742).applyEuler(new THREE.Euler(ROAD_ANGLE,yaw,0));
      expected.add(new THREE.Vector3(car.x,groundHeight(car.z)+ROAD_SURFACE_HEIGHT,car.z));
      assert.ok(lens.distanceTo(expected)<3e-6);
    }
    lights.brakes.getColorAt(2,new THREE.Color()); // amber instances follow brake lamps
    const amber=new THREE.Color();lights.brakes.getColorAt(2,amber);
    assert.ok(amber.r>amber.g&&amber.g>amber.b);
    lights.update({night:1},world,[car],24,'balanced',.52);
    assert.equal(lights.brakes.count,2,'indicator off phase');
    lights.update({night:1},world,[car],24,'balanced',0);
    assert.equal(lights.brakes.count,2,'paused signal phase');
    lights.update({night:1},world,[car],24,'balanced',.50);
    assert.equal(lights.brakes.count,4,'indicator on phase');
    car.driver.signal=0;
    lights.update({night:1},world,[car],24,'balanced',0);
    assert.equal(lights.brakes.count,2,'signal clears on completing manoeuvre');
  }finally{lights.dispose();}
});
