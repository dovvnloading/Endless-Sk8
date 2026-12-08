import test from 'node:test';
import assert from 'node:assert/strict';
import { createLineState, advanceLine, lineProgress } from '../src/line-challenges.js';
import { SkateGame } from '../src/game.js';

const coins = n => Array.from({ length: n }, () => ({ type: 'coin' }));
const ramp = { type: 'land', origin: 'ramp', clean: true };
const flip = { type: 'land', kickflip: true, clean: true, origin: 'ollie' };
const close = { type: 'near-miss' };

function complete(line) {
  const a = line.active;
  const events = [];
  for (const g of a.goals) {
    const event = { 'ramp-land': ramp, 'flip-land': flip, 'near-miss': close, coin: { type: 'coin' } }[g.kind];
    if (event) for (let i = 0; i < g.target; i++) events.push(event);
  }
  return advanceLine(line, a.deadline, events);
}
function next(line) { return advanceLine(line, line.nextAt); }

test('opening challenge counts coin events, caps progress, and pays exactly once', () => {
  const line = createLineState();
  assert.equal(line.active.title, 'Sun trail');
  assert.equal(advanceLine(line, 20, coins(3)), null);
  assert.deepEqual(lineProgress(line, 20), { fraction: 0.5, remaining: 115 });
  const result = advanceLine(line, 40, coins(8));
  assert.equal(result.type, 'line-complete');
  assert.equal(result.points, 350);
  assert.equal(line.bonus, 350);
  assert.equal(line.completed, 1);
  assert.equal(advanceLine(line, 41, coins(20)), null);
  assert.equal(line.bonus, 350);
  assert.equal(advanceLine(line, 54), null);
  assert.equal(next(line).type, 'line-start');
  assert.equal(line.active.title, 'Above the road');
  assert.equal(line.active.reward, 625);
});

test('only clean, landed ramp tricks count, including same-step impact rejection', () => {
  const line = createLineState();
  complete(line); next(line);
  const start = line.active.start;
  assert.equal(advanceLine(line, start + 5, [{ type: 'ramp' }, flip]), null);
  assert.equal(advanceLine(line, start + 10, [{ ...ramp, clean: false }]), null);
  assert.equal(advanceLine(line, start + 15, [ramp, { type: 'hit' }]), null);
  assert.equal(line.active.goals[0].value, 0);
  assert.equal(advanceLine(line, start + 20, [ramp]).type, 'line-complete');
});

test('mixed objectives require every component and missed lines recover without carrying progress', () => {
  const line = createLineState();
  complete(line); next(line); complete(line); next(line);
  assert.equal(line.active.title, 'Thread the needle');
  const end = line.active.deadline;
  assert.equal(advanceLine(line, end - 1, coins(20)), null);
  assert.equal(lineProgress(line, end - 1).fraction, 0.5);
  assert.equal(advanceLine(line, end + 0.1, [close]).type, 'line-missed');
  assert.equal(line.streak, 0);
  assert.equal(line.bestStreak, 2);
  assert.equal(line.completed, 2);
  assert.equal(line.missed, 1);
  next(line);
  assert.equal(line.active.title, 'Smooth operator');
  assert.equal(line.active.goals[0].value, 0);
});

test('clean distance is collision-sensitive, handles deadline crossings, and never uses elapsed time', () => {
  const line = createLineState();
  for (let i = 0; i < 3; i++) { complete(line); next(line); }
  const start = line.active.start;
  advanceLine(line, start + 50);
  assert.equal(line.active.goals[0].value, 50);
  for (let i = 0; i < 200; i++) advanceLine(line, start + 50);
  assert.equal(line.active.goals[0].value, 50);
  assert.equal(advanceLine(line, start + 100, [{ type: 'hit' }]).type, 'line-missed');
  for (let i = 0; i < 6; i++) { next(line); if (line.active.title === 'Smooth operator') break; complete(line); }
  assert.equal(line.active.title, 'Smooth operator');
  assert.equal(advanceLine(line, line.active.deadline + 0.12).type, 'line-complete');
});

test('six-line cycle escalates with successes, caps difficulty and streak bonus', () => {
  const line = createLineState();
  const titles = [];
  for (let i = 0; i < 48; i++) {
    titles.push(line.active.title);
    const reward = line.active.reward;
    assert.equal(complete(line).points, reward);
    next(line);
  }
  assert.equal(new Set(titles.slice(0, 6)).size, 6);
  assert.deepEqual(titles.slice(6, 12), titles.slice(0, 6));
  assert.equal(line.completed, 48);
  assert.equal(line.active.tier, 4);
  assert.equal(line.active.reward, 823);
  assert.equal(line.bestStreak, 48);
});

function isolated(objects, onEvent = () => {}) {
  const game = new SkateGame({ seed: 123, onEvent });
  game.start();
  game.state.objects = objects;
  game.nextRow = Infinity;
  return game;
}
function step(game, seconds, input = {}) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.update(1 / 60, input);
}

test('real gameplay awards line points once, reports settled score, pauses, and resets', () => {
  const events = [];
  const game = isolated(Array.from({ length: 6 }, (_, i) => ({
    type: 'coin', id: i + 1, x: 0, z: 1 + i * 2, y: 0.85,
  })), event => events.push({ ...event, score: game.state.score }));
  step(game, 1.3);
  assert.equal(game.state.coins, 6);
  assert.equal(game.state.line.completed, 1);
  assert.equal(game.state.line.bonus, 350);
  const event = events.find(e => e.type === 'line-complete');
  assert.equal(event.points, 350);
  const normalPoints = events.filter(e => e.type === 'coin').reduce((s, e) => s + e.points, 0);
  assert.equal(game.state.score, Math.floor(game.state.distance * 2 + normalPoints + 350));
  assert.ok(event.score >= normalPoints + 350);
  game.pause();
  const paused = structuredClone(game.state.line);
  step(game, 20);
  assert.deepEqual(game.state.line, paused);
  game.resume();
  step(game, 3);
  assert.equal(events.filter(e => e.type === 'line-complete').length, 1);
  assert.equal(game.state.line.active.title, 'Above the road');
  game.reset();
  assert.deepEqual(game.state.line, createLineState());
});

test('fatal contact cannot pay an otherwise completing clean line', () => {
  const events = [];
  const game = isolated([{ type: 'car', id: 1, x: 0, z: 1, speed: -3 }], e => events.push(e));
  for (let i = 0; i < 3; i++) { complete(game.state.line); next(game.state.line); }
  const a = game.state.line.active;
  a.start = -100;
  a.deadline = 0;
  game.state.lives = 1;
  game.update(1 / 90);
  assert.equal(game.state.phase, 'crashed');
  assert.equal(game.state.line.completed, 3);
  assert.equal(events.some(e => e.type === 'line-complete'), false);
});
