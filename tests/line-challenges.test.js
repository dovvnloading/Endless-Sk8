import test from 'node:test';
import assert from 'node:assert/strict';
import { createLineState, advanceLine, lineProgress, forecastLine, lineCue } from '../src/line-challenges.js';
import { SkateGame } from '../src/game.js';

const coins = n => Array.from({ length: n }, () => ({ type: 'coin' }));
const ramp = { type: 'land', origin: 'ramp', clean: true };
const flip = { type: 'land', kickflip: true, clean: true, origin: 'ollie' };
const pass = { type: 'line-pass' };
function complete(line, course = null, early = false) {
  const a = line.active, events = [];
  for (const g of a.goals) {
    const e = { 'ramp-land': ramp, 'flip-land': flip, pass, coin: { type: 'coin' } }[g.kind];
    if (e) for (let i = 0; i < g.target; i++) events.push(e);
  }
  const d = early ? a.goldDeadline : a.deadline;
  return advanceLine(line, d, events, course);
}
function toPattern(line, title) {
  for (let i = 0; i < 6 && line.active.title !== title; i++) complete(line);
  assert.equal(line.active.title, title);
}
function isolated(objects, onEvent = () => {}) {
  const game = new SkateGame({ seed: 123, onEvent });
  game.start(); game.state.objects = objects; game.nextRow = Infinity;
  return game;
}
function step(game, seconds, input = {}) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.update(1 / 60, input);
}
test('four opening coins award gold and the ramp line is active immediately', () => {
  const line = createLineState();
  assert.equal(line.active.goals[0].target, 4);
  advanceLine(line, 10, coins(2));
  assert.equal(lineProgress(line, 10).fraction, .5);
  const r = advanceLine(line, 20, coins(2));
  assert.equal(r.gold, true); assert.equal(r.points, 300);
  assert.equal(line.golds, 1); assert.equal(line.active.title, 'Above the road');
  assert.equal(line.active.start, 20); assert.equal(line.active.reward, 625);
  assert.equal(line.bonus, 300);
  assert.equal(advanceLine(line, 24, coins(10)), null);
  assert.equal(line.bonus, 300);
});
test('forecast ignores stale, high or unreachable targets and prefers an available line', () => {
  const course = { z: 20, speed: 10, objects: [
    {type:'ramp', z:22}, {type:'ramp', z:43, passed:true},
    {type:'coin',z:28,y:4}, {type:'coin',z:30,collected:true},
    {type:'car',z:50,speed:11}, {type:'car',z:55,speed:-3,lineTouched:true},
    {type:'coin',z:40,y:.85}, {type:'car',z:80,speed:-3},
  ]};
  const forecast = forecastLine(course);
  assert.deepEqual(forecast.coin,[20]); assert.deepEqual(forecast['ramp-land'],[]);
  assert.equal(forecast.pass.length,1);
  const line = createLineState();
  advanceLine(line, 20, coins(4), course);
  assert.equal(line.active.title,'Smooth operator');
  assert.equal(line.active.goals[0].target,80);
});
test('an actual opening ride transitions in time for the first ramp', () => {
  const game = new SkateGame({ seed: 8242026 });
  game.start();
  for(let i=0;i<1800 && game.state.line.completed<1;i++) game.update(1/60);
  assert.equal(game.state.line.completed,1);
  assert.equal(game.state.line.active.title,'Above the road');
  assert.ok(game.state.z<27);
  assert.equal(lineCue(game.state.line,game.state).kind,'ramp');
  for(let i=0;i<1800 && game.state.line.completed<2 && game.state.phase==='playing';i++) game.update(1/60);
  assert.equal(game.state.line.completed,2);
});
test('route cues never target traffic, expired targets, or unnecessary coins', () => {
  const line = createLineState();
  const course = {z:10,objects:[{id:1,type:'car',z:12},{id:2,type:'coin',z:12,collected:true},
    {id:3,type:'coin',x:-3,z:19,y:.85},{id:4,type:'ramp',x:3,z:31}]};
  assert.equal(lineCue(line,course).objectId,3);
  advanceLine(line,10,coins(4));
  assert.equal(lineCue(line,course).objectId,4);
  course.objects[3].passed=true;
  assert.equal(lineCue(line,course),null);
});
test('land credit rejects attempts, damaged landings, and same-step grace contacts', () => {
  const line=createLineState(); complete(line);
  const d=line.active.start;
  assert.equal(advanceLine(line,d+1,[{type:'ramp'},flip]),null);
  assert.equal(advanceLine(line,d+2,[{...ramp,clean:false}]),null);
  assert.equal(advanceLine(line,d+3,[ramp,{type:'line-contact'}]),null);
  assert.equal(line.active.goals[0].value,0);
  const r=advanceLine(line,d+4,[ramp]);
  assert.equal(r.type,'line-complete'); assert.equal(r.gold,false);
});
test('last in-window event counts even if the physics step crosses the deadline', () => {
  const line=createLineState(), d=line.active.deadline;
  advanceLine(line,d-1,coins(3));
  const r=advanceLine(line,d+.1,[{type:'coin',atDistance:d-.01}]);
  assert.equal(r.type,'line-complete'); assert.equal(r.gold,false);
  const other=createLineState();
  advanceLine(other,d-1,coins(3));
  assert.equal(advanceLine(other,d+.1,[{type:'coin',atDistance:d+.01}]).type,'line-missed');
  assert.equal(other.completed,0); assert.equal(other.active.title,'Above the road');
});
test('contact resets continuous clean distance, but recovery is possible before the deadline', () => {
  const line=createLineState(); toPattern(line,'Smooth operator');
  const d=line.active.start;
  advanceLine(line,d+30);
  assert.equal(line.active.goals[0].value,30);
  advanceLine(line,d+40,[{type:'line-contact',atDistance:d+39}]);
  assert.equal(line.active.goals[0].value,1);
  for(let i=0;i<40;i++)advanceLine(line,d+40);
  assert.equal(line.active.goals[0].value,1);
  const r=advanceLine(line,d+119);
  assert.equal(r.type,'line-complete'); assert.equal(r.gold,false);
});
test('a close call is optional; mixed lines require full safe passes and all goals', () => {
  const line=createLineState(); toPattern(line,'Thread the needle');
  const d=line.active.start;
  advanceLine(line,d+5,[...coins(8),{type:'near-miss'}]);
  assert.equal(line.active.goals[0].value,0);
  assert.equal(advanceLine(line,d+10,[pass]),null);
  assert.equal(advanceLine(line,d+20,[pass]).type,'line-complete');
});
test('tier and streak scaling are bounded; misses do not reset earned mastery', () => {
  const line=createLineState(), titles=[];
  for(let i=0;i<40;i++){titles.push(line.active.title);assert.equal(complete(line).type,'line-complete');}
  assert.equal(new Set(titles.slice(0,6)).size,6);
  assert.equal(line.active.tier,4);assert.equal(line.bestStreak,40);
  toPattern(line,'Sun trail');
  assert.equal(line.active.reward,823);
  const d=line.active.deadline;
  assert.equal(advanceLine(line,d).type,'line-missed');
  assert.equal(line.streak,0);assert.equal(line.active.tier,4);
});
test('real pass requires full clearance; a car cannot be farmed by recrossing', () => {
  const car={id:1,type:'car',x:3.5,z:10,speed:0};
  const game=isolated([car]);
  toPattern(game.state.line,'Thread the needle');
  game.state.line.active.start=0;game.state.line.active.deadline=100;
  game.state.line.active.goldDeadline=75;
  step(game,1.05); assert.equal(game.state.line.active.goals[0].value,0);
  step(game,.6); assert.equal(game.state.line.active.goals[0].value,1);
  game.state.z=3; step(game,1.5);
  assert.equal(game.state.line.active.goals[0].value,1);
});
test('grace-period contact disqualifies a clean pass and gold without consuming a heart', () => {
  const car={id:1,type:'car',x:0,z:7,speed:0};
  const game=isolated([car]);
  toPattern(game.state.line,'Thread the needle');
  const a=game.state.line.active;
  a.start=0;a.deadline=100;a.goldDeadline=75;a.cleanFrom=0;
  game.state.invincible=99;
  step(game,.6);
  assert.equal(car.lineTouched,true);
  assert.equal(a.touched,true); assert.equal(game.state.lives,3);
  step(game,1,{steer:1});step(game,2);
  assert.equal(a.goals[0].value,0);
});
test('real coin scoring, pause, reset, and line bonuses remain deterministic', () => {
  const events=[];
  const game=isolated(Array.from({length:4},(_,i)=>({type:'coin',id:i+1,x:0,z:1+i*2,y:.85})),
    e=>events.push({...e,score:game.state.score}));
  step(game,1.1);
  assert.equal(game.state.line.completed,1);assert.equal(game.state.line.bonus,300);
  const base=events.filter(e=>e.type==='coin').reduce((sum,e)=>sum+e.points,0);
  assert.equal(game.state.score,Math.floor(game.state.distance*2+base+300));
  assert.equal(events.filter(e=>e.type==='line-complete').length,1);
  game.pause();const frozen=structuredClone(game.state);
  step(game,10);assert.deepEqual(game.state,frozen);
  game.reset();assert.deepEqual(game.state.line,createLineState());
});
test('fatal contact cannot award a line or activate a new one', () => {
  const events=[], game=isolated([{type:'car',id:1,x:0,z:1,speed:-3}],e=>events.push(e));
  toPattern(game.state.line,'Smooth operator');
  const a=game.state.line.active, before=game.state.line.completed;
  a.start=-100;a.cleanFrom=-100;a.deadline=0;
  game.state.lives=1;game.update(1/90);
  assert.equal(game.state.phase,'crashed');assert.equal(game.state.line.completed,before);
  assert.equal(events.some(e=>e.type==='line-complete'),false);
});


test('the gold boundary uses the qualifying event, not the end of the frame', () => {
  const line=createLineState(), gold=line.active.goldDeadline;
  advanceLine(line,gold-1,coins(3));
  const r=advanceLine(line,gold+.1,[{type:'coin',atDistance:gold-.01}]);
  assert.equal(r.gold,true);
  assert.equal(line.active.start,gold+.1);
});
test('guidance will not advertise a target that cannot fit in the remaining distance', () => {
  const line=createLineState();
  const course={z:90,distance:90,speed:18,objects:[
    {id:1,type:'coin',x:0,z:102,y:.85},{id:2,type:'coin',x:3,z:94,y:.85}]};
  assert.equal(lineCue(line,course).objectId,2);
  course.objects[1].collected=true;
  assert.equal(lineCue(line,course),null);
  const rampLine=createLineState(); complete(rampLine);
  const end=rampLine.active.deadline;
  assert.equal(lineCue(rampLine,{z:end-10,distance:end-10,speed:20,objects:[
    {id:3,type:'ramp',x:0,z:end-4}]}),null);
});
test('grace does not penalize a genuinely clean pass of a different car', () => {
  const game=isolated([{id:1,type:'car',x:3.5,z:10,speed:0}]);
  toPattern(game.state.line,'Thread the needle');
  const a=game.state.line.active;
  a.start=0;a.deadline=100;a.goldDeadline=75;
  game.state.invincible=5;
  step(game,1.8);
  assert.equal(a.goals[0].value,1);
});
test('opening flow works across seeded routes and both slow and tucked riding', () => {
  for (const seed of [0,1,42,988,12345,8242026,0xffffffff]) {
    for (const input of [{brake:true},{tuck:true}]) {
      const game=new SkateGame({seed}); game.start();
      for(let i=0;i<2000 && game.state.line.completed<1;i++) game.update(1/60,input);
      assert.equal(game.state.line.completed,1);
      assert.equal(game.state.line.active.title,'Above the road');
      assert.ok(game.state.z<27);
      assert.equal(lineCue(game.state.line,game.state).kind,'ramp');
    }
  }
});


test('route guidance rejects unreachable lateral cuts and does not distract during ramp airtime',()=>{
  const line=createLineState();
  const course={z:5,distance:5,x:-3,speed:24,grounded:true,objects:[
    {id:1,type:'coin',x:3,z:7,y:.85},{id:2,type:'coin',x:-3,z:17,y:.85},
    {id:3,type:'ramp',x:0,z:35}]};
  assert.equal(lineCue(line,course).objectId,2);
  advanceLine(line,5,coins(4));
  assert.equal(lineCue(line,course).objectId,3);
  course.grounded=false;
  assert.equal(lineCue(line,course),null);
});
