// Test the real application markup and styles without a WebGL renderer or
// a hidden debug control in production. Fixtures can force worst-case state.
import '../src/style.css';
import '../src/session-ui.css';
import { createRideHud } from '../src/ride-ui.js';
import { createLineState, advanceLine } from '../src/line-challenges.js';

const markup=await fetch('../index.html').then(r=>r.text());
const doc=new DOMParser().parseFromString(markup,'text/html');
const app=doc.getElementById('app');
document.body.append(document.importNode(app,true));
const $=id=>document.getElementById(id);
const hud=createRideHud(document,24);
window.renderRideUi=(options={})=>{
  const {touch=false,feedback=true}=options;
  $('app').className='is-playing is-still'+(touch?' is-touch':'');
  $('app').dataset.input=touch?'touch':'keyboard';
  for(const id of ['welcome','loading','player-tag','error-panel','modal-backdrop']) $(id).hidden=true;
  for(const id of ['hud','pause-button']) $(id).hidden=false;
  $('mobile-controls').hidden=!touch;$('controls-hint').hidden=touch;
  const line=createLineState(), a=line.active;
  Object.assign(a,{number:123,title:'The full line',tier:4,start:24000,deadline:24185,goldDeadline:24150,reward:1880,goldBonus:376,
    goals:[{kind:'ramp-land',label:'Ramp landings',value:1,target:1},{kind:'pass',label:'Clean passes',value:3,target:5},{kind:'coin',label:'Coins',value:7,target:9}]});
  Object.assign(line,{completed:99,streak:12,lastResult:{number:122,title:'Flip & flow',success:true,gold:true,points:1974,until:123.6}});
  const s={line,phase:'playing',distance:24115,z:24115,x:0,y:0,grounded:true,
    score:123456789,coins:12345,combo:8,lives:2,speed:24,elapsed:feedback?122:124,
    objects:[{id:1,type:'coin',x:3,z:24129,y:.85}]};
  hud.update(s,.6);
};
window.renderRideUi();
