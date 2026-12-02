import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameMeter } from '../src/frame-meter.js';
import { SkateGame } from '../src/game.js';

test('HUD refresh never starves when the FPS window resets every one to four frames', () => {
  for (const dt of [0.26,0.34,0.51,1.05,2.2]) {
    const meter = new FrameMeter();
    let fpsSamples = 0;
    for (let i=0;i<20;i++) {
      const frame = meter.record(dt);
      assert.equal(frame.refreshHud,true,`HUD missed a slow frame: ${dt}s`);
      if (frame.fps !== null) fpsSamples++;
    }
    assert.ok(fpsSamples > 0,'FPS reporting must continue too');
  }
});

test('normal 60fps rendering refreshes the HUD about twelve times per second', () => {
  const meter=new FrameMeter();
  let updates=0, fps=null;
  for(let i=0;i<60;i++){
    const frame=meter.record(1/60);
    if(frame.refreshHud)updates++;
    if(frame.fps!==null)fps=frame.fps;
  }
  assert.equal(updates,12);
  assert.equal(fps,60);
});

test('slow render frames still report advancing simulation distance', () => {
  const meter=new FrameMeter();
  const game=new SkateGame();
  game.start();
  let shownDistance=0;
  for(let i=0;i<4;i++){
    game.update(0.075,{});
    if(meter.record(0.55).refreshHud)shownDistance=Math.floor(game.state.distance);
  }
  assert.ok(shownDistance>=2);
});

test('invalid and hidden-tab timing resets do not publish stale FPS', () => {
  const meter=new FrameMeter();
  assert.deepEqual(meter.record(NaN),{refreshHud:false,fps:null});
  assert.deepEqual(meter.record(-1),{refreshHud:false,fps:null});
  meter.record(0.9);
  meter.reset();
  assert.deepEqual(meter.record(1/60),{refreshHud:false,fps:null});
});
