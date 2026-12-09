import { carYaw } from './collision.js';
import { menuCameraOffset } from './session-data.js';
import { lineCue } from './line-challenges.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { renderPixelRatio, chooseRenderSamples } from './render-targets.js';
import { CityWorld } from './world.js';
import { createSurfaceMaterial, setSurfaceTime, setSurfaceEnvironment, setSurfaceSky, disposeSurfaceResources } from './materials.js';
import { SUN_DIRECTION, qualityPreset, createDaylightEnvironment, createContactTexture, skyBlendForEnvironment, orientSkyToLight } from './lighting.js';
import { groundHeight, ROAD_ANGLE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT, SKATER_SCALE, skaterContactOffset, SIDEWALK_WALK_X, SIDEWALK_DOG_X, CAR_STYLE_COUNT } from './geometry.js';
import { createSkater, poseSkater, createCar, setCarVisuals, createRamp, createCoin, setCoinLighting, createPedestrian, createDog, ParticleSystem } from './actors.js';

import { EnvironmentController } from './environment.js';
import { WeatherEffects } from './weather.js';
import { NeighborhoodLife } from './neighborhood.js';
import { NightLights } from './night-lights.js';
import { BirdFlight } from './bird-flight.js';
import { HarborTraffic } from './harbor.js';
import { createBirds, poseBirds } from './birds.js';
import { createOpticsShader, filmShader, updateCinematicUniforms } from './cinematic.js';
import { AtmosphericMotes } from './atmosphere-fx.js';

const DEFAULT_ATMOSPHERE = new EnvironmentController({timeOfDay:'day',weather:'clear',season:'summer'}).state;

export class SkateScene {
  constructor(container, settings) {
    this.settings = settings;
    this.container = container;
    this.time = 0;
    this.frame = 0;
    this.cameraZ = 0;
    this.menuTime = 0;
    this.flipTime = 0;
    this.landing = 0;
    this.shake = 0;
    this.trailTime = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#b9cbd1');
    this.scene.fog = new THREE.Fog('#bdcbd0', 105, 255);
    // The canvas only receives a fullscreen quad; antialias the scene target instead.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    const gl = this.renderer.getContext();
    this.maxRenderDimension = Math.min(this.renderer.capabilities.maxTextureSize,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    this.hdrSamples = this.renderer.extensions.has('EXT_color_buffer_float') || this.renderer.extensions.has('EXT_color_buffer_half_float')
      ? Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || []) : [];
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .86;
    this.renderer.shadowMap.enabled = true;
    // The RenderPass and SSAO normal pass share the same shadow map. Refresh
    // it once per displayed frame, not for every renderer.render() call.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.OrthographicCamera(-60, 60, 36, -36, .1, 500);
    this.camera.up.set(0, 1, 0);
    this.environmentTarget = createDaylightEnvironment(this.renderer);
    this.skyTargets=new Map([['day',this.environmentTarget]]);
    this.sunDirection=SUN_DIRECTION.clone();
    this.skyRotationQuaternion=new THREE.Quaternion();
    this.skyBlend={from:'day',to:'day',blend:0};
    this.lightColors={day:new THREE.Color('#fff0d6'),dusk:new THREE.Color('#ffb179'),night:new THREE.Color('#afc7ed'),skyDay:new THREE.Color('#b9cbd1'),skyDusk:new THREE.Color('#d8ae9e'),skyNight:new THREE.Color('#172a43'),skyCloud:new THREE.Color('#9aa8b5'),fillDay:new THREE.Color('#c4dcf2'),fillNight:new THREE.Color('#839fc6')};
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = .64;
    // The filtered sky provides most of the ambient light. A small ground
    // bounce keeps shadowed faces readable without flattening the sunlight.
    this.fillLight=new THREE.HemisphereLight('#c4dcf2','#999575',.22);
    this.scene.add(this.fillLight);
    this.sun = new THREE.DirectionalLight('#fff0d6', 3.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 240 });
    this.sun.shadow.bias = -.000035;
    this.sun.shadow.normalBias = .035;
    this.shadowCenter = new THREE.Vector3();
    this.shadowRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIRECTION).normalize();
    this.shadowUp = new THREE.Vector3().crossVectors(SUN_DIRECTION, this.shadowRight).normalize();
    this.scene.add(this.sun, this.sun.target);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), createSurfaceMaterial('grass', { color: '#7f925f', roughness: 1, worldSpace: true }));
    base.rotation.x = -Math.PI / 2 + ROAD_ANGLE;
    base.position.y = -.9;
    base.receiveShadow = true;
    this.scene.add(base);
    this.base = base;
    this.world = new CityWorld(this.scene,{layoutCycles:2,mixDistricts:true});
    this.harbor = new HarborTraffic(this.scene);
    this.weather=new WeatherEffects(this.scene);
    this.nightLights=new NightLights(this.scene);
    this.motes=new AtmosphericMotes(this.scene);
    this.neighborhood=new NeighborhoodLife();
    this.skater = createSkater(settings.color);
    this.skater.scale.setScalar(SKATER_SCALE);
    this.scene.add(this.skater);
    this.halo = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.17, 20), new THREE.MeshBasicMaterial({ color: '#e4ffd0', transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide }));
    this.halo.rotation.x = -Math.PI / 2 + ROAD_ANGLE;
    this.scene.add(this.halo);
    // One reused, depth-tested road marker; no meshes per coin or ramp.
    this.lineMarker = new THREE.Mesh(new THREE.RingGeometry(.85, 1.06, 24),
      new THREE.MeshBasicMaterial({ color: '#dcff52', transparent: true, opacity: .85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.lineMarker.rotation.x = -Math.PI / 2 + ROAD_ANGLE;
    this.lineMarker.visible = false;
    this.scene.add(this.lineMarker);
    this.contactTexture = createContactTexture();
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.5), new THREE.MeshBasicMaterial({ map: this.contactTexture, color: '#172227', opacity: .3, transparent: true, depthWrite: false }));
    this.contactShadow.rotation.x = -Math.PI / 2 + ROAD_ANGLE;
    this.scene.add(this.contactShadow);
    this.particles = new ParticleSystem(this.scene, 450);
    this.objects = new Map();
    this.templates = new Map();
    this.templates.set('ramp', createRamp());
    this.templates.set('coin', createCoin());
    const cone = new THREE.Group();
    const coneParts = [[0,.07,0,.72,.14,.72,'#334d50'],[0,.25,0,.46,.27,.46,'#ed9874'],[0,.48,0,.31,.2,.31,'#fff2d7'],[0,.7,0,.2,.25,.2,'#ed9874']];
    for (const [x,y,z,w,h,d,c] of coneParts) { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),createSurfaceMaterial(y<.1?'rubber':'paint',{color:c,roughness:y<.1?.88:.48}));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;cone.add(m); }
    this.templates.set('cone',cone);
    this.neighbors=[];
    for(let i=0;i<this.neighborhood.pedestrians.length;i++){
      const neighbor=createPedestrian(i);
      this.scene.add(neighbor);this.neighbors.push(neighbor);
    }
    this.dog=createDog();this.scene.add(this.dog);
    this.parkedCars=[];
    for(let i=0;i<this.neighborhood.parkedCars.length;i++){
      const car=createCar(['#87aaa7','#dca195','#e6be6e','#b5a6c6','#7590a8','#e5d9b9','#a6b595','#b97565'][i%8],i%CAR_STYLE_COUNT);
      car.rotation.y=i%2?Math.PI:0;this.scene.add(car);this.parkedCars.push(car);
    }
    this.birdFlight = new BirdFlight();
    this.birds = createBirds(this.scene);
    const target=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
    this.composer = new EffectComposer(this.renderer,target);
    this.composer.addPass(new RenderPass(this.scene,this.camera));
    this.ao = new SSAOPass(this.scene,this.camera,1,1,24);
    // r180's SSAOPass defaults to perspective depth even for this camera.
    this.ao.ssaoMaterial.defines.PERSPECTIVE_CAMERA=0;
    this.ao.depthRenderMaterial.defines.PERSPECTIVE_CAMERA=0;
    this.ao.kernelRadius=1.15;this.ao.minDistance=.00008;this.ao.maxDistance=.009;
    // Local occlusion grounds edges without blackening sunlit façades.
    this.ao.ssaoMaterial.fragmentShader=this.ao.ssaoMaterial.fragmentShader.replace(
      'vec3( 1.0 - occlusion )', 'vec3( 1.0 - occlusion * 0.64 )');
    // The normal override treats transparent meshes as opaque. Decorative
    // contact quads and particles must not become solid AO occluders.
    const overlays=[this.halo,this.lineMarker,this.contactShadow,this.particles.mesh,this.motes.mesh,...this.weather.overlays,...this.nightLights.overlays];
    const overlayVisibility=new Array(overlays.length);
    const renderAO=this.ao.render.bind(this.ao);
    this.ao.render=(...args)=>{
      overlays.forEach((mesh,i)=>{overlayVisibility[i]=mesh.visible;mesh.visible=false;});
      try{return renderAO(...args);}
      finally{overlays.forEach((mesh,i)=>{mesh.visible=overlayVisibility[i];});}
    };
    this.composer.addPass(this.ao);
    this.bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.23,.55,1.18);
    // A wide, warm shoulder with neutral tight highlights avoids a white veil.
    this.bloom.bloomTintColors[3].set(1.,.94,.87);
    this.bloom.bloomTintColors[4].set(1.,.88,.76);
    this.composer.addPass(this.bloom);
    // Passing a material preserves live render-target references: the plain
    // shader-object constructor clones uniforms, losing target textures.
    this.optics=new ShaderPass(new THREE.ShaderMaterial(createOpticsShader(this.bloom)));
    this.composer.addPass(this.optics);
    this.composer.addPass(new OutputPass());
    // FXAA operates on display-referred color and runs before film grain so
    // the fallback smooths edges without smearing the grain pattern.
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);
    this.film=new ShaderPass(filmShader);this.composer.addPass(this.film);
    this.projected = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.setQuality(settings.quality);
  }

  setQuality(quality) {
    const preset=qualityPreset(quality);
    this.settings.quality=Object.hasOwn({ high: true, balanced: true, performance: true }, quality)?quality:'balanced';
    this.ao.enabled=preset.aoScale>0;
    this.bloom.enabled=preset.bloom;
    this.optics.enabled=preset.bloom&&this.settings.lensEffects!==false;
    this.renderer.shadowMap.enabled=true;
    const size=Math.min(preset.shadows,this.renderer.capabilities.maxTextureSize);
    // A 1024px map covers larger world-space texels than Cinematic. Bias
    // must follow that footprint to avoid diagonal self-shadow banding.
    const shadowScale=preset.shadows/size;
    this.sun.shadow.bias=preset.shadowBias*shadowScale;
    this.sun.shadow.normalBias=preset.normalBias*shadowScale;
    if(this.sun.shadow.mapSize.x!==size){this.sun.shadow.mapSize.set(size,size);this.sun.shadow.map?.dispose();this.sun.shadow.map=null;}
    if(this.composer)this.resize();
  }

  resize() {
    const width=Math.max(1,this.container.clientWidth),height=Math.max(1,this.container.clientHeight);
    const preset=qualityPreset(this.settings.quality);
    const ratio=renderPixelRatio(width,height,window.devicePixelRatio,preset,this.maxRenderDimension);
    const sizeChanged=width!==this.width||height!==this.height||ratio!==this.renderRatio;
    const aoChanged=this.aoScale!==preset.aoScale;
    const bloomChanged=this.bloomActive!==preset.bloom;
    const ratioChanged=ratio!==this.renderRatio;
    this.width=width;this.height=height;this.renderRatio=ratio;
    this.aoScale=preset.aoScale;this.bloomActive=preset.bloom;

    const aspect=width/height;
    // Portrait play needs a readable rider and road, not the desktop shot
    // cropped into a narrow column. The preview still shows the city.
    const compact=aspect<.75 || height<480;
    this.viewHeight=compact?(this.settings.zoom==='extra'?52:42):(this.settings.zoom==='extra'?76:61);
    this.viewHeight=Math.max(this.viewHeight,18/aspect);
    const halfWidth=this.viewHeight*aspect/2,halfHeight=this.viewHeight/2;
    const projectionChanged=this.camera.left!==-halfWidth||this.camera.right!==halfWidth
      ||this.camera.top!==halfHeight||this.camera.bottom!==-halfHeight;
    if(projectionChanged){
      Object.assign(this.camera,{left:-halfWidth,right:halfWidth,top:halfHeight,bottom:-halfHeight});
      this.camera.updateProjectionMatrix();
    }

    const samples=chooseRenderSamples(preset.samples,this.hdrSamples);
    for(const target of [this.composer.renderTarget1,this.composer.renderTarget2]){
      if(target.samples!==samples){
        target.samples=samples;
        target.dispose(); // samples alone do not trigger WebGLRenderTarget.setSize()
      }
    }
    this.fxaa.enabled=samples===0;

    if(sizeChanged){
      if(this.renderer.getPixelRatio()!==ratio)this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width,height);
      if(ratioChanged)this.composer.setPixelRatio(ratio);
      this.composer.setSize(width,height);
      this.renderer.getDrawingBufferSize(this.film.uniforms.resolution.value);
      this.optics.uniforms.resolution.value.copy(this.film.uniforms.resolution.value);
      const pixels=this.film.uniforms.resolution.value;
      this.fxaa.uniforms.resolution.value.set(1/Math.max(1,pixels.x),1/Math.max(1,pixels.y));
    }
    // Disabled effects must not retain full-size targets after a quality
    // change. Restore their intended sizes even when DPR stayed the same.
    if(sizeChanged||aoChanged){
      this.ao.setSize(Math.max(1,Math.round(width*ratio*preset.aoScale)),
        Math.max(1,Math.round(height*ratio*preset.aoScale)));
    }
    if(sizeChanged||bloomChanged){
      this.bloom.setSize(preset.bloom?width*ratio:1,preset.bloom?height*ratio:1);
    }
    // Zoom can change the projection without changing any GPU target size.
    if(projectionChanged){
      this.ao.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix);
      this.ao.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(this.camera.projectionMatrixInverse);
    }
  }

  setColor(color) {
    this.settings.color=color;
    this.scene.remove(this.skater);
    this.skater.traverse(o=>o.geometry?.dispose());
    this.skater=createSkater(color);this.skater.scale.setScalar(SKATER_SCALE);this.scene.add(this.skater);
  }

  reset() {
    this.cameraZ=0;this.menuTime=0;this.flipTime=0;this.landing=0;this.shake=0;
    this.neighborhood.reset();this.weather.reset();this.birdFlight.reset();this.harbor.reset();
    for(const mesh of this.objects.values())this.scene.remove(mesh);
    this.objects.clear();
    this.lineMarker.visible=false;
    for(const particle of this.particles.particles){particle.age=particle.life;}
    this.particles.update(.001);
  }

  event(event) {
    // Kickflip is gameplay feedback, not an optional particle effect.
    if(event.type==='trick')this.flipTime=.6;
    if(this.settings.motion===false)return;
    const p=this.position.set(event.x,groundHeight(event.z)+(event.y||.3)+.2,event.z);
    if(event.type==='coin')this.particles.burst(p,'#ffe2a1',9,1.7);
    if(event.type==='ramp'){this.particles.burst(p,'#e4f2cc',25,3);this.landing=.15;}
    if(event.type==='land'){this.particles.burst(p,event.kickflip?'#d1f3bb':'#e4d8bc',event.kickflip?30:16,2.4);this.landing=.25;}
    if(event.type==='near-miss')this.particles.burst(p,'#fff0b0',15,3);
    if(event.type==='line-complete')this.particles.burst(p,event.gold?'#f5cf78':'#dcff52',event.gold?22:12,2.5);
    if(event.type==='hit'){this.particles.burst(p,'#f2af8d',28,4.1);this.shake=.35;}
  }

  update(dt,state,input,atmosphere=DEFAULT_ATMOSPHERE) {
    this.frame++;
    const moving=state.phase==='playing';
    const animdt=state.phase==='paused'||state.phase==='crashed'?0:dt;
    this.time+=animdt;
    this.world.update(state.z,animdt);
    this.updateAtmosphere(atmosphere);
    // The fallback terrain follows the endless course rather than ending at
    // the fixed plane's original far edge after a sufficiently long run.
    this.base.position.set(0,groundHeight(state.z)-.9,state.z);
    const pitch=state.surfacePitch ?? ROAD_ANGLE;
    const lean=state.velocityX/12;
    this.flipTime=state.grounded?0:Math.max(0,this.flipTime-animdt);
    const flipProgress=this.flipTime>0?1-this.flipTime/.6:0;
    poseSkater(this.skater,{pitch,lean,tuck:input.tuck,brake:input.brake,landing:this.landing,flipProgress});
    this.skater.position.set(state.x,groundHeight(state.z)+ROAD_SURFACE_HEIGHT+state.y+skaterContactOffset(pitch,this.skater.rotation.z),state.z);
    this.skater.userData.leftArm.rotation.z=(this.settings.motion?Math.sin(this.time*3)*.035:0)+Math.abs(lean)*.4;
    this.skater.userData.rightArm.rotation.z=(this.settings.motion?-Math.sin(this.time*3)*.035:0)-Math.abs(lean)*.4;
    this.skater.visible=!moving||state.invincible<=0||Math.sin(this.time*22)>-.4;
    this.landing=Math.max(0,this.landing-animdt);
    this.contactShadow.position.set(state.x,groundHeight(state.z)+.095,state.z);
    this.contactShadow.scale.setScalar(1+state.y*.1);
    this.contactShadow.material.opacity=Math.max(.025,.32-state.y*.055);
    this.halo.position.set(state.x,groundHeight(state.z)+.105,state.z);
    this.halo.material.opacity=moving?.46:.7;
    this.halo.scale.setScalar(1+(this.settings.motion?Math.sin(this.time*2)*.035:0));
    const cue = moving ? lineCue(state.line, state) : null;
    this.lineMarker.visible=Boolean(cue);
    if(cue){
      this.lineMarker.position.set(cue.x,groundHeight(cue.z)+ROAD_SURFACE_HEIGHT+.035,cue.z);
      this.lineMarker.scale.setScalar(cue.kind==='ramp'?1.35:.9);
    }
    const active=new Set();
    for(const obj of state.objects){
      if(obj.collected||obj.z<state.z-55||obj.z>state.z+100)continue;
      active.add(obj.id);let mesh=this.objects.get(obj.id);
      if(!mesh){let key=obj.type;
        if(obj.type==='car'){key=`car-${obj.color}-${obj.variant}`;if(!this.templates.has(key))this.templates.set(key,createCar(obj.color,obj.variant,{rolling:true}));}
        mesh=this.templates.get(key)?.clone(true);if(!mesh)continue;
        this.objects.set(obj.id,mesh);this.scene.add(mesh);
      }
      mesh.position.set(obj.x,groundHeight(obj.z)+ROAD_SURFACE_HEIGHT,obj.z);
      if(obj.type==='coin'){
        mesh.position.y+=obj.y??.85;mesh.position.y+=this.settings.motion?Math.sin(this.time*3.4+obj.id*.42)*.13:0;
        mesh.rotation.y=(this.settings.motion?this.time*.7:0)+obj.id;
      }else {mesh.rotation.x=obj.type==='ramp'?0:ROAD_ANGLE;mesh.rotation.y=obj.type==='car'?carYaw(obj):0;}
    }
    for(const [id,mesh] of this.objects){if(!active.has(id)){this.scene.remove(mesh);this.objects.delete(id);}}
    if(moving&&state.grounded&&this.settings.motion){
      this.trailTime+=dt;
      if(this.trailTime>.034){this.trailTime=0;this.particles.trail(this.position.set(state.x,groundHeight(state.z)+.18,state.z-.75),atmosphere.snowCover>.2?'#edf3f4':atmosphere.wetness>.25?'#b4d4e2':input.brake?'#f9dfae':'#d9d4bf',input.brake?4:1);}
    }
    if(this.settings.motion) {
      this.particles.mesh.visible=true;
      this.particles.update(animdt);
    } else if(this.particles.mesh.visible) {
      // Clear old bursts as well as preventing new optional particles.
      for(const particle of this.particles.particles)particle.age=particle.life;
      this.particles.update(0);
      this.particles.mesh.visible=false;
    }
    this.neighborhood.update(animdt,state.z,{active:state.phase!=='paused'&&state.phase!=='crashed',motion:this.settings.motion});
    for(let i=0;i<this.neighbors.length;i++){
      const neighbor=this.neighbors[i],person=this.neighborhood.pedestrians[i];
      const gait=person.speed>0?Math.sin(person.stride):0;
      neighbor.position.set(person.x,groundHeight(person.z)+SIDEWALK_SURFACE_HEIGHT+Math.abs(gait)*.018,person.z);
      neighbor.rotation.set(ROAD_ANGLE,person.direction<0?Math.PI:0,gait*.013);
    }
    const dog=this.neighborhood.dog;
    this.dog.position.set(dog.x,groundHeight(dog.z)+SIDEWALK_SURFACE_HEIGHT,dog.z);
    this.dog.rotation.set(ROAD_ANGLE,dog.direction<0?Math.PI:0,0);
    for(let i=0;i<this.parkedCars.length;i++){
      const car=this.parkedCars[i],park=this.neighborhood.parkedCars[i];
      car.position.set(park.x,groundHeight(park.z)+SERVICE_LANE_SURFACE_HEIGHT,park.z);car.rotation.x=ROAD_ANGLE;
    }
    this.weather.update(animdt,atmosphere,state.z,{motion:this.settings.motion,quality:this.settings.quality,
      active:state.phase!=='paused'&&state.phase!=='crashed',objects:state.objects,pixelRatio:this.renderer.getPixelRatio()});
    this.nightLights.update(atmosphere,this.world,state.objects,state.z,this.settings.quality,moving?animdt:0);
    this.motes.update(this.time,atmosphere,state.z,this.settings,this.renderer.getPixelRatio());
    poseBirds(this.birds, this.birdFlight.update(animdt, state.z, this.settings.motion !== false));
    this.harbor.update(animdt,state.z,this.settings.motion!==false,atmosphere);
    this.cameraZ=THREE.MathUtils.lerp(this.cameraZ,state.z,1-Math.exp(-animdt*10));
    const menuMotion=state.phase==='ready'&&this.settings.motion;
    if(menuMotion)this.menuTime+=animdt;
    else this.menuTime=0;
    const shot=menuCameraOffset(this.menuTime,this.width/this.height,menuMotion);
    const z=this.cameraZ+12;
    const y=groundHeight(z);
    this.shake=Math.max(0,this.shake-animdt);
    const shake=this.settings.motion?Math.sin(this.time*100)*this.shake*.22:0;
    // Reduce diagonal drift in portrait so the road stays on screen for
    // longer; retain the original angled city view on wider displays.
    const cameraSide=this.width/this.height<.75?5:19;
    this.camera.position.set(cameraSide+shot.side+shake,y+94+shot.height,z+28+shot.depth);
    this.camera.lookAt(state.x*.1+shot.target,y+.1,z);
    this.camera.updateMatrixWorld();
    // Snap the following light in its own image plane: shadows stay attached
    // to the tiny voxels instead of crawling as the camera moves downhill.
    this.shadowCenter.set(0,y,z);
    this.shadowRight.set(0,1,0).cross(this.sunDirection).normalize();
    this.shadowUp.crossVectors(this.sunDirection,this.shadowRight).normalize();
    const texel=160/this.sun.shadow.mapSize.x;
    const right=this.shadowCenter.dot(this.shadowRight),up=this.shadowCenter.dot(this.shadowUp);
    this.shadowCenter.addScaledVector(this.shadowRight,Math.round(right/texel)*texel-right);
    this.shadowCenter.addScaledVector(this.shadowUp,Math.round(up/texel)*texel-up);
    this.sun.target.position.copy(this.shadowCenter);
    this.sun.position.copy(this.shadowCenter).addScaledVector(this.sunDirection,105);
    this.sun.target.updateMatrixWorld();
    updateCinematicUniforms(this.optics,this.film,this.settings,atmosphere,this.time);
    setSurfaceTime(this.settings.motion?this.time:0);
    this.renderFrame();
  }

  renderFrame() {
    this.renderer.info.reset();
    this.renderer.shadowMap.needsUpdate=true;
    this.composer.render();
  }

  updateAtmosphere(e) {
    const night=e.night||0,day=e.daylight??1,dusk=e.dusk||0,cloud=e.cloud||0;
    const palette=this.lightColors;
    this.scene.background.copy(palette.skyDay).lerp(palette.skyDusk,dusk*.75).lerp(palette.skyNight,night);
    if(night<.6)this.scene.background.lerp(palette.skyCloud,cloud*.5);
    this.scene.fog.color.copy(this.scene.background);
    // Keep the near road legible from the high camera, even in coastal fog.
    this.scene.fog.near=105-(e.fog||0)*19;
    this.scene.fog.far=255-(e.fog||0)*115-(e.rain||0)*30;
    this.sun.color.copy(palette.day).lerp(palette.dusk,dusk).lerp(palette.night,night);
    this.sun.intensity=(.48+day*3.12)*(1-cloud*.64);
    this.fillLight.color.copy(palette.fillDay).lerp(palette.fillNight,night);
    this.fillLight.intensity=.17+night*.23+cloud*.24;
    const hour=e.hour??15.5,angle=(hour-6)/12*Math.PI;
    this.sunDirection.set(Math.cos(angle)*.8,Math.max(.25,Math.sin(angle)),.43).normalize().lerp(SUN_DIRECTION,night).normalize();
    orientSkyToLight(this.scene.environmentRotation,this.sunDirection,this.skyRotationQuaternion);
    const sky=skyBlendForEnvironment(e,this.skyBlend);
    for(const phase of [sky.from,sky.to]) {
      if(!this.skyTargets.has(phase))this.skyTargets.set(phase,createDaylightEnvironment(this.renderer,phase));
    }
    this.scene.environment=this.skyTargets.get(sky.from).texture;
    setSurfaceSky(this.skyTargets.get(sky.to).texture,sky.blend);
    this.scene.environmentIntensity=(.59-night*.13)*(1-cloud*.28);
    this.renderer.toneMappingExposure=.88+night*.14;
    this.bloom.strength=.23+night*.12+dusk*.025;
    setCoinLighting(night);
    setCarVisuals(this.settings.motion !== false,e);
    setSurfaceEnvironment({wetness:e.wetness||0,snow:e.snowCover||0,night,season:e.season||'summer',seasonWeights:e.seasonWeights});
  }

  playerScreen(state) {
    this.projected.set(state.x,groundHeight(state.z)+state.y+2.6,state.z).project(this.camera);
    return {x:(this.projected.x*.5+.5)*this.width,y:(-.5*this.projected.y+.5)*this.height};
  }
  stats(){return {calls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles,geometries:this.renderer.info.memory.geometries,textures:this.renderer.info.memory.textures};}
  dispose(){
    this.world.dispose();this.particles.dispose();this.weather.dispose();this.nightLights.dispose();this.motes.dispose();
    const geometries=new Set(),materials=new Set();
    const collect=root=>root.traverse(o=>{
      if(o.geometry)geometries.add(o.geometry);
      if(o.material)for(const material of (Array.isArray(o.material)?o.material:[o.material]))materials.add(material);
    });
    collect(this.scene);for(const template of this.templates.values())collect(template);
    for(const geometry of geometries)geometry.dispose();
    for(const material of materials)material.dispose();
    setSurfaceSky(null);
    this.contactTexture.dispose();for(const target of this.skyTargets.values())target.dispose();this.sun.shadow.dispose();
    // EffectComposer does not own/dispose its passes. r180 SSAOPass also
    // leaves its sample shader and noise texture to the caller.
    this.ao.ssaoMaterial.dispose();this.ao.noiseTexture.dispose();
    // r180's bloom pass also omits its highlight-extraction material.
    this.bloom.materialHighPassFilter.dispose();
    for(const pass of this.composer.passes)pass.dispose?.();
    this.composer.dispose();disposeSurfaceResources();this.renderer.dispose();
  }
}
