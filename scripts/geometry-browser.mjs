import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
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
const errors = [];
async function prepare(page) {
  page.setDefaultTimeout(90000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    if(message.type()==='error' && !message.text().includes('favicon.ico')) errors.push(message.text());
  });
  await page.addInitScript(()=>{
    localStorage.setItem('endless-sk8-settings',JSON.stringify({
      quality:'performance',zoom:'extra',motion:false,muted:true,
    }));
  });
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
  await prepare(fixture);
  await fixture.goto(origin+'/tests/geometry-preview.html',{timeout:90000});
  await fixture.waitForFunction(()=>typeof window.renderGeometryCase==='function');
  for(const name of ['overview','ramp','kickflip','roof','waterfront','street','recycled']){
    const info=await fixture.evaluate(name=>window.renderGeometryCase(name),name);
    assert.equal(info.blocks,6);
    await capture(fixture,'mesh-'+name);
  }
  await fixture.close();

  const page=await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
  await prepare(page);
  await page.goto(origin+'/',{timeout:90000});
  await page.locator('#loading').waitFor({state:'hidden'});
  assert.ok(await page.locator('#error-panel').isHidden(),'game could not initialize');
  await capture(page,'desktop-ready');
  await page.locator('#play-button').click();
  await page.waitForFunction(()=>parseInt(document.querySelector('#distance-value').textContent,10)>=2);
  await capture(page,'desktop-playing');
  await page.keyboard.press('KeyP');
  await page.locator('#modal-backdrop').waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  await page.locator('#modal-backdrop').waitFor({state:'hidden'});
  await page.close();

  const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await prepare(mobile);
  await mobile.goto(origin+'/',{timeout:90000});
  await mobile.locator('#loading').waitFor({state:'hidden'});
  assert.ok(await mobile.locator('#error-panel').isHidden(),'mobile game could not initialize');
  await mobile.locator('#play-button').click();
  await mobile.locator('#mobile-controls').waitFor({state:'visible'});
  await capture(mobile,'mobile-playing');
  await mobile.close();
  assert.deepEqual(errors,[],'browser or WebGL errors');
} finally {
  await browser?.close();
  server.kill();
}
