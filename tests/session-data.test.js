import test from 'node:test';
import assert from 'node:assert/strict';
import { addSession, normalizeHistory, durationLabel, menuCameraOffset,HISTORY_LIMIT } from '../src/session-data.js';
const run={phase:'crashed',score:1200,distance:340.9,elapsed:35.4,peakSpeed:20,bestCombo:3,coins:8,flips:2,nearMisses:1};
test('sessions retain actual run statistics and distinguish early exits',()=>{
  const history=addSession([],run);
  assert.deepEqual(history[0],{score:1200,distance:340,coins:8,flips:2,nearMisses:1,bestCombo:3,peakSpeed:72,elapsed:35.4,completed:true});
  assert.equal(addSession(history,{...run,phase:'paused'})[0].completed,false);
  assert.deepEqual(addSession(history,{...run,phase:'ready'}),history);
  assert.deepEqual(addSession(history,{...run,elapsed:0}),history);
});
test('history stays bounded, newest first, and malformed storage is sanitized',()=>{
  let history=[];
  for(let i=0;i<20;i++)history=addSession(history,{...run,score:i});
  assert.equal(history.length,HISTORY_LIMIT);
  assert.equal(history[0].score,19);
  assert.equal(history.at(-1).score,8);
  assert.deepEqual(normalizeHistory([null,{score:'<img>',distance:1},{score:1,distance:2,bestCombo:99,coins:-5}]),[{score:1,distance:2,coins:0,flips:0,nearMisses:0,bestCombo:8,peakSpeed:0,elapsed:0,completed:false}]);
  assert.equal(durationLabel(125.9),'2:05');
});
test('menu camera is neutral with reduced motion and bounded on every viewport',()=>{
  const neutral={side:0,height:0,depth:0,target:0};
  assert.deepEqual(menuCameraOffset(80,1.8,false),neutral);
  assert.deepEqual(menuCameraOffset(0,1.8,true),neutral);
  assert.deepEqual(menuCameraOffset(-1,1.8,true),neutral);
  assert.deepEqual(menuCameraOffset(NaN,1.8,true),neutral);
  for(let t=0;t<300;t+=.25){
    const wide=menuCameraOffset(t,1.8,true),narrow=menuCameraOffset(t,.6,true);
    assert.ok(Math.abs(wide.side)<=5&&Math.abs(wide.height)<=3&&Math.abs(wide.depth)<=3&&Math.abs(wide.target)<=1.5);
    assert.ok(Math.abs(narrow.side)<=1.75&&Math.abs(narrow.depth)<=1.05+1e-9);
  }
});
