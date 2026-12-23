// Automatic flow of the training (docs/SPEC.md §22.5). PURE – no DOM, no storage.
//   - Warm-up and cool-down exercises start themselves after a short countdown („Noch nicht“ stops it).
//     Knee, strength, sling, balance and band exercises are always started by the user.
//   - Nothing starts or moves on past an open pain warning (logic/pain-stop.js).
//   - Unanswered questions do not block; they are asked together at the end.
import { painPending } from './pain-stop.js';

/** Seconds of the pause after the last set of an exercise (question + „Gleich“). */
export const CHANGE_SECONDS = 20;
const START_SECONDS = { warmup: 15, cooldown: 20 };
/** Equipment that has to be set up or held first → the user starts. */
const HANDS_ON = new Set(['theraband', 'loop', 'sling-trainer', 'swing-platform', 'balance-pad', 'step', 'chair-fixed', 'massage-stick', 'rowing-machine']);

const doneSets = (e) => (e?.sets || []).filter((s) => s?.done).length;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Setting „Automatisch weiter“; missing in older data = on. */
export const autoAdvance = (settings) => settings?.autoAdvance !== false;

/** Any visible exercise with a red light and no decision yet. */
export const painOpen = (session, settings) => (session?.exercises || []).some((e) => painPending(e, settings));

/**
 * Countdown seconds before an exercise starts by itself; 0 = the user starts it.
 * @param {any} session @param {number} index @param {any} exercise @param {any} settings
 * @param {{timerLed?: boolean}} [o] `timerLed`: a timer runs the set (nothing starts by itself when the user counts)
 */
export function autoStartSeconds(session, index, exercise, settings, { timerLed = true } = {}) {
  const e = session?.exercises?.[index];
  if (!e || !exercise || !timerLed || !autoAdvance(settings) || session.postOp || painOpen(session, settings)) return 0;
  // a shoulder exercise without equipment may warm up by itself too; knee exercises never do
  const gentle = ['warmup', 'cooldown'].includes(exercise.block) || (e.section === 'warmup' && exercise.block === 'archery');
  if (!START_SECONDS[e.section] || !gentle) return 0;
  if ((exercise.equipment || []).some((q) => HANDS_ON.has(q))) return 0;
  if (doneSets(e) > 0 || e.sharpPain) return 0;
  return START_SECONDS[e.section];
}

/** The one question that belongs to an entry: knee and rowing = pain, bow block = effort, else none. */
export function questionFor(entry) {
  if (!entry || entry.skipped || doneSets(entry) === 0) return null;
  if (entry.section === 'knee' || entry.section === 'cardio') return 'pain';
  return entry.section === 'archery' ? 'effort' : null;
}

/** Questions still without an answer, in training order. */
export function openQuestions(session) {
  if (session?.kind === 'cardio') return []; // the final check asks for this one exercise anyway
  return (session?.exercises || []).flatMap((e, index) => {
    const kind = questionFor(e);
    const open = kind === 'pain' ? !isNum(e.painDuring) && !e.sharpPain : kind === 'effort' && !isNum(e.rpe) && e.stopped !== 'pain';
    return open ? [{ index, exerciseId: e.exerciseId, kind }] : [];
  });
}

/** Store an answer given at the end. A red value there needs no choice any more: the training is over. */
export function answerQuestion(session, index, kind, value, settings, at = new Date().toISOString()) {
  const e = session?.exercises?.[index];
  if (!e) return session;
  if (kind === 'effort') { e.rpe = value; return session; }
  e.painDuring = value;
  if (painPending(e, settings)) e.painChoice = { key: 'end', pain: value, sharp: !!e.sharpPain, at };
  else if (e.painChoice?.key === 'end') delete e.painChoice;
  return session;
}
