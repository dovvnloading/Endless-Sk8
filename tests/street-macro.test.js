import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addStreetMacroDetails } from '../src/street-macro.js';
import { createSlopeDecalGeometry } from '../src/mesh.js';
import { CITY_BLOCK_LENGTH, ROAD_GRADE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT } from '../src/geometry.js';

function record(index,bank){
  const rows=[];
  addStreetMacroDetails({surface(...args){rows.push(args);}},index,bank);
  return rows;
}

test('street macro recipes stay deterministic, grade-safe and distinct across both banks',()=>{
  const signatures=new Set();
  for(let index=-12;index<=12;index++)for(const bank of [0,1]){
    const rows=record(index,bank);
    assert.deepEqual(rows,record(index,bank));
    signatures.add(JSON.stringify(rows));
    for(const [x,y,z,w,d,tone,o] of rows){
      assert.ok([x,y,z,w,d,o.rotation].every(Number.isFinite));
      assert.ok(w>0 && d>0);
      assert.match(tone,/^#[0-9a-f]{6}$/);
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
  assert.equal(signatures.size,50);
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
    const triangles=rows.reduce((sum,row)=>sum+(row[6].segments?row[6].segments-2:2),0);
    assert.ok(triangles<=312, 'street macro triangle budget: '+triangles);
  }
});

test('rotated and round decals have correct winding, grade, UVs and no hidden triangles',()=>{
  for(const options of [{rotation:.73},{rotation:-.42,segments:12}]){
    const geo=createSlopeDecalGeometry(3,.08,17,1.2,2.4,ROAD_GRADE,'#6b7273',options);
    try{
      const p=geo.attributes.position, n=geo.attributes.normal, uv=geo.attributes.uv;
      assert.equal(p.count,options.segments??4);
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
