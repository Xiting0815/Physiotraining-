// Recommendation of the day (SPEC §23.2). PURE. Uses only existing data and rules (goals, traffic light, phase gate,
// equipment, taper week). It recommends, it never locks: everything startable stays reachable (`startable`).
import { addDays, daysBetween, todayISO } from '../util/date.js';
import {
  BREATH_WORKOUT, balanceWorkoutFor, cardioWorkoutsFor, currentPhase, getWorkout, nextWorkout, phaseWorkouts, rotationAfter,
} from './progression.js';
import { cardioProgress, countsAsStrength, dayOf, doneSessions, isCardioSession, sessionLight, weeklyProgress } from './stats.js';
import { POSTOP_DAYS, postOpStatus, restPhase } from './schedule.js';
import { cardioMainLabel } from './cardio.js';
import { taperActive, worst } from './traffic-light.js';

/**
 * @typedef {'train'|'relief'|'pause'|'consult'|'opday'|'clearance'|'enter'|'postop'|'after'} RecMode
 * @typedef {{mode: RecMode, kind: 'strength'|'cardio'|'relief'|null, workoutId: string|null, title: string, reason: string,
 *   light: string|null, goals: boolean, doneToday: boolean, goalsMet: boolean, optional: boolean, tone?: 'easy'}} Recommendation
 */

const isPostOpPhase = (p) => (p?.kind ?? 'prehab') === 'postop';
const trains = (s) => isCardioSession(s) || countsAsStrength(s);

/**
 * Which state after the operation applies (null = none).
 * @returns {null|'clearance'|'enter'|'active'|'ended'}
 */
export function postOpCardMode(st, phase) {
  const inPostOp = isPostOpPhase(phase);
  if (!st?.surgeryPassed && !inPostOp) return null;
  if (!st?.cleared && !(st?.ended && st.daysSince < POSTOP_DAYS)) return 'clearance'; // also after day 42 (v5.6.1)
  if (st?.ended) return 'ended';
  return inPostOp ? 'active' : 'enter';
}

/** Did the user pick the current pre-surgery phase on purpose after the six weeks? (Plan → „Zu dieser Phase wechseln“) */
export function phaseChosenAfterSurgery(state, settings) {
  const last = (state?.phaseHistory || []).at(-1);
  return !!(last && settings?.surgeryDate && last.phaseId === state.phaseId && String(last.startedAt ?? '') >= addDays(settings.surgeryDate, 1));
}

/** Everything that depends on phase, surgery and equipment for `today`. */
function situation(data, content, today) {
  const settings = data?.settings ?? {};
  const state = data?.state ?? {};
  const phase = currentPhase(state, content.phases);
  const post = postOpStatus(settings, state, today);
  const mode = postOpCardMode(post, phase);
  const rest = restPhase(settings, state, today);
  const opday = rest.active && rest.day === 0;
  const after = mode === 'ended';
  const own = after && !isPostOpPhase(phase) && phaseChosenAfterSurgery(state, settings);
  // may anything of the current phase be offered? (surgery day, missing clearance, pre-surgery plan after the surgery → no)
  const open = !opday && mode !== 'clearance' && mode !== 'enter' && (!after || isPostOpPhase(phase) || own);
  return { settings, state, phase, post, mode, rest, opday, open };
}

/**
 * All units that can be started today, grouped by kind, in display order.
 * @returns {{id: string, kind: 'strength'|'short'|'cardio'|'relief'|'balance'|'breath'|'custom', next?: boolean}[]}
 */
export function startable(data, content, today = todayISO()) {
  const { settings, state, phase, open } = situation(data, content, today);
  if (!open || !phase) return [];
  const pw = phaseWorkouts(phase, content.workouts);
  const next = nextWorkout(state, content.phases, content.workouts)?.id;
  const out = pw.rotation.map((w) => ({ id: w.id, kind: 'strength', ...(w.id === next ? { next: true } : {}) }));
  if (pw.short) out.push({ id: pw.short.id, kind: 'short' });
  for (const w of cardioWorkoutsFor(phase, content.workouts, settings)) out.push({ id: w.id, kind: 'cardio' });
  if (pw.relief) out.push({ id: pw.relief.id, kind: 'relief' });
  const bal = balanceWorkoutFor(phase, content.workouts, settings);
  if (bal) out.push({ id: bal.id, kind: 'balance' });
  if ((content.exercises || []).some((e) => e.id === BREATH_WORKOUT.cooldown[0].exerciseId)) out.push({ id: BREATH_WORKOUT.id, kind: 'breath' });
  for (const w of state.customWorkouts || []) out.push({ id: w.id, kind: 'custom' });
  return out;
}

/** Rowing unit: least recently done; intervals only after a green light and not the day after strength. */
function pickCardio(list, done, { light, strengthYesterday, content, state }) {
  const hard = (w) => {
    const ex = content.exercises.find((e) => e.id === w.blocks?.[0]?.items?.[0]?.exerciseId);
    return ex?.levels?.[state.exerciseLevels?.[ex.id] ?? 0]?.intensity === 'vigorous';
  };
  const ok = list.filter((w) => !hard(w) || (light === 'green' && !strengthYesterday));
  const lastDay = (w) => done.filter((s) => s.workoutId === w.id).map(dayOf).sort().at(-1) ?? '';
  return (ok.length ? ok : list).slice().sort((a, b) => (lastDay(a) < lastDay(b) ? -1 : lastDay(a) > lastDay(b) ? 1 : 0))[0] ?? null;
}

/** Short name of a unit for the big line: „Kraft B“, „Rudern“, „Knie-Entlastung“. */
export function unitTitle(w, phases = []) {
  if (!w) return '';
  const kind = w.kind ?? 'strength';
  if (kind === 'cardio') return 'Rudern';
  if (kind === 'relief') return w.id === BREATH_WORKOUT.id ? w.name : 'Knie-Entlastung';
  if (kind === 'balance') return 'Balance';
  if (kind === 'short') return 'Kurztraining';
  if (kind === 'custom') return w.name;
  const ph = phases.find((p) => p.id === w.phaseId);
  const k = ['A', 'B', 'C'].find((x) => ph?.workouts?.[x] === w.id);
  return k ? `Kraft ${k}` : w.name;
}

/**
 * The one recommendation for `today`.
 * @param {any} data stored data (safeData) @param {any} content @param {string} [today]
 * @returns {Recommendation}
 */
export function recommend(data, content, today = todayISO()) {
  const { settings, state, phase, post, mode, rest, opday } = situation(data, content, today);
  const base = { kind: null, workoutId: null, light: null, goals: false, doneToday: false, goalsMet: false, optional: false };

  // ---- around and after the operation: no goals, nothing demanded
  if (opday) return { ...base, mode: 'opday', title: 'Alles Gute für die OP', reason: 'Heute gibt es kein Training.' };
  if (mode === 'clearance') return { ...base, mode, title: 'Erst die Freigabe', reason: 'Übungen gibt es hier wieder, wenn Arzt oder Physio sie freigegeben haben.' };
  if (mode === 'enter') return { ...base, mode, title: 'Entlastungsphase starten', reason: 'Die Freigabe ist da. Ab jetzt gibt es Übungen im Sitzen und Liegen.' };

  const done = doneSessions(data?.sessions);
  const real = done.filter(trains);
  const on = (d) => real.filter((s) => dayOf(s) === d);
  const todays = on(today);
  const yest = on(addDays(today, -1));
  const lastDay = real.map(dayOf).filter((d) => d <= today).sort().at(-1) ?? null;
  const ago = lastDay ? daysBetween(lastDay, today) : null;
  const light = lastDay ? on(lastDay).map(sessionLight).filter(Boolean).reduce((a, b) => (a ? worst(a, b) : b), null) : null;
  const strengthYesterday = yest.some(countsAsStrength);
  const reliefToday = done.some((s) => s.kind === 'relief' && dayOf(s) === today);
  const out = { ...base, light, doneToday: todays.length > 0 };
  const reliefW = phaseWorkouts(phase, content.workouts).relief;
  const pause = (title, reason, extra = {}) => ({ ...out, mode: 'pause', title, reason, ...extra });
  const relief = (reason) => (reliefW && !reliefToday
    ? { ...out, mode: 'relief', kind: 'relief', workoutId: reliefW.id, title: 'Knie-Entlastung', reason, optional: true }
    : pause('Heute ist Pause', reason));

  // ---- stop: ask first. Until the advice („Verstanden“) is acknowledged, at least on the day itself and the day after
  if (light === 'stop') {
    const openAdvice = on(lastDay).some((s) => (s.recommendations || []).some((r) => r?.action === 'consult' && r.status === 'pending'));
    if (ago <= 1 || openAdvice) return { ...out, mode: 'consult', title: 'Heute kein Training', reason: 'Die Ampel steht auf Stopp. Sprich bitte zuerst mit Arzt oder Physio.' };
  }

  if (mode === 'ended') {
    return { ...out, mode: 'after', title: 'Sechs Wochen geschafft', reason: 'Deinen nächsten Plan bekommst du von deiner Physio oder deinem Arzt.' };
  }
  if (mode === 'active' || isPostOpPhase(phase)) {
    if (light === 'red' && ago <= 1) return { ...out, mode: 'postop', title: 'Heute ist Pause', reason: 'Die Ampel war rot. Lass das Bein heute in Ruhe.' };
    if (todays.length) return { ...out, mode: 'postop', title: 'Für heute geschafft', reason: 'Ruh dich aus. Morgen ist auch noch ein Tag.' };
    if (strengthYesterday) return { ...out, mode: 'postop', title: 'Heute ist Pause', reason: 'Gestern hast du trainiert. Heute darf alles ruhen.' };
    const w = nextWorkout(state, content.phases, content.workouts);
    return { ...out, mode: 'postop', kind: 'strength', workoutId: w?.id ?? null, optional: true, title: 'Wenn du magst', reason: 'Im Sitzen und Liegen, das operierte Bein bleibt entlastet.' };
  }

  // ---- before the operation
  out.goals = true;
  const st = weeklyProgress(done, settings.weeklyGoal, today);
  const cardioList = post.surgeryPassed ? [] : cardioWorkoutsFor(phase, content.workouts, settings);
  const cd = cardioProgress(done, settings.cardioGoalPerWeek ?? 3, today);
  const sLeft = Math.max(0, (st.goal ?? 0) - st.done);
  const cLeft = cardioList.length ? Math.max(0, (cd.goal ?? 0) - cd.done) : 0;
  out.goalsMet = sLeft === 0 && cLeft === 0;

  if (light === 'red' && ago === 0) return relief('Heute war die Ampel rot. Etwas Entlastung tut dem Knie gut.');
  if (todays.length) {
    return out.goalsMet ? pause('Volle Passe', 'Alle Einheiten dieser Woche sind geschafft.')
      : pause('Für heute geschafft', todays.length > 1 || (todays.some(isCardioSession) && todays.some(countsAsStrength))
        ? 'Kraft und Rudern an einem Tag. Morgen darf das Knie ruhen.' : 'Die Einheit ist im Köcher. Das Knie erholt sich jetzt.');
  }
  if (light === 'red' && ago === 1) return relief('Gestern war die Ampel rot. Heute nur Entlastung.');

  const left = settings.surgeryDate ? daysBetween(today, settings.surgeryDate) : null;
  if (left != null && left >= 1 && left <= 2) return relief(left === 1 ? 'Morgen ist die OP. Geh ausgeruht hinein.' : 'Übermorgen ist die OP. Geh ausgeruht hinein.');
  if (out.goalsMet) return pause('Heute ist Pause', 'Volle Passe: Alle Einheiten dieser Woche sind geschafft.');
  if (strengthYesterday && yest.some(isCardioSession)) return pause('Heute ist Pause', 'Gestern waren Kraft und Rudern an einem Tag. Das Knie braucht Erholung.');

  const taper = taperActive(settings.surgeryDate, today);
  const was = light === 'red' ? 'Zuletzt war die Ampel rot. Geh eine Stufe leichter.'
    : light === 'stop' ? 'Nur, wenn Arzt oder Physio zugestimmt haben.'
      : light === 'yellow' && ago <= 2 ? 'Die Ampel war gelb. Bleib auf deiner Stufe.' : '';

  if (sLeft > 0 && !strengthYesterday) {
    const w = nextWorkout(state, content.phases, content.workouts);
    if (w) {
      const reason = was || (taper ? 'OP-Woche: weniger Sätze, nichts Neues.'
        : yest.length ? 'Gestern war Rudern. Heute ist wieder Kraft dran.'
          : ago == null ? 'Kraft zuerst, damit das Knie bis zur OP stark wird.'
            : sLeft === 1 ? 'Die letzte Krafteinheit dieser Woche.' : `Noch ${sLeft} Krafteinheiten in dieser Woche.`);
      return { ...out, mode: 'train', kind: 'strength', workoutId: w.id, title: unitTitle(w, content.phases), reason };
    }
  }
  if (cLeft > 0) {
    const w = pickCardio(cardioList, done, { light: light ?? 'green', strengthYesterday, content, state });
    const reason = was || (strengthYesterday ? 'Gestern war Kraft. Rudern belastet das Knie nur wenig.'
      : taper ? 'OP-Woche: locker rudern ist bis zum OP-Tag möglich.'
        : cLeft === 1 ? 'Die letzte Rudereinheit dieser Woche.' : `Noch ${cLeft} Rudereinheiten in dieser Woche.`);
    return { ...out, mode: 'train', kind: 'cardio', workoutId: w.id, title: 'Rudern', reason };
  }
  return pause('Heute ist Pause', 'Gestern war Kraft. Heute erholt sich das Knie.');
}

/**
 * Suggestions for `days` days from `today` on: the same logic, each suggested unit counted as done.
 * @returns {(Recommendation & {date: string})[]}
 */
export function planAhead(data, content, today = todayISO(), days = 7) {
  const sim = { settings: data.settings, state: { ...data.state }, sessions: [...(data.sessions || [])] };
  const phase = currentPhase(sim.state, content.phases);
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const r = recommend(sim, content, date);
    out.push({ ...r, date });
    if (r.workoutId && (r.mode === 'train' || r.mode === 'postop')) {
      sim.sessions.push({ id: `sim-${i}`, status: 'done', kind: r.kind, workoutId: r.workoutId, startedAt: date, endedAt: null, exercises: [], recommendations: [], traffic: { provisional: null, final: null, reasons: [] } });
      if (r.kind === 'strength') sim.state.nextWorkoutId = rotationAfter(sim.state, phase, r.workoutId);
    }
  }
  return out;
}

/** Tempo words for a rowing unit: „ruhiges Tempo“ | „Intervalle“. */
export function cardioTone(workout, content, state) {
  const label = cardioMainLabel(workout, content, state);
  return /zügig/.test(label) ? 'schnell und locker im Wechsel' : 'ruhiges Tempo';
}
export { getWorkout };
