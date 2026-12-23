// Pain stop during an exercise (v5.6.1, docs/SPEC.md §21.1). PURE – no DOM, no storage.
//
// A red traffic light of the running entry (pain > settings.painThresholds.yellowMax or sharp pain – the SAME rule as
// the session light, see traffic-light.entryPainLight) opens a gate: the session may only go on after the user chose
// one of `painOptions`. The choice is stored on the entry (`painChoice`), so it survives reload/resume; a worse value
// than the one the choice was made for opens the gate again.
import { entryPainLight } from './traffic-light.js';

/** @typedef {'easier'|'skip-knee'|'skip-exercise'|'end'|'continue'} PainChoiceKey */

const exOf = (content, id) => (content?.exercises || []).find((e) => e.id === id);
const doneSets = (e) => (e?.sets || []).filter((s) => s?.done).length;
const plannedOf = (e, ex) => e?.plannedSets ?? ex?.levels?.[e?.level ?? 0]?.sets ?? 1;

/** Does the entry load the knee (knee block, knee exercise used as warm-up, rowing)? */
export function loadsKnee(entry, content) {
  return entry?.section === 'knee' || entry?.section === 'cardio' || exOf(content, entry?.exerciseId)?.block === 'knee';
}

/** Red light and no (still valid) choice → the big button must not lead on. */
export function painPending(entry, settings) {
  if (!entry || entry.skipped || entryPainLight(entry, settings) !== 'red') return false;
  const c = entry.painChoice;
  if (!c?.key) return true;
  return (!!entry.sharpPain && !c.sharp) || (entry.painDuring ?? 0) > (c.pain ?? 0);
}

/**
 * Choices offered for a red entry, most careful first. Knee: easier (existing „leichtere Varianten“ rule), leave the
 * knee exercises out, end, continue. Other blocks: leave this exercise out instead. Sharp pain: never „easier“.
 * Post-op knee pain is a doctor's sign (SPEC §12.10): neither easier nor continue.
 * @returns {PainChoiceKey[]}
 */
export function painOptions(session, index, content) {
  const e = session?.exercises?.[index];
  if (!e) return [];
  const knee = loadsKnee(e, content);
  const cardioSession = session.kind === 'cardio';
  if (session.postOp && knee) return ['end', 'skip-knee'];
  const out = [];
  if (!cardioSession && !e.sharpPain && canLighten(session, index, content)) out.push('easier');
  if (!cardioSession) out.unshift(knee ? 'skip-knee' : 'skip-exercise');
  out.push('end', 'continue');
  return out;
}

/** Entries an „easier“ choice changes: this one and – for knee pain – every knee entry that has no set yet. */
function lightenTargets(session, index, content) {
  const cur = session.exercises[index];
  const knee = loadsKnee(cur, content);
  return session.exercises.filter((e, i) => e.section !== 'cardio' && !e.skipped && !e.lighter
    && (i === index ? doneSets(e) < plannedOf(e, exOf(content, e.exerciseId)) : knee && loadsKnee(e, content) && doneSets(e) === 0));
}
const canLighten = (session, index, content) => lightenTargets(session, index, content).length > 0;

/**
 * One level easier, or ~40 % fewer sets on the easiest level (pre-check rule „Leichtere Varianten“). With sets already
 * done the level stays (the log must be true) and only the number of sets shrinks. Mutates + returns the entry.
 */
export function lightenEntry(entry, exercise, { taper = false } = {}) {
  const planned = plannedOf(entry, exercise);
  const done = doneSets(entry);
  if ((entry.level ?? 0) > 0 && exercise && !done) {
    entry.level -= 1;
    const sets = exercise.levels[entry.level]?.sets ?? planned;
    entry.plannedSets = taper ? Math.max(1, Math.round(sets * 0.65)) : sets;
  } else entry.plannedSets = Math.max(1, done, Math.round(planned * 0.6));
  entry.lighter = true;
  return entry;
}

const leaveOut = (e, from) => { e.skipped = true; e.skipReason = 'pain'; e.painFrom = from; };
const open = (e, content) => !e.skipped && doneSets(e) < plannedOf(e, exOf(content, e.exerciseId));

/**
 * Store the choice on the entry and apply it (mutates + returns the session). The painful entry itself is never marked
 * `skipped`: its pain must stay visible for the traffic light; `stopped: 'pain'` = its open sets are left out.
 * @param {any} session @param {number} index @param {PainChoiceKey} key
 */
export function applyPainChoice(session, index, key, content, at = new Date().toISOString()) {
  const e = session?.exercises?.[index];
  if (!e) return session;
  undoPainChoice(session, index);
  e.painChoice = { key, pain: e.painDuring ?? null, sharp: !!e.sharpPain, at };
  if (key === 'easier') {
    for (const x of lightenTargets(session, index, content)) lightenEntry(x, exOf(content, x.exerciseId), { taper: !!session.taper });
  }
  if (key === 'skip-knee' || key === 'skip-exercise' || key === 'end') e.stopped = 'pain';
  if (key === 'skip-knee' || key === 'end') {
    session.exercises.forEach((x, i) => {
      if (i === index || !open(x, content) || (key === 'skip-knee' && !loadsKnee(x, content))) return;
      if (doneSets(x)) { x.stopped = 'pain'; x.painFrom = index; } else leaveOut(x, index);
    });
  }
  return session;
}

/** Take the choice of entry `index` back (corrected pain value, „Auswahl ändern“). An applied „easier“ stays. */
export function undoPainChoice(session, index) {
  const e = session?.exercises?.[index];
  if (!e) return session;
  delete e.painChoice;
  delete e.stopped;
  session.exercises.forEach((x) => {
    if (x.painFrom !== index) return;
    if (x.skipReason === 'pain') { x.skipped = false; delete x.skipReason; }
    delete x.stopped;
    delete x.painFrom;
  });
  return session;
}
