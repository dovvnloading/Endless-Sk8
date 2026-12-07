import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCar, CAR_WHEEL_RADIUS, setCarVisuals } from '../src/actors.js';
import { SURFACE_TYPES } from '../src/materials.js';
import { CAR_WHEEL_BOTTOM, ROAD_ANGLE, carClearanceHeight } from '../src/geometry.js';
import { COLLISION } from '../src/collision.js';

function hit(root, origin, direction) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(...origin),new THREE.Vector3(...direction));
  const first=ray.intersectObject(root,true)[0];
  assert.ok(first,'expected a visible car surface at '+origin.join(','));
  return {point:first.point,kind:first.object.geometry.attributes.surface.getX(first.face.a)};
}

test('each redesigned car is still one material batch within the existing collision envelope',()=>{
  for(let variant=0;variant<3;variant++){
    const car=createCar('#87aaa7',variant);
    const mesh=car.children[0];
    try {
      assert.equal(car.children.length,1);
      assert.equal(mesh.geometry.index.count%3,0);
      assert.ok(mesh.geometry.index.count/3<3300,'triangle budget per car');
      assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
      const local=new THREE.Box3().setFromObject(car,true);
      assert.ok(Math.abs(local.min.y)<1e-6);
      assert.ok(local.max.y<=carClearanceHeight(variant));
      assert.ok(carClearanceHeight(variant)-local.max.y<.03);
      for(const direction of [0,Math.PI]){
        car.rotation.set(ROAD_ANGLE,direction,0);
        const box=new THREE.Box3().setFromObject(car,true);
        assert.ok(Math.max(Math.abs(box.min.x),Math.abs(box.max.x))<=COLLISION.car.halfWidth);
        assert.ok(Math.max(Math.abs(box.min.z),Math.abs(box.max.z))<=COLLISION.car.halfLength);
      }
    } finally {mesh.geometry.dispose();}
  }
});

test('faceted tires, hubs and lenses remain exposed instead of disappearing into the body',()=>{
  for(let variant=0;variant<3;variant++){
    const car=createCar('#e9b95e',variant);
    try {
      const y=.37-CAR_WHEEL_BOTTOM;
      for(const side of [-1,1])for(const z of [-1.05,1.05]){
        const hub=hit(car,[side*3,y,z],[-side,0,0]);
        assert.equal(hub.kind,SURFACE_TYPES.metal);
        const tire=hit(car,[side*3,y,z+.285],[-side,0,0]);
        assert.equal(tire.kind,SURFACE_TYPES.rubber);
        assert.ok(Math.abs(tire.point.x)>.99);
      }
      for(const side of [-1,1]){
        const headlight=hit(car,[side*.67,.84-CAR_WHEEL_BOTTOM,3],[0,0,-1]);
        assert.equal(headlight.kind,SURFACE_TYPES.lamp);
        const taillight=hit(car,[side*.67,.74,-3],[0,0,1]);
        assert.equal(taillight.kind,SURFACE_TYPES.glass);
        assert.ok(Math.abs(taillight.point.z+1.742)<.025,'brake overlay must align');
      }
    } finally {car.children[0].geometry.dispose();}
  }
});

test('the three vehicle silhouettes retain different roof treatments',()=>{
  const cars=[0,1,2].map(i=>createCar('#e9b95e',i));
  try {
    const roofs=cars.map(car=>hit(car,[0,4,-.23],[0,-1,0]));
    assert.equal(roofs[0].kind,SURFACE_TYPES.glass,'hatchback sunroof');
    assert.equal(roofs[1].kind,SURFACE_TYPES.paint,'wagon surfboard');
    assert.equal(roofs[2].kind,SURFACE_TYPES.paint,'van cap');
    assert.ok(roofs[0].point.y<roofs[2].point.y&&roofs[2].point.y<roofs[1].point.y);
  } finally {cars.forEach(car=>car.children[0].geometry.dispose());}
});

test('rolling hubs are isolated from the vehicle silhouette and keep a single mesh',()=>{
  for(let variant=0;variant<3;variant++){
    const parked=createCar('#87aaa7',variant);
    const traffic=createCar('#87aaa7',variant,{rolling:true});
    try {
      const a=parked.children[0].geometry,b=traffic.children[0].geometry;
      assert.equal(traffic.children.length,1);
      assert.equal(a.index.count,b.index.count);
      assert.deepEqual(a.attributes.position.array,b.attributes.position.array);
      assert.ok(a.attributes.carWheelPivot.array.every(v=>v===0));
      const p=b.attributes.position,w=b.attributes.carWheelPivot;
      assert.equal(w.count,p.count);
      let animated=0;
      for(let i=0;i<p.count;i++){
        if(w.getZ(i)<.5)continue;
        animated++;
        assert.ok(Math.abs(p.getX(i))>1.05,'only hub detail may move');
        assert.ok(Math.abs(w.getX(i)-(.37-CAR_WHEEL_BOTTOM))<1e-6);
        assert.ok(Math.abs(Math.abs(w.getY(i))-1.05)<1e-6);
        assert.ok(Math.hypot(p.getY(i)-w.getX(i),p.getZ(i)-w.getY(i))<CAR_WHEEL_RADIUS*.7);
      }
      assert.ok(animated>0&&animated<p.count*.45);
      assert.ok(traffic.children[0].material!==parked.children[0].material);
      const shader={uniforms:{},vertexShader:'#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',
        fragmentShader:'#include <common>\n#include <emissivemap_fragment>'};
      traffic.children[0].material.onBeforeCompile(shader);
      assert.match(shader.vertexShader,/wheelRotation \* objectNormal.yz/);
      assert.match(shader.vertexShader,/wheelRotation \* \(transformed.yz - carWheelPivot.xy\)/);
      assert.match(shader.fragmentShader,/diffuseColor.rgb \* carLightLevel \* carActive/);
      assert.equal(shader.uniforms.carActive.value,1);
      setCarVisuals(false,{night:1});
      assert.equal(shader.uniforms.carMotion.value,0);
      assert.equal(shader.uniforms.carLightLevel.value,1);
      setCarVisuals(true,{rain:1});
      assert.equal(shader.uniforms.carMotion.value,1);
      assert.equal(shader.uniforms.carLightLevel.value,.3);
      const stillShader={uniforms:{},vertexShader:'#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <emissivemap_fragment>'};
      parked.children[0].material.onBeforeCompile(stillShader);
      assert.equal(stillShader.uniforms.carActive.value,0);
    } finally {
      parked.children[0].geometry.dispose();traffic.children[0].geometry.dispose();
      setCarVisuals(true,{});
    }
  }
});
