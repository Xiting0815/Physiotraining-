// Score sheet of „Fortschritt“ (SPEC §23.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreSheet } from '../js/logic/score-sheet.js';
import { defaults } from '../js/store.js';

let n = 0;
const s = (day, kind = 'strength', light = 'green') => ({ id: `s${++n}`, kind, status: 'done', startedAt: `${day}T17:00:00`, endedAt: `${day}T17:30:00`, exercises: [], traffic: { provisional: light, final: null } });
const make = (sessions, settings = {}, state = {}) => { const d = defaults(); d.settings = { ...d.settings, weeklyGoal: 3, cardioGoalPerWeek: 3, ownedEquipment: ['rowing-machine'], ...settings }; d.state = { ...d.state, ...state }; d.sessions = sessions; return d; };
const FULL = [s('2026-11-09'), s('2026-11-11'), s('2026-11-14'), s('2026-11-10', 'cardio'), s('2026-11-12', 'cardio', 'yellow'), s('2026-11-15', 'cardio')];

test('no units: only the current week, nothing full', () => {
  const r = scoreSheet(make([]), '2026-11-18');
  assert.deepEqual(r.rows.map((x) => [x.weekStart, x.count, x.knee, x.full, x.current]), [['2026-11-16', 0, null, false, true]]);
  assert.equal(r.since, null);
  assert.equal(r.fullWeeks, 0);
});

test('full week, weekdays in order, worst light as knee, empty weeks stay visible', () => {
  const r = scoreSheet(make([...FULL].reverse()), '2026-11-25');
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0].strength.map((u) => u.weekday), ['Mo', 'Mi', 'Sa']);
  assert.deepEqual(r.rows[0].cardio.map((u) => u.weekday), ['Di', 'Do', 'So']);
  assert.equal(r.rows[0].knee, 'warn');
  assert.equal(r.rows[0].full, true);
  assert.equal(r.rows[1].count, 0);
  assert.equal(r.fullWeeks, 1);
  assert.equal(r.goals.total, 6);
});

test('more units than the goal are kept and still one full week', () => {
  const r = scoreSheet(make([...FULL, s('2026-11-13'), s('2026-11-13', 'short'), s('2026-11-13', 'custom', 'red')]), '2026-11-15');
  assert.equal(r.rows[0].strength.length, 6);
  assert.equal(r.rows[0].count, 9);
  assert.equal(r.rows[0].knee, 'stop');
  assert.equal(r.fullWeeks, 1);
});

test('relief and balance do not count, three strength units do not replace rowing', () => {
  const r = scoreSheet(make([s('2026-11-09'), s('2026-11-10'), s('2026-11-11'), s('2026-11-12', 'relief'), s('2026-11-12', 'balance')]), '2026-11-15');
  assert.equal(r.rows[0].count, 3);
  assert.equal(r.rows[0].full, false);
});

test('without a rowing machine only strength counts for the full week', () => {
  const r = scoreSheet(make([s('2026-11-09'), s('2026-11-11'), s('2026-11-13')], { ownedEquipment: [] }), '2026-11-15');
  assert.deepEqual(r.goals, { strength: 3, cardio: 0, total: 3 });
  assert.equal(r.rows[0].full, true);
});

test('weeks of the pause after the operation have no goal', () => {
  const r = scoreSheet(make([s('2027-01-11'), s('2027-01-21')], { surgeryDate: '2027-01-19' }), '2027-02-03');
  assert.deepEqual(r.rows.map((x) => x.rest), [false, true, true, true]);
  assert.equal(r.fullWeeks, 0);
});
