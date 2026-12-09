import './style.css';
import './session-ui.css';
import { addSession, normalizeHistory, durationLabel } from './session-data.js';
import { menuDirection, nextMenuIndex, MenuRepeat } from './menu-input.js';
import { SkateGame, GAME_CONFIG } from './game.js';
import { createRideHud, formatNumber } from './ride-ui.js';
import { SkateScene } from './scene.js';
import { GameAudio } from './audio.js';
import { FrameMeter } from './frame-meter.js';
import { EnvironmentController, SEASONS, WEATHER_TYPES, TIMES_OF_DAY } from './environment.js';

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
  lensEffects: typeof saved.lensEffects === 'boolean' ? saved.lensEffects : true,
  muted: !!saved.muted, showFps: !!saved.showFps,
  timeOfDay: TIMES_OF_DAY.includes(saved.timeOfDay) ? saved.timeOfDay : 'cycle',
  weather: WEATHER_TYPES.includes(saved.weather) ? saved.weather : 'auto',
  season: ['cycle', ...SEASONS].includes(saved.season) ? saved.season : 'cycle',
};
const storedBest = read('endless-sk8-best', {});
let history=normalizeHistory(read('endless-sk8-history',[]));
const validRecord = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
let best = {distance: validRecord(storedBest.distance), score: validRecord(storedBest.score),
  lines: validRecord(storedBest.lines), lineStreak: validRecord(storedBest.lineStreak),
  lineScore: validRecord(storedBest.lineScore), golds: validRecord(storedBest.golds)};
let scene, game, audio, environment;
const keys = new Set();
const pointers = new Map(['left','right','jump','brake','tuck'].map(key => [key,new Set()]));
const held = key => pointers.get(key).size > 0;
let jumpPulse = false, gamepadJump = false, gamepadMenu = false, padStartLatch = false, lastTime = 0, toastTimer, runRecorded = false;
let gamepadBack = false;
const menuRepeat = new MenuRepeat();
let modalKind = '', modalFromPause = false, resumeOnClose = false, previousFocus = null;
let conditionsReturn = null;
let currentLayout = '';
let animationFrame = 0, fatalError = false;
const frameMeter = new FrameMeter();
const perf = document.createElement('div');
perf.id = 'performance-meter'; perf.hidden = true; app.appendChild(perf);
const debug = import.meta.env.DEV && new URLSearchParams(location.search).has('debug');
const format = formatNumber;
const rideHud = createRideHud(document, GAME_CONFIG.maxSpeed);
const setInputMode = mode => {
  if(app.dataset.input===mode) return;
  app.dataset.input=mode;
  if(game) syncInputControls();
};
const modalAction = (action, label, primary = false) => `<button class="${primary?'primary-button':'secondary-button'}" data-action="${action}">${label}</button>`;
const backgroundIds = ['topbar','welcome','hud','controls-hint','mobile-controls','game-view','conditions-button'];
const conditionPresets = Object.freeze({
  'golden-hour': { title: 'Golden hour', detail: 'Summer · Sunset', season: 'summer', timeOfDay: 'sunset', weather: 'clear' },
  'rainy-night': { title: 'Rainy night', detail: 'Spring · Rain', season: 'spring', timeOfDay: 'night', weather: 'rain' },
  'autumn-cruise': { title: 'Autumn cruise', detail: 'Autumn · Sunset', season: 'autumn', timeOfDay: 'sunset', weather: 'clear' },
  'winter-morning': { title: 'Winter day', detail: 'Winter · Snow', season: 'winter', timeOfDay: 'day', weather: 'snow' },
});
const weatherNames = { clear: 'Clear', rain: 'Rain', snow: 'Snow', fog: 'Fog' };
const weatherIcons = {
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  night: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/><path d="M17 3v4m-2-2h4"/>',
  rain: '<path d="M6 14a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.4-1A4.5 4.5 0 0 1 18 14H6Z"/><path d="m7 17-1 3m6-3-1 3m6-3-1 3"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4m10 14-1-4 4-1M4 14l4 1-1 4m10-14-1 4 4 1"/>',
  fog: '<path d="M7 11a4 4 0 1 1 1-7 5 5 0 0 1 9 4 3 3 0 0 1 2 3M3 15h18M5 19h14"/>',
};
const roadCondition = atmosphere => atmosphere.snowCover > .25 ? 'Snow cover' : atmosphere.wetness > .25 ? 'Wet road' : 'Dry road';
function syncConditions() {
  if (!environment) return;
  const atmosphere = environment.state;
  app.dataset.light = atmosphere.night > .5 ? 'night' : atmosphere.dusk > .4 ? 'golden' : 'day';
  const season = atmosphere.season[0].toUpperCase() + atmosphere.season.slice(1);
  const title = `${season} · ${atmosphere.timeLabel}`;
  const detail = `${weatherNames[atmosphere.weather]} · ${roadCondition(atmosphere)}`;
  if ($('conditions-title').textContent !== title) $('conditions-title').textContent = title;
  if ($('conditions-detail').textContent !== detail) $('conditions-detail').textContent = detail;
  if (modalKind === 'conditions' && $('conditions-preview')) {
    const preview = `${atmosphere.label} · ${roadCondition(atmosphere)}`;
    if ($('conditions-preview').textContent !== preview) $('conditions-preview').textContent = preview;
  }
  const icon = atmosphere.weather === 'clear' && atmosphere.night > .5 ? 'night' : atmosphere.weather;
  if ($('conditions-icon').dataset.weather !== icon) {
    $('conditions-icon').innerHTML = weatherIcons[icon];
    $('conditions-icon').dataset.weather = icon;
  }
  $('conditions-button').setAttribute('aria-label', `Ride conditions: ${season}, ${atmosphere.timeLabel}, ${detail}. Change conditions`);
}

function syncConditionControls() {
  if (modalKind !== 'conditions') return;
  $('time-setting').value = settings.timeOfDay;
  $('weather-setting').value = settings.weather;
  $('season-setting').value = settings.season;
  document.querySelectorAll('[data-preset]').forEach(button => {
    const preset = conditionPresets[button.dataset.preset];
    button.setAttribute('aria-pressed', String(['season','timeOfDay','weather'].every(key => settings[key] === preset[key])));
  });
  $('conditions-preview').textContent = `${environment.state.label} · ${roadCondition(environment.state)}`;
}

function applyConditions(values) {
  Object.assign(settings, values);
  environment.configure(values, {immediate: game.state.phase === 'paused' || game.state.phase === 'crashed'});
  game.setEnvironment(environment.state);
  persistSettings(); syncConditions(); syncConditionControls();
}

function showError(error) {
  if (fatalError) return;
  fatalError = true;
  cancelAnimationFrame(animationFrame);
  if (game?.state.phase === 'playing') game.pause();
  audio?.setPlaying(false);
  clearInputs(); clearToast();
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
  if(kind!=='hit' && !$('trick-toast').hidden && $('trick-toast').dataset.kind==='hit') return;
  clearTimeout(toastTimer);
  $('trick-label').textContent = label;
  $('trick-points').textContent = detail;
  $('trick-points').hidden = !detail;
  $('trick-toast').dataset.kind = kind;
  $('trick-toast').hidden = false;
  pulse($('trick-toast'), 'toast');
  toastTimer = setTimeout(clearToast,duration);
}
const feedbackAnimations=new WeakMap();
function pulse(element,kind='score') {
  if(!settings.motion||matchMedia('(prefers-reduced-motion: reduce)').matches||!element.animate)return;
  feedbackAnimations.get(element)?.cancel();
  const frames=kind==='toast'?[{opacity:.45},{opacity:1}]:kind==='hit'?[{opacity:.45},{opacity:1}]:[{opacity:.6},{opacity:1}];
  feedbackAnimations.set(element,element.animate(frames,{duration:kind==='hit'?320:230,easing:'ease-out'}));
}
function syncPreferences() {
  app.classList.toggle('is-still', !settings.motion);
  app.dataset.quality = settings.quality;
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
  $('best-score-label').textContent = !best.lineScore && best.score ? 'Classic best' : 'Best score';
  $('best-score').textContent = best.lineScore || best.score ? format(best.lineScore || best.score) : '—';
}
function syncInputControls() {
  const playing = game.state.phase === 'playing';
  const touch = touchDevice() && app.dataset.input !== 'gamepad';
  $('controls-hint').hidden = !playing || touch;
  $('mobile-controls').hidden = !playing || !touch;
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
  syncInputControls();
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
  rideHud.update(s,game.comboRemaining);
  if(s.distance >= 10) $('player-tag').hidden = true;
}

function recordRun() {
  if(runRecorded || game.state.phase==='ready') return {};
  runRecorded = true;
  const s=game.state;
  const classicScore = s.score - s.line.bonus;
  const records={distance:s.distance>best.distance,score:s.score>best.lineScore,classic:classicScore>best.score,
    lines:s.line.completed>best.lines,golds:s.line.golds>best.golds,streak:s.line.bestStreak>best.lineStreak};
  best={distance:Math.max(best.distance,s.distance),score:Math.max(best.score,classicScore),
    lineScore:Math.max(best.lineScore,s.score), lines:Math.max(best.lines,s.line.completed),
    lineStreak:Math.max(best.lineStreak,s.line.bestStreak), golds:Math.max(best.golds,s.line.golds)};
  save('endless-sk8-best',best);
  history=addSession(history,s);save('endless-sk8-history',history);
  syncPreferences();
  return records;
}
function focusGame() { $('game-view').focus({preventScroll:true}); }
function startRun() {
  if(game.state.phase!=='ready') recordRun();
  dismissModal(false,false);
  clearInputs(); clearToast();
  game.reset(); environment.reset(settings); game.setEnvironment(environment.state); scene.reset(); game.start(); runRecorded=false;
  unlockAudio(); syncPhase(); updateHud(); syncConditions(); focusGame();
}
function returnHome() {
  recordRun();
  dismissModal(false,false);
  clearInputs(); clearToast();
  game.reset(); environment.reset(settings); game.setEnvironment(environment.state); scene.reset();
  syncPhase(); updateHud(); syncConditions(); $('play-button').focus({preventScroll:true});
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
  conditionsReturn=null;
  $('modal').dataset.kind=kind;
  $('modal-content').innerHTML=`${html}<p class="pad-hint"><kbd>A / ✕</kbd> Select &nbsp; <kbd>B / ○</kbd> Back &nbsp; <kbd>← →</kbd> Adjust</p>`;
  const heading=$('modal-content').querySelector('h2');
  $('modal-title').textContent=heading.textContent;
  heading.remove();
  $('modal-close').setAttribute('aria-label',kind==='end'?'Return to menu':fromPause?'Back to pause menu':'Close dialog');
  $('modal-backdrop').hidden=false;
  setBackgroundInert(true); syncPhase(); updateHud();
  $('modal-content').scrollTop=0; $('modal').focus({preventScroll:true});
  if(app.dataset.input==='gamepad') focusMenuPrimary();
}
function dismissModal(resume=true,restore=true) {
  const focus=previousFocus;
  $('modal-backdrop').hidden=true;
  modalKind=''; modalFromPause=false; conditionsReturn=null;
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
  if(modalKind==='end') { returnHome(); return; }
  if(modalKind==='conditions' && conditionsReturn?.kind==='settings') {
    const fromPause=conditionsReturn.fromPause;
    showSettings(fromPause);
    $('modal').querySelector('[data-action="conditions"]').focus({preventScroll:true});
    return;
  }
  if(modalFromPause) {
    const action=modalKind==='help'?'help':modalKind==='settings'?'settings':'conditions';
    showPause();
    $('modal').querySelector('[data-action="'+action+'"]')?.focus({preventScroll:true});
    return;
  }
  dismissModal();
}
function showPause() {
  const s=game.state;
  const a=s.line.active;
  openModal('pause',`<h2>Paused</h2>
    <div class="pause-resume">${modalAction('resume','Resume ride',true)}</div>
    <div class="pause-summary" aria-label="Current run"><div><span>Score</span><strong>${format(s.score)}</strong></div><div><span>Distance</span><strong>${format(s.distance)} m</strong></div></div>
    <p class="pause-secondary">${s.lives}/3 hearts · ${format(s.coins)} coins · ${Math.round(s.speed*3.6)} km/h</p>
    <div class="pause-line"><div><strong>${a.title}</strong><span>${Math.max(0,Math.ceil(a.deadline-s.distance))} m left</span></div><p>${a.goals.map(g=>g.label+' '+format(g.value)+'/'+format(g.target)).join(' · ')}</p></div>
    <div class="modal-actions">
      <div class="modal-actions-row">${modalAction('settings','Settings')}${modalAction('help','Controls')}</div>
      ${modalAction('conditions','Ride conditions')}
      <div class="modal-actions-row">${modalAction('restart','Restart run')}${modalAction('home','End ride')}</div>
    </div>`);
}
function pauseRun() {
  if(game.state.phase==='paused' && modalKind==='pause') { dismissModal(); return; }
  if(game.state.phase==='playing') showPause();
}
function showHelp(fromPause=false) {
  const pad=app.dataset.input==='gamepad', touch=!pad && touchDevice();
  const items=pad?[
    ['<kbd>LS</kbd>','Steer','Move the left stick.'],
    ['<kbd>A / ✕</kbd>','Ollie / kickflip','Release and press again in the air.'],
    ['<kbd>LT</kbd>','Brake','Hold to slow down.'],
    ['<kbd>RT</kbd>','Tuck','Hold for extra speed.'],
    ['<kbd>Start</kbd>','Pause','Open the pause menu.'],
  ]:touch?[
    ['Left / right','Steer','Hold either arrow to carve.'],
    ['Ollie','Jump / kickflip','Tap again while airborne for a kickflip.'],
    ['Brake','Slow down','Hold to reduce speed.'],
    ['Tuck','Speed up','Hold for extra speed.'],
    ['Pause','Pause','Tap the pause button.'],
  ]:[
    ['<kbd>A</kbd><kbd>D</kbd>','Steer','Arrow keys work too.'],
    ['<kbd>Space</kbd>','Ollie / kickflip','Release and press again in the air.'],
    ['<kbd>S</kbd>','Brake','Hold to slow down.'],
    ['<kbd>Shift</kbd>','Tuck','Hold for extra speed.'],
    ['<kbd>P</kbd><kbd>Esc</kbd>','Pause','Press R to restart.'],
  ];
  openModal('help','<h2>How to play</h2><p>Gravity moves you downhill. Steer around traffic and use ramps to catch air.</p>'+
    '<div class="help-list">'+items.map(([keys,title,detail])=>'<div class="help-item"><span>'+keys+'</span><div><strong>'+title+'</strong><small>'+detail+'</small></div></div>').join('')+'</div>'+
    '<div class="help-rules"><h3>Scoring</h3><dl><div><dt>Combo</dt><dd>Link coins and clean tricks before the combo expires.</dd></div>'+
    '<div><dt>Lines</dt><dd>Finish the goals before the distance runs out. The road ring marks a useful coin or ramp. A miss only ends your line streak.</dd></div>'+
    '<div><dt>Gold</dt><dd>Finish early without contact for 20% extra points. The gold distance is shown below the goals.</dd></div>'+
    '<div><dt>Hearts</dt><dd>Three hits end the ride. For clean passes, clear a car completely; keep your distance.</dd></div></dl></div>'+
    '<div class="modal-actions">'+modalAction(game.state.phase==='ready'?'start':'close',game.state.phase==='ready'?'Start ride':fromPause?'Back to pause':'Resume ride',true)+'</div>',fromPause);
}

function showSettings(fromPause=false) {
  openModal('settings',`<h2>Settings</h2><p>Changes are saved on this device.</p>
    <label class="settings-row"><span>Picture quality<small>Higher settings use more GPU power.</small></span><select class="setting-select" id="quality-setting"><option value="high">Cinematic</option><option value="balanced">Balanced</option><option value="performance">Performance</option></select></label>
    <label class="settings-row"><span>Camera<small>Choose how much of the city you see.</small></span><select class="setting-select" id="zoom-setting"><option value="extra">Extra wide</option><option value="wide">Wide</option></select></label>
    <label class="settings-row"><span>Sound &amp; music</span><input class="toggle" id="sound-setting" type="checkbox"></label>
    <label class="settings-row"><span>Lens &amp; film effects<small>Soft glare, lens flare and fine photographic grain.</small></span><input class="toggle" id="lens-setting" type="checkbox"></label>
    <label class="settings-row"><span>Extra motion<small>Particles, ambient animation and camera shake.</small></span><input class="toggle" id="motion-setting" type="checkbox"></label>
    <label class="settings-row"><span>FPS counter</span><input class="toggle" id="fps-setting" type="checkbox"></label>
    <div class="modal-actions">${modalAction('conditions','Ride conditions')}${modalAction('close',fromPause?'Back to pause':'Done',true)}${document.fullscreenEnabled?modalAction('fullscreen',document.fullscreenElement?'Exit full screen':'Enter full screen'):''}</div>`,fromPause);
  $('quality-setting').value=settings.quality;
  $('zoom-setting').value=settings.zoom;
  $('sound-setting').checked=!settings.muted;
  $('motion-setting').checked=settings.motion;
  $('lens-setting').checked=settings.lensEffects;
  $('fps-setting').checked=settings.showFps;
  $('quality-setting').onchange=e=>{scene.setQuality(e.target.value);syncPreferences();persistSettings();};
  $('zoom-setting').onchange=e=>{settings.zoom=e.target.value;scene.resize();syncPreferences();persistSettings();};
  $('sound-setting').onchange=e=>{settings.muted=!e.target.checked;syncPreferences();unlockAudio();persistSettings();};
  $('motion-setting').onchange=e=>{settings.motion=e.target.checked;syncPreferences();persistSettings();};
  $('lens-setting').onchange=e=>{settings.lensEffects=e.target.checked;persistSettings();};
  $('fps-setting').onchange=e=>{settings.showFps=e.target.checked;syncPreferences();persistSettings();};
}
function showConditions({fromPause=false,fromSettings=false}={}) {
  const returnTo=fromSettings?{kind:'settings',fromPause}:null;
  const closeLabel=fromSettings?'Back to settings':fromPause?'Back to pause':game.state.phase==='ready'?'Done':'Resume ride';
  openModal('conditions',`<h2>Ride conditions</h2><p>Choose the light, weather and season for your ride.</p>
    <div class="condition-presets" role="group" aria-label="Ride presets">
      ${Object.entries(conditionPresets).map(([id,preset])=>`<button class="condition-preset" data-action="condition-preset" data-preset="${id}" aria-pressed="false"><span class="preset-swatch" aria-hidden="true"></span><strong>${preset.title}</strong><small>${preset.detail}</small></button>`).join('')}
    </div>
    <label class="settings-row condition-setting"><span>Time of day<small>Let the light change as you ride.</small></span><select class="setting-select" id="time-setting"><option value="cycle">Day / night cycle</option><option value="day">Daylight</option><option value="sunset">Sunset</option><option value="night">Night</option></select></label>
    <label class="settings-row condition-setting"><span>Weather<small>Auto follows the season.</small></span><select class="setting-select" id="weather-setting"><option value="auto">Automatic</option><option value="clear">Clear</option><option value="rain">Rain</option><option value="snow">Snow</option><option value="fog">Fog</option></select></label>
    <label class="settings-row condition-setting"><span>Season<small>Changes the foliage and ground cover.</small></span><select class="setting-select" id="season-setting"><option value="cycle">Season cycle</option><option value="spring">Spring</option><option value="summer">Summer</option><option value="autumn">Autumn</option><option value="winter">Winter</option></select></label>
    <div class="conditions-status"><span>On the hill</span><p id="conditions-preview"></p></div>
    <p class="conditions-explanation">Wet and snowy roads have less grip. Traffic leaves more room in poor visibility.</p>
    <div class="modal-actions">${modalAction('close',closeLabel,true)}</div>`,fromPause);
  conditionsReturn=returnTo;
  if(fromSettings)$('modal-close').setAttribute('aria-label','Back to settings');
  syncConditionControls();
  $('time-setting').onchange=e=>applyConditions({timeOfDay:e.target.value});
  $('weather-setting').onchange=e=>applyConditions({weather:e.target.value});
  $('season-setting').onchange=e=>applyConditions({season:e.target.value});
}
function showHistory() {
  const rows=history.map((row,i)=>`<li class="history-row"><div><span class="history-index">#${String(i+1).padStart(2,'0')} · ${row.completed?'Complete':'Ended early'}</span><strong>${format(row.score)} <small>PTS</small></strong></div><div class="history-detail"><span>${format(row.distance)} m</span><span>${durationLabel(row.elapsed)} · ×${row.bestCombo} combo</span></div></li>`).join('');
  openModal('history',`<h2>Session history</h2><p>Your latest rides, stored on this device.</p>${rows?`<ol class="history-list">${rows}</ol>`:'<div class="history-empty"><strong>No rides yet</strong><p>Start a ride to build your session log.</p></div>'}<div class="modal-actions">${modalAction('close','Back to menu',true)}</div>`);
}
function showEnd() {
  const s=game.state;
  if(s.phase!=='crashed') return;
  const records=recordRun(), labels=[];
  if(records.score) labels.push('score');
  if(records.distance) labels.push('distance');
  if(records.lines) labels.push('lines');
  if(records.golds) labels.push('gold clears');
  if(records.streak) labels.push('streak');
  if(records.classic && !records.score) labels.push('classic score');
  const badge=labels.length ? 'New best: '+labels.join(' · ') : '';
  const stat=(label,value)=>'<div><strong>'+value+'</strong><span>'+label+'</span></div>';
  const record=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  openModal('end',`<h2>Run complete</h2>
    <div class="end-score"><span>Final score</span><strong>${format(s.score)}</strong>${badge?`<div class="best-badge">${badge}</div>`:''}
      <div class="score-breakdown"><span>Ride ${format(s.score-s.line.bonus)}</span><span>+ ${format(s.line.bonus)} line bonus</span></div>
    </div>
    <div class="end-stats">${stat('Distance',format(s.distance)+' m')}${stat('Lines cleared',format(s.line.completed))}${stat('Gold clears',format(s.line.golds))}${stat('Best streak',format(s.line.bestStreak))}</div>
    <p class="result-secondary">${format(s.coins)} coins · ${format(s.flips)} flips attempted</p>
    <div class="modal-actions modal-actions-row">${modalAction('restart','Ride again',true)}${modalAction('home','Main menu')}</div>
    <details class="personal-records"><summary>Ride statistics</summary><dl>
      ${record('Best combo','×'+s.bestCombo)}${record('Top speed',Math.round(s.peakSpeed*3.6)+' km/h')}
      ${record('Ride time',durationLabel(s.elapsed))}${record('Close calls',format(s.nearMisses))}
      ${record('Ramps',format(s.ramps))}${record('Air time',s.totalAirTime.toFixed(1)+' s')}
    </dl></details>
    <details class="personal-records"><summary>Personal bests</summary><dl>
      ${record('Score',format(best.lineScore))}${record('Classic score',format(best.score))}
      ${record('Distance',format(best.distance)+' m')}${record('Lines cleared',format(best.lines))}
      ${record('Gold clears',format(best.golds))}${record('Line streak',format(best.lineStreak))}
    </dl></details>`);
}

function handleEvent(event) {
  if (event.type.startsWith('line-')) {
    // The card is its own result display; never override a trick or hit toast.
    rideHud.update(game.state,game.comboRemaining);
    if (event.type === 'line-complete') {
      audio?.play(event.gold ? 'line-gold' : 'line-complete');
      scene?.event(event);
      pulse($('score-value'));
    }
    return;
  }
  scene?.event(event); audio?.play(event.type);
  if(['coin','land','near-miss'].includes(event.type))pulse($('score-value'));
  if(event.type==='hit')pulse($('lives'),'hit');
  if(event.type==='ramp') toast('Big air',game.state.flips ? '' : app.dataset.input==='gamepad'?'Press A / ✕ again to flip':touchDevice()?'Tap Ollie again to flip':'Press Space again to flip');
  if(event.type==='trick') toast('Kickflip','Land cleanly');
  if(event.type==='near-miss'||event.type==='land') toast(event.label,event.points?`+${format(event.points)} points`:'');
  if(event.type==='hit' && event.lives) {updateHud();toast('Collision',`${event.lives} ${event.lives===1?'heart':'hearts'} remaining`,1400,'hit');}
  if(event.type==='gameover') {clearInputs();syncPhase();showEnd();}
}
// Menu focus stays in the visible, non-inert UI; the game view is never a menu target.
function menuControls() {
  const root=modalKind?$('modal'):app;
  return [...root.querySelectorAll('button:not(:disabled),a[href],select:not(:disabled),input:not(:disabled),summary')]
    .filter(el=>!el.closest('[hidden],[inert]') && el.getClientRects().length && getComputedStyle(el).visibility!=='hidden');
}
function focusMenuPrimary() {
  const root=modalKind?$('modal'):app;
  const preferred=modalKind==='settings'?root.querySelector('.setting-select'):
    modalKind==='conditions'?(root.querySelector('[data-preset][aria-pressed="true"]')||root.querySelector('.condition-preset')):
    modalKind?root.querySelector('.primary-button'):$('play-button');
  const controls=menuControls();
  const target=controls.includes(preferred)?preferred:controls[0];
  target?.focus();
  return target;
}
function moveMenuFocus(direction) {
  const controls=menuControls(), active=document.activeElement;
  if(!controls.includes(active)) { focusMenuPrimary(); return; }
  // Native select widgets retain their keyboard/mouse behavior; controller
  // horizontal inputs step through their options without opening an OS popup.
  if(active.tagName==='SELECT' && (direction==='left'||direction==='right')) {
    const next=active.selectedIndex+(direction==='left'?-1:1);
    if(next>=0 && next<active.options.length && !active.options[next].disabled) {
      active.selectedIndex=next;
      active.dispatchEvent(new Event('change',{bubbles:true}));
    }
    return;
  }
  const i=nextMenuIndex(controls.map(el=>el.getBoundingClientRect()),controls.indexOf(active),direction);
  controls[i]?.focus();
}
function confirmMenu() {
  const controls=menuControls();
  const target=controls.includes(document.activeElement)?document.activeElement:focusMenuPrimary();
  if(target?.tagName!=='SELECT') target?.click();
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
      const jump=!!pad.buttons[0]?.pressed,menu=!!pad.buttons[9]?.pressed,back=!!pad.buttons[1]?.pressed;
      const direction=menuDirection(pad);
      if(direction||jump||menu||back||Math.abs(pad.axes[0]||0)>.2||pad.buttons[6]?.pressed||pad.buttons[7]?.pressed) setInputMode('gamepad');
      const inMenu=!!modalKind||game.state.phase==='ready';
      if(back&&!gamepadBack&&modalKind) {
        padStartLatch=jump; closeModal();
      } else if(menu&&!gamepadMenu) {
        padStartLatch=jump;
        if(game.state.phase==='ready'&&!modalKind)startRun();
        else if(game.state.phase==='playing'||modalKind==='pause')pauseRun();
      } else if(inMenu) {
        if(menuRepeat.poll(direction,performance.now())) moveMenuFocus(direction);
        if(jump&&!gamepadJump){padStartLatch=true;confirmMenu();}
      } else {
        menuRepeat.reset();
      }
      if(!jump)padStartLatch=false;
      if(game.state.phase==='playing'&&!modalKind) {
        if(Math.abs(pad.axes[0]||0)>.15)input.steer=pad.axes[0];
        input.jump ||= jump&&!padStartLatch;input.brake ||= !!pad.buttons[6]?.pressed;input.tuck ||= !!pad.buttons[7]?.pressed;
      }
      gamepadJump=jump;gamepadMenu=menu;gamepadBack=back;
    } else {
      gamepadJump=false;gamepadMenu=false;gamepadBack=false;padStartLatch=false;menuRepeat.reset();
      if(app.dataset.input==='gamepad')setInputMode(touchDevice()?'touch':'keyboard');
    }
  } catch {}
  return input;
}
function frame(now) {
  if (fatalError) return;
  try {
    const realDt=Math.max(0,(now-lastTime)/1000),dt=Math.min(realDt,.075);
    lastTime=now;
    if(!document.hidden) {
      const input=inputState();
      const atmosphere=environment.update(dt,{active:game.state.phase==='ready'||game.state.phase==='playing'});
      game.setEnvironment(atmosphere);
      game.update(dt,input);
      const {refreshHud,fps}=frameMeter.record(realDt);
      if(refreshHud){updateHud();syncConditions();}
      if(fps!==null)perf.textContent=`${fps} FPS`;
      scene.update(dt,game.state,input,atmosphere);
      audio.update(dt,game.state.speed,game.state.grounded,atmosphere);
      if(!$('player-tag').hidden) {
        const p=scene.playerScreen(game.state);
        const view=$('game-view').getBoundingClientRect();
        $('player-tag').style.left=`${p.x+view.left}px`;
        $('player-tag').style.top=`${p.y+view.top}px`;
      }
    }
    animationFrame=requestAnimationFrame(frame);
  } catch (error) {
    $('error-message').textContent='The scene could not be drawn. Reload the game to try again.';
    showError(error);
  }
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
    setInputMode('keyboard');
    const interactive=e.target.closest?.('button,a,input,select,textarea,summary,[contenteditable]');
    if(modalKind) {
      if(modalKind==='end'&&e.code==='KeyR'&&!e.repeat&&!interactive?.matches('input,select,textarea,[contenteditable]')) {e.preventDefault();startRun();return;}
      if(e.code==='Escape'||(e.code==='KeyP'&&modalKind==='pause')) {e.preventDefault();if(!e.repeat)closeModal();return;}
      if(e.code==='Tab'){
        const focusables=[...$('modal').querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),a[href],summary')].filter(el=>el.getClientRects().length);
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
  audio=new GameAudio();game=new SkateGame({onEvent:handleEvent});environment=new EnvironmentController(settings);scene=new SkateScene($('game-view'),settings);
  $('play-button').onclick=startRun;
  $('help-button').onclick=()=>showHelp();
  $('history-button').onclick=showHistory;
  $('settings-button').onclick=()=>showSettings();
  $('conditions-button').onclick=()=>showConditions();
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
      case 'conditions':showConditions({fromPause:modalKind==='pause'||modalFromPause,fromSettings:modalKind==='settings'});break;
      case 'condition-preset':{
        const preset=conditionPresets[button.dataset.preset];
        if(preset)applyConditions({season:preset.season,timeOfDay:preset.timeOfDay,weather:preset.weather});
        break;
      }
      case 'fullscreen':try{if(document.fullscreenElement)await document.exitFullscreen();else await app.requestFullscreen();button.textContent=document.fullscreenElement?'Exit full screen':'Enter full screen';}catch{button.textContent='Full screen unavailable';}break;
    }
  });
  document.querySelectorAll('.color-dot').forEach(button=>button.onclick=()=>{
    if(settings.color!==button.dataset.color){scene.setColor(button.dataset.color);syncPreferences();persistSettings();}
  });
  setInputMode(touchDevice()?'touch':'keyboard');
  // Capture before an action can remove its own modal button.
  app.addEventListener('click',e=>{
    const button=e.target.closest('button:not(:disabled)');
    if(!button || button.closest('#mobile-controls') || settings.muted)return;
    audio.unlock().then(ok=>{if(ok&&!settings.muted)audio.play('ui-select');});
  },{capture:true});
  app.addEventListener('pointerdown',e=>setInputMode(e.pointerType==='touch'?'touch':'pointer'),{passive:true});
  bindTouch();bindKeyboard();
  addEventListener('resize',()=>{if(!fatalError){syncPhase();scene.resize();}});
  const resizeObserver=new ResizeObserver(()=>{if(!fatalError)scene.resize();});
  resizeObserver.observe($('game-view'));
  scene.renderer.domElement.addEventListener('webglcontextlost',e=>{
    e.preventDefault();if(game.state.phase==='playing')game.pause();audio.setPlaying(false);clearInputs();
    $('error-message').textContent='The graphics connection was interrupted. Reload to restart.';
    showError(new Error('WebGL context lost'));
  });
  game.setEnvironment(environment.state);
  syncPreferences();syncPhase();scene.update(0,game.state,{},environment.state);updateHud();syncConditions();
  $('loading').hidden=true;lastTime=performance.now();animationFrame=requestAnimationFrame(frame);
}
init().catch(showError);
