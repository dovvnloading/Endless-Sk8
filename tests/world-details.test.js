import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorldDetails } from '../src/world-details.js';
import {
  CITY_BLOCK_LENGTH, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT,
} from '../src/geometry.js';

function record(index, bank) {
  const parts=[];
  addWorldDetails({
    box(x,y,z,w,h,d,tone,options){parts.push({kind:'box',x,y,z,w,h,d,tone,options});},
    surface(x,y,z,w,d,tone,options){parts.push({kind:'decal',x,y,z,w,h:0,d,tone,options});},
  },index,bank);
  return parts;
}

test('world detail recipes are deterministic, bank-specific and bounded',()=>{
  const signatures=new Set();
  for(let index=-2;index<4;index++)for(const bank of [0,1]){
    const parts=record(index,bank);
    assert.deepEqual(parts,record(index,bank));
    signatures.add(JSON.stringify(parts));
    let triangles=0;
    for(const p of parts){
      assert.ok([p.x,p.y,p.z,p.w,p.h,p.d].every(Number.isFinite));
      assert.ok(p.w>0&&p.d>0&&p.h>=0);
      assert.ok(p.z-p.d/2>=-1e-8&&p.z+p.d/2<=CITY_BLOCK_LENGTH+1e-8);
      assert.ok(p.x-p.w/2>=-62&&p.x+p.w/2<=47.2);
      assert.match(p.tone,/^#[0-9a-f]{6}$/i);
      assert.ok(p.options.surface);
      triangles+=p.kind==='box'?12:2;
    }
    assert.ok(triangles<4500,'detail layer exceeds its per-block triangle allowance');
  }
  assert.equal(signatures.size,12);
});

test('detail solids never enter road, pedestrian, service-car or harbor corridors',()=>{
  for(let index=-2;index<4;index++)for(const bank of [0,1]){
    for(const p of record(index,bank)){
      const a=Math.min(Math.abs(p.x-p.w/2),Math.abs(p.x+p.w/2));
      const c=Math.max(Math.abs(p.x-p.w/2),Math.abs(p.x+p.w/2));
      if(p.kind==='box'){
        assert.ok(p.options.slope);
        assert.ok(a>=9.25,'solid in road or walking corridor');
        assert.ok(c<=32.53||a>=34.87,'solid in service-car corridor');
        assert.ok(p.x+p.w/2<53.5,'solid in harbor');
      }else if(a<6.5){
        assert.ok(p.y<=ROAD_SURFACE_HEIGHT+.02,'raised road detail');
      }else if(a<8.0&&c>6.77){
        assert.ok(p.y<=SIDEWALK_SURFACE_HEIGHT+.03,'raised walking detail');
      }
    }
  }
});

test('each district gets visible detail in all four environment zones',()=>{
  for(const bank of [0,1]){
    const p=record(0,bank);
    assert.ok(p.some(a=>a.kind==='decal'&&Math.abs(a.x)<5),'street repairs');
    assert.ok(p.some(a=>a.kind==='box'&&Math.abs(a.x)>22&&Math.abs(a.x)<31),'alley gardens');
    assert.ok(p.some(a=>a.kind==='box'&&a.x>42.8&&a.x<44.6&&a.h>1),'beach props');
    assert.ok(p.some(a=>a.kind==='box'&&a.x<-60),'ridge seating');
    assert.ok(p.some(a=>a.kind==='decal'&&a.x<-59&&a.d===CITY_BLOCK_LENGTH),'continuous trail');
    assert.ok(p.some(a=>a.options.surface==='water'),'nearshore foam');
  }
});
