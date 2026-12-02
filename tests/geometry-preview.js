import { SkateGame } from '../src/game.js';
import { SkateScene } from '../src/scene.js';
import { groundHeight, ROAD_ANGLE, RAMP_SURFACE_ANGLE, rampDeckHeight } from '../src/geometry.js';

// Development-only diagnostic page, excluded from the production build.
// Deterministic camera fixtures inspect geometry that is too small in the
// normal overhead camera. No production debug state or UI changes.
const game = new SkateGame();
const view = new SkateScene(document.querySelector('#view'), {
  quality:'performance', zoom:'extra', color:'#ec846b', motion:false,
});
const cases = {
  overview: {z:0},
  ramp: {z:28, y:rampDeckHeight(-1), pitch:RAMP_SURFACE_ANGLE,
    target:[0,1.1,29], offset:[8,9,-8], height:7.2},
  kickflip: {z:40, y:2.4, airborne:true, flip:0.45,
    target:[0,3.2,40], offset:[7,4,8], height:4.8},
  roof: {z:18.4, target:[-14.8,5.1,18.4], offset:[-9,12,13], height:11.5},
  waterfront: {z:14, target:[40,3.1,14], offset:[10,9,10], height:15},
  street: {z:6.7, target:[-11,1.9,6.7], offset:[8,5,8], height:8},
  recycled: {z:360000},
};
window.renderGeometryCase = (name) => {
  const spec = cases[name];
  if (!spec) throw new Error('Unknown geometry preview: '+name);
  game.reset();
  view.reset();
  view.time = 0;
  view.cameraZ = spec.z;
  view.resize();
  game.state.z = spec.z;
  game.state.y = spec.y ?? 0;
  game.state.grounded = !spec.airborne;
  game.state.surfacePitch = spec.pitch ?? ROAD_ANGLE;
  view.flipTime = spec.flip ?? 0;
  view.update(0,game.state,{});
  if (spec.target) {
    const [x,y,z] = spec.target;
    const [dx,dy,dz] = spec.offset;
    const worldY = groundHeight(z)+y;
    const width = spec.height*view.width/view.height;
    Object.assign(view.camera,{left:-width/2,right:width/2,top:spec.height/2,bottom:-spec.height/2});
    view.camera.position.set(x+dx,worldY+dy,z+dz);
    view.camera.lookAt(x,worldY,z);
    view.camera.updateProjectionMatrix();
    view.camera.updateMatrixWorld();
    view.composer.render();
  }
  if (view.renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
  return {name, blocks:view.world.blocks.size, width:view.width,height:view.height};
};
window.renderGeometryCase('overview');
