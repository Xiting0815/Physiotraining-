// v5.6.1 (SPEC §21.5, §21.7): the trained side and the repetition number are shown / spoken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sidesFor, sideLabels, sidePart } from '../js/logic/side.js';
import { numberWord, repStartSay, speakMs } from '../js/logic/rep-count.js';
import { exerciseCuePlan } from '../js/logic/cues.js';
import { stepsFor } from '../js/logic/exercise-text.js';
import { phasesFromPlan } from '../js/components/pt-timer.js';
import { cuePlanFor, timerCuePlan } from '../js/views/session-helpers.js';

const { exercises } = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url), 'utf8'));
const ex = (id) => exercises.find((e) => e.id === id);
const sided = exercises.flatMap((e) => e.levels.map((_, level) => ({ e, level, sides: sidesFor(e, level) }))).filter((x) => x.sides.length);

test('sides: one, two or none; one-sided levels of two-sided exercises', () => {
  assert.deepEqual(sidesFor(ex('quad-set')), [{ key: 'left', label: 'Links', big: 'LINKS', say: 'Linkes Bein' }]);
  assert.deepEqual(sidesFor(ex('straight-leg-raise')).map((s) => s.say), ['Linkes Bein', 'Rechtes Bein']);
  assert.deepEqual(sidesFor(ex('er-towel')).map((s) => s.say), ['Rechter Arm', 'Linker Arm']);
  assert.deepEqual(sidesFor(ex('side-plank-elevated')).map((s) => s.say), ['Linke Seite', 'Rechte Seite']);
  assert.deepEqual(sidesFor(ex('lateral-band-walk')).map((s) => s.say), ['Nach rechts', 'Nach links']);
  assert.deepEqual(sidesFor(ex('wall-sit')), []);
  const gb = ex('glute-bridge');
  assert.deepEqual(gb.levels.map((_, i) => sidesFor(gb, i).map((s) => s.key).join()), gb.levels.map((l) => (/^Einbeinig links/.test(l.label) ? 'left' : '')));
  assert.deepEqual(sideLabels(ex('quad-set')), { short: 'Links', long: 'Links (OP-Seite)' });
  assert.equal(sideLabels(ex('mirror-draw')).long, 'Links');
  assert.equal(sideLabels(ex('er-towel')).long, 'Erst rechts, dann links');
  assert.equal(sideLabels(ex('wall-sit')), null);
});

test('the first side is the one the steps start with', () => {
  // the text names the supporting / holding side first here
  const HOLDING = new Set(['neck-side-stretch', 'sling-single-arm-row', 'standing-hip-abduction']);
  for (const e of exercises.filter((x) => x.side === 'perSide' && !HOLDING.has(x.id))) {
    const m = /\b(link|recht)(s|e|en|er|es)\b/i.exec(e.steps.join(' '));
    if (m) assert.equal(sidesFor(e)[0].key, m[1].toLowerCase() === 'link' ? 'left' : 'right', `${e.id}: „${e.steps.join(' ')}“`);
  }
});

test('the spoken part (Bein / Arm) fits every sided exercise', () => {
  for (const { e } of sided) {
    const t = `${e.name} ${e.setup} ${e.steps.join(' ')}`;
    const part = sidePart(e);
    if (part === 'leg') assert.match(t, /bein|fuß|knie|ferse|oberschenkel/i, e.id);
    if (part === 'arm') assert.match(t, /arm|hand|ellbogen|schulter/i, e.id);
    if (part === 'side') assert.ok(['side-plank-elevated', 'pallof-press', 'sling-pallof-press'].includes(e.id), `${e.id}: say Bein or Arm`);
  }
});

test('cue plan: every sided set names its side before the work, the switch names the new side', () => {
  for (const { e, level, sides } of sided) {
    const plan = exerciseCuePlan({ level }, e, {});
    for (const prep of plan.filter((p) => p.phase === 'prep')) {
      assert.equal(prep.sideKey, sides[0].key, e.id);
      assert.ok(prep.say.toLowerCase().includes(sides[0].say.toLowerCase()), `${e.id}: ${prep.say}`);
    }
    for (const sw of plan.filter((p) => p.phase === 'switch')) {
      assert.equal(sw.sideKey, sides[1].key);
      assert.ok(sw.say.endsWith(`, ${sides[1].label.toLowerCase()}`), `${e.id}: ${sw.say}`);
    }
    for (const p of plan.filter((x) => ['work', 'hold', 'relax', 'rep-up', 'rep-hold', 'rep-down'].includes(x.phase))) assert.equal(p.sideKey, sides[(p.side ?? 1) - 1].key, e.id);
  }
  assert.equal(exerciseCuePlan({ level: 0 }, ex('wall-sit'), {})[0].say, 'Bereit machen: Wandsitz (isometrisch)');
  assert.equal(exerciseCuePlan({ level: 0 }, ex('straight-leg-raise'), {})[0].say, 'Bereit machen, linkes Bein: Gestrecktes Beinheben');
  // without the prep phase the first cue says it
  assert.equal(exerciseCuePlan({ level: 0 }, ex('quad-set'), { prepSeconds: 0 }, { prep: false })[0].say, 'Linkes Bein. Anspannen');
  assert.equal(exerciseCuePlan({ level: 0 }, ex('straight-leg-raise'), {}, { prep: false })[0].say, 'Linkes Bein');
});

test('timer timeline carries the side through', () => {
  const phases = phasesFromPlan(timerCuePlan(cuePlanFor({ level: 0 }, ex('straight-leg-raise'), {}), 0));
  assert.equal(phases[0].side, 'left');
  assert.equal(phases.find((p) => p.cue === 'switch').side, 'right');
  assert.equal(phases.at(-1).side, 'right');
  assert.ok(phasesFromPlan(timerCuePlan(cuePlanFor({ level: 0 }, ex('wall-sit'), {}), 0)).every((p) => p.side === null));
});

test('number words 1–99', () => {
  assert.deepEqual([1, 7, 12, 16, 17, 20, 21, 27, 30, 99].map(numberWord), ['eins', 'sieben', 'zwölf', 'sechzehn', 'siebzehn', 'zwanzig', 'einundzwanzig', 'siebenundzwanzig', 'dreißig', 'neunundneunzig']);
});

test('rep start: movement word first and on time, number after it; fast tempo → number alone', () => {
  assert.equal(repStartSay({ n: 1, word: 'Hoch', seconds: 2 }), 'Hoch, eins');
  assert.equal(repStartSay({ n: 2, word: 'Hoch', seconds: 1 }), 'Zwei');
  assert.equal(repStartSay({ n: 27, word: 'Hoch', seconds: 1 }), 'Sieben');
  assert.equal(repStartSay({ n: 3, word: '', seconds: 1 }), 'Drei');
  // a slow voice needs more room
  assert.equal(repStartSay({ n: 15, word: 'Bein heben', seconds: 2, rate: 0.7 }), 'Fünfzehn');
});

test('every tempo exercise counts 1…n per set and side, and no count runs into the next cue', () => {
  for (const e of exercises.filter((x) => x.type === 'reps')) {
    e.levels.forEach((l, level) => {
      if (!l.tempo) return;
      const plan = exerciseCuePlan({ level }, e, {});
      const seen = new Set();
      for (const p of plan) {
        if (!String(p.phase).startsWith('rep-')) continue;
        const key = `${p.setIndex}/${p.side}/${p.repIndex}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const last = p.say.split(', ').pop().toLowerCase();
        const n = p.repIndex + 1;
        assert.ok(last === numberWord(n) || (n > 20 && last === numberWord(n % 10)), `${e.id} L${level + 1} rep ${n}: ${p.say}`);
        assert.ok(speakMs(p.say) <= p.seconds * 1000, `${e.id} L${level + 1} rep ${n}: „${p.say}“ in ${p.seconds} s`);
        assert.ok(p.label, 'the banner shows the movement');
      }
    });
  }
});

test('the count survives cuePlanFor (which strips digits) and keeps the banner word', () => {
  const p = phasesFromPlan(timerCuePlan(cuePlanFor({ level: 0 }, ex('sit-to-stand'), {}), 0)).filter((x) => x.kind === 'con');
  assert.deepEqual(p.slice(0, 3).map((x) => [x.say, x.label]), [['Aufstehen, eins', 'Aufstehen'], ['Aufstehen, zwei', 'Aufstehen'], ['Aufstehen, drei', 'Aufstehen']]);
});
