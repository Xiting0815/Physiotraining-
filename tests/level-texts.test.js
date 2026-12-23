// v5.6.1 (SPEC §21.4): the text shown for an exercise must fit the level – band, range, hold, support, leg.
// Runs over every exercise × level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortFor, stepsFor, setupFor, setupHeadline } from '../js/logic/exercise-text.js';
import { LEVEL_TEXTS } from '../tools/exercise-level-texts.mjs';

const { exercises } = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url), 'utf8'));
const cases = exercises.flatMap((e) => e.levels.map((l, i) => {
  const steps = stepsFor(e, i);
  const setup = setupFor(e, null, { level: i }).join(' ');
  return { e, l, i, id: `${e.id} Stufe ${i + 1} („${l.label}“)`, steps, setup, short: shortFor(e, i), all: [shortFor(e, i), setup, ...steps, ...(e.cues || []), ...Object.values(e.cueWords || {})].join(' ') };
}));
const check = (what, fn) => test(what, () => {
  const bad = cases.map((c) => { const r = fn(c); return r ? `${c.id}: ${r}` : null; }).filter(Boolean);
  assert.deepEqual(bad, []);
});
const LOOP = /\bLoops?\b/;
const BAND = /\b(Leichtes )?Band(es|s|schlaufe|enden|zug)?\b/;

check('Loop in the text only with a Loop level, and every Loop level names it', ({ l, all }) => {
  const has = String(l.band || '').startsWith('loop');
  if (!has && LOOP.test(all)) return 'names a Loop, the level has none';
  return has && !LOOP.test(all) && 'Loop level does not say where the Loop goes';
});

check('Theraband in the text only with a band level (exercises that change between with and without)', ({ e, l, all }) => {
  const mixed = e.levels.some((x) => x.band) && e.levels.some((x) => !x.band);
  const has = !!l.band && !String(l.band).startsWith('loop');
  if (mixed && !has && BAND.test(all)) return `names a band: ${all.match(BAND)[0]}`;
  return has && !BAND.test(all) && 'band level does not mention the band';
});

test('names and short lines hold for every level: no Loop, band or degrees that only some levels have', () => {
  for (const e of exercises) {
    const loops = e.levels.filter((l) => String(l.band || '').startsWith('loop')).length;
    if (loops < e.levels.length) assert.doesNotMatch(e.name, LOOP, e.id);
    if (e.levels.some((l) => l.band) && e.levels.some((l) => !l.band)) assert.doesNotMatch(e.name, /Band/, e.id);
    if (!/\(bis ca\. 60°\)|^Serratus/.test(e.name)) assert.doesNotMatch(e.name, /\d\s*–\s*\d+°|\d+°\)/, e.id);
  }
});

check('knee angle: the text never allows more than the level and says it exactly', ({ e, l, setup, steps }) => {
  const m = l.label.match(/(?:0–)?(\d+)°/);
  if (!m || !/squat|wall-sit/.test(e.id)) return false;
  const exec = [setup, ...steps].join(' ');
  const angles = [...exec.matchAll(/(\d+)°/g)].map((x) => Number(x[1]));
  if (!angles.length) return 'no angle in the text';
  return angles.some((a) => a !== Number(m[1])) && `angles ${angles} ≠ ${m[1]}`;
});

check('seconds in the steps match tempo / hold of the level', ({ e, l, steps }) => {
  if (l.phases || l.breath || e.block === 'cardio' || e.id === 'expansion-drill' || e.id === 'endurance-series') return false;
  const allowed = new Set([...(l.tempo || '').split('-').map(Number), l.hold, l.seconds, l.restBetween]);
  for (const s of steps) for (const m of s.matchAll(/(\d+)(?:–(\d+))? s\b/g)) {
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    if (![...allowed].some((v) => v >= a && v <= b)) return `„${s}“ vs tempo ${l.tempo}, hold ${l.hold}`;
  }
  return false;
});

check('one-legged levels are described one-legged, two-legged ones two-legged', ({ l, setup, steps }) => {
  const t = [setup, ...steps].join(' ');
  if (/^Einbeinig/.test(l.label)) return (/\bbeide Fersen|beide Füße|Füße hüftbreit|beidbeinig|gleichmäßig\b/i.test(t) && 'two-legged text') || (!/link(e|es|er|en|s)\b/.test(steps.slice(0, 2).join(' ')) && 'side missing');
  return /^Beidbeinig/.test(l.label) && /(nur links|in der Luft)/.test(t) && 'one-legged text';
});

/** Label keyword → pattern the texts of this level must contain (and must not contain where the label lacks it). */
const KEYWORDS = [
  [/^Freihändig|· Freihändig|freihändig|ohne Festhalten/, /freihändig|frei stehen|Hände sind frei|Hände lösen|dicht (über dem|am) Rahmen|nah an der Wand/i],
  [/Eine Hand am Rahmen/, /eine Hand (am|lösen)/i],
  [/Augen (geschlossen|zu|kurz zu)/, /Augen (kurz )?schließen/],
  [/Kopf (langsam )?drehen/, /Kopf (langsam |vor)?.*drehen/],
  [/(Auf |mit )Kissen|Hoher Sitz|Hohe Sitzfläche|Hohe Kante/, /Kissen/],
  [/Tischkante/, /Tisch/], [/Tischposition/, /Tischposition/],
  [/Flasche/, /Flasche/], [/Marschieren/, /abwechselnd einen Fuß/], [/Stern-Tippen/, /tippt nach vorn, zur Seite und nach hinten/],
  [/Versetzt/, /weiter hinten/], [/Schritt seitlich/, /seitlich aufs Kissen/], [/verlager/, /verlagern/], [/eng zusammen/, /eng zusammen/],
  [/von der Wand lösen/, /löse sie oben/],
];
check('every special instruction of the label is explained in the text', ({ l, setup, steps }) => {
  const t = [setup, ...steps].join(' ');
  const miss = KEYWORDS.filter(([k, p]) => k.test(l.label) && !p.test(t)).map(([k]) => String(k));
  return miss.length && `missing ${miss}`;
});
check('… and nothing special that the level does not ask for', ({ l, all }) => {
  const extra = [[/Flasche/, /Flasche/], [/Tischkante|Tischposition/, /Tisch(kante|position)/], [/Augen (kurz )?schließ/, /Augen/], [/abwechselnd einen Fuß/, /Marschieren/], [/Kopf (langsam )?drehen/, /Kopf/], [/verlagern, /, /verlager/]]
    .filter(([p, k]) => p.test(all) && !k.test(l.label)).map(([p]) => String(p));
  return extra.length && `not in the label: ${extra}`;
});

check('held on / free: no „Hand an der Wand / am Rahmen“ while the level is hands-free', ({ l, steps }) => {
  if (!/freihändig|ohne Festhalten/i.test(l.label)) return false;
  // the first and last step may describe getting on and off the platform
  const m = steps.slice(1, 3).join(' ').match(/(Hand|Hände|Fingerspitzen) (an der|an die|am|an den) (Wand|Rahmen)/);
  return m && m[0];
});

check('the text speaks about this level only (no „ab Stufe 3 …“)', ({ all }) => /\bStufen?(-Tiefe)?\b ?\d|\bab Stufe\b|Stufen-Tiefe/i.test(all) && all.match(/.{0,20}Stufe.{0,20}/)?.[0]);

test('level texts are complete, short and used by the setup headline', () => {
  for (const { e, i, id, steps, short, setup } of cases) {
    assert.equal(steps.length, e.steps.length, id);
    for (const s of steps) assert.ok(s.split(/\s+/).length <= 15, `${id}: step too long: ${s}`);
    assert.ok(short.length <= 140, id);
    assert.ok(setup.includes(setupHeadline(e, i)), id);
  }
  for (const [id, byLevel] of Object.entries(LEVEL_TEXTS)) {
    const e = exercises.find((x) => x.id === id);
    for (const k of Object.keys(byLevel)) assert.ok(e?.levels[Number(k) - 1]?.text, `${id} Stufe ${k}`);
  }
  assert.deepEqual(stepsFor({ steps: ['a', 'b', 'c'], levels: [{}] }, 0), ['a', 'b', 'c']);
});
