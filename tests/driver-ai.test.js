import test from 'node:test';
import assert from 'node:assert/strict';
import { stepTraffic, canPlaceSolid } from '../src/traffic.js';
import { COLLISION, AUTONOMOUS_CAR, MAX_DRIVER_YAW, footprint, footprintsOverlap } from '../src/collision.js';
import { SkateGame } from '../src/game.js';

const car=(id,x,z,speed)=>({id,type:'car',x,z,speed,autonomous:true});
function separated(objects){
  for(let i=0;i<objects.length;i++)for(let j=i+1;j<objects.length;j++)
    if(objects[i].type==='car'||objects[j].type==='car')
      assert.ok(!footprintsOverlap(objects[i],objects[j]),'solid overlap '+JSON.stringify([objects[i],objects[j]]));
}
function run(objects,seconds,environment={},rider=null,observe=()=>{}){
  for(let i=0;i<Math.ceil(seconds*60);i++){
    stepTraffic(objects,1/60,environment,rider);
    separated(objects);observe(objects,i);
  }
}

test('autonomous driver signals, steers around a slower car and returns to its own lane',()=>{
  const leader=car(3,3.25,24,1.3),follower=car(2,3.25,0,5.2),objects=[leader,follower];
  let signal=false,turn=false,passed=false,returned=false;
  run(objects,28,{},null,()=>{
    signal||=follower.driver.mode==='signal'&&follower.driver.signal!==0&&follower.x===3.25;
    turn||=follower.x<2.8&&Math.abs(follower.driver.yaw)>.02;
    passed||=follower.z>leader.z+AUTONOMOUS_CAR.halfLength*2;
    returned||=passed&&Math.abs(follower.x-3.25)<.13;
    assert.ok(Math.abs(follower.x)<=3.4);
    assert.ok(Math.abs(follower.driver.yaw)<=MAX_DRIVER_YAW+1e-10);
  });
  assert.ok(signal,'signal before moving');assert.ok(turn,'steer through merge');
  assert.ok(passed,'overtake slower leader');assert.ok(returned,'return to travel lane');
});

test('driver refuses an unsafe pass with oncoming centre traffic or a fast rear approach',()=>{
  for(const approaching of [car(8,0,23,-5),car(8,0,-13,9)]){
    const follower=car(2,3.25,0,5),leader=car(3,3.25,14,1);
    const objects=[follower,leader,approaching];
    run(objects,.5,{},null,()=>{
      assert.equal(follower.x,3.25);
      assert.equal(follower.driver.signal,0);
    });
    assert.ok(follower.braking);
  }
});

test('autonomous traffic yields to an approaching skater, and ignores safe airborne clearance',()=>{
  const ground=car(1,-3.25,0,-5),air=car(1,-3.25,0,-5);
  const rider={x:-3.25,z:-16,speed:12,y:0,velocityX:0};
  run([ground],.4,{},rider);
  run([air],.4,{}, {...rider,y:5,vy:0});
  assert.ok(Math.abs(ground.speed)<Math.abs(air.speed));
  assert.ok(ground.braking);
});

test('blocked and opposing autonomous queues remain separated under wet stalled frames',()=>{
  const objects=[car(1,3.25,-13,6),car(2,3.25,-25,7),car(3,0,25,-6),
    {id:4,type:'ramp',x:3.25,z:5},{id:5,type:'cone',x:0,z:5}];
  for(let i=0;i<1400;i++){
    stepTraffic(objects,i%19===0?.12:1/60,{grip:.5,visibility:.35});
    separated(objects);
    for(const c of objects.filter(o=>o.type==='car')){
      assert.ok(Math.abs(c.x)<=3.4);
      assert.ok(Number.isFinite(c.speed)&&Number.isFinite(c.driver.yaw));
    }
  }
  assert.ok(Math.abs(objects[0].speed)<.08);
});

test('drivers adapt to road crossings, reduced visibility and seeded personalities',()=>{
  const near=car(1,3.25,32,5),far=car(1,3.25,0,5),wet=car(1,3.25,0,5);
  run([near],.6);run([far],.6);run([wet],.6,{grip:.5,visibility:.4});
  assert.ok(near.speed<far.speed);assert.ok(wet.speed<far.speed);
  const cars=[car(0,-3.25,-70,-4),car(1,3.25,0,4),car(2,3.25,70,4)];
  run(cars,.1);
  assert.equal(new Set(cars.map(c=>c.driver.personality)).size,3);
  assert.equal(footprint(cars[0]),AUTONOMOUS_CAR);
  assert.equal(footprint({type:'car'}),COLLISION.car);
  assert.equal(canPlaceSolid(car(4,0,0,3),cars),false);
});

test('normal generated traffic opts into the AI and resets deterministically',()=>{
  const game=new SkateGame({seed:988});const start=structuredClone(game.state);
  assert.ok(start.objects.filter(o=>o.type==='car').every(o=>o.autonomous));
  const replay=()=>{
    game.start();
    for(let i=0;i<600;i++)game.update(1/60,{steer:.15});
    return structuredClone(game.state);
  };
  const a=replay();game.reset();assert.deepEqual(game.state,start);assert.deepEqual(replay(),a);
});

test('a signalling driver cancels the merge when a new hazard closes its gap',()=>{
  const follower=car(2,3.25,0,5.2),leader=car(3,3.25,24,1.3);
  const objects=[follower,leader];
  run(objects,.18);
  assert.equal(follower.driver.mode,'signal');
  objects.push(car(8,0,23,-5));
  run(objects,.62);
  assert.equal(follower.x,3.25);
  assert.equal(follower.driver.signal,0);
  assert.notEqual(follower.driver.mode,'change');
});

test('rider contacts use both previous car coordinates during a sideways sweep',()=>{
  const game=new SkateGame({seed:42});game.start();game.nextRow=Infinity;
  game.state.objects=[{...car(1,3.25,0,3),previousX:0,previousZ:0}];
  game.state.x=0;game.state.z=4;game.state.y=0;game.state.speed=12;
  game._resolveSolidContacts({x:0,z:-4,y:0});
  assert.equal(game.state.lives,2,'crossing car contact must not tunnel');
  assert.ok(!footprintsOverlap({...game.state,type:'rider'},game.state.objects[0]));
});
