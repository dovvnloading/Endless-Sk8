import './style.css';
import { SkateGame, GAME_CONFIG } from './game.js';
import { SkateScene } from './scene.js';
import { GameAudio } from './audio.js';
import { FrameMeter } from './frame-meter.js';

const $ = id => document.getElementById(id);
const app = $('app');
const read = (key, fallback) => {
  try { const value = JSON.parse(localStorage.getItem(key)); return value && typeof value === 'object' ? value : fallback; }
  catch { return fallback; }
};
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const touchDevice = () => matchMedia('(pointer: coarse), (hover: none)').matches || innerWidth < 760;
const saved = read('endless-sk8-settings', {});
const colors = ['#ec846b','#87c9ba','#e7bc62','#ac9cce'];
const settings = {
  quality: ['high','balanced','performance'].includes(saved.quality) ? saved.quality : touchDevice() ? 'performance' : 'balanced',
  zoom: ['extra','wide'].includes(saved.zoom) ? saved.zoom : 'extra',
  color: colors.includes(saved.color) ? saved.color : colors[0],
  motion: typeof saved.motion === 'boolean' ? saved.motion : !matchMedia('(prefers-reduced-motion: reduce)').matches,
  muted: !!saved.muted, showFps: !!saved.showFps,
};
const storedBest = read('endless-sk8-best', {});
const validRecord = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
let best = {distance: validRecord(storedBest.distance), score: validRecord(storedBest.score)};
let scene, game, audio;
const keys = new Set();
const pointers = new Map(['left','right','jump','brake','tuck'].map(key => [key,new Set()]));
const held = key => pointers.get(key).size > 0;
let jumpPulse = false, gamepadJump = false, gamepadMenu = false, padStartLatch = false, lastTime = 0, toastTimer, runRecorded = false;
let modalKind = '', modalFromPause = false, resumeOnClose = false, previousFocus = null;
let currentLayout = '';
const frameMeter = new FrameMeter();
const perf = document.createElement('div');
perf.id = 'performance-meter'; perf.hidden = true; app.appendChild(perf);
const debug = import.meta.env.DEV && new URLSearchParams(location.search).has('debug');
const format = n => Math.floor(n).toLocaleString();
const modalAction = (action, label, primary = false) => `<button class="${primary?'primary-button':'secondary-button'}" data-action="${action}">${label}</button>`;
const backgroundIds = ['topbar','welcome','hud','controls-hint','mobile-controls','game-view'];

function showError(error) {
  console.error(error);
  $('loading').hidden = true;
  $('error-panel').hidden = false;
  for (const id of backgroundIds) $(id).inert = true;
  $('modal-backdrop').hidden = true;
  $('reload-button').focus({preventScroll:true});
}
function clearInputs() {
  keys.clear(); jumpPulse = false;
  for (const set of pointers.values()) set.clear();
  document.querySelectorAll('[data-control]').forEach(button => button.classList.remove('pressed'));
}
function persistSettings() { save('endless-sk8-settings', settings); }
function unlockAudio() { if (!settings.muted) audio?.unlock(); }
function clearToast() {
  clearTimeout(toastTimer);
  $('trick-toast').hidden = true;
}
function toast(label, detail = '', duration = 1250, kind = 'trick') {
  clearTimeout(toastTimer);
  $('trick-label').textContent = label;
  $('trick-points').textContent = detail;
  $('trick-points').hidden = !detail;
  $('trick-toast').dataset.kind = kind;
  $('trick-toast').hidden = false;
  toastTimer = setTimeout(clearToast,duration);
}
function syncPreferences() {
  $('sound-button').setAttribute('aria-label',settings.muted?'Unmute sound':'Mute sound');
  $('sound-button').setAttribute('aria-pressed',String(!settings.muted));
  $('sound-button').title = settings.muted?'Unmute sound':'Mute sound';
  $('camera-label').textContent = settings.zoom==='extra'?'Extra wide':'Wide';
  $('camera-button').setAttribute('aria-label',`Camera: ${settings.zoom==='extra'?'extra wide':'wide'}. Switch view`);
  document.querySelectorAll('.color-dot').forEach(button => {
    button.setAttribute('aria-pressed',String(button.dataset.color===settings.color));
  });
  audio?.setMuted(settings.muted);
  perf.hidden = !(settings.showFps || debug);
  $('best-distance').textContent = best.distance > 0 ? `${format(best.distance)} m` : '—';
  $('best-score').textContent = best.score > 0 ? format(best.score) : '—';
}
function syncPhase() {
  const phase = game.state.phase, ready = phase === 'ready', playing = phase === 'playing', touch = touchDevice();
  app.classList.toggle('is-ready',ready);
  app.classList.toggle('is-playing',playing || phase === 'crashed');
  app.classList.toggle('is-paused',phase==='paused');
  app.classList.toggle('is-touch',touch);
  $('welcome').hidden = !ready;
  $('hud').hidden = ready;
  $('pause-button').hidden = !playing && phase!=='paused';
  $('controls-hint').hidden = !playing || touch;
  $('mobile-controls').hidden = !playing || !touch;
  $('player-tag').hidden = !!modalKind || !(ready || (playing && game.state.distance < 10));
  if (!playing) clearToast();
  audio?.setPlaying(playing);
  const layout = ready?'menu':'run';
  if(layout !== currentLayout) {
    currentLayout = layout;
    scene?.resize();
  }
}
function updateHud() {
  const s = game.state;
  $('score-value').textContent = format(s.score);
  $('distance-value').textContent = `${format(s.distance)} m`;
  $('coins-value').textContent = format(s.coins);
  $('speed-value').textContent = Math.round(s.speed*3.6);
  $('speed-meter').style.width = `${Math.min(100,s.speed/GAME_CONFIG.maxSpeed*100)}%`;
  $('lives').setAttribute('aria-label',`${s.lives} hearts remaining`);
  Array.from($('lives').children).forEach((heart,i)=>heart.classList.toggle('lost',i>=s.lives));
  $('combo').hidden = s.combo < 2 || s.phase !== 'playing';
  $('combo-value').textContent = `×${s.combo}`;
  if(s.distance >= 10) $('player-tag').hidden = true;
}
function recordRun() {
  if(runRecorded || game.state.phase==='ready') return {distance:false,score:false};
  runRecorded = true;
  const s=game.state;
  const records={distance:s.distance>best.distance,score:s.score>best.score};
  best={distance:Math.max(best.distance,s.distance),score:Math.max(best.score,s.score)};
  save('endless-sk8-best',best);
  syncPreferences();
  return records;
}
function focusGame() { $('game-view').focus({preventScroll:true}); }
function startRun() {
  if(game.state.phase!=='ready') recordRun();
  dismissModal(false,false);
  clearInputs(); clearToast();
  game.reset(); scene.reset(); game.start(); runRecorded=false;
  unlockAudio(); syncPhase(); updateHud(); focusGame();
}
function returnHome() {
  recordRun();
  dismissModal(false,false);
  clearInputs(); clearToast();
  game.reset(); scene.reset();
  syncPhase(); updateHud(); $('play-button').focus({preventScroll:true});
}
function setBackgroundInert(value) { for(const id of backgroundIds) $(id).inert=value; }
function openModal(kind,html,fromPause=false) {
  if(!modalKind) {
    previousFocus=document.activeElement;
    resumeOnClose=game.state.phase==='playing';
    if(resumeOnClose) game.pause();
  }
  clearInputs(); clearToast();
  modalKind=kind;
  modalFromPause=fromPause;
  $('modal-content').innerHTML=html;
  $('modal-content').querySelector('h2').id='modal-title';
  $('modal-close').setAttribute('aria-label',kind==='end'?'Return to menu':fromPause?'Back to pause menu':'Close dialog');
  $('modal-backdrop').hidden=false;
  setBackgroundInert(true); syncPhase(); updateHud();
  $('modal').scrollTop=0; $('modal').focus({preventScroll:true});
}
function dismissModal(resume=true,restore=true) {
  const focus=previousFocus;
  $('modal-backdrop').hidden=true;
  modalKind=''; modalFromPause=false;
  if(resume && resumeOnClose && game.state.phase==='paused') { unlockAudio(); game.resume(); }
  resumeOnClose=false; previousFocus=null;
  setBackgroundInert(false); clearInputs(); syncPhase(); updateHud();
  if(restore) {
    if(game.state.phase==='playing') focusGame();
    else if(focus?.isConnected && focus.getClientRects().length) focus.focus({preventScroll:true});
    else if(game.state.phase==='ready') $('play-button').focus({preventScroll:true});
  }
}
function closeModal() {
  if(modalKind==='end') returnHome();
  if(modalFromPause) { showPause(); return; }
  dismissModal();
}
function showPause() {
  openModal('pause',`<h2>Paused</h2><p>Your run is saved in place. Resume when you're ready.</p>
    <div class="modal-actions">
      ${modalAction('resume','Resume ride',true)}
      <div class="modal-actions-row">${modalAction('settings','Settings')}${modalAction('help','Controls')}</div>
      ${modalAction('restart','Restart run')}${modalAction('home','Main menu')}
    </div>`);
}
function pauseRun() {
  if(game.state.phase==='paused' && modalKind==='pause') { dismissModal(); return; }
  if(game.state.phase==='playing') showPause();
}
function showHelp(fromPause=false) {
  const touch=touchDevice();
  const items=touch?[
    ['Left / Right','Steer','Hold either arrow to carve.'],
    ['Ollie','Jump / kickflip','Tap again while airborne for a kickflip.'],
    ['Brake','Slow down','Hold to reduce speed.'],
    ['Tuck','Speed up','Hold to accelerate.'],
    ['Pause','Pause','Tap the pause button at the top.'],
  ]:[
    ['<kbd>A</kbd><kbd>D</kbd>','Steer','Arrow keys work too.'],
    ['<kbd>Space</kbd>','Ollie / kickflip','Release and press again in the air to flip.'],
    ['<kbd>S</kbd>','Brake','Hold to slow down.'],
    ['<kbd>Shift</kbd>','Tuck','Hold for extra speed.'],
    ['<kbd>P</kbd><kbd>Esc</kbd>','Pause','Press R to restart.'],
  ];
  openModal('help',`<h2>How to play</h2><p>Roll downhill automatically. Avoid traffic, collect coins and ride ramps to build your combo.</p>
    <div class="help-list">${items.map(([keys,title,detail])=>`<div class="help-item"><span>${keys}</span><div><strong>${title}</strong><small>${detail}</small></div></div>`).join('')}</div>
    <p class="help-footnote">Three impacts end a run. Standard gamepads work with the left stick, bottom face button, triggers and Start.</p>
    <div class="modal-actions">${modalAction(game.state.phase==='ready'?'start':'close',game.state.phase==='ready'?"Let's roll":fromPause?'Back to pause':'Resume ride',true)}</div>`,fromPause);
}
function showSettings(fromPause=false) {
  openModal('settings',`<h2>Settings</h2><p>Changes are saved on this device.</p>
    <label class="settings-row"><span>Graphics<small>Performance reduces effects and render resolution.</small></span><select class="setting-select" id="quality-setting"><option value="high">Cinematic</option><option value="balanced">Balanced</option><option value="performance">Performance</option></select></label>
    <label class="settings-row"><span>Camera<small>Choose how much of the city you see.</small></span><select class="setting-select" id="zoom-setting"><option value="extra">Extra wide</option><option value="wide">Wide</option></select></label>
    <label class="settings-row"><span>Sound &amp; music</span><input class="toggle" id="sound-setting" type="checkbox"></label>
    <label class="settings-row"><span>Extra motion<small>Particles, ambient animation and camera shake.</small></span><input class="toggle" id="motion-setting" type="checkbox"></label>
    <label class="settings-row"><span>FPS counter</span><input class="toggle" id="fps-setting" type="checkbox"></label>
    <div class="modal-actions">${modalAction('close',fromPause?'Back to pause':'Done',true)}${document.fullscreenEnabled?modalAction('fullscreen',document.fullscreenElement?'Exit full screen':'Enter full screen'):''}</div>`,fromPause);
  $('quality-setting').value=settings.quality;
  $('zoom-setting').value=settings.zoom;
  $('sound-setting').checked=!settings.muted;
  $('motion-setting').checked=settings.motion;
  $('fps-setting').checked=settings.showFps;
  $('quality-setting').onchange=e=>{scene.setQuality(e.target.value);persistSettings();};
  $('zoom-setting').onchange=e=>{settings.zoom=e.target.value;scene.resize();syncPreferences();persistSettings();};
  $('sound-setting').onchange=e=>{settings.muted=!e.target.checked;syncPreferences();unlockAudio();persistSettings();};
  $('motion-setting').onchange=e=>{settings.motion=e.target.checked;persistSettings();};
  $('fps-setting').onchange=e=>{settings.showFps=e.target.checked;syncPreferences();persistSettings();};
}
function showEnd() {
  const s=game.state;
  if(s.phase!=='crashed') return;
  const records=recordRun();
  const badge=records.score&&records.distance?'New score and distance records':records.score?'New best score':records.distance?'New best distance':'';
  openModal('end',`<h2>Run complete</h2>
    <div class="end-score"><span>Final score</span><strong>${format(s.score)}</strong>${badge?`<div class="best-badge">${badge}</div>`:''}</div>
    <div class="end-stats"><div><strong>${format(s.distance)} m</strong><span>Distance</span></div><div><strong>${format(s.coins)}</strong><span>Coins</span></div><div><strong>${format(s.flips)}</strong><span>Kickflips</span></div></div>
    <div class="modal-actions">${modalAction('restart','Ride again',true)}${modalAction('home','Main menu')}</div>`);
}
function handleEvent(event) {
  scene?.event(event); audio?.play(event.type);
  if(event.type==='ramp') toast('Big air',touchDevice()?'Tap Ollie again to flip':'Press Space again to flip');
  if(event.type==='trick') toast('Kickflip','Land it for style points');
  if(event.type==='near-miss'||event.type==='land') toast(event.label,event.points?`+${format(event.points)} points`:'');
  if(event.type==='hit' && event.lives) {updateHud();toast('Collision',`${event.lives} ${event.lives===1?'heart':'hearts'} remaining`,1400,'hit');}
  if(event.type==='gameover') {clearInputs();syncPhase();showEnd();}
}
function inputState() {
  const input={
    steer:(keys.has('KeyD')||keys.has('ArrowRight')||held('right')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')||held('left')?1:0),
    brake:keys.has('KeyS')||keys.has('ArrowDown')||held('brake'),
    jump:keys.has('Space')||held('jump')||jumpPulse,
    tuck:keys.has('ShiftLeft')||keys.has('ShiftRight')||keys.has('KeyW')||keys.has('ArrowUp')||held('tuck'),
  };
  jumpPulse=false;
  try {
    const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);
    if(pad) {
      const jump=!!pad.buttons[0]?.pressed,menu=!!pad.buttons[9]?.pressed;
      if(menu&&!gamepadMenu) {
        if(game.state.phase==='ready'&&!modalKind){padStartLatch=jump;startRun();}
        else if(game.state.phase==='playing'||modalKind==='pause')pauseRun();
      }
      if(jump&&!gamepadJump && game.state.phase==='ready' && !modalKind){padStartLatch=true;startRun();}
      if(!jump)padStartLatch=false;
      if(game.state.phase==='playing'&&!modalKind) {
        if(Math.abs(pad.axes[0]||0)>.15)input.steer=pad.axes[0];
        input.jump ||= jump&&!padStartLatch;input.brake ||= !!pad.buttons[6]?.pressed;input.tuck ||= !!pad.buttons[7]?.pressed;
      }
      gamepadJump=jump;gamepadMenu=menu;
    } else {gamepadJump=false;gamepadMenu=false;padStartLatch=false;}
  } catch {}
  return input;
}
function frame(now) {
  const realDt=Math.max(0,(now-lastTime)/1000),dt=Math.min(realDt,.075);
  lastTime=now;
  if(!document.hidden) {
    const input=inputState();
    game.update(dt,input);
    const {refreshHud,fps}=frameMeter.record(realDt);
    if(refreshHud)updateHud();
    if(fps!==null)perf.textContent=`${fps} FPS`;
    scene.update(dt,game.state,input);
    audio.update(dt,game.state.speed,game.state.grounded);
    if(!$('player-tag').hidden) {
      const p=scene.playerScreen(game.state);
      const view=$('game-view').getBoundingClientRect();
      $('player-tag').style.left=`${p.x+view.left}px`;
      $('player-tag').style.top=`${p.y+view.top}px`;
    }
  }
  requestAnimationFrame(frame);
}
function bindTouch() {
  document.querySelectorAll('[data-control]').forEach(button=>{
    const control=button.dataset.control,set=pointers.get(control);
    button.addEventListener('pointerdown',e=>{
      if(game.state.phase!=='playing'||modalKind)return;
      if(e.pointerType==='mouse'&&e.button!==0)return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      set.add(e.pointerId);
      button.classList.add('pressed');
      if(control==='jump')jumpPulse=true;
      unlockAudio();
    });
    const release=e=>{set.delete(e.pointerId);button.classList.toggle('pressed',set.size>0);};
    for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,release);
    button.addEventListener('contextmenu',e=>e.preventDefault());
  });
}
function bindKeyboard() {
  addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    const interactive=e.target.closest?.('button,a,input,select,textarea,[contenteditable]');
    if(modalKind) {
      if(e.code==='Escape'||(e.code==='KeyP'&&modalKind==='pause')) {e.preventDefault();if(!e.repeat)closeModal();return;}
      if(e.code==='Tab'){
        const focusables=[...$('modal').querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),a[href]')].filter(el=>el.getClientRects().length);
        const first=focusables[0],last=focusables.at(-1);
        if(e.shiftKey&&(document.activeElement===first||document.activeElement===$('modal'))) {e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last) {e.preventDefault();first?.focus();}
      }
      return;
    }
    // Space on a focused native control should activate that control, not skate.
    if(interactive && e.code==='Space')return;
    if(interactive?.matches('input,select,textarea,[contenteditable]'))return;
    if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();
    if(e.repeat&&['Space','KeyP','Escape','KeyR'].includes(e.code))return;
    if(e.code==='Space'&&game.state.phase==='ready'){startRun();return;}
    if(e.code==='KeyP'||e.code==='Escape'){pauseRun();return;}
    if(e.code==='KeyR'&&game.state.phase==='playing'){startRun();return;}
    if(game.state.phase==='playing'){keys.add(e.code);if(e.code==='Space')jumpPulse=true;}
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>{clearInputs();if(game.state.phase==='playing')showPause();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){clearInputs();if(game.state.phase==='playing')showPause();}
    lastTime=performance.now();frameMeter.reset();
  });
}
async function init() {
  $('reload-button').onclick=()=>location.reload();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  audio=new GameAudio();game=new SkateGame({onEvent:handleEvent});scene=new SkateScene($('game-view'),settings);
  $('play-button').onclick=startRun;
  $('help-button').onclick=()=>showHelp();
  $('settings-button').onclick=()=>showSettings();
  $('pause-button').onclick=pauseRun;
  $('sound-button').onclick=()=>{settings.muted=!settings.muted;syncPreferences();unlockAudio();persistSettings();};
  $('camera-button').onclick=()=>{settings.zoom=settings.zoom==='extra'?'wide':'extra';scene.resize();syncPreferences();persistSettings();};
  $('home-button').onclick=e=>{e.preventDefault();if(game.state.phase!=='ready')returnHome();};
  $('modal-close').onclick=closeModal;
  $('modal').addEventListener('click',async e=>{
    const button=e.target.closest('[data-action]');if(!button)return;
    switch(button.dataset.action) {
      case 'start':case 'restart':startRun();break;
      case 'resume':dismissModal();break;
      case 'close':closeModal();break;
      case 'home':returnHome();break;
      case 'settings':showSettings(true);break;
      case 'help':showHelp(true);break;
      case 'fullscreen':try{if(document.fullscreenElement)await document.exitFullscreen();else await app.requestFullscreen();button.textContent=document.fullscreenElement?'Exit full screen':'Enter full screen';}catch{button.textContent='Full screen unavailable';}break;
    }
  });
  document.querySelectorAll('.color-dot').forEach(button=>button.onclick=()=>{
    if(settings.color!==button.dataset.color){scene.setColor(button.dataset.color);syncPreferences();persistSettings();}
  });
  bindTouch();bindKeyboard();
  addEventListener('resize',()=>{syncPhase();scene.resize();});
  const resizeObserver=new ResizeObserver(()=>scene.resize());
  resizeObserver.observe($('game-view'));
  scene.renderer.domElement.addEventListener('webglcontextlost',e=>{
    e.preventDefault();if(game.state.phase==='playing')game.pause();audio.setPlaying(false);clearInputs();
    $('error-message').textContent='The graphics connection was interrupted. Reload to restart.';
    showError(new Error('WebGL context lost'));
  });
  syncPreferences();syncPhase();scene.update(0,game.state,{});updateHud();
  $('loading').hidden=true;lastTime=performance.now();requestAnimationFrame(frame);
}
init().catch(showError);
