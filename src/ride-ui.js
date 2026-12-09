// A renderer-independent view model and a DOM adapter shared by the game
// and browser QA. The interface never mutates the simulation.
import { lineProgress, lineCue } from './line-challenges.js';

const full = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
export const formatNumber = n => full.format(Math.floor(n));
export const compactNumber = n => n >= 100000 ? short.format(n) : formatNumber(n);
export function compactDistance(n) {
  return n >= 10000 ? (Math.floor(n / 100) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' km' :
    formatNumber(n) + ' m';
}

export function lineHudView(s) {
  const line = s.line, a = line.active, result = line.lastResult;
  const { remaining, goldRemaining } = lineProgress(line, s.distance);
  const cue = lineCue(line, s);
  const needed = kind => a.goals.some(g => g.kind === kind && g.value < g.target);
  const lane = x => x < -1 ? 'left lane' : x > 1 ? 'right lane' : 'centre';
  let guide;
  if (needed('flip-land')) guide = s.trick === 'KICKFLIP' ? 'Land cleanly' : s.grounded ? 'Ollie, then flip in the air' : 'Flip, then land cleanly';
  else if (needed('ramp-land') && s.grounded === false) guide = 'Land cleanly';
  else if (cue) {
    const distance = Math.max(0, Math.ceil(cue.z - s.z));
    guide = (cue.kind === 'ramp' ? 'Ramp' : 'Coin') + ' · ' + lane(cue.x) + (distance > 1 ? ' · ' + distance + ' m' : ' · here');
  } else if (needed('pass')) guide = 'Pass cars with room to spare';
  else if (needed('clean')) guide = 'Keep clear of traffic';
  else if (needed('ramp-land')) guide = 'Look for a ramp';
  else guide = 'Follow the coins';
  const feedback = result && s.elapsed < result.until ? result : null;
  const goldAvailable = !a.touched && s.distance <= a.goldDeadline + 1e-6;
  return {
    number: 'LINE ' + String(a.number).padStart(2, '0') + ' · TIER ' + a.tier,
    title: a.title,
    remaining: remaining + ' m left',
    urgent: remaining <= 20,
    streak: line.streak > 1 ? line.streak + ' in a row' : line.completed + ' cleared',
    reward: '+' + formatNumber(a.reward) + ' pts',
    gold: goldAvailable ? 'Gold +' + formatNumber(a.goldBonus) + ' · ' + goldRemaining + ' m' :
      a.touched ? 'Gold lost · contact' : 'Gold window ended',
    goldAvailable,
    goldLabel: goldAvailable ? 'Finish without contact within ' + goldRemaining + ' metres for ' + a.goldBonus + ' extra points' :
      a.touched ? 'Gold unavailable after a contact' : 'Gold distance window ended',
    guide,
    result: feedback ? (feedback.gold ? 'Gold clear' : feedback.success ? 'Line clear' : 'Line missed') +
      (feedback.success ? ' +' + formatNumber(feedback.points) : '') : '',
    resultKind: feedback ? feedback.gold ? 'gold' : feedback.success ? 'clear' : 'miss' : '',
    goals: a.goals.map(g => {
      const done = g.value + 1e-6 >= g.target;
      return { ...g, done, count: (done ? '✓ ' : '') + formatNumber(done ? g.target : g.value) + '/' + formatNumber(g.target) };
    }),
    announcement: (result ? (result.success ? (result.gold ? 'Gold line. ' : 'Line cleared. ') +
      result.points + ' bonus points. ' : 'Previous line missed. ') : '') +
      'Line ' + a.number + ', ' + a.title + '. ' + a.goals.map(g => g.label + ' ' + g.target).join(', ') +
      '. ' + a.reward + ' points. Gold adds ' + a.goldBonus + ' for an early contact-free finish.',
  };
}

const setText = (el, value) => {
  const text = String(value);
  if (el.textContent !== text) el.textContent = text;
};
const setAttribute = (el, name, value) => {
  const text = String(value);
  if (el.getAttribute(name) !== text) el.setAttribute(name, text);
};
const setData = (el, name, value) => {
  const text = String(value);
  if (el.dataset[name] !== text) el.dataset[name] = text;
};

export function createRideHud(doc, maxSpeed) {
  const $ = id => doc.getElementById(id);
  const e = Object.fromEntries(['score-value','distance-value','coins-value','speed-value','speed-meter','lives','combo','combo-value','combo-meter',
    'line-card','line-number','line-title','line-distance','line-streak','line-reward','line-gold','line-guide','line-result','line-goals','line-announcement']
    .map(id => [id, $(id)]));
  let goalSignature = '', announcedLine = null, announcedNumber = 0;
  function updateLine(s) {
    const v = lineHudView(s), line = s.line, a = line.active;
    for (const [id,value] of [
      ['line-number',v.number],['line-title',v.title],['line-distance',v.remaining],['line-streak',v.streak],
      ['line-reward',v.reward],['line-gold',v.gold],['line-guide',v.guide],['line-result',v.result],
    ]) setText(e[id],value);
    setData(e['line-card'],'urgent',v.urgent);
    setData(e['line-card'],'feedback',v.resultKind);
    setData(e['line-gold'],'available',v.goldAvailable);
    setAttribute(e['line-gold'],'aria-label',v.goldLabel);
    e['line-result'].hidden = !v.result;
    // Result feedback replaces the metadata in the same reserved slot, so
    // it cannot push the current objective or guide into the road.
    const signature = a.number + ':' + a.goals.map(g => g.kind + g.target).join(',');
    if (goalSignature !== signature) {
      goalSignature = signature;
      e['line-goals'].replaceChildren(...v.goals.map(g => {
        const row = doc.createElement('div');
        row.className = 'line-goal';
        const label = doc.createElement('span'), bar = doc.createElement('progress'), count = doc.createElement('strong');
        label.textContent = g.label;
        bar.max = g.target;
        bar.setAttribute('aria-label', g.label);
        row.append(label, bar, count);
        return row;
      }));
    }
    v.goals.forEach((g, i) => {
      const row = e['line-goals'].children[i];
      const bar = row.children[1], count = row.children[2];
      setText(count, g.count);
      if (bar.value !== g.value) bar.value = g.value;
      setData(row,'done',g.done);
    });
    // One announcement for each new line, never a countdown or a repeat on
    // pause/resume. Reset on a new simulation object, even if line # is 1.
    if (s.phase === 'ready') {
      announcedLine = null; announcedNumber = 0;
      setText(e['line-announcement'],'');
    } else if (s.phase === 'playing' && (announcedLine !== line || announcedNumber !== a.number)) {
      announcedLine = line; announcedNumber = a.number;
      setText(e['line-announcement'],v.announcement);
    }
  }
  function update(s, comboRemaining = 0) {
    setText(e['score-value'],compactNumber(s.score));
    setAttribute(e['score-value'],'aria-label',formatNumber(s.score) + ' points');
    setText(e['distance-value'],compactDistance(s.distance));
    setAttribute(e['distance-value'],'aria-label',formatNumber(s.distance) + ' metres');
    setText(e['coins-value'],compactNumber(s.coins));
    setAttribute(e['coins-value'],'aria-label',formatNumber(s.coins) + ' coins');
    setText(e['speed-value'],Math.round(s.speed * 3.6));
    const width = Math.min(100,Math.max(0,s.speed / maxSpeed * 100)) + '%';
    if (e['speed-meter'].style.width !== width) e['speed-meter'].style.width = width;
    setAttribute(e.lives,'aria-label',s.lives + ' hearts remaining');
    Array.from(e.lives.children).forEach((heart,i)=>heart.classList.toggle('lost',i >= s.lives));
    setText(e['combo-value'],'×' + s.combo);
    setAttribute(e.combo,'aria-label','Combo multiplier ' + s.combo);
    setData(e.combo,'active',s.combo > 1);
    const comboScale = 'scaleX(' + Math.max(0,Math.min(1,Number.isFinite(comboRemaining)?comboRemaining:0)) + ')';
    if (e['combo-meter'].style.transform !== comboScale) e['combo-meter'].style.transform = comboScale;
    updateLine(s);
  }
  return { update, updateLine };
}
