import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NightLights, NIGHT_LIGHT_BUDGET } from '../src/night-lights.js';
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

test('new light effect geometry and materials release their GPU resources on teardown', () => {
  const lights=new NightLights(new THREE.Scene());
  const released=[];
  for(const mesh of [lights.halos,lights.reflections]){
    mesh.geometry.addEventListener('dispose',()=>released.push(mesh.geometry.uuid));
    mesh.material.addEventListener('dispose',()=>released.push(mesh.material.uuid));
  }
  lights.dispose();
  assert.equal(released.length,4);
  assert.equal(new Set(released).size,4);
});
