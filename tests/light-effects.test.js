import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NightLights, NIGHT_LIGHT_BUDGET } from '../src/night-lights.js';
import { WeatherEffects } from '../src/weather.js';
import { ParticleSystem } from '../src/actors.js';
import { groundHeight, ROAD_SURFACE_HEIGHT } from '../src/geometry.js';

test('night glow and wet reflections stay within fixed buffers across a long run', () => {
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const world={getStreetLights:z=>Array.from({length:120},(_,i)=>({
    x:i%2?7.57:-7.57,y:groundHeight(z+i*.5)+3.75,z:z+i*.5,
  }))};
  const buffers=[lights.halos.instanceMatrix,lights.reflections.instanceMatrix];
  const resources=scene.children.length;
  try {
    for(const playerZ of [0,36000,360000,0]){
      const cars=Array.from({length:120},(_,i)=>({type:'car',x:i%2?3.25:-3.25,
        z:playerZ+i*.5,direction:i%2?1:-1,braking:true}));
      lights.update({night:1,wetness:1,rain:1,fog:.3},world,cars,playerZ,'high');
      assert.equal(lights.halos.count,NIGHT_LIGHT_BUDGET.halos);
      assert.equal(lights.reflections.count,NIGHT_LIGHT_BUDGET.reflections);
      assert.equal(scene.children.length,resources,'recycling must not allocate additional light meshes');
      assert.equal(lights.halos.instanceMatrix,buffers[0]);
      assert.equal(lights.reflections.instanceMatrix,buffers[1]);
      for(const mesh of [lights.halos,lights.reflections]){
        assert.ok(mesh.visible);
        assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
        assert.ok(mesh.instanceColor.array.every(Number.isFinite));
        assert.equal(mesh.material.depthTest,true,'light spill must be occluded by buildings');
        assert.equal(mesh.material.depthWrite,false,'transparent light must not occlude the scene');
        assert.ok(lights.overlays.includes(mesh),'transparent light must be excluded from SSAO');
      }
    }
  } finally {lights.dispose();}
  assert.equal(scene.children.length,0);
});

test('changing lighting and quality clears stale halos and road reflections immediately', () => {
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const world={getStreetLights:()=>[{x:7.57,y:3.75,z:0}]};
  const cars=[{type:'car',x:3.25,z:12,direction:1,braking:true}];
  try {
    lights.update({night:1,wetness:1},world,cars,0,'balanced');
    assert.equal(lights.halos.count,5,'lamp and both pairs of vehicle lenses should glow');
    assert.equal(lights.reflections.count,3);
    const matrix=new THREE.Matrix4(),position=new THREE.Vector3();
    for(let i=0;i<lights.reflections.count;i++){
      lights.reflections.getMatrixAt(i,matrix);position.setFromMatrixPosition(matrix);
      assert.ok(Math.abs(position.y-groundHeight(position.z)-ROAD_SURFACE_HEIGHT-.018)<1e-6,
        'wet highlights must remain attached to the pitched asphalt');
    }
    lights.update({night:1,wetness:1},world,cars,0,'performance');
    assert.ok(lights.halos.visible,'Performance keeps inexpensive source glow');
    assert.equal(lights.reflections.count,0,'Performance skips the additional reflection layer');
    assert.equal(lights.reflections.visible,false);
    assert.ok(lights.points.every(light=>!light.visible));
    lights.update({night:1,wetness:0},world,cars,0,'high');
    assert.equal(lights.reflections.visible,false,'dry pavement cannot retain a wet glow');
    lights.update({night:0,wetness:1},world,cars,0,'high');
    assert.equal(lights.halos.count,0);
    assert.equal(lights.halos.visible,false);
    assert.equal(lights.reflections.visible,false);
    assert.equal(lights.brakes.count,2,'daytime brake feedback must survive the optical transition');
  } finally {lights.dispose();}
});

test('light, weather and particle teardown releases instance buffers as well as geometry and materials', () => {
  const scene=new THREE.Scene();
  const lights=new NightLights(scene),weather=new WeatherEffects(scene),particles=new ParticleSystem(scene,8);
  const meshes=[lights.pools,lights.beams,lights.brakes,lights.halos,lights.reflections,...weather.overlays,particles.mesh];
  const released=new Map();
  const resources=new Set();
  for(const mesh of meshes){
    resources.add(mesh.geometry);resources.add(mesh.material);
    // r180's WebGLObjects only deletes instance attributes in response to
    // the object's dispose event; a geometry event is insufficient.
    if(mesh.isInstancedMesh)resources.add(mesh);
  }
  for(const resource of resources)resource.addEventListener('dispose',()=>{
    released.set(resource,(released.get(resource)||0)+1);
  });
  lights.dispose();weather.dispose();particles.dispose();
  assert.equal(scene.children.length,0);
  assert.equal(meshes.filter(mesh=>mesh.isInstancedMesh).length,8);
  for(const resource of resources){
    assert.equal(released.get(resource),1,`${resource.constructor.name} must be disposed exactly once`);
  }
});

test('cinematic headlamp and tail halos and wet streaks follow autonomous steering',()=>{
  const scene=new THREE.Scene(),lights=new NightLights(scene);
  const car={type:'car',x:1.3,z:18,direction:1,braking:true,autonomous:true,driver:{yaw:.15,signal:-1}};
  const world={getStreetLights:()=>[]};
  const matrix=new THREE.Matrix4(),actual=new THREE.Vector3();
  try{
    lights.update({night:1,wetness:1},world,[car],18,'high',.1);
    assert.equal(lights.beams.count,2);
    assert.equal(lights.halos.count,4);
    assert.equal(lights.reflections.count,2);
    assert.equal(lights.brakes.count,4);
    const yaw=car.driver.yaw;
    for(const [i,distance] of [[0,3.6],[1,-2.6]]){
      lights.reflections.getMatrixAt(i,matrix);actual.setFromMatrixPosition(matrix);
      assert.ok(Math.abs(actual.x-(car.x+distance*Math.sin(yaw)))<1e-6);
      assert.ok(Math.abs(actual.z-(car.z+distance*Math.cos(yaw)))<1e-6);
    }
    lights.update({night:1,wetness:1},world,[car],18,'high',.52);
    assert.equal(lights.brakes.count,2);
    lights.update({night:1,wetness:1},world,[car],18,'performance');
    assert.equal(lights.reflections.count,0);
  }finally{lights.dispose();}
});
