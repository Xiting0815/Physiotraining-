// Session flow helpers (WP-Session-flow). Mostly PURE (Node-testable): dose/set bookkeeping,
// pre-check assessment, finishing a session, next-day check-in, recommendation decisions.
// The few DOM helpers at the bottom (toast, sheet, styles) only touch `document` when called.
// See docs/SPEC.md §4.2, §5, §6.7, §8.
import { evaluateSession, finalizeWithNextDay, recommendLevels, thresholds, LIGHT_LABELS, worst } from '../logic/traffic-light.js';
import { lightenEntry } from '../logic/pain-stop.js';
import { rotationAfter, applyRecommendation, getWorkout, workoutKind } from '../logic/progression.js';
import { xpFor, levelFor, evaluateBadges, sessionScore, XP } from '../logic/motivation.js';
import { doneSessions, sessionLight, personalRecords, newRecords, dayOf, isCardioSession, inSessionRowingParts } from '../logic/stats.js';
import { rowingRecords, pacePer500, INTENSITY_LABELS, rowingPhases as rowingPhasesOf } from '../logic/cardio.js';
import { sessionKcal, bodyWeightKg } from '../logic/energy.js';
import { exerciseCuePlan } from '../logic/cues.js';
import { nextDayDueAt, pendingNextDay } from '../logic/next-day.js';
import { todayISO, toISODate } from '../util/date.js';
import { html, raw } from '../render.js';

/** @typedef {import('../types.js').Session} Session */

export const SECTIONS = ['warmup', 'knee', 'archery', 'cooldown'];
export const SECTION_LABELS = { warmup: 'Aufwärmen', knee: 'Knie-Block', archery: 'Bogen-Block', cooldown: 'Cool-down', cardio: 'Rudern' };
export const SWELLING_LABELS = ['keine', 'leicht', 'deutlich'];
export const RECORD_LABELS = { longestHold: 'Längster Hold', mostReps: 'Meiste Wdh.', strongestBand: 'Stärkstes Band' };
export const ROW_RECORD_LABELS = { distanceM: 'Längste Strecke', avgWatt: 'Beste Ø-Leistung', durationSec: 'Längste Ruderzeit' };
export const KIND_LABELS = { strength: 'Krafttraining', short: 'Kurztraining', cardio: 'Rudern', custom: 'Eigenes Workout', relief: 'Knie-Entlastung', balance: 'Balance' };
/** Post-op red flag reason prefix used by the traffic light (SPEC §12.10). */
export const DOC_PREFIX = 'Entlastungsphase: bitte Arzt kontaktieren';
export { LIGHT_LABELS };

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
const exOf = (content, id) => (content?.exercises || []).find((e) => e.id === id);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Is this entry part of the knee load (knee block or a knee exercise used as warm-up)? */
export function isKneeEntry(entry, content) {
  return entry?.section === 'knee' || exOf(content, entry?.exerciseId)?.block === 'knee';
}

/**
 * Effective prescription of an entry: level values + user overrides (`entry.override`) +
 * planned set count (`entry.plannedSets`, already tapered by buildSessionPlan).
 * Rest between sets: `settings.restDefault` (seconds) when set, else the level's `rest`
 * (levels with `rest: 0` keep no rest).
 * @param {any} entry @param {any} exercise @param {import('../types.js').Settings} [settings]
 */
export function doseFor(entry, exercise, settings) {
  const lvl = exercise?.levels?.[entry?.level ?? 0] ?? exercise?.levels?.[0] ?? {};
  const o = entry?.override || {};
  return {
    type: exercise?.type ?? 'reps',
    sets: Math.max(1, entry?.plannedSets ?? lvl.sets ?? 1),
    reps: o.reps ?? lvl.reps ?? null,
    hold: o.hold ?? lvl.hold ?? null,
    seconds: o.seconds ?? lvl.seconds ?? null,
    band: 'band' in o ? o.band : lvl.band ?? null,
    tempo: lvl.tempo ?? null,
    rest: restFor(lvl, settings),
    restBetween: isNum(lvl.restBetween) ? lvl.restBetween : 3,
    label: lvl.label ?? '',
    perSide: exercise?.side === 'perSide',
    side: exercise?.side ?? 'both',
  };
}

function restFor(lvl, settings) {
  const base = isNum(lvl.rest) ? lvl.rest : 30;
  const def = settings?.restDefault;
  return isNum(def) && def >= 0 && base !== 0 ? def : base;
}

/** "30 s", "90 s" → "1:30 min", "600 s" → "10 min" (dose texts). */
function secText(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 90) return `${n} s`;
  const m = Math.floor(n / 60), r = n % 60;
  return r ? `${m}:${String(r).padStart(2, '0')} min` : `${m} min`;
}

/** Compact dose text of the EFFECTIVE dose: „2 × 30 s“, „3 × 10 je Seite“, „2 × 5 × 10 s“. */
export function doseText(dose) {
  const side = dose?.perSide ? ' je Seite' : '';
  const n = Math.max(1, dose?.sets ?? 1);
  if (dose?.type === 'hold') {
    const r = dose.reps ?? 1;
    return `${n > 1 ? `${n} × ` : ''}${r > 1 ? `${r} × ` : ''}${dose.hold ?? '–'} s${side}`;
  }
  if (dose?.type === 'timed') return `${n > 1 ? `${n} × ` : ''}${secText(dose.seconds)}${side}`;
  return `${n} × ${dose?.reps ?? '–'}${side}${dose?.hold ? `, ${dose.hold} s halten` : ''}`;
}

const DOSE_SEG = /\d\s*[×x]\s*\d|\d\s*(s|min|Minuten|Wdh\.?|Wiederholungen)\b/;

/**
 * Level label that matches the effective dose (P2-9): the stored label („Augen offen · 3 × 30 s“) is kept
 * when sets and values are unchanged; otherwise its dose part is rebuilt from `dose` (capped/tapered sets,
 * overrides) → „Augen offen · 2 × 30 s“.
 */
export function doseLabel(entry, exercise, dose) {
  const lvl = exercise?.levels?.[entry?.level ?? 0] ?? exercise?.levels?.[0] ?? {};
  const label = String(lvl.label ?? '');
  const o = entry?.override || {};
  const same = dose.sets === Math.max(1, lvl.sets ?? 1)
    && (o.reps == null || o.reps === lvl.reps) && (o.hold == null || o.hold === lvl.hold) && (o.seconds == null || o.seconds === lvl.seconds);
  if (same && label) return label;
  const segs = label ? label.split(' · ') : [];
  let idx = -1;
  segs.forEach((seg, i) => { if (DOSE_SEG.test(seg)) idx = i; });
  if (idx < 0) return [...segs, doseText(dose)].filter(Boolean).join(' · ');
  segs[idx] = doseText(dose);
  return segs.join(' · ');
}

/** Pain of the previous knee entry in this session (one-tap „Wie eben“), else null. */
export function prevKneePain(session, index, content) {
  const list = session?.exercises || [];
  for (let i = Math.min(index, list.length) - 1; i >= 0; i--) {
    const e = list[i];
    if (isKneeEntry(e, content) && e.section !== 'cardio' && isNum(e.painDuring)) return e.painDuring;
  }
  return null;
}

/* ------------------------------------------------------------------ resume / dead time (P1-2) */

/** An active session untouched for longer than this asks „Fortsetzen / Jetzt abschließen / Verwerfen“. */
export const STALE_SESSION_MS = 12 * 3600e3;
/** Heartbeat: the running session stores `lastActiveAt` at least this often. */
export const HEARTBEAT_MS = 15e3;

/** Last moment the session was known to be in use: lastActiveAt, newest set tick, start (ms, or NaN). */
export function lastActiveMs(session) {
  let t = NaN;
  const take = (v) => { const n = Date.parse(v); if (Number.isFinite(n) && !(n <= t)) t = n; };
  take(session?.startedAt);
  for (const e of session?.exercises || []) for (const x of e?.sets || []) if (x?.at) take(x.at);
  take(session?.lastActiveAt);
  return t;
}

/**
 * When did the session stop being used and how long ago: `pausedAt` (set on pause / hide / leave) else the
 * heartbeat `lastActiveAt` (the app was killed). `stale` = gap > STALE_SESSION_MS.
 */
export function resumeInfo(session, now = Date.now()) {
  const p = Date.parse(session?.pausedAt);
  const last = lastActiveMs(session);
  const stopMs = Number.isFinite(p) ? p : Number.isFinite(last) ? Math.min(last, now) : now;
  const gapMs = Math.max(0, now - stopMs);
  return { stopMs, gapMs, stale: gapMs > STALE_SESSION_MS };
}

/**
 * Resume an active session (mutates + returns it): the dead time since it stopped is added to `pausedMs`
 * (duration/kcal exclude it) and a rowing timer that was running is paused at the stop time (rowed time
 * excludes it).
 */
export function applyResume(session, now = Date.now()) {
  if (!session) return session;
  const { stopMs, gapMs } = resumeInfo(session, now);
  if (session.rowTimer && session.rowTimer.runAt != null) rowingPause(session.rowTimer, Math.max(session.rowTimer.runAt, stopMs));
  session.pausedMs = (session.pausedMs || 0) + gapMs;
  delete session.pausedAt;
  session.lastActiveAt = new Date(now).toISOString();
  return session;
}

/** Is a stored active session usable (shape after a crash / an older version)? */
export function validActiveSession(session, content) {
  if (!session || typeof session !== 'object') return false;
  if (!Array.isArray(session.exercises) || !session.exercises.length) return false;
  if (!Number.isFinite(Date.parse(session.startedAt))) return false;
  if (session.exercises.some((e) => !e || typeof e !== 'object' || typeof e.exerciseId !== 'string')) return false;
  if (session.cursor != null && (typeof session.cursor !== 'object' || !Number.isInteger(session.cursor.index ?? 0))) return false;
  if (content?.exercises && !session.exercises.some((e) => exOf(content, e.exerciseId))) return false;
  return true;
}

/** Values logged for one done set (SPEC §6.7 set shape; `seconds` for timed exercises). */
export function setValues(dose) {
  const v = { reps: null, hold: null, band: dose.band ?? null };
  if (dose.type === 'timed') { v.seconds = dose.seconds ?? null; delete v.reps; delete v.hold; }
  else {
    v.reps = dose.reps ?? null;
    v.hold = dose.type === 'hold' ? (dose.hold ?? null) : null;
  }
  return v;
}

export const doneCount = (entry) => (entry?.sets || []).filter((s) => s?.done).length;

/** First planned set index that is not done, or -1. */
export function nextOpenSet(entry, planned) {
  for (let i = 0; i < planned; i++) if (!entry?.sets?.[i]?.done) return i;
  return -1;
}

/** Mark set `idx` done (mutates entry). Earlier missing slots are filled with `{done:false}`. */
export function markSet(entry, idx, values, at = new Date().toISOString()) {
  entry.sets = entry.sets || [];
  while (entry.sets.length < idx) entry.sets.push({ done: false });
  entry.sets[idx] = { done: true, ...values, at };
  entry.skipped = false;
  return entry;
}

/** Undo set `idx` (mutates entry); trailing not-done slots are trimmed. */
export function unmarkSet(entry, idx) {
  if (!entry?.sets?.[idx]) return entry;
  entry.sets[idx] = { done: false };
  while (entry.sets.length && !entry.sets.at(-1)?.done) entry.sets.pop();
  return entry;
}

/** XP shown for one set (never depends on reported pain, SPEC §21.2). */
export const setXp = () => XP.perSet;

/** XP collected so far in an active session (without the finish bonus). */
export const liveXp = (session) => xpFor({ ...session, status: 'active' });

/** Entries the user still walks through (hidden: pre-check „nur Oberkörper“ and exercises left out because of pain). */
export const isVisible = (entry) => !(entry?.skipped && (entry.skipReason === 'precheck' || entry.skipReason === 'pain'));

export function nextIndex(session, from) {
  const list = session?.exercises || [];
  for (let i = from + 1; i < list.length; i++) if (isVisible(list[i])) return i;
  return -1;
}
export function prevIndex(session, from) {
  const list = session?.exercises || [];
  for (let i = from - 1; i >= 0; i--) if (isVisible(list[i])) return i;
  return -1;
}
export const firstIndex = (session) => nextIndex(session, -1);

/** Position counters for the header: {pos, total} over visible entries, and per section. */
export function positionOf(session, index) {
  const vis = (session?.exercises || []).map((e, i) => ({ e, i })).filter(({ e }) => isVisible(e));
  const pos = vis.findIndex((x) => x.i === index) + 1;
  const sec = session?.exercises?.[index]?.section;
  const inSec = vis.filter(({ e }) => e.section === sec);
  return { pos, total: vis.length, secPos: inSec.findIndex((x) => x.i === index) + 1, secTotal: inSec.length };
}

/**
 * Pre-check assessment (before any exercise). Combines the stop/red flags of the traffic light with
 * pre pain/swelling and the last sessions' lights.
 * @returns {{light: 'green'|'yellow'|'red'|'stop', reasons: string[], consult: boolean, showCard: boolean}}
 */
export function assessPreCheck(pre, settings, history = [], { postOp = false } = {}) {
  const thr = thresholds(settings);
  const ev = evaluateSession({ pre, exercises: [], post: null, ...(postOp ? { postOp: true } : {}) }, settings, []);
  let light = ev.traffic;
  const reasons = ev.traffic === 'green' ? [] : ev.reasons.slice();
  const add = (l, r) => { light = worst(light, l); if (r && !reasons.includes(r)) reasons.push(r); };
  if (isNum(pre?.pain)) {
    if (pre.pain > thr.yellowMax) add('red', `Schmerz vor dem Training ${pre.pain}/10 – heute schonend.`);
    else if (pre.pain > thr.greenMax) add('yellow', `Schmerz vor dem Training ${pre.pain}/10.`);
  }
  if (pre?.swelling >= 2) add('red', 'Deutliche Schwellung vor dem Training.');
  else if (pre?.swelling === 1) add('yellow', 'Leichte Schwellung vor dem Training.');
  const done = doneSessions(history);
  const l1 = sessionLight(done.at(-1));
  const l2 = sessionLight(done.at(-2));
  if (l1 === 'stop') add('stop', 'Die letzte Einheit endete mit „Stopp“ – bitte ärztlich abklären.');
  else if (l1 === 'red' && (l2 === 'red' || l2 === 'stop')) add('stop', 'Zweimal in Folge Rot – bitte ärztlich bzw. physiotherapeutisch abklären.');
  else if (l1 === 'red') add('red', 'Die letzte Einheit war Rot – heute lieber leichter.');
  const doctor = reasons.some((r) => r.startsWith(DOC_PREFIX));
  return { light, reasons, consult: light === 'stop', showCard: light === 'red' || light === 'stop', doctor };
}

/** True when the traffic reasons contain a post-op „Arzt kontaktieren“ red flag. */
export const needsDoctor = (reasons) => (reasons || []).some((r) => String(r).startsWith(DOC_PREFIX));

/** Pre-check choice „Nur Oberkörper“: knee entries are skipped (mutates + returns session). */
export function applyUpperBodyOnly(session, content) {
  for (const e of session.exercises || []) {
    // v4: the rowing warm-up / finisher loads the knee too → skipped as well
    if (isKneeEntry(e, content) || e.section === 'cardio') { e.skipped = true; e.skipReason = 'precheck'; }
  }
  session.mode = 'upper';
  return session;
}

/** Pre-check choice „Leichtere Varianten“: knee entries one level lower (or ~40 % fewer sets at level 0). */
export function applyLighterVariants(session, content) {
  for (const e of session.exercises || []) {
    if (!isKneeEntry(e, content)) continue;
    const ex = exOf(content, e.exerciseId);
    lightenEntry(e, ex, { taper: !!session.taper });
  }
  session.mode = 'light';
  return session;
}

/** Active seconds of a session (wall time minus pauses). */
export function durationSec(session, now = new Date()) {
  const start = Date.parse(session?.startedAt);
  if (!Number.isFinite(start)) return 0;
  const end = session?.endedAt ? Date.parse(session.endedAt) : now.getTime();
  const paused = (session?.pausedMs || 0) + (session?.pausedAt && !session?.endedAt ? now.getTime() - Date.parse(session.pausedAt) : 0);
  return Math.max(0, Math.round((end - start - paused) / 1000));
}

/** Hold seconds of done sets in one session (hold × reps). */
export function sessionHoldSeconds(session) {
  let sum = 0;
  for (const e of session?.exercises || []) {
    if (e.skipped) continue;
    for (const s of e.sets || []) if (s?.done && s.hold) sum += s.hold * (s.reps || 1);
  }
  return sum;
}

/** {done, planned} set counts of a session. */
export function setTotals(session) {
  let done = 0, planned = 0;
  for (const e of session?.exercises || []) {
    if (!isVisible(e)) continue;
    done += doneCount(e);
    // sets left out because of pain are not „missing“ (SPEC §21.1)
    planned += e.stopped === 'pain' ? doneCount(e) : Math.max(e.plannedSets ?? 0, (e.sets || []).length);
  }
  return { done, planned };
}

// nextDayDueAt / pendingNextDay live in logic/next-day.js (shared with the Heute banner in ui.js).
export { nextDayDueAt, pendingNextDay };

/** Next-day banner on Heute: true when a check-in is due right now. */
export const nextDayBannerVisible = (sessions, now = new Date()) => !!pendingNextDay(sessions, now)?.due;

/**
 * Finish the active session: lights, recommendations, XP, score, records, badges, rotation, reminder.
 * Pure – returns the new data object (input untouched) and the stored session.
 * @param {import('../types.js').Data} data
 * @param {Session} active
 * @param {import('../types.js').Content} content
 * @param {{now?: Date}} [opts]
 */
export function finishSession(data, active, content, { now = new Date() } = {}) {
  const d = clone(data);
  const settings = d.settings;
  const today = todayISO(now);
  const s = clone(active);
  s.status = 'done';
  s.endedAt = now.toISOString();
  if (s.pausedAt) { s.pausedMs = (s.pausedMs || 0) + Math.max(0, now.getTime() - Date.parse(s.pausedAt)); }
  delete s.pausedAt;
  delete s.cursor;
  delete s.rowTimer;
  const history = doneSessions(d.sessions);
  const ev = evaluateSession(s, settings, history);
  s.traffic = { provisional: ev.traffic, final: null, reasons: ev.reasons };
  s.recommendations = s.kind === 'relief' ? [] : recommendLevels(s, history, d.state, content, settings, { today });
  s.xpEarned = xpFor(s);
  const sc = sessionScore(s, settings, content);
  s.score = { points: sc.points, max: sc.max };

  const prevRec = personalRecords(history, settings);
  const nextRec = personalRecords([...history, s], settings);
  const recKeys = newRecords(prevRec, nextRec);
  const rowRecs = isCardioSession(s) ? newRowingRecords(history, s) : [];
  const kc = sessionKcal(s, bodyWeightKg(settings), content);
  s.energy = { kcal: kc.kcal, method: kc.method };

  const xpBefore = d.state.xp || 0;
  d.sessions.push(s);
  d.state.activeSession = null;
  const phase = (content?.phases || []).find((p) => p.id === (d.state.phaseId || s.phaseId)) || (content?.phases || []).find((p) => p.id === s.phaseId);
  // v2 (SPEC §12.4): only A/B/C strength workouts advance the rotation; cardio/short/custom keep it.
  if (phase) d.state.nextWorkoutId = rotationAfter(d.state, phase, s.workoutId);
  d.state.xp = xpBefore + s.xpEarned;
  d.state.records = nextRec;
  const badges = evaluateBadges(d, content?.badges || [], { today });
  for (const id of badges) d.state.badges = { ...(d.state.badges || {}), [id]: s.endedAt };
  d.state.xp += badges.length * XP.badge;
  if (s.kind !== 'relief') d.state.nextDayReminder = { sessionId: s.id, dueAt: nextDayDueAt(s.endedAt), text: 'Morgen Folgetag-Check' };
  s.celebration = {
    xpBefore, xpAfter: d.state.xp, badges,
    records: recKeys.map((k) => ({ key: k, first: prevRec[k] == null, value: nextRec[k] })),
    ...(rowRecs.length ? { rowRecords: rowRecs } : {}),
    shown: false,
  };
  d.sessions[d.sessions.length - 1] = s;
  return { data: d, session: s };
}

/* ------------------------------------------------------------------ v2: kinds, labels, energy */

/** Kind of a session (missing = strength). */
export const sessionKind = (s) => s?.kind ?? (isCardioSession(s) ? 'cardio' : 'strength');

/**
 * Display title of a session/workout: custom name, workout name or stored `workoutName`.
 * @returns {{title: string, kindLabel: string, kind: string}}
 */
export function sessionTitle(session, content, state) {
  const w = getWorkout(session?.workoutId, content, state);
  const kind = sessionKind(session) || workoutKind(w);
  const title = w?.name ?? session?.workoutName ?? KIND_LABELS[kind] ?? 'Training';
  return { title, kindLabel: kind === 'custom' ? 'Eigenes Workout' : KIND_LABELS[kind] ?? 'Training', kind };
}

/** Energy estimate for a stored session (uses `session.energy` when present). */
export function energyOf(session, data, content, today = todayISO()) {
  if (session?.energy && typeof session.energy.kcal === 'number') {
    return { kcal: session.energy.kcal, method: session.energy.method, label: energyLabel(session.energy.method) };
  }
  const k = sessionKcal(session, bodyWeightKg(data?.settings), content);
  return { kcal: k.kcal, method: k.method, label: energyLabel(k.method) };
}
/** „vom Display“ for display kcal, else „Schätzung“. */
export const energyLabel = (method) => (method === 'display' ? 'vom Display' : 'Schätzung');

/** Rowing records improved by `session` compared to `history`: [{key, value, first}]. */
export function newRowingRecords(history, session) {
  const prev = rowingRecords(history);
  const next = rowingRecords([...doneSessions(history), { ...session, status: 'done' }]);
  const out = [];
  for (const k of Object.keys(next)) {
    if (next[k] && next[k].sessionId === session.id && (!prev[k] || next[k].value > prev[k].value)) {
      out.push({ key: k, value: next[k].value, first: prev[k] == null });
    }
  }
  return out;
}

/** Human value of a rowing record. */
export function rowRecordValue(key, value) {
  if (value == null) return '';
  if (key === 'distanceM') return formatDistance(value);
  if (key === 'avgWatt') return `${Math.round(value)} W`;
  if (key === 'durationSec') return formatClock(value);
  return String(value);
}

/** 1234 → "1.234 m", 12345 → "12,35 km". */
export function formatDistance(m) {
  if (typeof m !== 'number' || !Number.isFinite(m)) return '–';
  if (m >= 10000) return `${(m / 1000).toFixed(2).replace('.', ',')} km`;
  return `${Math.round(m).toLocaleString('de-DE')} m`;
}

/** 2140 → "2,1 km", 850 → "850 m" (short form for summaries). */
export function formatKm(m) {
  if (typeof m !== 'number' || !Number.isFinite(m) || m <= 0) return '';
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`;
}

/**
 * v4: rowing parts of a strength session for the summary: `[{key: 'warmup'|'finisher', label, minutes, text}]`,
 * e.g. „Aufwärmen 10 Min · 2,1 km“, „Finisher 8 Min“. Empty for cardio sessions or without rowing.
 */
export function rowingPartsSummary(session) {
  const parts = inSessionRowingParts(session);
  const out = [];
  for (const [key, label, sec, log] of [['warmup', 'Aufwärmen', parts.warmupSec, session?.warmupRowing], ['finisher', 'Finisher', parts.finisherSec, session?.finisherRowing]]) {
    if (!(sec > 0)) continue;
    const minutes = Math.max(1, Math.round(sec / 60));
    const km = formatKm(log?.distanceM);
    const kcal = typeof log?.kcalDisplay === 'number' && log.kcalDisplay > 0 ? `${Math.round(log.kcalDisplay)} kcal` : '';
    out.push({ key, label, minutes, text: [`${label} ${minutes} Min`, km, kcal].filter(Boolean).join(' · ') });
  }
  return out;
}

/** Seconds → "m:ss" (or "h:mm:ss"). */
export function formatClock(sec) {
  const t = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Pace label for a rowing log: "2:30 /500 m" or null. */
export function paceLabel(rowing) {
  const p = pacePer500(rowing || {});
  return p == null ? null : `${formatClock(p)} /500 m`;
}

/** Parse "18:30", "18", "18,5" (minutes) or "1:02:03" → seconds; '' → null; invalid → NaN. */
export function parseClock(str) {
  const t = String(str ?? '').trim();
  if (!t) return null;
  if (/^\d+(:\d{1,2}){1,2}$/.test(t)) {
    const parts = t.split(':').map(Number);
    if (parts.slice(1).some((n) => n > 59)) return NaN;
    return parts.reduce((a, n) => a * 60 + n, 0);
  }
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 60) : NaN;
}

/* ------------------------------------------------------------------ v4: voice cue plan (pure, SPEC §15) */

/** Drop a trailing rep number („Anspannen – 2“ → „Anspannen“): the user chose no counting aloud. */
export const withoutCount = (say) => String(say ?? '').replace(/\s*[–-]\s*\d+\s*$/, '');

/**
 * Cue plan of an entry for the voice timer: the shared `exerciseCuePlan` (logic/cues.js) with rep numbers
 * removed from the spoken text.
 */
export function cuePlanFor(entry, exercise, settings) {
  const shared = exerciseCuePlan(entry, exercise, settings);
  // TEMPORARY: breathing phases come from the shared helper once it emits them; until then a local 4-7-8 plan
  if (!shared.some((st) => st.phase === 'inhale') && breathPattern(entry, exercise)) return localBreathPlan(entry, exercise, settings);
  return shared.map((st) => ({ ...st, say: withoutCount(st.say) }));
}

/** 4-7-8 breathing: 4 s in, 7 s hold, 8 s out, 4 rounds. */
export const BREATH_478 = { inhale: 4, hold: 7, exhale: 8, rounds: 4 };

/** Breathing pattern of an entry (`level.breath` / `exercise.breath`, or a breathing exercise by id/name), else null. */
export function breathPattern(entry, exercise) {
  const lvl = exercise?.levels?.[entry?.level ?? 0] ?? exercise?.levels?.[0];
  const b = lvl?.breath ?? exercise?.breath;
  if (b && typeof b === 'object') return { ...BREATH_478, ...b };
  return /breath|atem/i.test(`${exercise?.id ?? ''} ${exercise?.name ?? ''}`) ? { ...BREATH_478 } : null;
}

/**
 * Local cue plan for breathing (same shape as the shared helper): prep, then per round
 * inhale („Einatmen“) → breath-hold („Halten“) → exhale („Ausatmen“); no rep counting aloud.
 */
export function localBreathPlan(entry, exercise, settings) {
  const b = breathPattern(entry, exercise) || BREATH_478;
  const w = exercise?.cueWords || {};
  const lvl = exercise?.levels?.[entry?.level ?? 0] ?? exercise?.levels?.[0] ?? {};
  const sets = Math.max(1, entry?.plannedSets ?? lvl.sets ?? 1);
  const prep = isNum(settings?.prepSeconds) && settings.prepSeconds >= 0 ? settings.prepSeconds : 5;
  const out = [];
  const push = (phase, seconds, say, setIndex, repIndex = null) => out.push({ phase, seconds, say, setIndex, repIndex, side: null });
  for (let s = 0; s < sets; s++) {
    if (prep > 0) push('prep', prep, s === 0 ? `Bereit machen: ${exercise?.name ?? 'Atmung'}. Ganz ruhig.` : `Bereit machen. Satz ${s + 1} von ${sets}`, s);
    for (let r = 0; r < b.rounds; r++) {
      const first = r === 0;
      if (b.inhale > 0) push('inhale', b.inhale, first ? 'Einatmen durch die Nase' : w.inhale || 'Einatmen', s, r);
      if (b.hold > 0) push('breath-hold', b.hold, first ? 'Luft anhalten' : w.breathHold || 'Halten', s, r);
      if (b.exhale > 0) push('exhale', b.exhale, first ? 'Langsam ausatmen' : w.exhale || 'Ausatmen', s, r);
    }
    push('set-done', 0, '', s);
    if (s < sets - 1 && (lvl.rest ?? 0) > 0) push('rest', lvl.rest, 'Pause', s);
  }
  push('exercise-done', 0, 'Übung geschafft', null);
  return out;
}

/**
 * Steps the work <pt-timer> plays for set `setNo` (0-based ordinal): prep + work + relax (no rest – the
 * rest timer and the session handle that). `null` when the set has no timed work (plain reps).
 */
export function timerCuePlan(plan, setNo) {
  const sets = [];
  for (const st of plan || []) if (st && !sets.includes(st.setIndex ?? 0)) sets.push(st.setIndex ?? 0);
  const key = sets[Math.min(Math.max(0, setNo), sets.length - 1)];
  const steps = (plan || []).filter((st) => (st.setIndex ?? 0) === key && st.phase !== 'rest' && st.phase !== 'exercise-done');
  return steps.some((st) => st.phase !== 'prep' && (Number(st.seconds) || 0) > 0) ? steps : null;
}

/** "45 Sekunden", "eine Minute", "eineinhalb Minuten", "2 Minuten 15 Sekunden" (for speech). */
export function secondsPhrase(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n} Sekunden`;
  if (n === 60) return 'eine Minute';
  if (n === 90) return 'eineinhalb Minuten';
  const m = Math.floor(n / 60);
  const r = n % 60;
  const mins = m === 1 ? 'eine Minute' : `${m} Minuten`;
  return r ? `${mins} ${r} Sekunden` : mins;
}

/** Spoken right after a set is finished and a rest follows. */
export function restAnnouncement(dose, rest = dose?.rest) {
  return `${dose?.type === 'hold' ? 'Loslassen. ' : ''}Satz geschafft. Pause, ${secondsPhrase(rest)}`;
}

/** Spoken when the last set of an exercise is done. */
export function exerciseDoneAnnouncement(nextName) {
  return nextName ? `Übung fertig. Nächste Übung: ${nextName}` : 'Übung fertig. Das war die letzte Übung.';
}

/** Spoken when a rest ends and no timer-led set follows (plain reps). */
export const nextSetAnnouncement = (setNo, sets) => (sets > 1 ? `Satz ${setNo} von ${sets}. Los geht’s` : 'Los geht’s');

/** Banner/tense color group of a section for <pt-timer block>. */
export const timerBlock = (section) => (section === 'knee' ? 'knee' : section === 'archery' ? 'archery' : 'neutral');

/** Spoken text for a rowing phase (SPEC §15, voice guidance): "Zügig rudern", "Locker rudern", "Ausrudern", drills by label. */
export function rowPhaseSay(phase, content, session) {
  // technique drills carry their own spoken text (row-warmup-10: „Nur Arme, Beine bleiben lang“ …)
  if (phase?.say) return phase.set === 1 && phase.sets > 1 ? `Technik: ${phase.say}` : phase.say;
  const lab = rowPhaseLabel(phase, content, session);
  if (lab.big === 'Locker ausrudern') return 'Ausrudern';
  return lab.big;
}

/* ------------------------------------------------------------------ v5.3: context-aware big CTA (pure) */

/**
 * State of the big bottom button of an exercise screen (SPEC §18.2). Pure – the session view feeds the facts.
 * v5.6.1: `painPending` (red pain without a decision) comes first – the button then only points to the choices.
 * Order: rowing part → done/finish → rest → timer (start/pause/resume) → manual „Satz fertig“.
 * The button never skips an unfinished exercise (that is the small „Übung überspringen“ link).
 * @param {{allDone?: boolean, hasNext?: boolean, resting?: boolean, timerLed?: boolean,
 *   timerState?: 'idle'|'running'|'paused'|'done'|null, rowEntry?: boolean, rowDone?: boolean, painPending?: boolean}} f
 * @returns {{key: 'pain'|'row-done'|'next'|'finish'|'skip-rest'|'start'|'pause'|'resume'|'set-done', label: string}}
 */
export function ctaState(f = {}) {
  if (f.painPending) return { key: 'pain', label: 'Bitte erst wählen' };
  if (f.rowEntry) {
    if (!f.rowDone) return { key: 'row-done', label: 'Gerudert ✓' };
    return f.hasNext ? { key: 'next', label: 'Weiter' } : { key: 'finish', label: 'Zum Abschluss' };
  }
  if (f.allDone) return f.hasNext ? { key: 'next', label: 'Nächste Übung' } : { key: 'finish', label: 'Zum Abschluss' };
  if (f.resting) return { key: 'skip-rest', label: 'Pause überspringen' };
  if (f.timerLed) {
    if (f.timerState === 'running') return { key: 'pause', label: 'Anhalten' };
    if (f.timerState === 'paused') return { key: 'resume', label: 'Weiter' };
    return { key: 'start', label: 'Satz starten' };
  }
  return { key: 'set-done', label: 'Satz fertig' };
}

/* ------------------------------------------------------------------ v5.4: Tempo-Coach default (pure) */

/**
 * Does this rep entry run with the Tempo-Coach (voice counts the tempo, the set is ticked automatically)?
 * v5.4 (SPEC §19.1): on by default for every rep exercise with a `tempo`, in every section. „Lieber selbst zählen“
 * stores `entry.manualTempo = true` (manual „Satz fertig“ for that exercise). Older sessions: knee entries used
 * `manualTempo`, others `tempoCoach: true` – a stored `tempoCoach: true` always means the coach was chosen last.
 * @param {{type?: string, tempo?: string|null}} dose @param {{manualTempo?: boolean, tempoCoach?: boolean}|null} [entry]
 */
export function tempoCoachActive(dose, entry) {
  if (!dose?.tempo || dose.type === 'hold' || dose.type === 'timed') return false;
  return !(entry?.manualTempo === true && entry?.tempoCoach !== true);
}

/* ------------------------------------------------------------------ v5.3: rowing without a timer (pure) */

const ROW_WORD = { easy: 'locker', moderate: 'gleichmäßig', vigorous: 'zügig' };
const fmtPart = (sec) => (sec % 60 === 0 ? `${sec / 60} Min.` : sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} Min.` : `${sec} s`);
const range = (r, unit) => (Array.isArray(r) ? `${unit} ${r[0]}–${r[1]}` : '');

/**
 * Goal + instruction text of one rowing entry (no timer, SPEC §18.5): `{title, detail[], seconds, spm, rpe}`.
 * „10 Min. locker rudern, Schlagzahl 18–22“; intervals as „6 × (1 Min. zügig / 1 Min. locker)“ with targets.
 */
export function rowingBrief(entry, exercise) {
  const lvl = exercise?.levels?.[entry?.level ?? 0] ?? exercise?.levels?.[0] ?? {};
  const spm = Array.isArray(lvl.targetSpm) ? `, Schlagzahl ${lvl.targetSpm[0]}–${lvl.targetSpm[1]}` : '';
  const rpe = Array.isArray(lvl.targetRpe) ? `RPE ${lvl.targetRpe[0]}–${lvl.targetRpe[1]}` : '';
  const word = ROW_WORD[lvl.intensity] ?? 'locker';
  if (Array.isArray(lvl.phases) && lvl.phases.length) {
    const sec = lvl.phases.reduce((a, x) => a + (x.seconds || 0), 0);
    const last = lvl.phases.at(-1);
    const tech = lvl.phases.slice(0, -1);
    const techSec = tech.reduce((a, x) => a + (x.seconds || 0), 0);
    const detail = tech.length
      ? [`${fmtPart(techSec)} Technik: ${tech.map((x) => x.label).join(' → ')}`, `dann ${fmtPart(last.seconds)} ${word} rudern${spm}`]
      : lvl.phases.map((x) => `${x.label} – ${fmtPart(x.seconds)}`);
    return { title: `${fmtPart(sec)} ${word} rudern${spm}`, detail, seconds: sec, spm: range(lvl.targetSpm, 'SPM'), rpe };
  }
  const sets = Math.max(1, entry?.plannedSets ?? lvl.sets ?? 1);
  const secs = entry?.override?.seconds ?? lvl.seconds ?? 60;
  if (sets > 1) {
    const rest = lvl.rest ?? 0;
    const total = sets * secs + (sets - 1) * rest;
    const restTxt = rest > 0 ? ` / ${fmtPart(rest)} ${lvl.restActive ? 'locker' : 'Pause'}` : '';
    return {
      title: `${sets} × (${fmtPart(secs)} ${word}${restTxt})${spm}`,
      detail: [`Zusammen ca. ${fmtPart(Math.round(total / 60) * 60)}${rpe ? ` · ${rpe}` : ''}`, rest > 0 && lvl.restActive ? 'In den Erholungsphasen ganz locker weiterrudern.' : ''].filter(Boolean),
      seconds: total, spm: range(lvl.targetSpm, 'SPM'), rpe,
    };
  }
  return { title: `${fmtPart(secs)} ${word} rudern${spm}`, detail: rpe ? [`Anstrengung ${rpe}`] : [], seconds: secs, spm: range(lvl.targetSpm, 'SPM'), rpe };
}

/**
 * Write the rowed minutes into the rowing entries (no timer): the planned phases are scaled to `durationSec` and
 * logged via applyRowingLog (sets with seconds, skipped when 0). Mutates + returns the session.
 * @param {any} session @param {number[]} indexes entry indexes of the rowing part @param {number} durationSec
 */
export function applyRowedDuration(session, indexes, durationSec, content, at = new Date().toISOString()) {
  const keep = new Set(indexes);
  const masked = { exercises: (session.exercises || []).map((e, i) => (keep.has(i) ? { ...e, skipped: false } : { skipped: true })) };
  const phases = rowingPhasesOf(masked, content);
  const planned = phases.reduce((a, p) => a + p.seconds, 0);
  const f = planned > 0 ? Math.max(0, durationSec) / planned : 0;
  return applyRowingLog(session, phases, phases.map((p) => Math.round(p.seconds * f)), content, at);
}

/** Cue (tone/vibration group) for a rowing phase. */
export const rowPhaseCue = (phase) => (phase?.kind === 'rest' || phase?.intensity === 'easy' ? 'relax' : 'tense');

/* ------------------------------------------------------------------ v2: rowing timer (pure) */

/** Index of the main rowing entry (section `cardio`), or -1. */
export const mainCardioIndex = (session) => (session?.exercises || []).findIndex((e) => e.section === 'cardio');

/** Big German label + sub label for a rowing phase. */
export function rowPhaseLabel(phase, content, session) {
  const ex = exOf(content, phase?.exerciseId);
  const entry = session?.exercises?.[phase?.entryIndex];
  const lvl = ex?.levels?.[entry?.level ?? 0];
  const isDrill = Array.isArray(lvl?.phases) && lvl.phases.length > 0;
  let big;
  if (isDrill) big = phase.label;
  else if (phase.kind === 'rest') big = phase.label === 'Pause' ? 'Pause' : 'Locker rudern';
  else if (entry?.section === 'cooldown') big = 'Locker ausrudern';
  else if (entry?.finisher && phase.kind === 'work') big = 'Zügig rudern'; // v4 finisher intervals: fast / easy
  else if (phase.intensity === 'vigorous') big = 'Zügig rudern';
  else if (phase.intensity === 'easy') big = 'Locker rudern';
  else big = 'Gleichmäßig rudern';
  let sub = ex?.name ?? '';
  if (!isDrill && phase.sets > 1) sub += phase.kind === 'rest' ? ` · Erholung ${phase.set}/${phase.sets - 1}` : ` · Intervall ${phase.set}/${phase.sets}`;
  if (isDrill) sub += ` · Schritt ${phase.set}/${phase.sets}`;
  return { big, sub, intensity: phase.intensity ?? 'moderate', intensityLabel: INTENSITY_LABELS[phase.intensity] ?? '' };
}

/** Fresh timer state. */
export const newRowTimer = () => ({ idx: 0, accMs: 0, runAt: null, log: [], done: false });

/** Elapsed ms in the current phase. */
export const rowPhaseElapsed = (t, now) => (t.accMs || 0) + (t.runAt != null ? now - t.runAt : 0);

/**
 * Advance the timer to `now`, crossing phase boundaries (mutates `t`).
 * @returns {number[]} indexes of phases completed by this tick
 */
export function rowingTick(t, phases, now) {
  const crossed = [];
  if (t.done) return crossed;
  let el = rowPhaseElapsed(t, now);
  while (t.idx < phases.length && el >= phases[t.idx].seconds * 1000) {
    el -= phases[t.idx].seconds * 1000;
    t.log[t.idx] = phases[t.idx].seconds;
    crossed.push(t.idx);
    t.idx++;
  }
  if (t.idx >= phases.length) { t.done = true; t.runAt = null; t.accMs = 0; }
  else if (crossed.length) { t.accMs = el; if (t.runAt != null) t.runAt = now; }
  return crossed;
}

export function rowingStart(t, now) { if (!t.done && t.runAt == null) t.runAt = now; return t; }
export function rowingPause(t, now) { if (t.runAt != null) { t.accMs = rowPhaseElapsed(t, now); t.runAt = null; } return t; }

/** End the current phase early (logs the seconds actually rowed). */
export function rowingSkip(t, phases, now) {
  if (t.done) return t;
  t.log[t.idx] = Math.min(phases[t.idx]?.seconds ?? 0, Math.round(rowPhaseElapsed(t, now) / 1000));
  t.idx++;
  t.accMs = 0;
  if (t.idx >= phases.length) { t.done = true; t.runAt = null; } else if (t.runAt != null) t.runAt = now;
  return t;
}

/** Jump to the cool-down (first phase of a `cooldown` entry after the current one); else finish. */
export function rowingJumpToCooldown(t, phases, session, now) {
  if (t.done) return t;
  const target = phases.findIndex((p, i) => i > t.idx && session?.exercises?.[p.entryIndex]?.section === 'cooldown');
  const curIsCool = session?.exercises?.[phases[t.idx]?.entryIndex]?.section === 'cooldown';
  if (curIsCool) return t;
  t.log[t.idx] = Math.min(phases[t.idx]?.seconds ?? 0, Math.round(rowPhaseElapsed(t, now) / 1000));
  const end = target < 0 ? phases.length : target;
  for (let i = t.idx + 1; i < end; i++) t.log[i] = 0;
  t.idx = end;
  t.accMs = 0;
  if (t.idx >= phases.length) { t.done = true; t.runAt = null; } else if (t.runAt != null) t.runAt = now;
  return t;
}

/** {phaseRemaining, totalRemaining, rowed} in seconds. */
export function rowingTimes(t, phases, now) {
  const el = t.done ? 0 : rowPhaseElapsed(t, now) / 1000;
  const cur = phases[t.idx];
  const phaseRemaining = cur ? Math.max(0, cur.seconds - el) : 0;
  let later = 0;
  for (let i = t.idx + 1; i < phases.length; i++) later += phases[i].seconds;
  const logged = (t.log || []).reduce((a, n) => a + (n || 0), 0);
  return { phaseRemaining, totalRemaining: phaseRemaining + later, rowed: logged + (cur ? Math.min(el, cur.seconds) : 0) };
}

/**
 * Write the rowed seconds from the timer log into the session entries (mutates + returns session):
 * drills → one set with the summed seconds, otherwise one set per work phase; rest phases add nothing.
 * Entries without any rowed second are marked skipped.
 */
export function applyRowingLog(session, phases, log, content, at = new Date().toISOString()) {
  const per = new Map();
  phases.forEach((p, i) => {
    if (!per.has(p.entryIndex)) per.set(p.entryIndex, []);
    per.get(p.entryIndex).push({ p, sec: Math.max(0, Math.round(log?.[i] || 0)) });
  });
  for (const [idx, list] of per) {
    const e = session.exercises[idx];
    if (!e) continue;
    const ex = exOf(content, e.exerciseId);
    const lvl = ex?.levels?.[e.level ?? 0];
    const drill = Array.isArray(lvl?.phases) && lvl.phases.length > 0;
    const work = list.filter((x) => x.p.kind === 'work');
    e.sets = [];
    if (drill) {
      const sec = work.reduce((a, x) => a + x.sec, 0);
      if (sec > 0) e.sets.push({ done: true, seconds: sec, band: null, at });
    } else {
      for (const x of work) {
        const i = x.p.set - 1;
        while (e.sets.length < i) e.sets.push({ done: false });
        e.sets[i] = x.sec > 0 ? { done: true, seconds: x.sec, band: null, at } : { done: false };
      }
      while (e.sets.length && !e.sets.at(-1)?.done) e.sets.pop();
    }
    e.skipped = !e.sets.some((x) => x.done);
  }
  return session;
}

/** Seconds rowed according to the log (incl. active rest). */
export const rowedSecondsFromLog = (log) => Math.round((log || []).reduce((a, n) => a + (n || 0), 0));

/** Pre-check choice „Lockerer & kürzer“ for rowing: main entry one level lower or ~40 % shorter. */
export function applyLighterCardio(session, content) {
  for (const e of session.exercises || []) {
    if (e.section !== 'cardio') continue;
    const ex = exOf(content, e.exerciseId);
    if ((e.level ?? 0) > 0 && ex) {
      e.level -= 1;
      e.plannedSets = ex.levels[e.level]?.sets ?? e.plannedSets;
    } else {
      const lvl = ex?.levels?.[e.level ?? 0] ?? {};
      if ((e.plannedSets ?? lvl.sets ?? 1) > 1) e.plannedSets = Math.max(1, Math.round((e.plannedSets ?? lvl.sets) * 0.6));
      else e.override = { ...(e.override || {}), seconds: Math.max(60, Math.round(((lvl.seconds ?? 600) * 0.6) / 60) * 60) };
    }
    e.lighter = true;
  }
  session.mode = 'light';
  return session;
}

/** Live traffic light of the running entry (pain during + sharp pain) for the in-session warning. */
export { entryPainLight as rowingPainLight } from '../logic/traffic-light.js';

/** Default answers of a check (pre/post/next day); post-op sessions add redness + fever. */
export function withPostOpFlags(draft, postOp) {
  if (!postOp) return draft;
  return { redness: false, fever: false, ...draft };
}

const recKey = (r) => `${r.exerciseId}|${r.action}|${r.toLevel}|${r.toExerciseId ?? ''}`;

/**
 * Next-day check-in: stores `nextDay`, final light, merges updated recommendations (decided ones are
 * kept), +XP.nextDayCheckIn, new badges. Pure.
 * @returns {{data: any, session: Session, result: {traffic: string, reasons: string[]}, xpGained: number, badges: string[]}|null}
 */
export function applyNextDay(data, sessionId, nextDay, content, { now = new Date(), xp = true } = {}) {
  const d = clone(data);
  const idx = d.sessions.findIndex((s) => s.id === sessionId);
  if (idx < 0) return null;
  const s = d.sessions[idx];
  const history = doneSessions(d.sessions.slice(0, idx));
  s.nextDay = { ...nextDay, at: now.toISOString() };
  const res = finalizeWithNextDay(s, s.nextDay, d.settings, history);
  s.traffic = { ...(s.traffic || {}), final: res.traffic, reasons: res.reasons };
  const fresh = recommendLevels(s, history, d.state, content, d.settings, { today: todayISO(now) });
  const old = s.recommendations || [];
  const decided = old.filter((r) => r.status && r.status !== 'pending');
  const merged = decided.slice();
  for (const r of fresh) {
    if (decided.some((o) => recKey(o) === recKey(r))) continue;
    merged.push(r);
  }
  s.recommendations = merged;
  let xpGained = xp ? XP.nextDayCheckIn : 0;
  d.state.xp = (d.state.xp || 0) + xpGained;
  if (d.state.nextDayReminder?.sessionId === s.id) d.state.nextDayReminder = null;
  const badges = evaluateBadges(d, content?.badges || [], { today: todayISO(now) });
  for (const id of badges) d.state.badges = { ...(d.state.badges || {}), [id]: now.toISOString() };
  d.state.xp += badges.length * XP.badge;
  xpGained += badges.length * XP.badge;
  return { data: d, session: s, result: { traffic: res.traffic, reasons: res.reasons }, xpGained, badges };
}

/**
 * One next-day check-in for several sessions of the same training day (strength + rowing): `applyNextDay`
 * for each id (XP for the check-in only once). Pure.
 * @returns {{data: any, sessions: Session[], result: {traffic: string, reasons: string[]}, xpGained: number, badges: string[]}|null}
 */
export function applyNextDayGroup(data, sessionIds, nextDay, content, { now = new Date() } = {}) {
  let d = data;
  const out = [];
  let xpGained = 0;
  const badges = [];
  let traffic = 'green';
  const reasons = [];
  for (const id of sessionIds || []) {
    const r = applyNextDay(d, id, nextDay, content, { now, xp: out.length === 0 });
    if (!r) continue;
    d = r.data;
    out.push(r.session);
    xpGained += r.xpGained;
    badges.push(...r.badges);
    traffic = worst(traffic, r.result.traffic);
    for (const x of r.result.reasons) if (!reasons.includes(x)) reasons.push(x);
  }
  if (!out.length) return null;
  return { data: d, sessions: out.map((s) => d.sessions.find((x) => x.id === s.id) || s), result: { traffic, reasons }, xpGained, badges };
}

/** Accept (→ applyRecommendation) or dismiss recommendation `index` of a stored session. Pure. */
export function decideRecommendation(data, sessionId, index, accept) {
  const d = clone(data);
  const s = d.sessions.find((x) => x.id === sessionId);
  const rec = s?.recommendations?.[index];
  if (!rec || rec.status !== 'pending') return d;
  if (accept) d.state = applyRecommendation(d.state, rec);
  rec.status = accept ? 'accepted' : 'dismissed';
  return d;
}

/** Recommendations worth showing (no informational `hold`), consult first; with original indexes. */
export function visibleRecommendations(session) {
  const list = (session?.recommendations || []).map((rec, index) => ({ rec, index })).filter(({ rec }) => rec.action !== 'hold');
  return list.sort((a, b) => (a.rec.action === 'consult' ? -1 : 0) - (b.rec.action === 'consult' ? -1 : 0));
}

/** German title parts for a recommendation. */
export function recText(rec, content) {
  const ex = exOf(content, rec.exerciseId);
  const name = ex?.name ?? rec.exerciseId ?? '';
  const target = rec.toExerciseId ? exOf(content, rec.toExerciseId) : null;
  switch (rec.action) {
    case 'consult': return { title: 'Ärztlich abklären', levels: '', icon: 'consult' };
    case 'reduce': return { title: name, levels: 'Umfang −30–50 %', icon: 'regress' };
    case 'progress':
      return target ? { title: name, levels: `→ ${target.name}`, icon: 'progress' } : { title: name, levels: `Stufe ${rec.fromLevel + 1} → ${rec.toLevel + 1}`, icon: 'progress' };
    case 'regress':
      return target ? { title: name, levels: `→ ${target.name}`, icon: 'regress' } : { title: name, levels: `Stufe ${rec.fromLevel + 1} → ${rec.toLevel + 1}`, icon: 'regress' };
    default: return { title: name, levels: '', icon: 'progress' };
  }
}

/** Level progress around an XP gain. */
export function levelChange(xpBefore, xpAfter) {
  const a = levelFor(xpBefore), b = levelFor(xpAfter);
  return { before: a, after: b, up: b.index > a.index };
}

/** "38 Min" / "45 s" */
export function formatMinutes(sec) {
  if (sec < 60) return { value: String(sec), unit: 's' };
  return { value: String(Math.round(sec / 60)), unit: 'Min' };
}

/** Human value of a record. */
export function recordValue(key, value, settings) {
  if (!value) return '';
  if (key === 'longestHold') return `${value.seconds} s`;
  if (key === 'mostReps') return `${value.reps} Wdh.`;
  if (key === 'strongestBand') return (settings?.bands || []).find((b) => b.id === value.band)?.label ?? value.band;
  return '';
}

export const bandInfo = (settings, id) => (settings?.bands || []).find((b) => b.id === id) || (id ? { id, label: id, color: '#8892A0' } : null);

/** Local day helper for tests / views. */
export const sessionDay = (s) => dayOf(s);
export const isoDay = (d) => toISODate(d);

const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
const CONSULT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v9M12 17.5v.5"/></svg>';

/**
 * Recommendation cards (.rec) for a stored session – Annehmen/Ablehnen buttons carry
 * data-act="rec-accept|rec-dismiss" and data-i (index into session.recommendations).
 * @returns {import('../render.js').SafeHtml}
 */
export function recCardsHtml(session, content) {
  const list = visibleRecommendations(session);
  if (!list.length) {
    const holds = (session?.recommendations || []).filter((r) => r.action === 'hold').length;
    return html`<section class="card card--tight"><p class="mb-0"><strong>Alles bleibt, wie es ist.</strong> <span class="muted">${holds ? `${holds} ${holds === 1 ? 'Übung' : 'Übungen'}: Stufe halten – Qualität sammeln.` : 'Keine Änderung nötig.'}</span></p></section>`;
  }
  return html`${list.map(({ rec, index }) => {
    const t = recText(rec, content);
    const consult = rec.action === 'consult';
    const cls = consult ? 'rec--consult stop-card' : t.icon === 'regress' ? 'rec--regress' : '';
    const status = rec.status === 'pending'
      ? (consult
        ? html`<div class="btn-row"><button type="button" class="btn btn--primary" data-act="rec-accept" data-i="${index}">Verstanden</button></div>`
        : html`<div class="btn-row"><button type="button" class="btn btn--outline" data-act="rec-dismiss" data-i="${index}">Ablehnen</button><button type="button" class="btn btn--primary" data-act="rec-accept" data-i="${index}">Annehmen</button></div>`)
      : html`<p class="ses-rec-status mb-0 ${rec.status === 'accepted' ? 'is-accepted' : ''}">${rec.status === 'accepted' ? (consult ? '✓ Zur Kenntnis genommen' : '✓ Übernommen') : 'Abgelehnt – Stufe bleibt'}</p>`;
    return html`<section class="card rec ${cls}" data-rec="${index}">
      <div class="rec__head"><span class="rec__arrow">${raw(consult ? CONSULT_ICON : ARROW)}</span>
        <div><div class="rec__title">${t.title}${t.levels ? html`: <span class="rec__levels">${t.levels}</span>` : ''}</div>
        <div class="rec__reason">${rec.reason}</div></div></div>
      ${consult ? html`<p class="ses-consult mb-0">Bitte Knie-Training pausieren und ärztlich bzw. physiotherapeutisch abklären lassen. Oberkörper-Training ist weiterhin möglich – du entscheidest.</p>` : ''}
      ${status}
    </section>`;
  })}`;
}

/* ------------------------------------------------------------------ DOM helpers (browser only) */

/** Toast in the shared region (created on demand). kind: success | gold | accent | '' */
export function toast(text, { icon = '✓', kind = 'success', ms = 2400, action = null } = {}) {
  if (typeof document === 'undefined') return;
  let region = document.querySelector('.toast-region');
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  const el = document.createElement('div');
  el.className = `toast${kind ? ` toast--${kind}` : ''}`;
  const i = document.createElement('span'); i.className = 'toast__icon'; i.textContent = icon;
  const t = document.createElement('span'); t.className = 'toast__text'; t.textContent = text;
  el.append(i, t);
  if (action?.label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast__action ses-toast-action';
    b.textContent = action.label;
    b.addEventListener('click', () => { try { action.onClick?.(); } finally { el.remove(); } });
    el.appendChild(b);
  }
  region.appendChild(el);
  while (region.children.length > 2) region.firstElementChild.remove();
  setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, ms);
}

/** Open a <dialog> built from markup; resolves with the clicked [data-value] (or null). */
export function openDialog(markup, { className = 'sheet', onOpen } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = className;
    dlg.innerHTML = markup;
    document.body.appendChild(dlg);
    let value = null;
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-value]');
      if (b && dlg.contains(b)) { value = b.dataset.value; dlg.close(); return; }
      if (e.target === dlg) dlg.close(); // backdrop
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(value); });
    dlg.showModal();
    onOpen?.(dlg);
  });
}

const STYLE_ID = 'ses-styles';
const CSS = `
.ses-top{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:var(--s-3);margin:calc(-1*var(--s-4)) calc(-1*var(--s-4)) var(--s-2);padding:calc(var(--s-2) + var(--safe-top)) var(--s-4) var(--s-2);background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.ses-top__title{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;line-height:1.2}
.ses-top__title .eyebrow{margin:0}
.ses-top__title strong{font-size:var(--fs-md);font-variant-numeric:tabular-nums}
.ses-top__title .ses-top__eyebrow{font-size:15px;font-weight:var(--fw-semibold);color:var(--muted);letter-spacing:0;text-transform:none}
.ses-top__title strong.ses-top__ex{font-size:clamp(20px,5.6vw,24px);font-weight:var(--fw-black,700);line-height:1.15;letter-spacing:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-variant-numeric:normal;hyphens:auto;-webkit-hyphens:auto}
.ses-top__row{display:flex;align-items:center;gap:6px;min-width:0;margin-bottom:2px}
.ses-top__row .ses-top__eyebrow{min-width:0}
.ses-top__side{flex:none;padding:1px 10px;border-radius:999px;font-size:16px;font-weight:var(--fw-bold);background:var(--primary-soft);color:var(--primary-ink);white-space:nowrap}
.ses-top__side--left{background:var(--accent-soft);color:var(--accent-ink)}
.ses-top .btn--icon{width:var(--tap);height:var(--tap);border-radius:50%;background:var(--surface);box-shadow:var(--shadow-1)}
.ses-top .btn--icon svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round}
.ses-xp{transition:transform .2s var(--ease)}
.ses-xp.is-bump{transform:scale(1.06)}
.session-progress>.is-neutral.is-done{background:var(--block-neutral)}
.session-progress>.is-neutral.is-current{background:color-mix(in srgb,var(--block-neutral) 45%,var(--surface-2))}
.session-progress>.ses-gap{margin-left:5px}
.session-progress>.is-skipped{background:repeating-linear-gradient(90deg,var(--border) 0 3px,transparent 3px 6px)}
.ses-fig{margin:calc(-1*var(--s-2)) calc(-1*var(--s-2)) var(--s-3);border-radius:var(--radius-sm);background:var(--surface-2);overflow:hidden;display:grid;place-items:center;min-height:160px}
.ses-fig pt-figure{display:block;width:100%;max-width:330px}
.ses-fig--compact{min-height:0}
.ses-fig--compact pt-figure{max-width:none;max-height:28vh}
.ses-howto{margin:0 0 var(--s-3)}
.ses-howto__short{font-size:19px;line-height:1.4;font-weight:var(--fw-semibold);color:var(--text);margin:0 0 var(--s-3)}
.ses-steps{gap:var(--s-3)}
.ses-steps>li{font-size:20px;line-height:1.4;color:var(--text);font-weight:var(--fw-medium)}
.ses-steps>li::before{width:32px;height:32px;font-size:18px}
.ses-more{margin:0 0 var(--s-3)}
.ses-more>summary{font-size:18px}
.ses-more .stack{font-size:17px;line-height:1.45}
.ses-setup-list{margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:var(--s-2)}
.ses-feel{color:var(--text);font-weight:var(--fw-medium)}
.ses-setup{font-size:17px;line-height:1.4;margin:0 0 var(--s-2);color:var(--text)}
.ses-ex .card__title{font-size:var(--fs-xl);margin:0;line-height:1.15}
.ses-note{color:var(--muted);font-size:16px;margin:var(--s-1) 0 0}
.ses-meta .chip{font-size:15px;min-height:36px}
body.is-session .block-header{font-size:15px}
.ses-dose .dose__label{font-size:15px}
.ses-dose .dose__value{font-size:clamp(32px,9vw,40px)}
.ses-ovw{min-height:48px;min-width:48px;font-size:16px}
.ses-meta{display:flex;flex-wrap:wrap;gap:var(--s-2);margin-top:var(--s-3)}
.ses-dose{position:relative}
.ses-dose .dose{margin-bottom:var(--s-4)}
.ses-edit{position:absolute;right:-10px;top:-20px;width:48px;height:48px;border-radius:50%;display:grid;place-items:center;background:var(--surface);box-shadow:var(--shadow-1);color:var(--muted)}
.ses-edit svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.ses-sets{position:relative}
.ses-sets .set-check{width:72px;height:72px;font-size:var(--fs-xl);touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.ses-sides{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px var(--s-2);margin:0}
.ses-sides__one{display:inline-flex;align-items:center;gap:var(--s-2)}
.ses-sides .pt-timer__side{margin:0}
.ses-sides small{font-size:20px;font-weight:var(--fw-bold)}
.ses-hint{text-align:center;font-size:16px;color:var(--muted);margin:var(--s-3) 0 0}
.ses-timer .ses-hint{font-size:16px}
.ses-setno{text-align:center;font-size:24px;font-weight:var(--fw-black,700);color:var(--text);margin:0 0 var(--s-3);font-variant-numeric:tabular-nums}
pt-timer[data-ses-onerep] .pt-timer__meta{display:none}
.ses-bigdone{display:flex;align-items:center;justify-content:center;gap:var(--s-3);width:100%;min-height:128px;font-size:clamp(26px,7.5vw,34px);font-weight:var(--fw-black,700);border-radius:var(--radius);touch-action:manipulation}
.ses-bigdone svg{width:36px;height:36px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
.ses-link{display:block;margin:var(--s-3) auto 0;min-height:48px;padding:0 var(--s-4);background:transparent;border:0;color:var(--muted);font-size:16px;font-weight:var(--fw-semibold);text-decoration:underline;text-underline-offset:3px}
.ses-pain-same{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-2);margin:0 0 var(--s-3)}
.ses-pain-same .btn{min-height:52px;font-size:17px;font-weight:var(--fw-bold)}
.ses-pain-same span{font-size:16px;color:var(--muted)}
.ses-savewarn .btn{min-height:52px}
.ses-float{position:absolute;pointer-events:none;transform:translate(-50%,0);animation:ses-float 900ms var(--ease) forwards;font-size:var(--fs-md);white-space:nowrap;z-index:5}
@keyframes ses-float{0%{opacity:0;transform:translate(-50%,6px)}20%{opacity:1;transform:translate(-50%,-4px)}100%{opacity:0;transform:translate(-50%,-24px)}}
.ses-rest{border:2px solid color-mix(in srgb,var(--accent) 35%,transparent);animation:view-in .25s var(--ease) both}
.ses-rest .eyebrow{text-align:center;font-size:20px;font-weight:var(--fw-bold);letter-spacing:0;text-transform:none;color:var(--text)}
.ses-timer{scroll-margin-top:calc(var(--safe-top,0px) + 100px);scroll-margin-bottom:110px}
.ses-timer pt-timer{--pt-timer-size:min(58vw,230px)}
.ses-rest pt-timer{--pt-timer-size:min(52vw,200px)}
.ses-done{display:flex;align-items:center;gap:var(--s-3);padding:var(--s-3) var(--s-4);border-radius:var(--radius);background:var(--green-soft);color:var(--green-ink);font-weight:var(--fw-bold);font-size:var(--fs-lg);animation:view-in .25s var(--ease) both}
.ses-done__icon{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--green);color:var(--on-primary);font-size:20px;flex:none}
.ses-sharp{margin-top:var(--s-3);min-height:56px}
.ses-sharp[aria-pressed="true"]{background:var(--red);color:var(--on-primary)}
.ses-pain-stop{scroll-margin-top:calc(var(--safe-top,0px) + 100px)}
.ses-pain-stop .card__title{font-size:var(--fs-xl);margin:var(--s-3) 0 var(--s-1)}
.ses-pain-stop p{font-size:17px}
.ses-pain-stop .btn{white-space:normal;line-height:1.25;padding-top:8px;padding-bottom:8px;font-size:18px}
.ses-pain-stop .btn--outline{background:var(--surface)}
.ses-pain-stop .btn--ghost{color:var(--text)}
.ses-pain-chosen{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);font-size:16px}
.ses-painmore>summary{min-height:52px;font-size:17px}
.ses-cta>.ses-cta__main.is-held{background:var(--surface-2);color:var(--text);box-shadow:inset 0 0 0 2px var(--stop)}
.ses-shake{animation:ses-shake .45s ease-in-out}
@keyframes ses-shake{20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}
/* ready for the next step: a steady ring instead of a looping pulse */
.ses-pulse{box-shadow:0 0 0 3px var(--bg),0 0 0 6px color-mix(in srgb,var(--primary) 45%,transparent)}
.ses-cta{display:flex;gap:var(--s-2)}
.ses-cta>.btn{flex:1 1 0;min-height:60px}
.ses-cta>.btn--prev{flex:0 0 auto;width:72px;padding:0}
.ses-cta svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.ses-check{display:flex;flex-direction:column;gap:2px}
.ses-check .check-row{min-height:56px}
.ses-intro{padding:var(--s-4)}
.ses-intro .hero__title{margin-bottom:var(--s-1);font-size:var(--fs-xl);line-height:1.15}
.ses-intro .hero__eyebrow{margin-bottom:2px}
.ses-intro .ses-intro__desc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ses-intro .hero__split{margin-top:var(--s-2)}
.ses-rowopt{padding:var(--s-2) var(--s-4)}
.ses-rowopt .switch-row{min-height:52px}
.ses-rowopt__hint{font-size:14px}
.ses-big-q.ses-pre-q{font-size:var(--fs-xl);margin:var(--s-3) 0 var(--s-2)}
.ses-intro .hero__meta{margin-bottom:var(--s-2)}
.ses-intro .hero__split{margin:var(--s-2) 0 0}
.ses-intro .ses-intro__desc{margin:0 0 var(--s-2)}
.ses-choices{display:flex;flex-direction:column;gap:var(--s-2);margin-top:var(--s-4)}
.ses-choices .btn{min-height:60px;justify-content:flex-start;gap:var(--s-3);text-align:left}
.ses-choices .btn small{display:block;font-weight:var(--fw-semibold);opacity:.85;font-size:14px}
.ses-reasons{list-style:disc !important;margin:var(--s-3) 0;padding-left:1.2em !important;display:flex;flex-direction:column;gap:var(--s-1)}
.ses-consult{padding:var(--s-3);border-radius:var(--radius-sm);background:var(--surface);font-weight:var(--fw-semibold)}
.ses-summary .target{margin-top:var(--s-2)}
.ses-summary .target-face{width:min(76vw,290px)}
.ses-records{display:flex;flex-wrap:wrap;gap:var(--s-2)}
.ses-badges{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:var(--s-3)}
.ses-levelup{display:flex;align-items:center;gap:var(--s-3);margin-top:var(--s-3);padding:var(--s-3);border-radius:var(--radius-sm);background:var(--gold-soft);color:var(--gold-ink);font-weight:var(--fw-bold)}
.ses-rec-status{font-size:var(--fs-sm);font-weight:var(--fw-bold);color:var(--muted)}
.ses-rec-status.is-accepted{color:var(--green-ink)}
.rec .btn-row .btn{min-height:48px}
.ses-band-pick{display:flex;flex-wrap:wrap;gap:var(--s-2)}
.ses-band-pick .chip{min-height:48px;padding:var(--s-2) var(--s-3)}
.ses-adj{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);padding:var(--s-2) 0}
.ses-overview .list-item{min-height:56px}
.ses-overview .is-cur .list-item__title{color:var(--primary-ink)}
.ses-big-q{font-size:var(--fs-2xl);font-weight:var(--fw-black);letter-spacing:-.01em;line-height:1.1;margin:var(--s-2) 0 var(--s-1)}
.ses-field{display:flex;flex-direction:column;gap:var(--s-2)}
.ses-field .field__label{font-weight:var(--fw-bold)}
.ses-nd-result{text-align:center}
.ses-nd-result .traffic{margin:0 auto}
.row-timer{--c:var(--primary);--c-soft:var(--primary-soft);--c-ink:var(--primary-ink);text-align:center;border:2px solid color-mix(in srgb,var(--c) 40%,transparent);background:linear-gradient(180deg,var(--c-soft),var(--surface) 70%);transition:border-color .4s var(--ease),background .4s var(--ease)}
.row-timer--easy{--c:var(--green);--c-soft:var(--green-soft);--c-ink:var(--green-ink)}
.row-timer--vigorous{--c:var(--accent);--c-soft:var(--accent-soft);--c-ink:var(--accent-ink)}
.row-timer--done{--c:var(--gold);--c-soft:var(--gold-soft);--c-ink:var(--gold-ink)}
.row-timer .eyebrow{margin:0;color:var(--c-ink)}
.row-phase{font-size:clamp(30px,9vw,42px);font-weight:var(--fw-black);letter-spacing:-.015em;line-height:1.05;margin:var(--s-2) 0 var(--s-1);color:var(--c-ink)}
.row-phase.is-new{animation:view-in .3s var(--ease) both}
.row-sub{color:var(--muted);font-size:16px;margin:0}
.row-targets{display:flex;flex-wrap:wrap;justify-content:center;gap:var(--s-2);margin:var(--s-3) 0 var(--s-2)}
.row-int{background:var(--c);color:var(--surface);border-color:transparent}
.row-clock{font-size:var(--fs-timer);font-weight:var(--fw-black);font-variant-numeric:tabular-nums;letter-spacing:-.02em;line-height:1;margin:var(--s-2) 0;color:var(--text)}
.row-bar{height:10px;border-radius:999px;background:color-mix(in srgb,var(--c) 18%,var(--surface-2));overflow:hidden}
.row-bar>span{display:block;height:100%;width:0;background:var(--c);border-radius:inherit;transition:width .25s linear}
.row-total{display:flex;justify-content:space-between;gap:var(--s-2);font-size:16px;color:var(--muted);margin:var(--s-2) 0 0;font-variant-numeric:tabular-nums}
.row-total strong{color:var(--text)}
.row-next{display:flex;align-items:center;gap:var(--s-2);justify-content:center;margin:var(--s-3) 0 0;padding:var(--s-2) var(--s-3);border-radius:var(--radius-sm);background:var(--surface);font-size:16px;font-weight:var(--fw-semibold)}
.row-next i{width:10px;height:10px;border-radius:50%;flex:none;background:var(--primary)}
.row-next i.is-easy{background:var(--green)}.row-next i.is-vigorous{background:var(--accent)}
.row-ctrl{display:flex;gap:var(--s-2);margin-top:var(--s-4)}
.row-ctrl .btn{flex:1 1 0;min-height:60px}
.row-ctrl .row-play{flex:2 1 0}
.row-stopline{display:flex;align-items:center;gap:var(--s-2);font-size:var(--fs-sm);font-weight:var(--fw-semibold);color:var(--red-ink);background:var(--red-soft);border-radius:var(--radius-sm);padding:var(--s-2) var(--s-3);margin:0}
.row-form .input{font-variant-numeric:tabular-nums;font-size:var(--fs-lg)}
.row-form .grid-2{gap:var(--s-3)}
.row-form .field{margin-bottom:0}
.ses-err{color:var(--red-ink);font-size:14px;font-weight:var(--fw-semibold)}
.row-form .field__hint{font-size:15px}
.row-pace{display:flex;align-items:baseline;justify-content:space-between;gap:var(--s-2);padding:var(--s-3);border-radius:var(--radius-sm);background:var(--primary-soft);color:var(--primary-ink);font-weight:var(--fw-bold)}
.row-pace strong{font-size:var(--fs-xl);font-variant-numeric:tabular-nums}
.ses-hero-icon{font-size:56px;line-height:1;display:block;margin-bottom:var(--s-2)}
.ses-postop{border-left:4px solid var(--stop);padding:var(--s-2) var(--s-3);background:var(--stop-soft);border-radius:var(--radius-sm);font-size:15px;margin:var(--s-3) 0 var(--s-2)}
.ses-doctor .card__title{font-size:var(--fs-xl)}
.ses-doctor .ses-doctor__icon{font-size:40px;line-height:1}
/* v5.3: context-aware CTA, secondary timer controls, rowing card */
.ses-cta>.ses-cta__main{flex:1 1 0;min-height:72px;font-size:clamp(20px,5.6vw,24px);font-weight:var(--fw-black,700);touch-action:manipulation}
.ses-timer pt-timer .pt-timer__controls,.ses-timer pt-timer .pt-timer__secondary,.ses-rest pt-timer .pt-timer__controls,.ses-rest pt-timer .pt-timer__secondary{display:none}
.ses-tctl{margin-top:var(--s-2)}
.ses-tctl summary{min-height:48px;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:15px;font-weight:var(--fw-semibold);cursor:pointer}
.ses-tctl__row{display:flex;gap:var(--s-2);justify-content:center}
.ses-tctl__row .btn{min-height:48px;flex:1 1 0}
.ses-skip{display:block;margin:var(--s-2) auto 0;min-height:48px}
.row-card__title{font-size:clamp(24px,6.6vw,30px);line-height:1.2;margin:var(--s-1) 0 var(--s-2)}
.row-card__detail{margin:0 0 var(--s-2);padding-left:1.2em;font-size:16px}
.row-done-toggle{display:flex;align-items:center;gap:var(--s-3);width:100%;min-height:60px;font-size:20px;font-weight:var(--fw-bold);justify-content:center}
.row-done-toggle[aria-pressed="true"]{background:var(--green-soft,#E3F4E8);color:var(--green-ink,#1D6B35);border-color:currentColor}
.row-done-box{flex:none;width:28px;height:28px;border-radius:8px;border:2.5px solid currentColor;display:grid;place-items:center}
.row-done-toggle[aria-pressed="true"] .row-done-box{background:currentColor}
.row-done-toggle[aria-pressed="true"] .row-done-box::after{content:"";width:12px;height:7px;border-left:3px solid var(--surface);border-bottom:3px solid var(--surface);transform:translateY(-2px) rotate(-45deg)}
.row-done-toggle svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;flex:none}
.row-min{display:flex;align-items:center;gap:var(--s-2)}
.row-min .btn{min-width:56px;min-height:52px;font-size:22px}
.row-min .input{text-align:center;font-size:var(--fs-xl);font-variant-numeric:tabular-nums;max-width:110px}
@media (prefers-reduced-motion: reduce){.ses-float,.ses-pulse,.ses-shake,.row-phase.is-new{animation:none}}
`;

export function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.appendChild(st);
}
