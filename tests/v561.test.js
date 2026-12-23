// v5.6.1 (SPEC §21): theme rules, honest pain, OP pause, side helper, rep count, text ↔ level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

test('no light-only rule via :root:not([data-theme="dark"]) – it also hits "auto" on a dark system', () => {
  const bad = [...walk('css'), ...walk('js')].filter((f) => /:not\(\[data-theme=["']?dark/.test(read(f)));
  assert.deepEqual(bad, []);
});

test('every dark token of the auto theme equals the explicit dark theme', () => {
  const css = read('css/tokens.css');
  const block = (start) => { const i = css.indexOf(start); return css.slice(i, css.indexOf('}', i)); };
  const vars = (b) => Object.fromEntries([...b.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  assert.deepEqual(vars(block(':root:not([data-theme="light"])')), vars(block(':root[data-theme="dark"]')));
});

/* ------------------------------------------------------------------ §21.2 honest pain costs nothing */
import { xpFor, sessionScore, badgeRuleMet } from '../js/logic/motivation.js';
import * as H from '../js/views/session-helpers.js';

const content = Object.fromEntries(['exercises', 'workouts', 'phases', 'badges'].map((k) => [k, JSON.parse(read(`data/${k}.json`))[k]]));
const sets = (n, planned = n) => Array.from({ length: planned }, (_, i) => ({ done: i < n }));

test('XP and target score do not depend on reported pain (all pain values, sharp or not)', () => {
  const run = (painDuring, sharpPain) => ({ status: 'done', exercises: [{ exerciseId: 'quad-set', section: 'knee', plannedSets: 3, painDuring, sharpPain, sets: sets(2) }] });
  const base = run(0, false);
  for (let p = 0; p <= 10; p++) for (const sharp of [false, true]) {
    assert.equal(xpFor(run(p, sharp)), xpFor(base));
    assert.equal(sessionScore(run(p, sharp), {}, content).points, sessionScore(base, {}, content).points);
  }
  assert.ok(xpFor(base) >= 20 + 2 * 3, 'never less than the old clean value');
});

test('left out because of pain: only the sets not done are missing', () => {
  const s = { status: 'done', exercises: [
    { exerciseId: 'quad-set', section: 'knee', plannedSets: 3, painDuring: 8, stopped: 'pain', sets: sets(1) },
    { exerciseId: 'mini-squat', section: 'knee', plannedSets: 3, skipped: true, skipReason: 'pain', sets: [] },
    { exerciseId: 'seated-row', section: 'archery', plannedSets: 2, sets: sets(2) }] };
  const r = sessionScore(s, {}, content);
  assert.equal(r.results.length, 3);
  assert.equal(r.points, r.max);
  assert.equal(xpFor(s), 20 + 9);
});

test('no badge rule reads pain or lights', () => {
  const week = (light, pain) => ({ settings: { weeklyGoal: 3 }, state: {}, sessions: ['02', '04', '06'].map((d) => ({ id: d, status: 'done', startedAt: `2026-11-${d}T17:00:00`, endedAt: `2026-11-${d}T17:30:00`, traffic: { provisional: light, final: light }, nextDay: { pain }, exercises: [{ exerciseId: 'quad-set', section: 'knee', painDuring: pain, sharpPain: pain > 5, sets: [{ done: true, reps: 10, hold: 10 }] }] })) });
  for (const b of content.badges) assert.equal(badgeRuleMet(b.rule, week('red', 9)), badgeRuleMet(b.rule, week('green', 0)), b.id);
});

test('stored totals and badges are kept: finishing a session only adds', () => {
  const data = { schemaVersion: 1, settings: {}, sessions: [], state: { phaseId: 'p1-basis', xp: 1234, badges: { 'green-week': 'x' }, exerciseLevels: {} } };
  const now = new Date('2026-12-23T18:00:00');
  const { data: d } = H.finishSession(data, { id: 'a', workoutId: 'p1-a', phaseId: 'p1-basis', startedAt: now.toISOString(), pre: { pain: 0, swelling: 0 }, post: { pain: 0, swelling: 0 }, exercises: [{ exerciseId: 'quad-set', section: 'knee', level: 0, painDuring: 8, sets: sets(2) }] }, content, { now });
  assert.ok(d.state.xp >= 1234 + 26);
  assert.equal(d.state.badges['green-week'], 'x');
});

/* ------------------------------------------------------------------ §21.1 pain stop */
import { painPending, painOptions, applyPainChoice, undoPainChoice } from '../js/logic/pain-stop.js';
import { evaluateSession, recommendLevels, entryPainLight } from '../js/logic/traffic-light.js';

const E = (exerciseId, section, x = {}) => ({ exerciseId, section, level: 0, plannedSets: 3, sets: [], painDuring: null, sharpPain: false, rpe: null, skipped: false, ...x });
const sess = (over = {}) => ({ id: 's1', kind: 'strength', exercises: [
  E('leg-swing-front', 'warmup', { plannedSets: 1, sets: sets(1) }), E('quad-set', 'knee', { sets: sets(1) }), E('mini-squat', 'knee', { level: 2 }),
  E('seated-row', 'archery'), E('calf-stretch-wall', 'cooldown', { plannedSets: 1 })], ...over });

test('pain gate: same thresholds as the traffic light, custom thresholds respected, sharp pain always', () => {
  const thr = { painThresholds: { yellowMax: 3 } };
  assert.equal(painPending(E('quad-set', 'knee', { painDuring: 5 }), {}), false);
  assert.equal(painPending(E('quad-set', 'knee', { painDuring: 6 }), {}), true);
  assert.equal(painPending(E('quad-set', 'knee', { painDuring: 4 }), thr), true);
  assert.equal(painPending(E('seated-row', 'archery', { sharpPain: true }), {}), true);
  assert.equal(entryPainLight(E('quad-set', 'knee'), {}), null);
  for (let p = 0; p <= 10; p++) assert.equal(painPending(E('quad-set', 'knee', { painDuring: p }), {}), evaluateSession({ exercises: [E('quad-set', 'knee', { painDuring: p })] }, {}).traffic === 'red');
});

test('pain gate: the choice survives JSON (reload) and reopens only for worse pain', () => {
  let s = sess();
  s.exercises[1].painDuring = 7;
  applyPainChoice(s, 1, 'continue', content);
  s = JSON.parse(JSON.stringify(s));
  assert.equal(painPending(s.exercises[1], {}), false);
  s.exercises[1].painDuring = 6;
  assert.equal(painPending(s.exercises[1], {}), false);
  s.exercises[1].painDuring = 8;
  assert.equal(painPending(s.exercises[1], {}), true);
  s.exercises[1].painDuring = 7; s.exercises[1].sharpPain = true;
  assert.equal(painPending(s.exercises[1], {}), true);
});

test('pain options: knee, shoulder, sharp, post-op, rowing session', () => {
  const s = sess();
  s.exercises[1].painDuring = 8;
  assert.deepEqual(painOptions(s, 1, content), ['skip-knee', 'easier', 'end', 'continue']);
  s.exercises[1].sharpPain = true;
  assert.deepEqual(painOptions(s, 1, content), ['skip-knee', 'end', 'continue']);
  s.exercises[3].painDuring = 8;
  assert.deepEqual(painOptions(s, 3, content), ['skip-exercise', 'easier', 'end', 'continue']);
  assert.deepEqual(painOptions({ ...s, postOp: true }, 1, content), ['end', 'skip-knee']);
  assert.deepEqual(painOptions({ kind: 'cardio', exercises: [E('row-steady', 'cardio')] }, 0, content), ['end', 'continue']);
});

test('skip-knee: open knee entries out, others stay; light stays red; undo restores', () => {
  const s = sess();
  s.exercises[1].painDuring = 8;
  applyPainChoice(s, 1, 'skip-knee', content);
  assert.equal(s.exercises[1].stopped, 'pain');
  assert.equal(s.exercises[1].skipped, false, 'the painful entry stays visible for the light');
  assert.equal(s.exercises[2].skipReason, 'pain');
  assert.equal(s.exercises[3].skipped, false);
  assert.equal(H.nextIndex(s, 1), 3);
  assert.deepEqual(H.setTotals(s), { done: 2, planned: 6 });
  assert.equal(evaluateSession(s, {}).traffic, 'red');
  undoPainChoice(s, 1);
  assert.equal(s.exercises[2].skipped, false);
  assert.equal(H.nextIndex(s, 1), 2);
  assert.equal(painPending(s.exercises[1], {}), true);
});

test('easier: untouched knee entries one level lower, started one keeps its level with fewer sets; not offered twice', () => {
  const s = sess();
  s.exercises[1].painDuring = 7;
  applyPainChoice(s, 1, 'easier', content);
  assert.deepEqual([s.exercises[1].level, s.exercises[1].plannedSets, s.exercises[1].lighter], [0, 2, true]);
  assert.equal(s.exercises[2].level, 1);
  assert.equal(s.exercises[3].lighter, undefined);
  s.exercises[1].painDuring = 9;
  assert.ok(!painOptions(s, 1, content).includes('easier'));
});

test('end: everything open is left out, the session can be finished; stop rule „2× red“ and next day still work', () => {
  const s = sess();
  s.exercises[1].painDuring = 8;
  applyPainChoice(s, 1, 'end', content);
  assert.equal(H.nextIndex(s, 1), -1);
  const prev = { id: 'p', status: 'done', endedAt: '2026-12-20T10:00:00Z', traffic: { provisional: 'red' }, exercises: [] };
  assert.equal(evaluateSession(s, {}, [prev]).traffic, 'stop');
});

test('red pain before the first finished set still suggests one step back; shoulder pain regresses the shoulder exercise', () => {
  const s = sess({ status: 'done', pre: { pain: 0, swelling: 0 }, post: { pain: 1, swelling: 0 } });
  s.exercises[2].painDuring = 8;
  s.exercises[3] = E('seated-row', 'archery', { painDuring: 7, rpe: 5, sets: sets(1) });
  const recs = recommendLevels(s, [], { phaseId: 'p1-basis', exerciseLevels: { 'mini-squat': 2 } }, content, {}, {});
  assert.equal(recs.find((r) => r.exerciseId === 'mini-squat').action, 'regress');
  assert.ok(['regress', 'reduce'].includes(recs.find((r) => r.exerciseId === 'seated-row').action));
});

test('big button: red pain without a decision always wins', () => {
  for (const f of [{ allDone: true, hasNext: true }, { resting: true }, { timerLed: true, timerState: 'running' }, { rowEntry: true, rowDone: true }, {}]) {
    assert.equal(H.ctaState({ ...f, painPending: true }).key, 'pain');
  }
});
