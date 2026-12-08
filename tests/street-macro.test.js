import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addStreetMacroDetails } from '../src/street-macro.js';
import { createSlopeDecalGeometry } from '../src/mesh.js';
import { CityWorld } from '../src/world.js';
import { createSurfaceMaterial, SURFACE_TYPES } from '../src/materials.js';
import { CITY_BLOCK_LENGTH, ROAD_GRADE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT, sidewalkJointPitch, groundHeight } from '../src/geometry.js';

function record(index,bank){
  const rows=[];
  addStreetMacroDetails({surface(...args){rows.push(args);}},index,bank);
  return rows;
}

test('street macro recipes stay deterministic, grade-safe and distinct across both banks',()=>{
  const signatures=new Set();
  for(let index=-100;index<=100;index++)for(const bank of [0,1]){
    const rows=record(index,bank);
    assert.deepEqual(rows,record(index,bank));
    signatures.add(JSON.stringify(rows));
    for(const [x,y,z,w,d,tone,o] of rows){
      assert.ok([x,y,z,w,d,o.rotation].every(Number.isFinite));
      assert.ok(w>0 && d>0);
      assert.match(tone,/^#[0-9a-f]{6}$/);
      if(o.chamfer)assert.ok(o.chamfer>=.12 && o.chamfer<=.30);
      if(Math.abs(x)===7.9 && Math.abs(y-(SIDEWALK_SURFACE_HEIGHT+.0031))<1e-9){
        const pitch=sidewalkJointPitch(index,Math.sign(x));
        assert.ok(Math.abs(z/pitch-Math.round(z/pitch))<1e-9,'slab misses paving joints');
        assert.ok(Math.abs(d-(pitch-.035))<1e-9,'slab crosses its joints');
      }
      const dx=(Math.abs(Math.cos(o.rotation))*w+Math.abs(Math.sin(o.rotation))*d)/2;
      const dz=(Math.abs(Math.sin(o.rotation))*w+Math.abs(Math.cos(o.rotation))*d)/2;
      assert.ok(z-dz>=0 && z+dz<=CITY_BLOCK_LENGTH);
      const a=Math.abs(x);
      if(a<6.5){
        assert.ok(a+dx<=6.5 && y<=ROAD_SURFACE_HEIGHT+.02);
      }else if(a<9.2){
        assert.ok(a-dx>=6.47 && a+dx<=9.2);
        assert.ok(y<=SIDEWALK_SURFACE_HEIGHT+.03 || (a===6.58 && y<.41));
      }else{
        assert.ok(a-dx>=31.8 && a+dx<=35.6 && y<=SERVICE_LANE_SURFACE_HEIGHT+.02);
      }
    }
  }
  assert.equal(signatures.size,402);
});

test('macro details cover every street zone and have a bounded triangle budget',()=>{
  for(const bank of [0,1]){
    const rows=record(0,bank);
    assert.ok(rows.some(([x,y,z,w,d])=>Math.abs(x)<4 && w>2 && d>4),'broad resurfacing');
    assert.ok(rows.some(([x,y,z,w,d,t,o])=>Math.abs(x)<4 && w<.09 && Math.abs(o.rotation)>.5),'angled cracks');
    assert.ok(rows.some(([x,y,z,w,d,t,o])=>Math.abs(x)<6 && o.segments===12 && o.surface==='metal'),'round manhole');
    assert.ok(rows.some(([x])=>Math.abs(x)>6 && Math.abs(x)<6.5),'gutter');
    assert.ok(rows.some(([x,y])=>Math.abs(x)>6.7 && y>SIDEWALK_SURFACE_HEIGHT),'sidewalk');
    assert.ok(rows.some(([x,y])=>Math.abs(x)>32 && y>SERVICE_LANE_SURFACE_HEIGHT),'service road');
    // Explicit bounded allowance for the macro layer; existing city-wide
    // triangle/vertex budgets still apply without changes.
    const triangles=rows.reduce((sum,row)=>sum+(row[6].segments?row[6].segments-2:row[6].chamfer?6:2),0);
    assert.ok(triangles<=312, 'street macro triangle budget: '+triangles);
  }
});

test('rotated, round and clipped decals have correct winding, grade, UVs and no hidden triangles',()=>{
  for(const options of [{rotation:.73},{rotation:-.42,segments:12},{rotation:.36,chamfer:.30},{chamfer:.4}]){
    const geo=createSlopeDecalGeometry(3,.08,17,1.2,2.4,ROAD_GRADE,'#6b7273',options);
    try{
      const p=geo.attributes.position, n=geo.attributes.normal, uv=geo.attributes.uv;
      assert.equal(p.count,options.segments??(options.chamfer?8:4));
      assert.equal(geo.index.count,3*(p.count-2));
      for(let i=0;i<p.count;i++){
        assert.ok(Math.abs(p.getY(i)+p.getZ(i)*ROAD_GRADE-.08)<1e-6);
        assert.ok(uv.getX(i)>=0 && uv.getX(i)<=1 && uv.getY(i)>=0 && uv.getY(i)<=1);
      }
      const vertex=i=>new THREE.Vector3().fromBufferAttribute(p,i);
      for(let i=0;i<geo.index.count;i+=3){
        const a=vertex(geo.index.getX(i)),b=vertex(geo.index.getX(i+1)),c=vertex(geo.index.getX(i+2));
        const cross=b.sub(a).cross(c.sub(a));
        assert.ok(cross.lengthSq()>1e-12);
        assert.ok(cross.normalize().dot(new THREE.Vector3().fromBufferAttribute(n,0))>.99999);
      }
    }finally{geo.dispose();}
  }
});

test('decal geometry rejects malformed dimensions, coordinates and outline combinations',()=>{
  for(const args of [
    [0,0,0,Infinity,1,ROAD_GRADE,'#000000'],
    [0,0,NaN,1,1,ROAD_GRADE,'#000000'],
    [0,0,0,1,1,Infinity,'#000000'],
    [0,0,0,1,1,ROAD_GRADE,'#000000',{segments:5}],
    [0,0,0,1,1,ROAD_GRADE,'#000000',{chamfer:.5}],
    [0,0,0,1,1,ROAD_GRADE,'#000000',{chamfer:.2,segments:8}],
  ])assert.throws(()=>createSlopeDecalGeometry(...args),RangeError);
  const g=createSlopeDecalGeometry(0,0,0,2,4,0,'#000000');
  try{
    assert.deepEqual(Array.from(g.attributes.position.array),[-1,0,-2,-1,0,2,1,0,2,1,0,-2]);
    assert.deepEqual(Array.from(g.index.array),[0,1,2,0,2,3]);
  }finally{g.dispose();}
});

test('road-paint wear is bound to the paint surface and gated to horizontal world geometry',()=>{
  const material=createSurfaceMaterial('mixed',{vertexColors:true,worldSpace:true});
  try{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,
      fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes('if (surfaceId == '+SURFACE_TYPES.paint+' && surfaceWorldSpace > .5 && surfaceNormal.y > .8)'));
    assert.ok(!shader.fragmentShader.includes('if (surfaceId == '+SURFACE_TYPES.skin+' && surfaceWorldSpace > .5 && surfaceNormal.y > .8)'));
    assert.match(shader.fragmentShader,/diffuseColor\.rgb = mix\(diffuseColor\.rgb, vec3\(\.119, \.136, \.144\), paintLoss\)/);
  }finally{material.dispose();}
});

test('both actual pooled geometry banks contain a flush metal manhole and reuse two batches',()=>{
  const scene=new THREE.Scene();
  const world=new CityWorld(scene,{behind:0,ahead:0,layoutCycles:2});
  const block=world.blocks.get(0);
  try{
    for(const index of [0,1,10,0]){
      world.update(index*CITY_BLOCK_LENGTH);
      const bank=index%2;
      assert.equal(world.blocks.get(index),block);
      assert.equal(block.children.length,2);
      const row=record(0,bank).find(a=>a[6].segments===12 && a[6].surface==='metal');
      const z=index*CITY_BLOCK_LENGTH+row[2],x=row[0];
      scene.updateMatrixWorld(true);
      const ray=new THREE.Raycaster(new THREE.Vector3(x,groundHeight(z)+1,z),new THREE.Vector3(0,-1,0));
      const hit=ray.intersectObject(block,true)[0];
      assert.ok(hit,'manhole absent');
      assert.equal(hit.object.castShadow,false,'decorative surface entered the solid batch');
      assert.equal(hit.object.geometry.attributes.surface.getX(hit.face.a),SURFACE_TYPES.metal);
      const height=hit.point.y-groundHeight(z);
      assert.ok(height>=ROAD_SURFACE_HEIGHT+.012 && height<=ROAD_SURFACE_HEIGHT+.02);
    }
  }finally{world.dispose();}
});

test('near-coplanar street decals do not overlap in either pooled bank',()=>{
  // Use the actual mesh vertices (not a duplicate of the outline generator)
  // and a separating-axis test for convex projected polygons.
  function overlaps(a,b){
    for(const p of [a,b])for(let i=0;i<p.length;i++){
      const q=p[i],r=p[(i+1)%p.length];
      const nx=r[1]-q[1],nz=q[0]-r[0];
      const aa=a.map(v=>v[0]*nx+v[1]*nz),bb=b.map(v=>v[0]*nx+v[1]*nz);
      if(Math.max(...aa)<=Math.min(...bb)+1e-8 || Math.max(...bb)<=Math.min(...aa)+1e-8)return false;
    }
    return true;
  }
  for(let index=-12;index<=12;index++)for(const bank of [0,1]){
    const rows=record(index,bank);
    const polys=rows.map(([x,y,z,w,d,tone,o])=>{
      const g=createSlopeDecalGeometry(x,y,z,w,d,ROAD_GRADE,tone,o);
      try{
        const p=g.attributes.position;
        return Array.from({length:p.count},(_,i)=>[p.getX(i),p.getZ(i)]);
      }finally{g.dispose();}
    });
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      if(Math.abs(rows[i][1]-rows[j][1])>=.0005)continue;
      assert.ok(!overlaps(polys[i],polys[j]),'near-coplanar overlapping decals in '+index+'/'+bank);
    }
  }
});
