import { stepTraffic } from '../src/traffic.js';
import { SkateGame } from '../src/game.js';
import { SkateScene } from '../src/scene.js';
import { EnvironmentController } from '../src/environment.js';
import { groundHeight, ROAD_ANGLE, RAMP_SURFACE_ANGLE, rampDeckHeight } from '../src/geometry.js';

// Development-only diagnostic page, excluded from the production build.
// Deterministic camera fixtures inspect geometry that is too small in the
// normal overhead camera. No production debug state or UI changes.
const game = new SkateGame();
const qualities = new Set(['performance', 'balanced', 'high']);
const requestedQuality = new URLSearchParams(location.search).get('quality');
const initialQuality = qualities.has(requestedQuality) ? requestedQuality : 'performance';
const view = new SkateScene(document.querySelector('#view'), {
  quality:initialQuality, zoom:'extra', color:'#ec846b', motion:false,
});
// WebGL may keep rendering after a shader fails, leaving enough visible UI
// or unmodified meshes for a nonblank screenshot to pass. Fail explicitly
// and retain the generated shader sources in the CI failure artifact.
window.geometryShaderErrors = [];
view.renderer.debug.checkShaderErrors = true;
view.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
  const details = {
    program: gl.getProgramInfoLog(program),
    vertex: gl.getShaderInfoLog(vertex),
    fragment: gl.getShaderInfoLog(fragment),
    vertexSource: gl.getShaderSource(vertex),
    fragmentSource: gl.getShaderSource(fragment),
  };
  window.geometryShaderErrors.push(details);
  console.error('Geometry shader compilation failed:', details.program, details.vertex, details.fragment);
};
const cases = {
  overview: {z:0},
  fleet: {z:12,target:[0,.85,20],offset:[5,8,10],height:12.5,fleet:true,motion:true},
  'fleet-night': {z:12,target:[0,.85,20],offset:[5,8,-10],height:12.5,fleet:true,motion:true,environment:{timeOfDay:'night'}},
  'ai-traffic': {z:12,target:[1.4,.8,19],offset:[7,11,9],height:17,aiTraffic:true,environment:{timeOfDay:'night'}},
  'ai-traffic-rain': {z:12,target:[1.4,.8,19],offset:[7,11,9],height:17,aiTraffic:true,environment:{timeOfDay:'night',weather:'rain'}},
  ramp: {z:28, y:rampDeckHeight(-1), pitch:RAMP_SURFACE_ANGLE,
    target:[0,1.1,29], offset:[8,9,-8], height:7.2},
  kickflip: {z:40, y:2.4, airborne:true, flip:0.45,
    target:[0,3.2,40], offset:[7,4,8], height:4.8},
  roof: {z:18.4, target:[-14.8,5.1,18.4], offset:[-9,12,13], height:11.5},
  waterfront: {z:14, target:[40,3.1,14], offset:[10,9,10], height:15},
  'harbor-landmark': {z:5.9,target:[48.8,.1,5.9],offset:[9,10,8],height:9},
  'ridge-landmark': {z:11.1,target:[-56.3,.9,11.1],offset:[8,10,9],height:8.5},
  'district-mosaic': {z:23.7,target:[-56.35,.2,23.7],offset:[4,13,3],height:5.8},
  street: {z:6.7, target:[-11,1.9,6.7], offset:[8,5,8], height:8},
  // Fixed cameras show the full asphalt width and both sidewalks instead
  // of leaving the street outside the facade-oriented fixture.
  'street-macro': {z:18,target:[0,.1,18],offset:[9,24,12],height:24},
  'sidewalk-frontage': {z:6.7,target:[-9.8,.5,6.7],offset:[10,16,9],height:12},
  'yard-gardens': {z:18.4,target:[-21.0,.6,18.4],offset:[8,18,9],height:13},
  'street-macro-rain': {z:18,target:[0,.1,18],offset:[9,24,12],height:24,
    environment:{weather:'rain'}},
  'street-macro-recycled': {z:360018,target:[0,.1,360018],offset:[9,24,12],height:24},
  // A single real facade exposes plaster, roof tiles, glazing, wood and
  // foliage together; use identical framing when comparing quality tiers.
  materials: {z:18.4, target:[-13.1,3.25,18.4], offset:[8,6,8], height:8.6},
  recycled: {z:360000},
  night: {z:0, environment:{timeOfDay:'night'}},
  'night-street': {z:18.4, target:[-7.3,2.5,18.4], offset:[10,9,11], height:18,
    environment:{timeOfDay:'night'}},
  'rainy-night': {z:18.4, target:[-3.4,1.6,18.4], offset:[10,13,14], height:23,
    environment:{timeOfDay:'night',weather:'rain',season:'spring'}, motion:true},
  rain: {z:24, target:[0,.65,24], offset:[8,10,9], height:12.5,
    environment:{weather:'rain'}, motion:true},
  winter: {z:18.4, target:[-13.1,3.25,18.4], offset:[8,6,8], height:10,
    environment:{weather:'snow',season:'winter'}, motion:true},
  autumn: {z:0, environment:{season:'autumn'}, motion:true},
  spring: {z:18.4, target:[-10.4,3.1,18.4], offset:[9,7,9], height:12,
    environment:{season:'spring'}, motion:true},
  fog: {z:0, environment:{weather:'fog',season:'autumn'}},
  sunset: {z:0, environment:{timeOfDay:'sunset'}},
  'sunset-street': {z:18.4, target:[-3.4,1.6,18.4], offset:[10,13,14], height:23,
    environment:{timeOfDay:'sunset'}, motion:true},
};
window.renderGeometryCase = (name, quality = initialQuality, {lensEffects=true} = {}) => {
  const spec = cases[name];
  if (!spec) throw new Error('Unknown geometry preview: '+name);
  if (!qualities.has(quality)) throw new Error('Unknown rendering quality: '+quality);
  if (view.settings.quality !== quality) view.setQuality(quality);
  game.reset();
  view.reset();
  view.weather.reset();
  // Manual fixtures never depend on screenshot or shader compilation timing.
  const environment = new EnvironmentController({timeOfDay:'day',weather:'clear',season:'summer',...spec.environment});
  view.settings.motion = Boolean(spec.motion);
  view.settings.lensEffects = lensEffects;
  view.time = 0;
  view.cameraZ = spec.z;
  view.resize();
  game.state.z = spec.z;
  if(spec.fleet)game.state.objects=[0,1,2,3].map((variant)=>({id:900+variant,type:'car',x:(variant-1.5)*3.3,z:20,direction:1,speed:0,variant,color:['#e9b95e','#87aaa7','#e6a49b','#7590a8'][variant],braking:true}));
  if(spec.aiTraffic){
    const follower={id:902,type:'car',x:3.25,z:0,speed:5.2,autonomous:true,variant:1,color:'#e9b95e'};
    const leader={id:903,type:'car',x:3.25,z:24,speed:1.3,autonomous:true,variant:2,color:'#87aaa7'};
    game.state.objects=[leader,follower];
    for(let i=0;i<240;i++)stepTraffic(game.state.objects,1/60);
    if(!(follower.x<3.05&&Math.abs(follower.driver.yaw)>.01&&follower.driver.signal))
      throw new Error('AI traffic fixture did not reach a live turning manoeuvre');
  }
  game.state.y = spec.y ?? 0;
  game.state.grounded = !spec.airborne;
  game.state.surfacePitch = spec.pitch ?? ROAD_ANGLE;
  view.flipTime = spec.flip ?? 0;
  view.update(0,game.state,{},environment.state);
  view.weather.update(.125,environment.state,game.state.z,{
    motion:view.settings.motion,quality,objects:game.state.objects,pixelRatio:view.renderer.getPixelRatio(),
  });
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
    // SSAOPass caches projection matrices at resize, so close-up fixtures
    // must refresh these after overriding the game's overhead camera.
    view.ao.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(view.camera.projectionMatrix);
    view.ao.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(view.camera.projectionMatrixInverse);
  }
  // Count the complete final render, including shadows and postprocessing.
  view.renderer.info.autoReset=false;
  view.renderer.info.reset();
  view.composer.render();
  const renderBudget = {calls:view.renderer.info.render.calls,triangles:view.renderer.info.render.triangles,
    geometries:view.renderer.info.memory.geometries,textures:view.renderer.info.memory.textures};
  view.renderer.info.autoReset=true;
  if (view.renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
  if (window.geometryShaderErrors.length || view.renderer.info.programs.some(program => program.diagnostics?.runnable === false)) {
    throw new Error('One or more geometry shaders did not compile');
  }
  return {name, quality, blocks:view.world.blocks.size, width:view.width,height:view.height,
    pixelRatio:view.renderer.getPixelRatio(), aoEnabled:view.ao.enabled,
    aoWidth:view.ao.width, aoHeight:view.ao.height,
    shadowSize:view.sun.shadow.mapSize.x,
    opticsEnabled:view.optics.enabled, lensEffects:view.settings.lensEffects,
    motes:view.motes.geometry.drawRange.count,
    lightBudget:{halos:view.nightLights.halos.count,reflections:view.nightLights.reflections.count},
    programs:view.renderer.info.programs.length, shaderErrors:window.geometryShaderErrors.length,
    environment:{season:environment.state.season,weather:environment.state.weather,timeOfDay:environment.settings.timeOfDay,
      night:environment.state.night,wetness:environment.state.wetness,snow:environment.state.snowCover},
    weatherBudget:{rain:view.weather.rainGeometry.drawRange.count/2,snow:view.weather.snowGeometry.drawRange.count,
      drift:view.weather.drift.count,splashes:view.weather.splashes.count,overlays:view.weather.overlays.length},
    renderBudget};
};
window.renderGeometryCase('overview', initialQuality);
