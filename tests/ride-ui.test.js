import test from 'node:test';
import assert from 'node:assert/strict';
import { createLineState, advanceLine } from '../src/line-challenges.js';
import { lineHudView, compactNumber, compactDistance, createRideHud } from '../src/ride-ui.js';
const state = () => ({ line:createLineState(),phase:'playing',distance:0,z:0,x:0,
  y:0,grounded:true,speed:10,score:0,coins:0,lives:3,combo:1,elapsed:0,objects:[] });

test('HUD distinguishes the normal deadline and bonus, including the exact gold boundary',()=>{
  const s=state(), a=s.line.active;
  s.distance=a.goldDeadline;
  assert.equal(lineHudView(s).goldAvailable,true);
  s.distance+=.1;
  assert.equal(lineHudView(s).goldAvailable,false);
  assert.equal(lineHudView(s).gold,'Gold window ended');
  a.touched=true;
  assert.equal(lineHudView(s).gold,'Gold lost · contact');
});
test('route instructions use lane and distance; an airborne ramp goal suggests landing',()=>{
  const s=state(); s.objects=[{id:1,type:'coin',x:-3,z:12,y:.85}];
  assert.equal(lineHudView(s).guide,'Coin · left lane · 12 m');
  advanceLine(s.line,15,Array.from({length:4},()=>({type:'coin'})));
  s.distance=s.z=15;s.objects=[];s.grounded=false;
  assert.equal(lineHudView(s).guide,'Land cleanly');
});
test('result ribbon is independent of the next line and expires on simulation time',()=>{
  const s=state();s.elapsed=3;
  advanceLine(s.line,12,Array.from({length:4},()=>({type:'coin'})),null);
  s.elapsed=1;
  const v=lineHudView(s);
  assert.equal(v.title,'Above the road');
  assert.equal(v.resultKind,'gold');
  assert.equal(v.result,'Gold clear +300');
  s.elapsed=3;
  const next=lineHudView(s);
  assert.equal(next.result,'');
  assert.equal(next.title,v.title);
  assert.equal(next.announcement,v.announcement);
});
test('live large numbers compact without losing precision in full-record format',()=>{
  assert.ok(compactNumber(1234567).length<12);
  assert.equal(compactDistance(12000).endsWith(' km'),true);
  assert.equal(compactDistance(123).endsWith(' m'),true);
});
function fakeElement(){
  const attrs=new Map();
  return {textContent:'',dataset:{},children:[],style:{},hidden:false,value:0,max:1,
    classList:{toggle(){}},setAttribute(k,v){attrs.set(k,String(v))},getAttribute(k){return attrs.get(k)??null},
    append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children}};
}
test('DOM adapter keeps goal nodes stable and does not repeat announcements on pause',()=>{
  const elements=new Map(), doc={getElementById(id){if(!elements.has(id))elements.set(id,fakeElement());return elements.get(id)},createElement:fakeElement};
  const hud=createRideHud(doc,24),s=state(); hud.update(s);
  assert.equal(elements.get('combo-meter').style.transform,'scaleX(0)');
  s.combo=3;hud.update(s,.6);
  assert.equal(elements.get('combo-meter').style.transform,'scaleX(0.6)');
  hud.update(s,2);assert.equal(elements.get('combo-meter').style.transform,'scaleX(1)');
  hud.update(s,NaN);assert.equal(elements.get('combo-meter').style.transform,'scaleX(0)');
  const goal=elements.get('line-goals').children[0],ann=elements.get('line-announcement').textContent;
  s.line.active.goals[0].value=1;s.distance=3;hud.update(s);
  assert.equal(elements.get('line-goals').children[0],goal);
  assert.equal(goal.children[2].textContent,'1/4');
  s.phase='paused';hud.update(s);s.phase='playing';hud.update(s);
  assert.equal(elements.get('line-announcement').textContent,ann);
  s.line=createLineState();s.score=1234567;hud.update(s);
  assert.ok(elements.get('score-value').getAttribute('aria-label').includes('points'));
  assert.equal(elements.get('line-goals').children[0].children[2].textContent,'0/4');
});


test('flip instruction is not displaced by a coin cue during the trick',()=>{
  const s=state();
  s.line.active.goals=[{kind:'flip-land',label:'Landed flips',value:0,target:1},{kind:'coin',label:'Coins',value:0,target:3}];
  s.objects=[{type:'coin',id:1,x:0,z:15,y:.85}];
  assert.equal(lineHudView(s).guide,'Ollie, then flip in the air');
  s.grounded=false;assert.equal(lineHudView(s).guide,'Flip, then land cleanly');
  s.trick='KICKFLIP';assert.equal(lineHudView(s).guide,'Land cleanly');
});
