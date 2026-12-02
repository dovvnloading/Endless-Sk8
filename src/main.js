import './style.css';
import { SkateGame } from './game.js';
import { SkateScene } from './scene.js';
import { GameAudio } from './audio.js';
import { FrameMeter } from './frame-meter.js';

const $=id=>document.getElementById(id);
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Private browsing may disable storage. */}};
const saved=read('endless-sk8-settings',{});
const colors=['#ec846b','#87c9ba','#e7bc62','#ac9cce'];
const settings={quality:['high','balanced','performance'].includes(saved.quality)?saved.quality:'high',zoom:['extra','wide'].includes(saved.zoom)?saved.zoom:'extra',color:colors.includes(saved.color)?saved.color:colors[0],motion:typeof saved.motion==='boolean'?saved.motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,muted:!!saved.muted,showFps:!!saved.showFps};
const storedBest=read('endless-sk8-best',{});
let best={distance:Math.max(0,Number(storedBest.distance)||0),score:Math.max(0,Number(storedBest.score)||0)};
let scene,game,audio;
let keys=new Set(),touch={left:false,right:false,jump:false,brake:false};
let lastTime=0,toastTimer,endTimer,runRecorded=false;
const frameMeter=new FrameMeter();
let modalKind='',resumeOnClose=false,previousFocus=null,gamepadJump=false;
const perf=document.createElement('div');perf.id='performance-meter';perf.style.cssText='position:absolute;left:20px;top:105px;z-index:9;background:#173c38c9;color:#f8f5e9;padding:7px 10px;border-radius:6px;font:11px monospace;pointer-events:none';$('app').appendChild(perf);
const debug=import.meta.env.DEV&&new URLSearchParams(location.search).has('debug');
function showError(error){console.error(error);$('loading').hidden=true;$('error-panel').hidden=false;}
function clearInputs(){keys.clear();for(const key in touch)touch[key]=false;}
function persistSettings(){save('endless-sk8-settings',settings);}
function toast(label,points='',duration=1500){clearTimeout(toastTimer);$('trick-label').textContent=label;$('trick-points').textContent=points;$('trick-points').hidden=!points;$('trick-toast').classList.add('show');toastTimer=setTimeout(()=>$('trick-toast').classList.remove('show'),duration);}
function syncPreferences(){
  $('sound-button').classList.toggle('muted',settings.muted);$('sound-button').setAttribute('aria-label',settings.muted?'Enable sound':'Mute sound');$('sound-button').setAttribute('aria-pressed',String(!settings.muted));
  $('camera-label').textContent=settings.zoom==='extra'?'EXTRA WIDE':'WIDE';
  document.querySelectorAll('.color-dot').forEach(button=>{const selected=button.dataset.color===settings.color;button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));});
  audio?.setMuted(settings.muted);perf.hidden=!(settings.showFps||debug);$('best-distance').textContent=`${Math.floor(best.distance).toLocaleString()} m`;
}
function syncPhase(){
  const phase=game.state.phase,hasRun=phase!=='ready';$('app').classList.toggle('is-playing',phase==='playing'||phase==='crashed');$('app').classList.toggle('is-paused',phase==='paused');
  $('welcome').hidden=hasRun;$('hud').hidden=!hasRun;$('mobile-controls').hidden=phase!=='playing'||!(matchMedia('(pointer: coarse)').matches||innerWidth<760);
  $('player-tag').style.opacity=phase==='ready'||(phase==='playing'&&game.state.distance<55)?'1':'0';audio?.setPlaying(phase==='playing');
}
function recordRun(){if(runRecorded)return false;runRecorded=true;const s=game.state,isBest=s.distance>best.distance;best={distance:Math.max(best.distance,s.distance),score:Math.max(best.score,s.score)};save('endless-sk8-best',best);syncPreferences();return isBest;}
function startRun(){clearTimeout(endTimer);if(game.state.phase!=='ready')recordRun();closeModal(false);clearInputs();game.reset();scene.reset();game.start();runRecorded=false;audio.unlock();audio.setPlaying(true);syncPhase();updateHud();toast('FIND YOUR FLOW','Follow the gold. Let the hill do the rest.',2300);$('play-button').blur();}
function returnHome(){clearTimeout(endTimer);closeModal(false);recordRun();game.reset();scene.reset();clearInputs();$('trick-toast').classList.remove('show');$('combo').hidden=true;syncPhase();updateHud();}
function openModal(kind,html){previousFocus=document.activeElement;resumeOnClose=game.state.phase==='playing'||(game.state.phase==='paused'&&resumeOnClose);if(game.state.phase==='playing')game.pause();clearInputs();modalKind=kind;$('modal-content').innerHTML=html;$('modal-content').querySelector('h2')?.setAttribute('id','modal-title');$('modal-backdrop').hidden=false;syncPhase();$('modal').focus();}
function closeModal(resume=true){$('modal-backdrop').hidden=true;modalKind='';if(resume&&resumeOnClose&&game.state.phase==='paused'){audio.unlock();game.resume();}resumeOnClose=false;clearInputs();syncPhase();if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});}
function pauseRun(){
  if(game.state.phase==='paused'&&modalKind==='pause'){closeModal();return;}if(game.state.phase!=='playing')return;
  openModal('pause',`<div class="eyebrow">TAKE A BREATHER</div><h2>The hill can wait.</h2><p>Your board is right where you left it. A little sunshine, whenever you’re ready.</p><button class="primary-button" data-action="resume">Keep rolling</button><button class="secondary-button" data-action="restart">Start a fresh run</button><button class="secondary-button" data-action="home">Back to the neighborhood</button>`);
}
function showHelp(){
  openModal('help',`<div class="eyebrow">A LITTLE HOW-TO</div><h2>Find your downhill.</h2><p>Gravity does the pushing. You make it a good ride.</p><div class="help-list">
  <div class="help-item"><span><kbd>A</kbd><kbd>D</kbd></span><div><strong>Make your line</strong><small>Carve left and right. Arrow keys work, too.</small></div></div>
  <div class="help-item"><span><kbd>SPACE</kbd></span><div><strong>Catch a little air</strong><small>Ollie, then release and press again to kickflip.</small></div></div>
  <div class="help-item"><span><kbd>S</kbd><kbd>↓</kbd></span><div><strong>Easy does it</strong><small>Brake for tight spots. SHIFT or W tucks for speed.</small></div></div>
  <div class="help-item"><span>↗</span><div><strong>Take the scenic flight</strong><small>Wooden ramps launch you automatically. Land tricks for points.</small></div></div>
  <div class="help-item"><span>♥ ♥ ♥</span><div><strong>Keep the good times rolling</strong><small>Dodge cars and cones. Collect sun coins and chain close calls.</small></div></div>
  </div><p class="help-footnote">P or ESC pauses. R restarts. Touch controls and gamepads are supported. Your best ride stays on this device.</p><button class="primary-button" data-action="${game.state.phase==='ready'?'start':'resume'}">${game.state.phase==='ready'?'Got it. Let’s roll.':'Back to the ride'}</button>`);
}
function showSettings(){
  openModal('settings',`<div class="eyebrow">YOUR KIND OF GOOD DAY</div><h2>The little details.</h2>
  <label class="settings-row"><span><strong>Picture quality</strong><small>Cinematic adds ambient shadows and a sunlit glow.</small></span><select class="setting-select" id="quality-setting" aria-label="Picture quality"><option value="high">Cinematic</option><option value="balanced">Balanced</option><option value="performance">Performance</option></select></label>
  <label class="settings-row"><span><strong>Overhead camera</strong><small>A little room to see the whole neighborhood.</small></span><select class="setting-select" id="zoom-setting" aria-label="Overhead camera"><option value="extra">Extra wide</option><option value="wide">Wide</option></select></label>
  <label class="settings-row"><span><strong>Sound & music</strong><small>A cozy beat, rolling wheels, and little victories.</small></span><input class="toggle" id="sound-setting" type="checkbox" aria-label="Sound and music"></label>
  <label class="settings-row"><span><strong>Extra motion</strong><small>Dust, confetti, camera drift, and impact shake.</small></span><input class="toggle" id="motion-setting" type="checkbox" aria-label="Extra motion"></label>
  <label class="settings-row"><span><strong>Frame rate</strong><small>Show the performance meter.</small></span><input class="toggle" id="fps-setting" type="checkbox" aria-label="Show frame rate"></label>
  <button class="primary-button" data-action="resume">All good</button><button class="secondary-button" data-action="fullscreen">${document.fullscreenElement?'Exit full screen':'Enter full screen'}</button>`);
  $('quality-setting').value=settings.quality;$('zoom-setting').value=settings.zoom;$('sound-setting').checked=!settings.muted;$('motion-setting').checked=settings.motion;$('fps-setting').checked=settings.showFps;
  $('quality-setting').onchange=e=>{settings.quality=e.target.value;scene.setQuality(settings.quality);persistSettings();};
  $('zoom-setting').onchange=e=>{settings.zoom=e.target.value;scene.resize();syncPreferences();persistSettings();};
  $('sound-setting').onchange=e=>{settings.muted=!e.target.checked;audio.unlock();syncPreferences();persistSettings();};
  $('motion-setting').onchange=e=>{settings.motion=e.target.checked;persistSettings();};$('fps-setting').onchange=e=>{settings.showFps=e.target.checked;syncPreferences();persistSettings();};
}
function showEnd(){
  const s=game.state;if(s.phase!=='crashed')return;const isBest=recordRun();
  openModal('end',`<div class="eyebrow">UNTIL THE NEXT HILL</div><h2>Now that was a ride.</h2><p>A few close calls. A little airtime. A very good day.</p><div class="end-score"><span>YOUR FINAL SCORE</span><strong>${Math.floor(s.score).toLocaleString()}</strong>${isBest?'<div class="best-badge">A NEW PERSONAL BEST</div>':''}</div><div class="end-stats"><div><strong>${Math.floor(s.distance).toLocaleString()} m</strong><span>DISTANCE</span></div><div><strong>${s.coins}</strong><span>SUN COINS</span></div><div><strong>${s.flips}</strong><span>KICKFLIPS</span></div></div><button class="primary-button" data-action="restart">One more hill</button><button class="secondary-button" data-action="home">Back to the neighborhood</button>`);
}
function handleEvent(event){
  scene?.event(event);audio?.play(event.type);
  if(['ramp','trick','near-miss','land'].includes(event.type))toast(event.label,event.points?`+${event.points} STYLE POINTS`:event.type==='ramp'?'Press SPACE in the air to kickflip':'');
  if(event.type==='hit'){if(settings.motion){$('app').classList.remove('hit-flash');requestAnimationFrame(()=>$('app').classList.add('hit-flash'));}toast(event.label,event.lives?`${event.lives} ${event.lives===1?'heart':'hearts'} left. You’ve got this.`:'',1400);}
  if(event.type==='gameover'){clearInputs();syncPhase();endTimer=setTimeout(showEnd,850);}
}
function inputState(){
  const input={steer:(keys.has('KeyD')||keys.has('ArrowRight')||touch.right?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')||touch.left?1:0),brake:keys.has('KeyS')||keys.has('ArrowDown')||touch.brake,jump:keys.has('Space')||touch.jump,tuck:keys.has('ShiftLeft')||keys.has('ShiftRight')||keys.has('KeyW')||keys.has('ArrowUp')};
  try{const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);if(pad){if(Math.abs(pad.axes[0]||0)>.15)input.steer=pad.axes[0];input.jump||=!!pad.buttons[0]?.pressed;input.brake||=!!pad.buttons[6]?.pressed;input.tuck||=!!pad.buttons[7]?.pressed;const menu=!!pad.buttons[9]?.pressed;if(menu&&!gamepadJump)pauseRun();gamepadJump=menu;}else gamepadJump=false;}catch{/* Embedding browsers may restrict gamepads. */}return input;
}
function updateHud(){
  const s=game.state;$('score-value').textContent=Math.floor(s.score).toString().padStart(6,'0');$('distance-value').textContent=`${Math.floor(s.distance).toLocaleString()} m`;$('coins-value').textContent=`${s.coins} ${s.coins===1?'coin':'coins'}`;$('speed-value').textContent=Math.round(s.speed*3.6);$('speed-meter').style.width=`${Math.min(100,s.speed/26*100)}%`;
  $('lives').setAttribute('aria-label',`${s.lives} hearts remaining`);Array.from($('lives').children).forEach((heart,i)=>heart.classList.toggle('lost',i>=s.lives));$('combo').hidden=s.combo<2||s.phase!=='playing';$('combo-value').textContent=`× ${s.combo}`;
  $('altitude-label').textContent=`${Math.max(0,642-Math.floor(s.distance*.075))} m above the everyday`;
  $('district-label').textContent=['SUNSHINE HILLS','CLOVER QUARTER','OCEAN AVENUE','GOLDEN GARDENS'][Math.floor(s.distance/600)%4];if(s.distance>55)$('player-tag').style.opacity='0';
}
function frame(now){
  const realDt=Math.max(0,(now-lastTime)/1000);const dt=Math.min(realDt,.075);lastTime=now;
  if(!document.hidden){
    const input=inputState();
    game.update(dt,input);
    // Refresh gameplay telemetry independently of rendering cost and FPS resets.
    const {refreshHud,fps}=frameMeter.record(realDt);
    if(refreshHud)updateHud();
    if(fps!==null)perf.textContent=`${fps} FPS · ${settings.quality==='high'?'CINEMATIC':settings.quality.toUpperCase()}`;
    scene.update(dt,game.state,input);
    audio.update(dt,game.state.speed,game.state.grounded);
    const p=scene.playerScreen(game.state);
    $('player-tag').style.left=`${p.x}px`;
    $('player-tag').style.top=`${p.y}px`;
  }
  requestAnimationFrame(frame);
}
async function init(){
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  audio=new GameAudio();game=new SkateGame({onEvent:handleEvent});scene=new SkateScene($('game-view'),settings);
  $('play-button').onclick=startRun;$('help-button').onclick=showHelp;$('settings-button').onclick=showSettings;$('pause-button').onclick=pauseRun;
  $('sound-button').onclick=()=>{settings.muted=!settings.muted;audio.unlock();syncPreferences();persistSettings();};
  $('camera-button').onclick=()=>{settings.zoom=settings.zoom==='extra'?'wide':'extra';scene.resize();syncPreferences();persistSettings();};
  $('home-button').onclick=e=>{e.preventDefault();if(game.state.phase==='playing')pauseRun();else if(game.state.phase==='ready')return;else returnHome();};
  $('modal-close').onclick=()=>modalKind==='end'?returnHome():closeModal();
  $('modal').addEventListener('click',async e=>{const button=e.target.closest('[data-action]');if(!button)return;const action=button.dataset.action;if(action==='start'||action==='restart')startRun();if(action==='resume')closeModal();if(action==='home')returnHome();if(action==='fullscreen'){try{if(document.fullscreenElement)await document.exitFullscreen();else await $('app').requestFullscreen();button.textContent=document.fullscreenElement?'Exit full screen':'Enter full screen';}catch{button.textContent='Full screen is unavailable in this browser';}}});
  document.querySelectorAll('.color-dot').forEach(button=>button.onclick=()=>{scene.setColor(button.dataset.color);syncPreferences();persistSettings();});
  document.querySelectorAll('[data-control]').forEach(button=>{const control=button.dataset.control;button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);touch[control]=true;audio.unlock();});const release=()=>{touch[control]=false;};button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('lostpointercapture',release);button.addEventListener('contextmenu',e=>e.preventDefault());});
  addEventListener('keydown',e=>{
    if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)&&e.code!=='Escape')return;
    if(modalKind){if(e.code==='Escape'){e.preventDefault();if(modalKind==='end')returnHome();else closeModal();return;}if(e.code==='Tab'){const focusables=[...$('modal').querySelectorAll('button,select,input,[tabindex="0"]')].filter(el=>!el.disabled);const first=focusables[0],last=focusables.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===$('modal'))){last?.focus();e.preventDefault();}else if(!e.shiftKey&&document.activeElement===last){first?.focus();e.preventDefault();}}return;}
    if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();if(e.repeat&&['Space','KeyP','Escape','KeyR'].includes(e.code))return;
    if(e.code==='Space'&&['ready','crashed'].includes(game.state.phase)){startRun();return;}if(e.code==='KeyP'||e.code==='Escape'){pauseRun();return;}if(e.code==='KeyR'&&game.state.phase==='playing'){startRun();return;}keys.add(e.code);
  });
  addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>{clearInputs();if(game.state.phase==='playing')pauseRun();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInputs();if(game.state.phase==='playing')pauseRun();}lastTime=performance.now();frameMeter.reset();});
  addEventListener('resize',()=>{scene.resize();syncPhase();});
  scene.renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();if(game.state.phase==='playing')pauseRun();$('error-message').textContent='The graphics connection was interrupted. Reload to get back to Sunshine Hills.';$('error-panel').hidden=false;});
  syncPreferences();syncPhase();scene.update(0,game.state,{});updateHud();$('loading').classList.add('loaded');setTimeout(()=>$('loading').hidden=true,700);lastTime=performance.now();requestAnimationFrame(frame);
}
init().catch(showError);
