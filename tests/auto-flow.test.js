// Automatic flow and big readout of the training (SPEC §22.2, §22.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoStartSeconds, autoAdvance, questionFor, openQuestions, answerQuestion } from '../js/logic/auto-flow.js';
import { poseAt, readout, setProgress, sideAfter } from '../js/logic/stage-sync.js';
import { painPending } from '../js/logic/pain-stop.js';
import { recommendLevels } from '../js/logic/traffic-light.js';
import { readFileSync } from 'node:fs';

const S = { painThresholds: { greenMax: 2, yellowMax: 5, greenStreakToProgress: 2 } };
const raw = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url), 'utf8'));
const exercises = Array.isArray(raw) ? raw : raw.exercises;
const ex = (id) => exercises.find((e) => e.id === id);
const done = (n = 1) => Array.from({ length: n }, () => ({ done: true }));
const entry = (exerciseId, section, extra = {}) => ({ exerciseId, section, level: 0, plannedSets: 1, sets: [], painDuring: null, rpe: null, sharpPain: false, ...extra });
const auto = (e, settings = S, session = {}) => autoStartSeconds({ exercises: [e], ...session }, 0, ex(e.exerciseId), settings);

test('auto start: only warm-up and cool-down, 15–20 s', () => {
  for (const [id, sec] of [['hip-circles-standing', 'warmup'], ['scapula-setting', 'warmup'], ['breathing-reset', 'cooldown'], ['calf-stretch-wall', 'cooldown']]) {
    const s = auto(entry(id, sec));
    assert.ok(s >= 15 && s <= 20, `${id}: ${s}`);
  }
  for (const e of exercises) {
    const hands = e.equipment.some((q) => ['theraband', 'loop', 'sling-trainer', 'balance-pad', 'swing-platform'].includes(q));
    if (hands || ['knee', 'archery', 'cardio'].includes(e.block)) {
      const free = !hands && e.block === 'archery'; // shoulder work without equipment may start as a warm-up
      for (const sec of [...(free ? [] : ['warmup']), 'knee', 'archery', 'cooldown']) assert.equal(auto(entry(e.id, sec)), 0, `${e.id} as ${sec}`);
    }
  }
});

test('auto start: off by setting, after the operation, with sets done, when the user counts, past a red warning', () => {
  const e = entry('hip-circles-standing', 'warmup');
  assert.equal(autoAdvance({}), true, 'older data without the setting = on');
  assert.equal(auto(e, { ...S, autoAdvance: false }), 0);
  assert.equal(auto(e, S, { postOp: true }), 0);
  assert.equal(auto({ ...e, sets: done() }), 0);
  assert.equal(autoStartSeconds({ exercises: [e] }, 0, ex(e.exerciseId), S, { timerLed: false }), 0);
  const red = entry('mini-squat', 'knee', { sets: done(), painDuring: 7 });
  assert.equal(autoStartSeconds({ exercises: [red, e] }, 1, ex(e.exerciseId), S), 0);
  red.painChoice = { key: 'continue', pain: 7, sharp: false };
  assert.ok(autoStartSeconds({ exercises: [red, e] }, 1, ex(e.exerciseId), S) > 0, 'after the decision');
});

test('questions: one per entry, unanswered ones are collected in order', () => {
  assert.equal(questionFor(entry('a', 'knee', { sets: done() })), 'pain');
  assert.equal(questionFor(entry('a', 'archery', { sets: done() })), 'effort');
  assert.equal(questionFor(entry('a', 'cardio', { sets: done() })), 'pain');
  assert.equal(questionFor(entry('a', 'warmup', { sets: done() })), null);
  assert.equal(questionFor(entry('a', 'knee')), null, 'nothing done');
  const s = { exercises: [
    entry('r', 'cardio', { sets: done() }), entry('k1', 'knee', { sets: done(), painDuring: 0 }), entry('k2', 'knee', { sets: done() }),
    entry('k3', 'knee', { sets: done(), sharpPain: true }), entry('k4', 'knee', { skipped: true }), entry('b1', 'archery', { sets: done() }), entry('b2', 'archery', { sets: done(), rpe: 5 })] };
  assert.deepEqual(openQuestions(s).map((q) => [q.exerciseId, q.kind]), [['r', 'pain'], ['k2', 'pain'], ['b1', 'effort']]);
  answerQuestion(s, 5, 'effort', 7, S);
  answerQuestion(s, 2, 'pain', 8, S);
  assert.equal(s.exercises[5].rpe, 7);
  assert.equal(painPending(s.exercises[2], S), false, 'a red answer at the end asks no further choice');
  answerQuestion(s, 2, 'pain', 1, S);
  assert.equal(s.exercises[2].painChoice, undefined);
  assert.equal(openQuestions({ ...s, kind: 'cardio' }).length, 0);
});

test('knee exercise without an answer never counts towards the next level', () => {
  const content = { exercises };
  const id = 'wall-sit';
  const mk = (pain, i) => ({ id: `s${i}`, status: 'done', date: `2026-11-0${i}`, startedAt: `2026-11-0${i}T10:00:00Z`, endedAt: `2026-11-0${i}T10:30:00Z`, pre: { pain: 0, swelling: 0 }, post: { pain: 0, swelling: 0 }, exercises: [entry(id, 'knee', { sets: done(), painDuring: pain })] });
  const state = { exerciseLevels: { [id]: 0 }, phaseId: 'p1-basis' };
  const act = (a, b) => recommendLevels(mk(b, 2), [mk(a, 1)], state, content, S).find((r) => r.exerciseId === id)?.action;
  assert.equal(act(0, 0), 'progress');
  assert.equal(act(0, null), 'hold');
  assert.equal(act(null, 0), 'hold');
});

test('figure follows the timer', () => {
  const p = (kind, ms = 2000) => ({ kind, ms });
  assert.equal(poseAt(p('con'), 0), 0);
  assert.equal(poseAt(p('con'), 1), 1);
  assert.equal(poseAt(p('iso'), 0.3), 1);
  assert.equal(poseAt(p('ecc'), 1), 0);
  assert.equal(poseAt(p('prep'), 0.5), 0);
  assert.equal(poseAt(p('hold', 10000), 0.5), 1);
  assert.equal(poseAt(p('hold'), 0.5, { free: true }), null);
  assert.equal(poseAt(p('work'), 0.5), null);
  assert.equal(poseAt(p('con'), 0.1, { still: true }), 1, 'reduced motion jumps');
});

test('readout: repetitions for reps, seconds for holds, rounds for breathing', () => {
  assert.deepEqual(readout({ kind: 'con', label: 'Strecken', rep: 4, totalReps: 10 }, 900), { cue: 'Strecken', num: '4', of: 'von 10', part: '', tone: 'work' });
  assert.deepEqual(readout({ kind: 'hold', label: 'Halten', rep: 2, totalReps: 5 }, 7200), { cue: 'Halten', num: '8', of: 'Sekunden', part: 'Wdh. 2 von 5', tone: 'work' });
  assert.equal(readout({ kind: 'hold', label: 'Halten', rep: 1, totalReps: 1 }, 900).of, 'Sekunde');
  assert.equal(readout({ kind: 'work', label: 'x', rep: 1, totalReps: 1 }, 119500).num, '2:00');
  assert.equal(readout({ kind: 'inhale', label: 'Einatmen', rep: 1, totalReps: 4 }, 3000).part, 'Runde 1 von 4');
  assert.equal(readout({ kind: 'prep', label: 'Bereit machen', rep: 1, totalReps: 10 }, 5000).tone, 'calm');
  const ph = [{ kind: 'prep', ms: 5000, side: 'left' }, { kind: 'hold', ms: 10000, side: 'left' }, { kind: 'pause', ms: 5000, side: 'right' }, { kind: 'hold', ms: 10000, side: 'right' }];
  assert.equal(setProgress(ph, 5000), 0);
  assert.equal(setProgress(ph, 17500), 0.5);
  assert.equal(sideAfter(ph, 1), 'right');
  assert.equal(sideAfter(ph, 2), null);
});
