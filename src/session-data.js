// Presentation-only session data. Keep stored history bounded and safe to render.
export const HISTORY_LIMIT = 12;
const number = (value, fallback=0) => typeof value==='number' && Number.isFinite(value) ? Math.max(0,value) : fallback;
export function normalizeHistory(value) {
  if(!Array.isArray(value)) return [];
  return value.filter(row=>row && typeof row==='object' && typeof row.score==='number' && Number.isFinite(row.score) &&
    typeof row.distance==='number' && Number.isFinite(row.distance))
    .slice(0,HISTORY_LIMIT).map(row=>({
      score:Math.floor(number(row.score)),distance:Math.floor(number(row.distance)),
      coins:Math.floor(number(row.coins)),flips:Math.floor(number(row.flips)),
      nearMisses:Math.floor(number(row.nearMisses)),bestCombo:Math.min(8,Math.max(1,Math.floor(number(row.bestCombo,1)))),
      peakSpeed:Math.round(number(row.peakSpeed)),elapsed:number(row.elapsed),
      completed:row.completed===true
    }));
}
export function sessionSnapshot(state) {
  return normalizeHistory([{
    score:state.score,distance:state.distance,coins:state.coins,flips:state.flips,
    nearMisses:state.nearMisses,bestCombo:state.bestCombo,peakSpeed:state.peakSpeed*3.6,
    elapsed:state.elapsed,completed:state.phase==='crashed'
  }])[0];
}
export function addSession(history,state) {
  if(state.phase==='ready'||!(state.elapsed>0))return normalizeHistory(history);
  const row=sessionSnapshot(state);
  return normalizeHistory([row,...normalizeHistory(history)]);
}
export function durationLabel(seconds) {
  const total=Math.floor(number(seconds));
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
}
// Slow menu-only dolly: bounded offsets preserve framing on narrow screens.
// Start from the neutral gameplay camera and never alter the actual simulation.
export function menuCameraOffset(time,aspect,enabled) {
  const t=number(time);
  if(!enabled || t===0)return {side:0,height:0,depth:0,target:0};
  const scale=aspect<.75?.35:1;
  return {side:Math.sin(t*.23)*5*scale,height:Math.sin(t*.17)*-3,
    depth:Math.sin(t*.19)*3*scale,target:Math.sin(t*.21)*1.5*scale};
}
