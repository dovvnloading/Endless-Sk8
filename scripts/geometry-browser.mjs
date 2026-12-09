import { spawn } from 'node:child_process';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { WEATHER_BUDGETS } from '../src/weather.js';
import { NIGHT_LIGHT_BUDGET } from '../src/night-lights.js';
import { opticsPreset } from '../src/cinematic.js';

const suite = process.argv[2] ?? 'all';
assert.ok(['all','fixtures','ui'].includes(suite),'Unknown QA suite: '+suite);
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
    // Each new test context starts clean. Do not overwrite preferences on
    // reload: persistence is part of the user-facing conditions contract.
    if(!localStorage.getItem('endless-sk8-settings')){
      localStorage.setItem('endless-sk8-settings',JSON.stringify({
        quality:'performance',zoom:'extra',motion:false,muted:true,
      }));
    }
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
    check('#conditions-button');
    const conditions=document.querySelector('#conditions-button'),conditionsBox=rect(conditions);
    if(conditionsBox.width<44||conditionsBox.height<44)issues.push('Small ride conditions target');
    if(conditions.inert)issues.push('Ride conditions unexpectedly inert outside a dialog');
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
      if(!inside(conditionsBox,view))issues.push('Ride conditions must remain in the world preview');
      for(const id of ['#play-button','#help-button','#history-button']){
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
      check('#line-card');
      const lineCard=rect(document.querySelector('#line-card'));
      if(intersects(lineCard,conditionsBox))issues.push('Line card overlaps ride conditions');
      for(const action of actions)if(intersects(lineCard,rect(action)))issues.push('Line card overlaps '+action.id);
      for(const goal of document.querySelectorAll('.line-goal'))if(!inside(rect(goal),lineCard)||goal.scrollWidth>goal.clientWidth+2)issues.push('Clipped line goal');
      for(const selector of ['.line-meta','.line-title-row','.line-guide','.line-footer']){
        const element=document.querySelector(selector);
        if(!inside(rect(element),lineCard)||element.scrollWidth>element.clientWidth+2)issues.push('Clipped line detail: '+selector);
      }
      for(const action of actions)if(intersects(hud,rect(action)))issues.push('HUD overlaps '+action.id);
      if(intersects(hud,conditionsBox))issues.push('Ride conditions overlaps HUD');
      if(innerWidth<=570&&innerHeight<=650&&innerHeight>innerWidth){
        const pause=rect(document.querySelector('#pause-button'));
        if(conditionsBox.width>54||conditionsBox.height>54)issues.push('Compact conditions control obscures the rider corridor');
        if(conditionsBox.left<hud.right-1)issues.push('Compact conditions control intrudes into the road below HUD');
        if(conditionsBox.top<pause.bottom+4)issues.push('Compact conditions control needs clearance below Pause');
      }
      for(const action of actions)if(intersects(conditionsBox,rect(action)))issues.push('Ride conditions overlaps '+action.id);
      for(const selector of ['#controls-hint','#performance-meter']){
        const element=document.querySelector(selector);
        if(visible(element)&&intersects(conditionsBox,rect(element)))issues.push('Ride conditions overlaps '+selector);
      }
      for(const stat of [...document.querySelectorAll('.hud-stat')].filter(visible)){
        if(!inside(rect(stat),hud)||stat.scrollWidth>stat.clientWidth+2)issues.push('Clipped HUD stat: '+stat.className);
      }
      const touch=document.querySelector('#mobile-controls');
      if(visible(touch)){
        for(const button of touch.querySelectorAll('button')){
          const b=rect(button);
          if(!inside(b,viewport)||b.width<44||b.height<44)issues.push('Invalid touch target: '+button.dataset.control);
          if(intersects(hud,b)||intersects(lineCard,b))issues.push('Touch controls overlap run telemetry');
          if(intersects(conditionsBox,b))issues.push('Ride conditions overlaps touch '+button.dataset.control);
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
  assert.ok(await page.locator('#conditions-button').evaluate(el=>el.inert),'Ride conditions must be inert behind a dialog');
  assert.ok(await page.locator('#modal').evaluate(el=>el.contains(document.activeElement)||el===document.activeElement),'Dialog must own focus');
}
async function checkConditionPreferences(page,expected) {
  const values=await page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('endless-sk8-settings'));
    return {
      selected:{timeOfDay:document.querySelector('#time-setting').value,
        weather:document.querySelector('#weather-setting').value,season:document.querySelector('#season-setting').value},
      saved:{timeOfDay:saved.timeOfDay,weather:saved.weather,season:saved.season},
    };
  });
  assert.deepEqual(values.selected,expected,'conditions controls must reflect the chosen preset');
  assert.deepEqual(values.saved,expected,'conditions choices must persist immediately');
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
    return {colors:colors.size,luminance:sum/count,contrast:Math.sqrt(Math.max(0,sumSquares/count-(sum/count)**2))};
  },screenshot.toString('base64'));
  assert.ok(stats.colors>20&&stats.contrast>5,`${name}: blank or nearly uniform image ${JSON.stringify(stats)}`);
  console.log(name,JSON.stringify(stats));
  return stats;
}
try {
  let ready=false;
  for(let i=0;i<100;i++){
    try{ if((await fetch(origin)).ok){ready=true;break;} }catch{}
    await delay(300);
  }
  assert.ok(ready,'Vite did not become ready');
  // CI uses software WebGL only; this flag enables Chromium's SwiftShader.
  browser=await chromium.launch({headless:true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  if(suite!=='ui') {
  const fixture=await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
  activePage=fixture;
  await prepare(fixture);
  await fixture.goto(origin+'/tests/geometry-preview.html',{timeout:90000});
  await fixture.waitForFunction(()=>typeof window.renderGeometryCase==='function');
  let daylightOverview;
  const renderBudgets=[];
  for(const name of ['overview','ramp','kickflip','roof','waterfront','street','street-macro','street-macro-rain','street-macro-recycled','sidewalk-frontage','yard-gardens','materials','fleet','ai-traffic','recycled','harbor-landmark','ridge-landmark','district-mosaic']){
    const info=await fixture.evaluate(name=>window.renderGeometryCase(name,'performance'),name);
    assert.equal(info.blocks,6);
    assert.equal(info.shaderErrors,0);
    assert.equal(info.aoEnabled,false);
    const image=await capture(fixture,'mesh-'+name);
    if(name.startsWith('street-macro')){
      assert.ok(info.renderBudget.calls<450,name+': render call budget');
      assert.ok(info.renderBudget.triangles>0,name+': missing geometry');
      if(name==='street-macro-rain')assert.ok(info.environment.wetness>.95,'rain fixture not wet');
    }
    if(name==='overview')daylightOverview=image;
    renderBudgets.push(info);
  }
  // Software WebGL is intentionally bounded: only two views per enhanced
  // tier, with no animation loop. These exercise environment reflections,
  // postprocessing and orthographic AO that Performance cannot verify.
  for(const quality of ['balanced','high']) for(const name of ['overview','materials','fleet','street-macro']){
    const info=await fixture.evaluate(({name,quality})=>window.renderGeometryCase(name,quality),{name,quality});
    assert.equal(info.quality,quality);
    assert.equal(info.shaderErrors,0);
    const aoScale=quality==='high'?1:.5;
    assert.equal(info.aoEnabled,true);
    assert.equal(info.aoWidth,Math.round(info.width*info.pixelRatio*aoScale));
    assert.equal(info.aoHeight,Math.round(info.height*info.pixelRatio*aoScale));
    await capture(fixture,`render-${quality}-${name}`);
    renderBudgets.push(info);
  }
  // Exercise every new lighting/material path on all tiers. The diagnostic
  // page has no animation loop, keeping software WebGL cost predictable.
  for(const quality of ['performance','balanced','high']) {
    const names=quality==='performance'?['night','night-street','fleet-night','rain','rainy-night','winter','autumn','spring','fog','sunset','sunset-street']:['night','night-street','rain','rainy-night','ai-traffic-rain','winter','autumn','sunset','sunset-street'];
    for(const name of names){
      const info=await fixture.evaluate(({name,quality})=>window.renderGeometryCase(name,quality),{name,quality});
      assert.equal(info.shaderErrors,0,`${quality}/${name}: shader diagnostics`);
      assert.equal(info.blocks,6,'climate must not allocate extra world blocks');
      assert.equal(info.weatherBudget.overlays,4,'weather must keep a fixed set of overlay meshes');
      assert.ok(info.renderBudget.calls<450,`${quality}/${name}: unbounded render calls ${info.renderBudget.calls}`);
      assert.equal(info.opticsEnabled,quality!=='performance');
      assert.ok(info.motes<=opticsPreset(quality).motes);
      assert.ok(info.lightBudget.halos<=NIGHT_LIGHT_BUDGET.halos);
      assert.ok(info.lightBudget.reflections<=NIGHT_LIGHT_BUDGET.reflections);
      if((name==='rainy-night'||name==='ai-traffic-rain')&&quality!=='performance')assert.ok(info.lightBudget.reflections>0,'wet night must produce light reflections');
      const budget=WEATHER_BUDGETS[quality];
      for(const field of ['rain','snow','drift','splashes']){
        assert.ok(info.weatherBudget[field]<=budget[field],`${quality}/${name}: exceeded ${field} budget`);
      }
      if(name==='rain'){
        assert.equal(info.environment.weather,'rain');assert.ok(info.environment.wetness>.95);
        assert.equal(info.weatherBudget.rain,budget.rain);assert.equal(info.weatherBudget.splashes,budget.splashes);
      }
      if(name==='winter'){
        assert.equal(info.environment.season,'winter');assert.ok(info.environment.snow>.9);
        assert.equal(info.weatherBudget.snow,budget.snow);
      }
      if(name==='autumn')assert.equal(info.weatherBudget.drift,budget.drift);
      const image=await capture(fixture,`climate-${quality}-${name}`);
      if(name==='night'&&quality==='performance'){
        assert.ok(info.environment.night>.99);
        assert.ok(image.luminance<daylightOverview.luminance*.94,'night must visibly change the daylight exposure');
      }
      renderBudgets.push(info);
    }
  }
  await writeFile(`${output}/render-budgets.json`,JSON.stringify(renderBudgets,null,2));
  const lensOff=await fixture.evaluate(()=>window.renderGeometryCase('night-street','high',{lensEffects:false}));
  assert.equal(lensOff.opticsEnabled,false,'lens toggle must immediately stop the optical pass');
  assert.equal(lensOff.shaderErrors,0);
  await capture(fixture,'render-high-lens-off');
  // Returning to the lightweight tier verifies live render-target changes.
  const restored=await fixture.evaluate(()=>window.renderGeometryCase('overview','performance'));
  assert.equal(restored.shaderErrors,0);
  assert.equal(restored.aoEnabled,false);
  assert.equal(restored.opticsEnabled,false,'Performance must not sample stale bloom targets');
  assert.deepEqual(errors,[],'fixture browser or WebGL errors');
  await fixture.close();
  }

  if(suite!=='fixtures') {
  // Exercise the worst-case three-goal/large-score HUD using the actual
  // app markup, stylesheet and HUD renderer, without a WebGL timing race.
  const uiFixture=await browser.newPage({viewport:{width:1000,height:700}});
  activePage=uiFixture;
  await prepare(uiFixture);
  await uiFixture.goto(origin+'/tests/ride-ui-preview.html');
  await uiFixture.waitForFunction(()=>typeof window.renderRideUi==='function');
  for(const [width,height,touch] of [[1000,700,false],[390,844,true],[320,568,true],[844,390,true]]){
    await uiFixture.setViewportSize({width,height});
    await uiFixture.evaluate(touch=>window.renderRideUi({touch,feedback:true}),touch);
    await assertLayout(uiFixture,'playing');
    const before=await uiFixture.locator('#line-card').boundingBox();
    assert.ok(await uiFixture.locator('#line-result').isVisible());
    assert.equal(await uiFixture.locator('#combo-meter').evaluate(el=>el.style.transform),'scaleX(0.6)');
    assert.equal(await uiFixture.locator('.line-goal').count(),3);
    assert.ok((await uiFixture.locator('#score-value').getAttribute('aria-label')).includes('points'));
    if(width<=570&&height>width){
      assert.ok(await uiFixture.locator('.hud-coins').isHidden());
      assert.ok(await uiFixture.locator('.hud-speed').isHidden());
      assert.ok(before.y+before.height<height*.40,'compact telemetry must leave the road clear');
    }
    await capture(uiFixture,'line-ui-stress-'+width+'x'+height);
    await uiFixture.evaluate(touch=>window.renderRideUi({touch,feedback:false}),touch);
    assert.ok(await uiFixture.locator('#line-result').isHidden());
    const after=await uiFixture.locator('#line-card').boundingBox();
    assert.ok(Math.abs(before.height-after.height)<=1,'result ribbon must not resize the HUD');
    await assertLayout(uiFixture,'playing');
  }
  await uiFixture.close();
  const page=await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
  activePage=page;
  await prepareGame(page);
  await assertLayout(page,'ready');
  await capture(page,'desktop-ready');
  await page.locator('#history-button').click();
  await checkModal(page,'Session history');
  assert.ok(await page.locator('.history-empty').isVisible(),'Fresh device should have no history');
  await page.locator('#modal-close').click();
  assert.ok(await page.locator('#history-button').evaluate(el=>document.activeElement===el),'History must restore menu focus');
  await page.locator('#help-button').focus();
  await page.keyboard.press('Space');
  await checkModal(page,'How to play');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#help-button').evaluate(el=>document.activeElement===el),'Focus must return to help');
  // Drive the same standard-mapped gamepad input path used by real controllers.
  // Hold for exactly one actual frame, avoiding auto-repeat on software WebGL.
  await page.evaluate(()=>{
    window.qaPad={axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.qaPad]});
  });
  const padPress=async index=>{
    await page.evaluate(async i=>{
      window.qaPad.buttons[i].pressed=true;
      await new Promise(requestAnimationFrame);
      window.qaPad.buttons[i].pressed=false;
      await new Promise(requestAnimationFrame);
    },index);
  };
  await page.locator('#play-button').focus();
  await padPress(13);
  assert.equal(await page.locator('#app').getAttribute('data-input'),'gamepad');
  assert.ok(await page.locator('#help-button').evaluate(el=>document.activeElement===el),'D-pad must move to the next menu action');
  await padPress(0);
  await checkModal(page,'How to play');
  assert.ok(await page.locator('#modal .primary-button').evaluate(el=>document.activeElement===el),'Controller focus must enter the dialog');
  await padPress(1);
  assert.ok(await page.locator('#modal-backdrop').isHidden(),'Controller Back must close help');
  assert.ok(await page.locator('#help-button').evaluate(el=>document.activeElement===el),'Controller Back must restore menu focus');
  await page.locator('#settings-button').focus();
  await padPress(0);
  await checkModal(page,'Settings');
  assert.ok(await page.locator('#quality-setting').evaluate(el=>document.activeElement===el),'Settings should focus its first option');
  await page.locator('#zoom-setting').focus();
  await padPress(15);
  assert.equal(await page.locator('#zoom-setting').inputValue(),'wide','D-pad right must adjust select options');
  await padPress(14);
  assert.equal(await page.locator('#zoom-setting').inputValue(),'extra','D-pad left must adjust select options');
  await padPress(1);
  assert.ok(await page.locator('#modal-backdrop').isHidden());
  await page.evaluate(()=>delete navigator.getGamepads);
  await page.locator('[aria-label="Mint rider"]').click();
  assert.equal(await page.locator('[aria-label="Mint rider"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('endless-sk8-settings')).color),'#87c9ba');
  await startGame(page);
  await assertLayout(page,'playing');
  await capture(page,'desktop-playing');
  // The authored opening lets a straight rider clear four coins before the
  // first ramp. The second line must be active even while gold feedback shows.
  await page.waitForFunction(()=>document.querySelector('#line-number').textContent.startsWith('LINE 02'),null,{timeout:90000});
  assert.ok((await page.locator('#line-title').textContent()).includes('Above the road'));
  assert.equal(await page.locator('.line-goal progress').count(),1);
  assert.ok((await page.locator('#line-streak').textContent()).includes('1 cleared'));
  await assertLayout(page,'playing');
  await capture(page,'desktop-line-cleared');
  await page.keyboard.press('KeyP');
  await checkModal(page,'Paused');
  const pausedDistance=await page.locator('#distance-value').textContent();
  assert.equal(await page.locator('.pause-summary strong').last().textContent(),pausedDistance,'Pause telemetry must match the current run');
  await page.locator('[data-action="settings"]').click();
  await checkModal(page,'Settings');
  await page.locator('#zoom-setting').selectOption('wide');
  await page.locator('#fps-setting').check();
  assert.ok(await page.locator('#lens-setting').isChecked());
  await page.locator('#lens-setting').uncheck();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('endless-sk8-settings')).lensEffects),false);
  await capture(page,'desktop-settings');
  await page.locator('[data-action="conditions"]').click();
  await checkModal(page,'Ride conditions');
  const presets={
    'golden-hour':{timeOfDay:'sunset',weather:'clear',season:'summer'},
    'rainy-night':{timeOfDay:'night',weather:'rain',season:'spring'},
    'autumn-cruise':{timeOfDay:'sunset',weather:'clear',season:'autumn'},
    'winter-morning':{timeOfDay:'day',weather:'snow',season:'winter'},
  };
  // Paused edits apply immediately, so all four presets can be checked
  // without waiting for live weather animation or taking four screenshots.
  for(const [preset,expected] of Object.entries(presets)){
    await page.locator(`[data-preset="${preset}"]`).click();
    await checkConditionPreferences(page,expected);
    assert.equal(await page.locator('[data-preset][aria-pressed="true"]').count(),1);
    assert.equal(await page.locator(`[data-preset="${preset}"]`).getAttribute('aria-pressed'),'true');
    assert.ok(await page.locator('#app').evaluate(el=>el.classList.contains('is-paused')));
    assert.equal(await page.locator('#distance-value').textContent(),pausedDistance);
  }
  // A fixed Night setting would appear frozen even if a paused climate
  // incorrectly advanced. Use both cycles and Auto for this regression.
  await page.locator('#time-setting').selectOption('cycle');
  await page.locator('#weather-setting').selectOption('auto');
  await page.locator('#season-setting').selectOption('cycle');
  const pausedClimate=await page.locator('#conditions-preview').textContent();
  await page.waitForTimeout(550);
  assert.equal(await page.locator('#conditions-preview').textContent(),pausedClimate,'paused climate clock and road conditions must freeze');
  assert.equal(await page.locator('#distance-value').textContent(),pausedDistance,'conditions edits must keep the run paused');
  await page.locator('[data-preset="rainy-night"]').click();
  await capture(page,'desktop-conditions');
  await page.locator('#modal-close').click();
  await checkModal(page,'Settings');
  assert.ok(await page.locator('[data-action="conditions"]').evaluate(el=>document.activeElement===el),'nested back navigation must restore the Settings entry focus');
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
  await page.locator('#history-button').click();
  await checkModal(page,'Session history');
  assert.ok(await page.locator('.history-row').count()>=1,'Ended rides should appear in session history');
  assert.ok((await page.locator('.history-row').first().textContent()).includes('Ended early'));
  await capture(page,'desktop-history');
  await page.locator('#modal-close').click();
  await page.reload({timeout:90000});
  await page.locator('#loading').waitFor({state:'hidden'});
  assert.ok(await page.locator('#error-panel').isHidden(),'game could not reload saved conditions');
  await page.locator('#history-button').click();
  await checkModal(page,'Session history');
  assert.ok(await page.locator('.history-row').count()>=1,'Session history must survive reload');
  await page.locator('#modal-close').click();
  await page.locator('#conditions-button').click();
  await checkModal(page,'Ride conditions');
  await checkConditionPreferences(page,presets['rainy-night']);
  assert.ok((await page.locator('#conditions-title').textContent()).startsWith('Spring'));
  assert.ok((await page.locator('#conditions-detail').textContent()).includes('Wet road'));
  await page.locator('#modal-close').click();
  assert.ok(await page.locator('#conditions-button').evaluate(el=>!el.inert&&document.activeElement===el),'closing from the menu must restore the conditions button focus');
  await page.locator('#settings-button').click();
  await checkModal(page,'Settings');
  assert.equal(await page.locator('#lens-setting').isChecked(),false,'lens preference must survive reload');
  await page.locator('#lens-setting').check();
  await page.locator('#modal-close').click();
  await page.close();

  const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  activePage=mobile;
  await prepareGame(mobile);
  await assertLayout(mobile,'ready');
  await capture(mobile,'mobile-ready');
  await mobile.locator('#conditions-button').tap();
  await checkModal(mobile,'Ride conditions');
  await mobile.locator('#modal-close').tap();
  assert.ok(await mobile.locator('#conditions-button').evaluate(el=>!el.inert),'mobile menu conditions must be reachable again after closing');
  await startGame(mobile);
  await mobile.locator('#mobile-controls').waitFor({state:'visible'});
  // Tap through the browser's real touch input. Waiting for a completed
  // ollie proves the short touch pulse reached gameplay, without assuming
  // a particular frame rate or exposing internal simulation state.
  await mobile.locator('[data-control="jump"]').tap();
  await mobile.locator('#trick-label').filter({hasText:/^CLEAN OLLIE$/}).waitFor({state:'visible'});
  await assertLayout(mobile,'playing');
  assert.equal(await mobile.locator('[data-control]').count(),5);
  assert.ok(await mobile.locator('#controls-hint').isHidden(),'Touch must not display keyboard hints');
  await capture(mobile,'mobile-playing');
  // A connected controller must not leave touch buttons covering the road.
  await mobile.evaluate(()=>{
    window.qaTouchPad={axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.qaTouchPad]});
    window.qaTouchPad.buttons[6].pressed=true;
  });
  await mobile.waitForFunction(()=>document.querySelector('#app').dataset.input==='gamepad');
  assert.ok(await mobile.locator('#mobile-controls').isHidden());
  assert.ok(await mobile.locator('#controls-hint').isVisible());
  await mobile.evaluate(()=>delete navigator.getGamepads);
  await mobile.waitForFunction(()=>document.querySelector('#app').dataset.input==='touch');
  assert.ok(await mobile.locator('#mobile-controls').isVisible());
  await mobile.locator('#conditions-button').tap();
  await checkModal(mobile,'Ride conditions');
  assert.ok(await mobile.locator('#app').evaluate(el=>el.classList.contains('is-paused')),'mobile conditions must pause an active ride');
  await mobile.locator('#weather-setting').selectOption('rain');
  assert.equal(await mobile.evaluate(()=>JSON.parse(localStorage.getItem('endless-sk8-settings')).weather),'rain');
  await mobile.locator('#modal-close').tap();
  await mobile.locator('#mobile-controls').waitFor({state:'visible'});
  assert.ok(await mobile.locator('#app').evaluate(el=>el.classList.contains('is-playing')&&!el.classList.contains('is-paused')),'closing mobile conditions must resume the ride');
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
  await mobile.locator('#modal-content').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await mobile.locator('#modal-close').isVisible(),'close must remain visible after help scroll');
  const closeBox=await mobile.locator('#modal-close').boundingBox();
  assert.ok(closeBox.y>=0&&closeBox.y+closeBox.height<=390,'close must stay inside the viewport');
  await mobile.locator('#modal-close').tap();
  await checkModal(mobile,'Paused');
  assert.ok(await mobile.locator('[data-action="help"]').evaluate(el=>document.activeElement===el),'Back must restore the originating pause action');
  await mobile.locator('[data-action="home"]').tap();
  await mobile.locator('#welcome').waitFor({state:'visible'});
  await assertLayout(mobile,'ready');
  await mobile.setViewportSize({width:320,height:568});
  await assertLayout(mobile,'ready');
  await capture(mobile,'mobile-small-ready');
  await mobile.locator('#play-button').scrollIntoViewIfNeeded();
  await mobile.close();
  assert.deepEqual(errors,[],'browser or WebGL errors');

  // An actual lost WebGL context must stop scheduling renders and leave a
  // keyboard-accessible recovery action, rather than churn a broken loop.
  const recovery=await browser.newPage({viewport:{width:1000,height:700}});
  activePage=recovery;
  await recovery.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.qaFrameCallbacks=0;
    window.requestAnimationFrame=callback=>request(time=>{window.qaFrameCallbacks++;callback(time);});
  });
  await prepareGame(recovery);
  await startGame(recovery);
  const beforeLoss=errors.length;
  await recovery.evaluate(()=>{
    const context=document.querySelector('#game-view canvas').getContext('webgl2');
    const extension=context.getExtension('WEBGL_lose_context');
    if(!extension)throw new Error('Context loss test extension unavailable');
    extension.loseContext();
  });
  await recovery.locator('#error-panel').waitFor({state:'visible'});
  assert.ok(await recovery.locator('#reload-button').evaluate(el=>document.activeElement===el),'graphics recovery must receive keyboard focus');
  const stopped=await recovery.evaluate(()=>window.qaFrameCallbacks);
  await recovery.waitForTimeout(300);
  assert.equal(await recovery.evaluate(()=>window.qaFrameCallbacks),stopped,'context loss must stop the render loop');
  assert.ok(errors.slice(beforeLoss).length>0,'the context loss must be reported');
  assert.ok(errors.slice(beforeLoss).every(message=>/WebGL.*context.*lost/i.test(message)),'unexpected error during context-loss recovery');
  await capture(recovery,'graphics-recovery');
  // Exercise the offered recovery action, including a new WebGL renderer
  // and a working subsequent ride. A visible error card alone is not proof
  // that reloading actually recovers the game.
  const beforeReload=errors.length;
  await Promise.all([
    recovery.waitForNavigation({waitUntil:'domcontentloaded',timeout:90000}),
    recovery.locator('#reload-button').click(),
  ]);
  await recovery.locator('#loading').waitFor({state:'hidden'});
  assert.ok(await recovery.locator('#error-panel').isHidden(),'reload must create a clean graphics context');
  assert.ok(await recovery.locator('#app').evaluate(el=>el.classList.contains('is-ready')),'recovery must return to the ready state');
  assert.ok(await recovery.locator('#play-button').isEnabled(),'Play must be usable after graphics recovery');
  await assertLayout(recovery,'ready');
  await startGame(recovery);
  assert.deepEqual(errors.slice(beforeReload),[],'reloaded game must initialize and run without browser or WebGL errors');
  await capture(recovery,'graphics-recovered');
  await recovery.close();
  }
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
