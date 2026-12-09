import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { renderPixelRatio, chooseRenderSamples } from '../src/render-targets.js';
import { qualityPreset } from '../src/lighting.js';
import { opticsPreset } from '../src/cinematic.js';
import { SkateScene } from '../src/scene.js';
import { ParticleSystem } from '../src/actors.js';

test('pixel budgets and physical GPU dimensions limit large displays', () => {
  for (const quality of ['high','balanced','performance']) {
    const preset=qualityPreset(quality);
    assert.equal(renderPixelRatio(960,540,3,preset,16384),preset.pixelRatio);
    for (const [width,height,dpr,limit] of [[3840,2160,2,16384],[7680,4320,2,4096],[9000,300,1,2048],[375,812,3,8192]]) {
      const ratio=renderPixelRatio(width,height,dpr,preset,limit);
      assert.ok(ratio>0 && ratio<=dpr && ratio<=preset.pixelRatio);
      assert.ok(width*height*ratio*ratio<=preset.maxPixels+1e-7);
      assert.ok(width*ratio<=limit+1e-7 && height*ratio<=limit+1e-7);
    }
  }
  assert.equal(renderPixelRatio(640,360,NaN,qualityPreset('high'),8192),1);
  for (const key of ['__proto__','constructor','toString','invalid']) {
    assert.equal(qualityPreset(key),qualityPreset('balanced'));
    assert.equal(opticsPreset(key),opticsPreset('balanced'));
  }
});

test('MSAA uses supported half-float counts and falls back to FXAA', () => {
  assert.equal(chooseRenderSamples(4,[8,4,2]),4);
  assert.equal(chooseRenderSamples(4,[8,2]),2);
  assert.equal(chooseRenderSamples(2,new Int32Array([4,1])),1);
  assert.equal(chooseRenderSamples(2,[4]),0);
  assert.equal(chooseRenderSamples(4,[]),0);
  assert.equal(chooseRenderSamples(0,[4,2,1]),0);
  assert.deepEqual(['high','balanced','performance'].map(q=>qualityPreset(q).samples),[4,2,0]);
});

test('each complete composer frame resets counters and requests a fresh shadow map', () => {
  const order=[];
  const renderer={info:{reset(){order.push('reset');}},shadowMap:{needsUpdate:false}};
  const composer={render(){
    assert.equal(renderer.shadowMap.needsUpdate,true);
    renderer.shadowMap.needsUpdate=false;
    order.push('render');
  }};
  const view={renderer,composer};
  SkateScene.prototype.renderFrame.call(view);
  SkateScene.prototype.renderFrame.call(view);
  assert.deepEqual(order,['reset','render','reset','render']);
});

test('resize avoids repeated allocations and restores quality and zoom changes at identical DPR', () => {
  const calls=[];
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,500);
  const projection=new THREE.Matrix4(),inverse=new THREE.Matrix4();
  const target=()=>({samples:0,dispose(){calls.push('dispose');}});
  const renderer={pixelRatio:1,getPixelRatio(){return this.pixelRatio;},
    setPixelRatio(ratio){this.pixelRatio=ratio;calls.push('dpr');},
    setSize(w,h){calls.push('renderer');this.width=w;this.height=h;},
    getDrawingBufferSize(v){return v.set(Math.floor(this.width*this.pixelRatio),Math.floor(this.height*this.pixelRatio));}};
  const sizePass=label=>({setSize(w,h){calls.push(label);this.width=w;this.height=h;}});
  const view={container:{clientWidth:800,clientHeight:600},settings:{quality:'balanced',zoom:'extra'},
    camera,renderer,maxRenderDimension:8192,hdrSamples:[4,2],
    composer:{renderTarget1:target(),renderTarget2:target(),setSize(){calls.push('composer');},setPixelRatio(){calls.push('composer-dpr');}},
    ao:{...sizePass('ao'),ssaoMaterial:{uniforms:{cameraProjectionMatrix:{value:projection},cameraInverseProjectionMatrix:{value:inverse}}}},
    bloom:sizePass('bloom'),
    film:{uniforms:{resolution:{value:new THREE.Vector2()}}},
    optics:{uniforms:{resolution:{value:new THREE.Vector2()}}},
    fxaa:{uniforms:{resolution:{value:new THREE.Vector2()}}}};
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:{devicePixelRatio:1},configurable:true});
  const resize=()=>SkateScene.prototype.resize.call(view);
  try {
    resize();
    assert.equal(view.composer.renderTarget1.samples,2);
    assert.equal(view.fxaa.enabled,false);
    assert.equal(view.ao.width,400);
    calls.length=0;
    resize();
    assert.deepEqual(calls,[]);
    view.settings.zoom='wide';
    resize();
    assert.deepEqual(calls,[]);
    assert.ok(projection.equals(camera.projectionMatrix));
    assert.ok(inverse.equals(camera.projectionMatrixInverse));
    view.settings.quality='performance';
    resize();
    assert.equal(view.composer.renderTarget1.samples,0);
    assert.equal(view.composer.renderTarget2.samples,0);
    assert.equal(view.fxaa.enabled,true);
    assert.deepEqual([view.ao.width,view.ao.height,view.bloom.width,view.bloom.height],[1,1,1,1]);
    assert.ok(!calls.includes('renderer')&&!calls.includes('composer'));
    calls.length=0;
    view.settings.quality='high';
    resize();
    assert.equal(view.composer.renderTarget1.samples,4);
    assert.equal(view.fxaa.enabled,false);
    assert.deepEqual([view.ao.width,view.ao.height,view.bloom.width,view.bloom.height],[800,600,800,600]);
    window.devicePixelRatio=2;
    resize();
    assert.equal(renderer.pixelRatio,1.75);
    assert.ok(view.fxaa.uniforms.resolution.value.equals(new THREE.Vector2(1/1400,1/1050)));
  } finally {
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);
    else delete globalThis.window;
  }
});

test('particles pack live matrices and colors even when ring slots expire out of order', () => {
  const scene=new THREE.Scene(), particles=new ParticleSystem(scene,3);
  const velocity=new THREE.Vector3(), matrix=new THREE.Matrix4(), color=new THREE.Color();
  const emit=(x,c,life)=>particles.emit(new THREE.Vector3(x,0,0),c,velocity,life,.1,0);
  try {
    assert.equal(particles.mesh.count,0);
    emit(1,'#ff0000',1);emit(2,'#00ff00',.01);emit(3,'#0000ff',1);
    particles.update(.02);
    assert.equal(particles.mesh.count,2);
    particles.mesh.getMatrixAt(1,matrix);
    assert.equal(matrix.elements[12],3);
    particles.mesh.getColorAt(1,color);
    assert.ok(color.equals(new THREE.Color('#0000ff')));
    emit(4,'#ffffff',1); // overwrite the oldest ring slot
    particles.update(0);
    assert.equal(particles.mesh.count,2);
    particles.mesh.getMatrixAt(0,matrix);
    assert.equal(matrix.elements[12],4);
    particles.mesh.getColorAt(0,color);
    assert.ok(color.equals(new THREE.Color('#ffffff')));
    for(const p of particles.particles)p.age=p.life;
    particles.update(0);
    assert.equal(particles.mesh.count,0);
  } finally {particles.dispose();}
});
