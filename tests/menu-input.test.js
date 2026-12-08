import test from 'node:test';
import assert from 'node:assert/strict';
import { menuDirection, nextMenuIndex, MenuRepeat } from '../src/menu-input.js';
const pad=(axes=[0,0],pressed=[])=>({axes,buttons:Array.from({length:17},(_,i)=>({pressed:pressed.includes(i)}))});
const r=(left,top,width=100,height=44)=>({left,top,width,height});
test('menu directions ignore drift and support d-pad and dominant stick axis',()=>{
  assert.equal(menuDirection(pad([.2,-.3])),null);
  assert.equal(menuDirection(pad([.8,.6])),'right');
  assert.equal(menuDirection(pad([.2,-.9])),'up');
  assert.equal(menuDirection(pad([0,0],[13])),'down');
  assert.equal(menuDirection(pad([0,0],[14])),'left');
});
test('spatial selection prefers aligned neighbors and stops at edges',()=>{
  const rects=[r(0,0),r(0,60),r(120,60),r(0,120)];
  assert.equal(nextMenuIndex(rects,-1,'down'),0);
  assert.equal(nextMenuIndex(rects,0,'down'),1);
  assert.equal(nextMenuIndex(rects,1,'right'),2);
  assert.equal(nextMenuIndex(rects,2,'left'),1);
  assert.equal(nextMenuIndex(rects,1,'down'),3);
  assert.equal(nextMenuIndex(rects,3,'down'),3);
  assert.equal(nextMenuIndex([],0,'up'),-1);
});
test('held directions repeat deliberately and releasing resets the delay',()=>{
  const repeat=new MenuRepeat();
  assert.equal(repeat.poll('down',0),true);
  assert.equal(repeat.poll('down',349),false);
  assert.equal(repeat.poll('down',350),true);
  assert.equal(repeat.poll('down',474),false);
  assert.equal(repeat.poll('down',475),true);
  assert.equal(repeat.poll(null,480),false);
  assert.equal(repeat.poll('down',481),true);
  assert.equal(repeat.poll('left',482),true);
});
