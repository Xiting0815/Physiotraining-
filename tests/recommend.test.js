// Recommendation of the day (SPEC §23.2): table tests over weekdays, lights, surgery days, goals, equipment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recommend, planAhead, startable } from '../js/logic/recommend.js';
import { defaults } from '../js/store.js';
import { addDays, daysBetween } from '../js/util/date.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../data/${n}.json`, import.meta.url), 'utf8'));
const content = {
  exercises: load('exercises').exercises, workouts: load('workouts').workouts,
  phases: load('phases').phases, badges: load('badges').badges,
};
const P1 = 'p1-basis', P3 = 'p3-op-vorbereitung', P4 = 'p4-entlastung';
const MON = '2026-11-09'; // Monday
const day = (i) => addDays(MON, i);

let n = 0;
/** sess(day, kind, light) */
const sess = (date, kind = 'strength', light = 'green', extra = {}) => ({
  id: `s${++n}`, workoutId: { strength: 'p1-a', cardio: 'p1-row', short: 'p1-short', relief: 'p1-relief', balance: 'p1-balance', custom: 'cw-1' }[kind],
  kind, status: 'done', startedAt: `${date}T17:00:00`, endedAt: `${date}T17:30:00`, exercises: [], recommendations: [],
  traffic: { provisional: light, final: null, reasons: [] }, ...extra,
});
const make = (sessions = [], { settings = {}, state = {} } = {}) => {
  const d = defaults();
  d.settings = { ...d.settings, ownedEquipment: ['rowing-machine', 'chair-fixed'], surgeryDate: '2027-01-19', ...settings };
  d.state = { ...d.state, ...state };
  d.sessions = sessions;
  return d;
};
const rec = (sessions, today, opt) => recommend(make(sessions, opt), content, today);
const isPause = (r) => r.mode === 'pause' && r.workoutId === null;

test('empty week: strength first, with a workout, minutes and one reason', () => {
  const r = rec([], MON);
  assert.equal(r.mode, 'train');
  assert.equal(r.kind, 'strength');
  assert.equal(r.workoutId, 'p1-a');
  assert.ok(r.title && r.reason && r.reason.endsWith('.'));
});

test('strength is never recommended on the day after strength – every subset of trained days, every weekday', () => {
  const kinds = [null, 'strength', 'cardio', 'both'];
  // every pattern of the last three days × every weekday
  for (let wd = 0; wd < 7; wd++) for (const a of kinds) for (const b of kinds) for (const c of kinds) {
    const today = day(7 + wd);
    const list = [];
    [[a, -3], [b, -2], [c, -1]].forEach(([k, off]) => {
      if (k === 'strength' || k === 'both') list.push(sess(addDays(today, off), 'strength'));
      if (k === 'cardio' || k === 'both') list.push(sess(addDays(today, off), 'cardio'));
    });
    const r = rec(list, today);
    const label = `${wd} ${a}/${b}/${c} → ${r.mode}/${r.kind}`;
    if (c === 'strength') assert.notEqual(r.kind, 'strength', label);
    if (c === 'both') assert.ok(isPause(r), label); // existing rule: after both on one day better a break
    if (c === null || c === 'cardio') assert.equal(r.mode, 'train', label);
    assert.ok(r.reason, label);
    assert.ok(r.reason.length <= 110, `${label}: ${r.reason}`);
  }
});

test('weekday table: plan of a normal week alternates and stays inside the goals', () => {
  for (let wd = 0; wd < 7; wd++) {
    const today = day(wd);
    const plan = planAhead(make([]), content, today, 14);
    assert.equal(plan.length, 14);
    assert.equal(plan[0].date, today);
    const byWeek = new Map();
    plan.forEach((p, i) => {
      if (i) assert.ok(!(p.kind === 'strength' && plan[i - 1].kind === 'strength'), `${today} ${p.date}`);
      const wk = Math.floor(daysBetween(MON, p.date) / 7);
      const e = byWeek.get(wk) ?? { strength: 0, cardio: 0 };
      if (p.mode === 'train') e[p.kind] += 1;
      byWeek.set(wk, e);
    });
    for (const e of byWeek.values()) { assert.ok(e.strength <= 3); assert.ok(e.cardio <= 3); }
    if (wd === 0) assert.deepEqual(byWeek.get(0), { strength: 3, cardio: 3 });
  }
});

test('planAhead rotates A → B → C and never changes the data', () => {
  const d = make([]);
  const before = JSON.stringify(d);
  const ids = planAhead(d, content, MON, 7).filter((p) => p.kind === 'strength').map((p) => p.workoutId);
  assert.deepEqual(ids, ['p1-a', 'p1-b', 'p1-c']);
  assert.equal(JSON.stringify(d), before);
});

test('today already trained → done, nothing demanded; relief and balance do not count as trained', () => {
  for (const k of ['strength', 'cardio', 'short', 'custom']) {
    const r = rec([sess(MON, k)], MON);
    assert.ok(isPause(r), k);
    assert.equal(r.doneToday, true, k);
  }
  for (const k of ['relief', 'balance']) {
    const r = rec([sess(MON, k)], MON);
    assert.equal(r.mode, 'train', k);
    assert.equal(r.kind, 'strength', k);
  }
});

test('goals met or exceeded → pause; custom and short count as strength', () => {
  const full = [0, 2, 4].map((i) => sess(day(i), 'strength')).concat([1, 3, 5].map((i) => sess(day(i), 'cardio')));
  const r = rec(full, day(6));
  assert.ok(isPause(r));
  assert.equal(r.goalsMet, true);
  const more = [0, 2, 4].map((i) => sess(day(i), i === 0 ? 'custom' : 'short')).concat([1, 1, 3, 3, 5].map((i) => sess(day(i), 'cardio')));
  assert.equal(rec(more, day(6)).goalsMet, true);
  // strength goal met, rowing open → rowing
  const s3 = [0, 2, 4].map((i) => sess(day(i), 'strength'));
  assert.equal(rec(s3, day(6)).kind, 'cardio');
});

test('only two strength goals / no rowing goal / no rowing machine', () => {
  const two = [sess(day(0), 'strength'), sess(day(2), 'strength')];
  assert.equal(rec(two, day(4), { settings: { weeklyGoal: 2 } }).kind, 'cardio');
  assert.ok(isPause(rec(two, day(4), { settings: { weeklyGoal: 2, cardioGoalPerWeek: 0 } })));
  assert.equal(rec(two, day(4), { settings: { weeklyGoal: 3, cardioGoalPerWeek: 0 } }).kind, 'strength');
  const noRower = { settings: { ownedEquipment: ['chair-fixed'] } };
  assert.ok(isPause(rec([sess(day(0))], day(1), noRower)));
  assert.equal(rec([sess(day(0))], day(2), noRower).kind, 'strength');
});

test('red the day before → relief, never training; yellow only holds the level; later red is mentioned', () => {
  for (const k of ['strength', 'cardio']) {
    const r = rec([sess(day(0), k, 'red')], day(1));
    assert.equal(r.kind, 'relief', k);
    assert.equal(r.mode, 'relief', k);
    assert.equal(r.workoutId, 'p1-relief');
    assert.equal(r.light, 'red');
  }
  // the final light (next-day check) wins over the provisional one
  const final = sess(day(0), 'strength', 'green'); final.traffic.final = 'red'; final.nextDay = { pain: 5 };
  assert.equal(rec([final], day(1)).kind, 'relief');
  assert.equal(rec([sess(day(0), 'cardio', 'yellow')], day(1)).kind, 'strength');
  assert.match(rec([sess(day(0), 'cardio', 'yellow')], day(1)).reason, /Stufe/);
  const later = rec([sess(day(0), 'strength', 'red')], day(2));
  assert.equal(later.mode, 'train');
  assert.match(later.reason, /rot/i);
  // red today
  assert.equal(rec([sess(day(0), 'strength', 'red')], day(0)).mode, 'relief');
  // relief done today after red → nothing more
  assert.ok(isPause(rec([sess(day(0), 'strength', 'red'), sess(day(1), 'relief', 'green')], day(1))));
});

test('stop: rest and ask, until the advice was acknowledged', () => {
  const consult = { action: 'consult', status: 'pending', exerciseId: null };
  const s = sess(day(0), 'strength', 'stop', { recommendations: [consult] });
  for (const i of [0, 1, 3, 9]) {
    const r = rec([s], day(i));
    assert.equal(r.mode, 'consult', `day ${i}`);
    assert.equal(r.workoutId, null);
    assert.match(r.reason, /Arzt|Physio/);
  }
  const ok = { ...s, recommendations: [{ ...consult, status: 'accepted' }] };
  assert.equal(rec([ok], day(1)).mode, 'consult'); // still the day after
  assert.equal(rec([ok], day(3)).mode, 'train');
});

test('surgery days 0 / 21 / 42 / 43 with and without clearance', () => {
  const OP = '2027-01-19';
  const on = (d) => addDays(OP, d);
  const clr = { postOpClearance: { confirmedAt: `${on(2)}T09:00:00.000Z`, note: '' } };
  const table = [
    // day, state, expected mode
    [0, { phaseId: P3 }, 'opday'],
    [0, { phaseId: P3, ...clr }, 'opday'],
    [21, { phaseId: P3 }, 'clearance'],
    [21, { phaseId: P3, ...clr }, 'enter'],
    [21, { phaseId: P4, ...clr }, 'postop'],
    [21, { phaseId: P4 }, 'clearance'],
    [42, { phaseId: P3 }, 'clearance'],
    [42, { phaseId: P3, ...clr }, 'after'],
    [42, { phaseId: P4, ...clr }, 'after'],
    [43, { phaseId: P3 }, 'clearance'],
    [43, { phaseId: P3, ...clr }, 'after'],
    [43, { phaseId: P4, ...clr }, 'after'],
    [90, { phaseId: P1, ...clr }, 'after'],
  ];
  for (const [d, state, mode] of table) {
    const data = make([], { state: { nextWorkoutId: 'p3-a', ...state } });
    const r = recommend(data, content, on(d));
    assert.equal(r.mode, mode, `day ${d} ${state.phaseId} ${!!state.postOpClearance}`);
    assert.equal(r.goals, false, `day ${d}: no arrows as a goal`);
    if (mode !== 'postop') assert.equal(r.workoutId, null, `day ${d}`);
    // never a pre-surgery strength workout or rowing in the list of startable units
    const list = startable(data, content, on(d));
    for (const x of list) {
      const w = content.workouts.find((y) => y.id === x.id);
      assert.ok(!w || w.phaseId === P4, `day ${d} ${state.phaseId}: ${x.id}`);
    }
    if (mode === 'clearance' || mode === 'opday' || mode === 'enter') assert.equal(list.length, 0);
  }
  // the relief phase itself: next p4 workout as an offer
  const p4 = recommend(make([], { state: { phaseId: P4, nextWorkoutId: 'p4-b', ...clr } }), content, on(21));
  assert.equal(p4.workoutId, 'p4-b');
  assert.equal(p4.optional, true);
  // strength yesterday → rest in the relief phase as well
  const y = recommend(make([sess(on(20), 'strength', 'green', { workoutId: 'p4-a', postOp: true })], { state: { phaseId: P4, nextWorkoutId: 'p4-b', ...clr } }), content, on(21));
  assert.equal(y.workoutId, null);
  assert.equal(y.mode, 'postop');
});

test('a phase the user picked after the six weeks stays startable, but is not recommended', () => {
  const OP = '2027-01-19';
  const state = { phaseId: P1, nextWorkoutId: 'p1-a', postOpClearance: { confirmedAt: '2027-01-21T09:00:00.000Z' },
    phaseHistory: [{ phaseId: P3, startedAt: '2026-12-20' }, { phaseId: P1, startedAt: addDays(OP, 60) }] };
  const data = make([], { state });
  const r = recommend(data, content, addDays(OP, 61));
  assert.equal(r.mode, 'after');
  assert.equal(r.workoutId, null);
  assert.ok(startable(data, content, addDays(OP, 61)).some((x) => x.id === 'p1-a'));
});

test('week before the surgery: fewer sets, last two days only light movement', () => {
  const st = { phaseId: P3, nextWorkoutId: 'p3-a' };
  const OP = '2027-01-19';
  const five = recommend(make([], { state: st }), content, addDays(OP, -5));
  assert.equal(five.mode, 'train');
  assert.match(five.reason, /OP/);
  for (const d of [1, 2]) {
    const r = recommend(make([], { state: st }), content, addDays(OP, -d));
    assert.equal(r.kind, 'relief', `OP -${d}`);
    assert.equal(r.workoutId, 'p3-relief');
  }
});

test('planAhead: runs into the surgery day and stops demanding', () => {
  const plan = planAhead(make([], { state: { phaseId: P3, nextWorkoutId: 'p3-a' } }), content, '2027-01-15', 7);
  assert.equal(plan.find((p) => p.date === '2027-01-19').mode, 'opday');
  for (const p of plan.filter((x) => x.date > '2027-01-19')) assert.equal(p.workoutId, null, p.date);
});

test('rowing choice: least recently done, intervals only after a green light and never the day after strength', () => {
  const st = { state: { phaseId: P3, nextWorkoutId: 'p3-a' } };
  const r = rec([sess(day(0), 'strength')], day(1), st);
  assert.equal(r.kind, 'cardio');
  assert.notEqual(r.workoutId, 'p3-row-intervals');
  const done = ['p3-row', 'p3-row-endurance', 'p3-row-long'].map((id, i) => sess(day(i - 7), 'cardio', 'green', { workoutId: id }));
  const r2 = rec([...done, ...[0, 2, 4].map((i) => sess(day(i)))], day(6), st);
  assert.equal(r2.workoutId, 'p3-row-intervals');
  const r3 = rec([...done, ...[0, 2, 4].map((i) => sess(day(i), 'strength', i === 4 ? 'yellow' : 'green'))], day(6), st);
  assert.notEqual(r3.workoutId, 'p3-row-intervals');
});

test('startable: everything of the day, the recommended unit first, nothing lost', () => {
  const custom = { id: 'cw-1', name: 'Mein Mix', kind: 'custom', warmup: [], blocks: [{ id: 'knee', title: 'Knie', items: [{ exerciseId: 'quad-set' }] }], cooldown: [], updatedAt: '', createdAt: '' };
  const d = make([], { settings: { ownedEquipment: ['rowing-machine', 'chair-fixed', 'balance-pad', 'vibration-plate'] }, state: { customWorkouts: [custom] } });
  const kinds = startable(d, content, MON).map((x) => x.kind);
  for (const k of ['strength', 'short', 'cardio', 'relief', 'custom', 'breath']) assert.ok(kinds.includes(k), k);
  assert.equal(kinds.filter((k) => k === 'strength').length, 3);
});

test('broken or empty data never throws', () => {
  for (const d of [defaults(), { ...defaults(), sessions: [{ status: 'done' }, null] }]) {
    const r = recommend(d, content, MON);
    assert.ok(r.mode && r.title && r.reason);
  }
});
