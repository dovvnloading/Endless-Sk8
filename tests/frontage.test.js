import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addLotFrontage,addSidewalkEdge,addCrossingLanding } from '../src/frontage.js';
import { createSlopeDecalGeometry } from '../src/mesh.js';
import { CityWorld } from '../src/world.js';
import { districtStyle } from '../src/world-details.js';
import { ROAD_GRADE, SIDEWALK_SURFACE_HEIGHT, groundHeight, CITY_BLOCK_LENGTH } from '../src/geometry.js';

function record(fn){
  const rows=[];
  fn({box(x,y,z,w,h,d,t,o){rows.push({kind:'box',x,y,z,w,h,d,t,o});},
    surface(x,y,z,w,d,t,o){rows.push({kind:'surface',x,y,z,w,h:0,d,t,o});}});
  return rows;
}
const site=(side,index,bank,padEdge=10.9)=>({index,bank,side,lot:1,z:18.4,
  palette:districtStyle(index,bank),front:{padEdge,padBack:19.45,padHeight:.20,faceEdge:padEdge+.75,
    entries:[{offset:0,width:1.1}]},rear:{padEdge:23}});

test('frontage follows real setback, remains deterministic and excludes the sidewalk corridor',()=>{
  for(const side of [-1,1])for(let index=-10;index<=10;index++)for(const bank of [0,1]){
    for(const edge of [9.45,10.9,12.0]){
      const s=site(side,index,bank,edge);
      const p=record(b=>addLotFrontage(b,s));
      assert.deepEqual(p,record(b=>addLotFrontage(b,s)));
      const walk=p.find(v=>v.kind==='box'&&v.o.flat);
      assert.ok(walk);
      assert.ok(Math.abs(Math.abs(walk.x)-walk.w/2-9.35)<1e-8);
      assert.ok(Math.abs(Math.abs(walk.x)+walk.w/2-(edge+.045))<1e-8);
      const top=walk.y+walk.h/2;
      assert.ok(Math.abs(top-walk.o.crossfall*side*walk.w/2-.29)<1e-8);
      assert.ok(Math.abs(top+walk.o.crossfall*side*walk.w/2-s.front.padHeight)<1e-8);
      for(const v of p){
        assert.ok([v.x,v.y,v.z,v.w,v.h,v.d].every(Number.isFinite));
        assert.ok(v.w>0&&v.d>0&&v.z-v.d/2>=0&&v.z+v.d/2<=36);
        assert.ok(Math.abs(v.x)-v.w/2>=9.15-1e-8);
        if(v.kind==='box')assert.ok(Math.abs(v.x)-v.w/2>=9.35-1e-8);
      }
      const triangles=p.reduce((sum,v)=>sum+(v.kind==='box'?12:v.o.chamfer?6:2),0);
      assert.ok(triangles<=180,'lot exceeds the old flower geometry allocation: '+triangles);
    }
  }
});

test('garden beds avoid occupied space and preserve multiple entrances',()=>{
  const s=site(1,0,0);
  s.front.entries=[{offset:-2.2,width:1},{offset:2.5,width:.8}];
  const blocked=record(b=>addLotFrontage(b,s,()=>false));
  assert.equal(blocked.filter(v=>v.kind==='box'&&v.o.flat).length,2);
  assert.ok(!blocked.some(v=>v.o.surface==='foliage'));
  const planted=record(b=>addLotFrontage(b,site(1,0,0),()=>true));
  assert.ok(planted.some(v=>v.o.surface==='ground'));
  assert.ok(planted.some(v=>v.o.surface==='foliage'));
});

test('sidewalk details and crossing landing remain flush and inside the paving',()=>{
  for(const side of [-1,1]){
    const p=record(b=>{addSidewalkEdge(b,0,0,side);addCrossingLanding(b,side);});
    assert.ok(p.length>30);
    for(const v of p){
      assert.equal(v.kind,'surface');
      assert.ok(v.y>SIDEWALK_SURFACE_HEIGHT&&v.y<=SIDEWALK_SURFACE_HEIGHT+.025);
      assert.ok(Math.abs(v.x)-v.w/2>=6.5&&Math.abs(v.x)+v.w/2<=9.2);
      assert.ok(v.z-v.d/2>=0&&v.z+v.d/2<=36);
    }
  }
});

test('crossfall decals have analytic upward normals and correct support heights',()=>{
  for(const crossfall of [-.18,.12,0]){
    const g=createSlopeDecalGeometry(10,.22,18,1.2,.8,ROAD_GRADE,'#bdb9ab',{crossfall});
    try{
      const p=g.attributes.position,n=g.attributes.normal;
      for(let i=0;i<p.count;i++)
        assert.ok(Math.abs(p.getY(i)+ROAD_GRADE*p.getZ(i)-crossfall*(p.getX(i)-10)-.22)<1e-6);
      const a=new THREE.Vector3().fromBufferAttribute(p,0),b=new THREE.Vector3().fromBufferAttribute(p,1),
        c=new THREE.Vector3().fromBufferAttribute(p,2);
      assert.ok(b.sub(a).cross(c.sub(a)).normalize().dot(new THREE.Vector3().fromBufferAttribute(n,0))>.99999);
    }finally{g.dispose();}
  }
});

test('frontages in both actual city banks have connected walks, landscaped yards and intact crossing support',()=>{
  const scene=new THREE.Scene();
  const world=new CityWorld(scene,{behind:0,ahead:1,layoutCycles:2});
  try{
    for(const start of [0,2]){
      world.update(start*CITY_BLOCK_LENGTH);
      let walks=0,beds=0;
      scene.updateMatrixWorld(true);
      for(const [index,block] of world.blocks){
        assert.equal(block.children.length,2);
        assert.equal(block.userData.frontageSites.length,6);
        for(const site of block.userData.frontageSites){
          walks+=site.walks.length;beds+=site.beds.length;
          for(const walk of site.walks){
            const z=index*CITY_BLOCK_LENGTH+walk.z,y=groundHeight(z)+walk.top;
            const ray=new THREE.Raycaster(new THREE.Vector3(walk.x,y+.015,z),new THREE.Vector3(0,-1,0));
            const hit=ray.intersectObject(block,true)[0];
            assert.ok(hit && Math.abs(hit.point.y-y)<.015,'approach does not meet its declared support plane');
          }
        }
      }
      assert.ok(walks>=12,'missing building or park entrances');
      assert.ok(beds>=4,'not enough unoccupied gardens in the actual city');
    }
    world.update(CITY_BLOCK_LENGTH);
    const crossing=world.blocks.get(1);
    scene.updateMatrixWorld(true);
    for(const side of [-1,1])for(const [localZ,top] of [[1.8,SIDEWALK_SURFACE_HEIGHT],[4,.405]]){
      const z=CITY_BLOCK_LENGTH+localZ,y=groundHeight(z);
      const ray=new THREE.Raycaster(new THREE.Vector3(side*6.54,y+1,z),new THREE.Vector3(0,-1,0));
      const hit=ray.intersectObject(crossing,true)[0];
      assert.ok(hit && Math.abs(hit.point.y-y-top)<.005,'incorrect crossing curb height');
    }
  }finally{world.dispose();}
});
