import { spawn } from 'node:child_process';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const output = 'qa-captures';
await mkdir(output,{recursive:true});
const origin = 'http://127.0.0.1:4173';
const server = spawn(process.execPath,[resolve('node_modules/vite/bin/vite.js'),
  '--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'inherit'});
let browser;
let activePage;
const errors = [];
const shaderErrorPattern = /shader.*(?:error|fail)|(?:compile|link).*shader|INVALID_OPERATION.*(?:program|uniform)|WebGL.*context.*lost/i;
async function prepare(page) {
  page.setDefaultTimeout(90000);
  page.on('pageerror',error=>{errors.push(error.message);console.error('Page error:',error.message);});
  page.on('console',message=>{
    if((message.type()==='error' || shaderErrorPattern.test(message.text())) && !message.text().includes('favicon.ico')) {errors.push(message.text());console.error('Browser error:',message.text());}
  });
  await page.addInitScript(()=>{
    localStorage.setItem('endless-sk8-settings',JSON.stringify({
      quality:'performance',zoom:'extra',motion:false,muted:true,
    }));
  });
}
async function prepareGame(page) {
  await prepare(page);
  await page.bringToFront();
  await page.goto(origin+'/',{timeout:90000});
  await page.locator('#loading').waitFor({state:'hidden'});
  assert.ok(await page.locator('#error-panel').isHidden(),'game could not initialize');
}
async function startGame(page) {
  await page.bringToFront();
  await page.locator('#play-button').click();
  await page.locator('#hud').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#app').classList.contains('is-playing') && !document.querySelector('#app').classList.contains('is-paused') && parseInt(document.querySelector('#distance-value').textContent,10)>=2,null,{polling:250,timeout:90000});
  assert.ok(await page.locator('#error-panel').isHidden(),'error during gameplay');
}
async function assertLayout(page,phase) {
  const errors=await page.evaluate(phase=>{
    const issues=[];
    const rect=el=>el.getBoundingClientRect();
    const intersects=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
    const visible=el=>el&&!el.hidden&&el.getClientRects().length>0;
    const viewport={left:0,top:0,right:innerWidth,bottom:innerHeight};
    const inside=(r,box)=>r.left>=box.left-1&&r.top>=box.top-1&&r.right<=box.right+1&&r.bottom<=box.bottom+1;
    const check=(selector,within=viewport)=>{
      const el=document.querySelector(selector);
      if(!visible(el)||!inside(rect(el),within))issues.push('Outside layout: '+selector);
    };
    check('#game-view');
    const view=rect(document.querySelector('#game-view'));
    if(view.width<120||view.height<120)issues.push('Game viewport is too small');
    const actions=Array.from(document.querySelectorAll('.topbar-actions button')).filter(visible);
    for(const action of actions) {
      if(!inside(rect(action),viewport))issues.push('Header button clipped: '+action.id);
      if(rect(action).width<44||rect(action).height<44)issues.push('Small header target: '+action.id);
    }
    if(phase==='ready'){
      check('#welcome');check('#home-button');
      const menu=document.querySelector('#welcome'),box=rect(menu);
      if(intersects(box,view))issues.push('Menu covers the actual game viewport');
      for(const id of ['#play-button','#help-button']){
        const button=document.querySelector(id),b=rect(button);
        if(b.left<box.left||b.right>box.right||b.height<44)issues.push('Menu action clipped/small: '+id);
      }
      if(menu.scrollWidth>menu.clientWidth+1)issues.push('Menu has horizontal overflow');
      if(innerHeight>=568 && innerWidth<=570){
        const records=document.querySelector('.record-strip');
        if(!inside(rect(records),box))issues.push('Personal records are clipped in the initial portrait menu');
      }
    } else if(phase==='playing'){
      check('#hud');check('#pause-button');
      const hud=rect(document.querySelector('#hud'));
      for(const action of actions)if(intersects(hud,rect(action)))issues.push('HUD overlaps '+action.id);
      for(const stat of document.querySelectorAll('.hud-stat')){
        if(!inside(rect(stat),hud)||stat.scrollWidth>stat.clientWidth+2)issues.push('Clipped HUD stat: '+stat.className);
      }
      const touch=document.querySelector('#mobile-controls');
      if(visible(touch)){
        for(const button of touch.querySelectorAll('button')){
          const b=rect(button);
          if(!inside(b,viewport)||b.width<44||b.height<44)issues.push('Invalid touch target: '+button.dataset.control);
          if(intersects(hud,b))issues.push('Touch controls overlap HUD');
        }
        const groups=[...touch.querySelectorAll('.steering-controls,.action-controls')];
        if(intersects(rect(groups[0]),rect(groups[1])))issues.push('Touch groups overlap');
      }
    }
    if(document.documentElement.scrollWidth>innerWidth+1)issues.push('Page has horizontal overflow');
    if(phase==='ready' && !document.querySelector('#welcome-title').textContent.includes('Skate'))issues.push('Unexpected menu heading');
    return issues;
  },phase);
  assert.deepEqual(errors,[],`${phase} layout at ${JSON.stringify(page.viewportSize())}`);
}
async function checkModal(page,title) {
  await page.locator('#modal-backdrop').waitFor({state:'visible'});
  assert.equal(await page.locator('#modal-title').textContent(),title);
  assert.ok(await page.locator('#game-view').evaluate(el=>el.inert),'Background must be inert');
  assert.ok(await page.locator('#modal').evaluate(el=>el.contains(document.activeElement)||el===document.activeElement),'Dialog must own focus');
}
async function capture(page,name) {
  const screenshot = await page.screenshot({path:`${output}/${name}.png`,timeout:90000});
  // A screenshot of a black/empty canvas is not a successful render.
  // Measure a downsampled image in a temporary 2D canvas, not the WebGL
  // drawing buffer (which need not be preserved between frames).
  const stats = await page.evaluate(async (base64)=>{
    const image=new Image();
    image.src='data:image/png;base64,'+base64;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=64; canvas.height=64;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,64,64);
    const pixels=ctx.getImageData(0,0,64,64).data;
    const colors=new Set();
    let sum=0,sumSquares=0;
    for(let i=0;i<pixels.length;i+=4){
      colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));
      const l=0.2126*pixels[i]+0.7152*pixels[i+1]+0.0722*pixels[i+2];
      sum+=l;sumSquares+=l*l;
    }
    const count=pixels.length/4;
    return {colors:colors.size,contrast:Math.sqrt(Math.max(0,sumSquares/count-(sum/count)**2))};
  },screenshot.toString('base64'));
  assert.ok(stats.colors>20&&stats.contrast>5,`${name}: blank or nearly uniform image ${JSON.stringify(stats)}`);
  console.log(name,JSON.stringify(stats));
}
try {
  let ready=false;
  for(let i=0;i<100;i++){
    try{ if((await fetch(origin)).ok){ready=true;break;} }catch{}
    await delay(300);
  }
  assert.ok(ready,'Vite did not become ready');
  // CI uses software WebGL only; this flag enables Chromium's SwiftShader.
  browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const fixture=await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
  activePage=fixture;
  await prepare(fixture);
  await fixture.goto(origin+'/tests/geometry-preview.html',{timeout:90000});
  await fixture.waitForFunction(()=>typeof window.renderGeometryCase==='function');
  for(const name of ['overview','ramp','kickflip','roof','waterfront','street','materials','recycled']){
    const info=await fixture.evaluate(name=>window.renderGeometryCase(name,'performance'),name);
    assert.equal(info.blocks,6);
    assert.equal(info.shaderErrors,0);
    assert.equal(info.aoEnabled,false);
    await capture(fixture,'mesh-'+name);
  }
  // Software WebGL is intentionally bounded: only two views per enhanced
  // tier, with no animation loop. These exercise environment reflections,
  // postprocessing and orthographic AO that Performance cannot verify.
  for(const quality of ['balanced','high']) for(const name of ['overview','materials']){
    const info=await fixture.evaluate(({name,quality})=>window.renderGeometryCase(name,quality),{name,quality});
    assert.equal(info.quality,quality);
    assert.equal(info.shaderErrors,0);
    const aoScale=quality==='high'?1:.5;
    assert.equal(info.aoEnabled,true);
    assert.equal(info.aoWidth,Math.round(info.width*info.pixelRatio*aoScale));
    assert.equal(info.aoHeight,Math.round(info.height*info.pixelRatio*aoScale));
    await capture(fixture,`render-${quality}-${name}`);
  }
  // Returning to the lightweight tier verifies live render-target changes.
  const restored=await fixture.evaluate(()=>window.renderGeometryCase('overview','performance'));
  assert.equal(restored.shaderErrors,0);
  assert.equal(restored.aoEnabled,false);
  assert.deepEqual(errors,[],'fixture browser or WebGL errors');
  await fixture.close();

  const page=await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
  activePage=page;
  await prepareGame(page);
  await assertLayout(page,'ready');
  await capture(page,'desktop-ready');
  await page.locator('#help-button').focus();
  await page.keyboard.press('Space');
  await checkModal(page,'How to play');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#help-button').evaluate(el=>document.activeElement===el),'Focus must return to help');
  await page.locator('[aria-label="Mint rider"]').click();
  assert.equal(await page.locator('[aria-label="Mint rider"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('endless-sk8-settings')).color),'#87c9ba');
  await startGame(page);
  await assertLayout(page,'playing');
  await capture(page,'desktop-playing');
  await page.keyboard.press('KeyP');
  await checkModal(page,'Paused');
  const pausedDistance=await page.locator('#distance-value').textContent();
  await page.locator('[data-action="settings"]').click();
  await checkModal(page,'Settings');
  await page.locator('#zoom-setting').selectOption('wide');
  await page.locator('#fps-setting').check();
  await capture(page,'desktop-settings');
  await page.locator('[data-action="close"]').click();
  await checkModal(page,'Paused');
  assert.equal(await page.locator('#distance-value').textContent(),pausedDistance,'Settings must not resume a paused ride');
  await page.keyboard.press('Escape');
  await page.locator('#modal-backdrop').waitFor({state:'hidden'});
  assert.ok(await page.locator('#game-view').evaluate(el=>!el.inert&&document.activeElement===el),'Resume must restore game focus');
  await page.locator('#pause-button').click();
  await checkModal(page,'Paused');
  await page.locator('[data-action="restart"]').click();
  await page.locator('#modal-backdrop').waitFor({state:'hidden'});
  await page.locator('#pause-button').click();
  await page.locator('[data-action="home"]').click();
  await page.locator('#welcome').waitFor({state:'visible'});
  await assertLayout(page,'ready');
  await page.close();

  const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  activePage=mobile;
  await prepareGame(mobile);
  await assertLayout(mobile,'ready');
  await capture(mobile,'mobile-ready');
  await startGame(mobile);
  await mobile.locator('#mobile-controls').waitFor({state:'visible'});
  await assertLayout(mobile,'playing');
  assert.equal(await mobile.locator('[data-control]').count(),5);
  assert.ok(await mobile.locator('#controls-hint').isHidden(),'Touch must not display keyboard hints');
  await capture(mobile,'mobile-playing');
  await mobile.setViewportSize({width:320,height:568});
  await assertLayout(mobile,'playing');
  await capture(mobile,'mobile-small-playing');
  await mobile.setViewportSize({width:844,height:390});
  await assertLayout(mobile,'playing');
  await capture(mobile,'mobile-landscape-playing');
  await mobile.locator('#pause-button').tap();
  await checkModal(mobile,'Paused');
  await mobile.locator('[data-action="help"]').tap();
  await checkModal(mobile,'How to play');
  assert.ok((await mobile.locator('#modal-content').textContent()).includes('Tap again while airborne'));
  await mobile.locator('#modal-close').tap();
  await checkModal(mobile,'Paused');
  await mobile.locator('[data-action="home"]').tap();
  await mobile.locator('#welcome').waitFor({state:'visible'});
  await assertLayout(mobile,'ready');
  await mobile.setViewportSize({width:320,height:568});
  await assertLayout(mobile,'ready');
  await capture(mobile,'mobile-small-ready');
  await mobile.locator('#play-button').scrollIntoViewIfNeeded();
  await mobile.close();
  assert.deepEqual(errors,[],'browser or WebGL errors');
} catch(error) {
  // Preserve the actual UI state and browser errors when any smoke assertion
  // fails, rather than leaving a timeout with no indication of game phase.
  const details={message:String(error),errors};
  if(activePage&&!activePage.isClosed()){
    try {
      details.page=await activePage.evaluate(()=>({
        url:location.href,visibility:document.visibilityState,focused:document.hasFocus(),
        classes:document.querySelector('#app')?.className,
        distance:document.querySelector('#distance-value')?.textContent,
        fps:document.querySelector('#performance-meter')?.textContent,
        modal:document.querySelector('#modal-backdrop')?.hidden===false,
        error:document.querySelector('#error-panel')?.hidden===false
          ?document.querySelector('#error-message')?.textContent:null,
        shaderErrors:window.geometryShaderErrors ?? [],
      }));
      await activePage.screenshot({path:`${output}/failure.png`,timeout:10000});
    } catch(diagnosticError){details.diagnosticError=String(diagnosticError);}
  }
  await writeFile(`${output}/failure.json`,JSON.stringify(details,null,2));
  console.error('Smoke test failed:',JSON.stringify(details));
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
