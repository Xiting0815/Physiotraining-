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
    { exerciseId: 'band-row', section: 'archery', plannedSets: 2, sets: sets(2) }] };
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
