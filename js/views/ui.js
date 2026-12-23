// Shared helpers for the WP-Views screens (not a route). Pure helpers are Node-testable;
// DOM helpers (toast, confirmDialog, openSheet) only touch `document` when called.
import { html, raw } from '../render.js';
import { parseISODate } from '../util/date.js';
import { showLayer } from '../util/layers.js';
import { EQUIPMENT_INFO } from '../logic/equipment.js';
import { pendingNextDay as pendingNextDayGroup } from '../logic/next-day.js';
import { defaults as storeDefaults } from '../store.js';

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

export const BLOCK_LABEL = { warmup: 'Aufwärmen', knee: 'Knie', archery: 'Bogen', cooldown: 'Abschluss', cardio: 'Rudern' };
export const BLOCK_LONG = { warmup: 'Aufwärmen', knee: 'Knie-Block', archery: 'Bogen-/Rücken-Block', cooldown: 'Cool-down', cardio: 'Rudern' };
/** Equipment labels (v5: base + optional ids from logic/equipment.js). */
export const EQUIPMENT_LABEL = Object.fromEntries(Object.entries(EQUIPMENT_INFO).map(([id, v]) => [id, v.label]));
/** v2 workout/session kinds (SPEC §12.2). Missing kind = strength. */
export const KIND_LABEL = { strength: 'Krafttraining', short: 'Kurztraining', cardio: 'Rudern', custom: 'Eigenes Workout' };
/** Rowing intensity labels (capitalised for chips; logic/cardio.js INTENSITY_LABELS are lower-case). */
export const INTENSITY_LABEL = { easy: 'Locker', moderate: 'Gleichmäßig', vigorous: 'Zügig' };
/** @param {{kind?: string}|null|undefined} x workout or session */
export const kindOf = (x) => x?.kind ?? 'strength';
export const TRAFFIC_SHORT = { green: 'Grün', yellow: 'Gelb', red: 'Rot', stop: 'Stopp' };
export const TRAFFIC_LONG = {
  green: 'Grün – passt', yellow: 'Gelb – halten', red: 'Rot – zurück', stop: 'Stopp – ärztlich abklären',
};
export const SIDE_LABEL = {
  both: 'beidseitig', left: 'nur links (OP-Knie)', right: 'nur rechts', alternate: 'abwechselnd', perSide: 'je Seite',
};

/* ------------------------------------------------------------------ */
/* Icons (stroke, currentColor)                                        */
/* ------------------------------------------------------------------ */

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${extra}>${d}</svg>`;
export const ICON = {
  play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>'),
  clock: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M10 2h4"/>'),
  list: svg('<path d="M4 12h16M4 6h16M4 18h10"/>'),
  chev: '<svg class="list-item__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  back: svg('<path d="M15 6l-6 6 6 6"/>'),
  left: svg('<path d="M15 6l-6 6 6 6"/>'),
  right: svg('<path d="M9 6l6 6-6 6"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  download: svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  upload: svg('<path d="M12 15V3M7 8l5-5 5 5M5 21h14"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  calendar: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8.5 3v4M15.5 3v4"/>'),
  target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'),
  bag: svg('<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>'),
  shield: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
  swap: svg('<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'),
  refresh: svg('<path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/>'),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  minus: svg('<path d="M6 12h12"/>'),
  plus: svg('<path d="M6 12h12M12 6v12"/>'),
  knee: svg('<path d="M9 3v7l-2 5 3 6M15 3v6l1 5-2 7"/>'),
  bow: svg('<path d="M6 3c8 3 8 15 0 18M6 3v18M3 12h16M16 9l3 3-3 3"/>'),
  row: svg('<circle cx="6" cy="6" r="2"/><path d="M7 8l3 5h5M3 19h18M10 13l-3 6M15 13l3-6 3-1"/>'),
  chart: svg('<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.2-4 4-6 7.5-6s6.3 2 7.5 6"/>'),
  heart: svg('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>'),
  bolt: svg('<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>'),
  puzzle: svg('<path d="M10 4h4v3a1.5 1.5 0 0 0 3 0V4h3v6h-3a1.5 1.5 0 0 0 0 3h3v7h-6v-3a1.5 1.5 0 0 0-3 0v3H4v-7h3a1.5 1.5 0 0 0 0-3H4V4z"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  sparkle: svg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'),
  // v5.6 polish: line icons that replace decorative emoji in chrome (same 24px grid, stroke via CSS)
  leaf: svg('<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l7-7"/>'),
  balance: svg('<circle cx="12" cy="5" r="2"/><path d="M12 7v7M5 10l7 1 7-1M12 14l-3 5M12 14l3 5M4 21h16"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  save: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  speaker: svg('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  timer: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4M10 2h4M18.5 6.5l1.5-1.5"/>'),
  repeat: svg('<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>'),
  band: svg('<path d="M3 12c3-6 6 6 9 0s6 6 9 0"/>'),
  ruler: svg('<path d="M3 16.5L16.5 3 21 7.5 7.5 21z"/><path d="M7 12.5l2 2M10 9.5l2 2M13 6.5l2 2"/>'),
  empty: svg('<path d="M5 12h14"/>'),
};

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

/** @param {any} settings @param {string|null|undefined} id */
export function bandInfo(settings, id) {
  if (!id) return null;
  const b = (settings?.bands || []).find((x) => x.id === id);
  return b || { id, label: id, color: 'var(--muted)', kind: 'theraband' };
}

/**
 * Dose line for a level, e.g. "3 × 10 × 10 s", "2 × 12 je Seite", "3 × 45 s".
 * @param {any} ex exercise  @param {any} lvl level
 */
export function doseText(ex, lvl) {
  if (!lvl) return '';
  const parts = [String(lvl.sets ?? 1)];
  if (ex?.type === 'timed' || (lvl.seconds && !lvl.reps)) parts.push(`${lvl.seconds ?? 0} s`);
  else {
    if (lvl.reps != null) parts.push(String(lvl.reps));
    if (lvl.hold) parts.push(`${lvl.hold} s`);
  }
  let s = parts.join(' × ');
  if (ex?.side === 'perSide') s += ' je Seite';
  return s;
}

/** Workout items with sections in session order. @param {any} w */
export function workoutItems(w) {
  if (!w) return [];
  return [
    ...(w.warmup || []).map((it) => ({ ...it, section: 'warmup' })),
    ...(w.blocks || []).flatMap((b) => (b.items || []).map((it) => ({ ...it, section: b.id }))),
    ...(w.cooldown || []).map((it) => ({ ...it, section: 'cooldown' })),
  ];
}

/** Count of exercises per section. @param {any} w @returns {{warmup:number, knee:number, archery:number, cooldown:number, total:number}} */
export function workoutSplit(w) {
  const c = { warmup: 0, knee: 0, archery: 0, cooldown: 0, total: 0 };
  for (const it of workoutItems(w)) { c[it.section] = (c[it.section] || 0) + 1; c.total += 1; }
  return c;
}

/** "A" | "B" | "C" letter of a workout inside its phase (fallback: last char of the name). */
export function workoutLetter(w, phases) {
  const ph = (phases || []).find((p) => p.id === w?.phaseId);
  if (ph) for (const k of ['A', 'B', 'C']) if (ph.workouts?.[k] === w.id) return k;
  const m = String(w?.name || '').match(/([A-Z])\s*$/);
  return m ? m[1] : '•';
}

/**
 * Heute banner: the latest session of the most recent training day whose next-day check-in is due right
 * now, else null. Delegates to logic/next-day.js `pendingNextDay` (same source as #/folgetag), so the
 * banner shows exactly when the check-in page has something to ask (all sessions of that day).
 * @param {any[]} sessions @param {Date} [now]
 */
export function pendingNextDay(sessions, now = new Date()) {
  const p = pendingNextDayGroup(sessions, now);
  return p?.due ? p.session : null;
}

/** "8–15" → [8, 15]; "2–5" → [2, 5]; "25–60 (einfach) / 100–135" → [25, 60]; "12" → [12, 12]. */
export function parsePriceRange(str) {
  const m = String(str ?? '').match(/(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?/);
  if (!m) return null;
  const a = Number(m[1].replace(',', '.'));
  const b = m[2] != null ? Number(m[2].replace(',', '.')) : a;
  return [a, b];
}

/** Sum price ranges of items. @param {{priceEur?: string}[]} items @returns {[number, number]} */
export function budgetSum(items) {
  let lo = 0, hi = 0;
  for (const it of items || []) {
    const r = parsePriceRange(it?.priceEur);
    if (r) { lo += r[0]; hi += r[1]; }
  }
  return [lo, hi];
}

export const PRIORITY_ORDER = ['muss', 'sinnvoll', 'nice'];
export const PRIORITY_LABEL = { muss: 'Muss', sinnvoll: 'Sinnvoll', nice: 'Nice-to-have' };
/** Normalise free-form priorities ("Nice to have", "MUSS") to muss|sinnvoll|nice. */
export function normPriority(p) {
  const s = String(p ?? '').toLowerCase();
  if (s.startsWith('mus')) return 'muss';
  if (s.startsWith('sinn')) return 'sinnvoll';
  if (s.startsWith('nice') || s.startsWith('opt')) return 'nice';
  return 'sinnvoll';
}

/** Equipment items from a raw equipment.json (object with items/equipment or bare array). */
export function equipmentItems(eq) {
  if (Array.isArray(eq)) return eq;
  if (eq && Array.isArray(eq.items)) return eq.items;
  if (eq && Array.isArray(eq.equipment)) return eq.equipment;
  return [];
}

/**
 * German number format: 1 decimal by default, comma separator, no trailing ",0" when `trim`.
 * @param {number|null|undefined} n @param {number} [digits] @param {{trim?: boolean, sign?: boolean}} [o]
 */
export function fmtNum(n, digits = 1, { trim = false, sign = false } = {}) {
  if (n == null || !Number.isFinite(Number(n))) return '–';
  const v = Number(n);
  let s = v.toFixed(digits);
  if (trim && digits > 0) s = s.replace(/\.?0+$/, '');
  s = s.replace('.', ',');
  if (sign && v > 0) s = '+' + s;
  return s;
}

/** Integer with German thousands separator: 12345 → "12.345". */
export function fmtInt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '–';
  return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Distance in m → "850 m" / "12,4 km". */
export function fmtDistance(m) {
  m = Number(m);
  if (!Number.isFinite(m) || m <= 0) return '0 m';
  return m < 1000 ? `${Math.round(m)} m` : `${fmtNum(m / 1000, 1, { trim: true })} km`;
}

/**
 * Award newly earned badges on a data draft (mutates): state.badges[id] = now, +XP.badge each.
 * @param {any} d data draft @param {any[]} badgeDefs @param {(data: any, defs: any[], o: any) => string[]} evaluate
 * @param {{today: string, now?: Date, xpPerBadge?: number}} o
 * @returns {string[]} new badge ids
 */
export function awardBadges(d, badgeDefs, evaluate, { today, now = new Date(), xpPerBadge = 15 }) {
  const ids = evaluate(d, badgeDefs || [], { today });
  for (const id of ids) d.state.badges = { ...(d.state.badges || {}), [id]: now.toISOString() };
  d.state.xp = (d.state.xp || 0) + ids.length * xpPerBadge;
  return ids;
}

/** Greeting by local hour. @param {Date} [now] */
export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

/** German month title "Oktober 2026" for "YYYY-MM". */
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export function monthTitle(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  if (!Number.isFinite(y) || !(m >= 1 && m <= 12)) return '–';
  return `${MONTHS[m - 1]} ${y}`;
}
/** Shift "YYYY-MM" by n months. */
export function shiftMonth(ym, n) {
  const [y, m] = String(ym).split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "Sa., 31.10." short date. */
export function shortDate(iso) {
  const WD = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
  if (!iso) return '–';
  const d = parseISODate(String(iso));
  if (Number.isNaN(d.getTime())) return '–';
  return `${WD[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

/**
 * Seconds → value/unit pair for stat tiles, consistent with fmtDuration():
 * < 1 min „45 s“, < 1 h „21 min“, ≥ 1 h „1 h 05 min“ (value „1 h 05“, unit „min“).
 */
export function humanSeconds(sec) {
  const n = Number(sec);
  const s = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  if (s < 60) return { value: String(s), unit: 's' };
  const totalMin = Math.round(s / 60);
  if (totalMin < 60) return { value: String(totalMin), unit: 'min' };
  return { value: `${Math.floor(totalMin / 60)} h ${String(totalMin % 60).padStart(2, '0')}`, unit: 'min' };
}

/**
 * Duration text used across the app: < 1 min „45 s“, < 1 h „21 min“, ≥ 1 h „1 h 05 min“; junk → „–“.
 * @param {number|null|undefined} sec @param {{seconds?: boolean}} [o] seconds=false → „< 1 min“ instead of „45 s“
 */
export function fmtDuration(sec, { seconds = true } = {}) {
  const n = Number(sec);
  if (sec == null || sec === '' || !Number.isFinite(n) || n < 0) return '–';
  const s = Math.round(n);
  if (s < 60) return seconds ? `${s} s` : (s ? '< 1 min' : '0 min');
  const h = humanSeconds(s);
  return `${h.value} ${h.unit}`;
}

/** Minutes → „21 min“ / „1 h 05 min“ (junk → „–“). */
export const fmtMinutes = (min) => (min == null || !Number.isFinite(Number(min)) ? '–' : fmtDuration(Number(min) * 60, { seconds: false }));

/**
 * Display guard for template interpolation: null/undefined/NaN/Infinity/'' and stringified junk
 * („NaN“, „undefined“, „null“, „Invalid Date“) render as „–“ (or `fallback`). Numbers are rounded to `digits`
 * and use the German decimal comma.
 * @param {unknown} v @param {{fallback?: string, digits?: number}} [o]
 */
export function show(v, { fallback = '–', digits } = {}) {
  if (v == null || v === '' || v === false) return fallback;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return fallback;
    return digits != null ? fmtNum(v, digits, { trim: true }) : String(v).replace('.', ',');
  }
  const s = String(v);
  if (/^(NaN|undefined|null|Infinity|-Infinity|Invalid Date|\[object \w+\])$/.test(s.trim())) return fallback;
  if (/NaN|undefined|Invalid Date/.test(s)) return fallback;
  return s;
}

/** Finite number or `fallback` (default null). */
export const num = (v, fallback = null) => {
  if (v == null || v === '' || typeof v === 'boolean') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** "YYYY-MM-DD" that is a real calendar day. */
export function isISODay(v) {
  if (typeof v !== 'string' || !ISO_DAY.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
/** Parsable timestamp string. */
export const isValidTs = (v) => (typeof v === 'string' || typeof v === 'number') && v !== '' && !Number.isNaN(new Date(v).getTime());

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const objs = (v) => arr(v).filter(isObj);

function safeCheck(c) {
  if (!isObj(c)) return null;
  const out = { ...c };
  for (const k of ['pain', 'swelling', 'stiffness', 'rpe']) if (k in out) out[k] = num(out[k]);
  return out;
}

function safeRowing(r) {
  if (!isObj(r)) return null;
  const out = {};
  for (const [k, v] of Object.entries(r)) { const n = num(v); if (n != null && n >= 0) out[k] = n; }
  return out;
}

function safeItems(v) { return objs(v).filter((it) => typeof it.exerciseId === 'string' && it.exerciseId); }

/** One session made safe for rendering (null when it cannot be placed in time). */
export function safeSession(s, i = 0) {
  if (!isObj(s) || !isValidTs(s.startedAt)) return null;
  const traffic = isObj(s.traffic) ? s.traffic : {};
  const LIGHTS = ['green', 'yellow', 'red', 'stop'];
  return {
    ...s,
    id: typeof s.id === 'string' && s.id ? s.id : `s-${i}`,
    workoutId: typeof s.workoutId === 'string' ? s.workoutId : '',
    status: ['active', 'done', 'aborted'].includes(s.status) ? s.status : 'aborted',
    endedAt: isValidTs(s.endedAt) ? s.endedAt : null,
    kind: ['strength', 'short', 'cardio', 'custom', 'relief', 'balance'].includes(s.kind) ? s.kind : undefined,
    pre: safeCheck(s.pre), post: safeCheck(s.post), nextDay: safeCheck(s.nextDay),
    exercises: objs(s.exercises).filter((e) => typeof e.exerciseId === 'string').map((e) => ({
      ...e,
      level: num(e.level, 0),
      painDuring: num(e.painDuring), rpe: num(e.rpe),
      sets: objs(e.sets).map((x) => ({ ...x, reps: num(x.reps), hold: num(x.hold), seconds: num(x.seconds) })),
    })),
    traffic: {
      provisional: LIGHTS.includes(traffic.provisional) ? traffic.provisional : null,
      final: LIGHTS.includes(traffic.final) ? traffic.final : null,
      reasons: arr(traffic.reasons).filter((r) => typeof r === 'string'),
    },
    recommendations: objs(s.recommendations).filter((r) => typeof r.action === 'string'),
    rowing: s.rowing == null ? s.rowing : safeRowing(s.rowing),
    warmupRowing: s.warmupRowing == null ? s.warmupRowing : safeRowing(s.warmupRowing),
    finisherRowing: s.finisherRowing == null ? s.finisherRowing : safeRowing(s.finisherRowing),
    xpEarned: num(s.xpEarned, 0),
  };
}

function safeCustom(c) {
  if (!isObj(c) || typeof c.id !== 'string' || !c.id) return null;
  return {
    ...c,
    name: typeof c.name === 'string' && c.name.trim() ? c.name : 'Eigenes Workout',
    warmup: safeItems(c.warmup), cooldown: safeItems(c.cooldown),
    blocks: objs(c.blocks).map((b) => ({ ...b, items: safeItems(b.items) })),
    updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : '',
    createdAt: typeof c.createdAt === 'string' ? c.createdAt : '',
  };
}

const safeCache = new WeakMap();
/**
 * Read-only, render-safe view of the store data: junk sessions (null, missing/invalid start date) are dropped,
 * arrays/objects/numbers that views and logic rely on are guaranteed, missing settings fall back to the defaults.
 * NEVER write the result back – mutate via store.update() as before. Memoised per data object.
 * @param {any} data
 */
export function safeData(data) {
  if (isObj(data) && safeCache.has(data)) return safeCache.get(data);
  const def = storeDefaults();
  const src = isObj(data) ? data : {};
  const s0 = isObj(src.settings) ? src.settings : {};
  const settings = { ...def.settings, ...s0 };
  for (const [k, v] of Object.entries(def.settings)) {
    if (v === null) continue;
    if (typeof v === 'number') settings[k] = num(s0[k], v);
    else if (typeof v === 'boolean') settings[k] = typeof s0[k] === 'boolean' ? s0[k] : v;
    else if (typeof v === 'string' && typeof s0[k] !== 'string') settings[k] = v;
    else if (Array.isArray(v) && !Array.isArray(s0[k])) settings[k] = v;
    else if (isObj(v) && !isObj(s0[k])) settings[k] = v;
  }
  settings.bands = objs(settings.bands).filter((b) => typeof b.id === 'string');
  if (!settings.bands.length) settings.bands = def.settings.bands;
  settings.bands = settings.bands.map((b) => ({ ...b, label: typeof b.label === 'string' ? b.label : b.id, color: typeof b.color === 'string' ? b.color : 'var(--muted)', kind: b.kind === 'loop' ? 'loop' : 'theraband' }));
  const pt = isObj(settings.painThresholds) ? settings.painThresholds : {};
  settings.painThresholds = Object.fromEntries(Object.entries(def.settings.painThresholds).map(([k, v]) => [k, num(pt[k], v)]));
  if (settings.weeklyGoal < 1 || settings.weeklyGoal > 14) settings.weeklyGoal = def.settings.weeklyGoal;
  if (settings.cardioGoalPerWeek < 0 || settings.cardioGoalPerWeek > 14) settings.cardioGoalPerWeek = def.settings.cardioGoalPerWeek;
  settings.surgeryDate = isISODay(s0.surgeryDate) ? s0.surgeryDate : null;
  if (!isISODay(settings.prehabStart)) settings.prehabStart = def.settings.prehabStart;
  if (!isISODay(settings.surgeryDateSuggested)) settings.surgeryDateSuggested = null;
  settings.lastBackupAt = isValidTs(s0.lastBackupAt) ? s0.lastBackupAt : null;
  settings.ownedEquipment = arr(s0.ownedEquipment).filter((x) => typeof x === 'string');
  settings.profile = { ...(isObj(s0.profile) ? s0.profile : {}), weightKg: num(isObj(s0.profile) ? s0.profile.weightKg : null) };
  settings.restDefault = num(s0.restDefault);

  const st0 = isObj(src.state) ? src.state : {};
  const state = { ...def.state, ...st0 };
  state.phaseId = typeof st0.phaseId === 'string' && st0.phaseId ? st0.phaseId : def.state.phaseId;
  state.nextWorkoutId = typeof st0.nextWorkoutId === 'string' && st0.nextWorkoutId ? st0.nextWorkoutId : def.state.nextWorkoutId;
  state.xp = Math.max(0, num(st0.xp, 0));
  state.badges = Object.fromEntries(Object.entries(isObj(st0.badges) ? st0.badges : {}).filter(([, v]) => isValidTs(v)));
  state.exerciseLevels = Object.fromEntries(Object.entries(isObj(st0.exerciseLevels) ? st0.exerciseLevels : {})
    .filter(([, v]) => Number.isInteger(v) && v >= 0));
  state.exitCriteriaDone = isObj(st0.exitCriteriaDone) ? st0.exitCriteriaDone : {};
  state.exerciseToggles = isObj(st0.exerciseToggles) ? st0.exerciseToggles : {};
  state.records = isObj(st0.records) ? st0.records : def.state.records;
  state.phaseHistory = objs(st0.phaseHistory);
  state.customWorkouts = arr(st0.customWorkouts).map(safeCustom).filter(Boolean);
  state.activeSession = st0.activeSession ? safeSession(st0.activeSession) : null;
  if (state.activeSession && state.activeSession.status !== 'active') state.activeSession = { ...state.activeSession, status: 'active' };
  state.postOpClearance = isObj(st0.postOpClearance) ? st0.postOpClearance : null;
  state.postOpEndClearance = isObj(st0.postOpEndClearance) ? st0.postOpEndClearance : null;

  const sessions = arr(src.sessions).map((x, i) => safeSession(x, i)).filter(Boolean);
  const out = { ...src, settings, state, sessions };
  if (isObj(data)) safeCache.set(data, out);
  return out;
}

/** Session duration in minutes (rounded) or null. */
export function sessionMinutes(s) {
  if (!s?.startedAt || !s?.endedAt) return null;
  const m = Math.round((new Date(s.endedAt) - new Date(s.startedAt)) / 60000);
  return Number.isFinite(m) && m > 0 ? m : null;
}

/* ------------------------------------------------------------------ */
/* Markup helpers                                                      */
/* ------------------------------------------------------------------ */

/** Traffic pill (symbol + text). */
export function trafficPill(light, { long = false, lg = false } = {}) {
  if (!light) return html`<span class="chip chip--sm chip--outline">offen</span>`;
  return html`<span class="traffic traffic--${light}${lg ? ' traffic--lg' : ''}">${long ? TRAFFIC_LONG[light] : TRAFFIC_SHORT[light]}</span>`;
}

/** Band chip. */
export function bandChip(settings, id, { sm = true } = {}) {
  const b = bandInfo(settings, id);
  if (!b) return '';
  return html`<span class="chip chip--band${sm ? ' chip--sm' : ''}" style="--band:${b.color}"><i class="chip__swatch"></i>${b.label}</span>`;
}

const GEAR = svg('<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>');
/** Settings (hidden where the navigation rail has its own entry). */
export const gearLink = () => html`<a class="gear" href="#/mehr" aria-label="Einstellungen">${raw(GEAR)}</a>`;

const UNIT_RULES = { sessionsCount: 'n', weekSessions: 'n', rowingDistance: 'km', totalHoldSeconds: 'min', cardioCount: 'n' };
const RULE_ICON = { phaseCompleted: 'flag', checkedWeek: 'check', personalRecord: 'up', comeback: 'repeat', customWorkout: 'list' };
/** Badge as a flat pin: the number that was reached, or a line icon. */
export function badgeFace(b) {
  const r = b?.rule ?? {};
  const n = Number(r.n);
  const u = UNIT_RULES[r.type];
  if (u && Number.isFinite(n)) return html`<span class="pin__num">${u === 'km' ? n / 1000 : u === 'min' ? n / 60 : n}</span>${u === 'n' ? '' : html`<span class="pin__unit">${u}</span>`}`;
  return raw(ICON[RULE_ICON[r.type]] ?? ICON.target);
}
/** @param {any} b badge definition @param {{locked?: boolean, hint?: string}} [o] */
export const badgeTile = (b, { locked = false, hint = '' } = {}) => html`<li class="badge-tile ${locked ? 'is-locked' : 'is-unlocked'}"><span class="pin${b?.rule?.type?.startsWith('rowing') || b?.rule?.type === 'cardioCount' ? ' pin--blue' : ''}" aria-hidden="true">${badgeFace(b)}</span>
  <span class="badge-tile__name">${b.name}</span><span class="badge-tile__hint">${hint}</span></li>`;

/** Page header with optional back link. */
export function pageHeader({ title, sub = '', back = null, backLabel = 'Zurück', actions = '' }) {
  return html`<header class="page-header${back ? ' page-header--back' : ''}">
    ${back ? html`<a class="tr-icon" href="${back}" aria-label="${backLabel}">${raw(ICON.back)}</a>` : ''}
    <div class="grow"><h1 class="page-header__title${String(title).length > 22 ? ' is-long' : ''}">${title}</h1>${sub ? html`<p class="page-header__sub">${sub}</p>` : ''}</div>
    ${actions ? html`<div class="page-header__actions">${actions}</div>` : ''}
  </header>`;
}

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

/** Apply settings.fontScale (e.g. 1, 1.125, 1.25) to <html>. */
export function applyFontScale(settings) {
  if (typeof document === 'undefined') return;
  const f = Number(settings?.fontScale) || 1;
  document.documentElement.style.fontSize = f === 1 ? '' : `${Math.round(f * 100)}%`;
}

/**
 * Short message. `action` adds one button (e.g. „Rückgängig“).
 * @param {string} text @param {{kind?: 'success'|'gold'|'accent', ms?: number, action?: {label: string, onClick?: () => void}|null}} [o]
 */
export function toast(text, { kind = 'success', ms = 2600, action = null } = {}) {
  if (typeof document === 'undefined') return;
  let region = document.querySelector('.toast-region');
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  const el = document.createElement('div');
  el.className = `toast toast--${kind || 'success'}`;
  el.innerHTML = String(html`<span class="toast__text">${text}</span>`);
  if (action?.label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast__action';
    b.textContent = action.label;
    b.addEventListener('click', () => { try { action.onClick?.(); } finally { el.remove(); } });
    el.appendChild(b);
  }
  region.appendChild(el);
  while (region.children.length > 2) region.firstElementChild.remove();
  setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, ms);
}

/**
 * Promise-based confirm modal.
 * @param {{title: string, text?: string, confirm?: string, cancel?: string, danger?: boolean}} o
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title, text = '', confirm = 'OK', cancel = 'Abbrechen', danger = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal modal--center';
    dlg.innerHTML = String(html`
      <h2 class="modal__title">${title}</h2>
      ${text ? html`<p class="muted">${text}</p>` : ''}
      <div class="modal__actions">
        <button class="btn ${danger ? 'btn--danger' : 'btn--primary'} btn--block" value="ok" data-act="ok">${confirm}</button>
        <button class="btn btn--outline btn--block" data-act="cancel">${cancel}</button>
      </div>`);
    document.body.appendChild(dlg);
    let result = false;
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) { result = b.dataset.act === 'ok'; dlg.close(); }
      else if (e.target === dlg) dlg.close();
    });
    showLayer(dlg, () => resolve(result));
  });
}

/**
 * Bottom sheet dialog. Returns the dialog; it removes itself on close.
 * @param {string|import('../render.js').SafeHtml} content
 * @param {{onClose?: () => void, label?: string}} [o]
 */
export function openSheet(content, { onClose, label = '' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  if (label) dlg.setAttribute('aria-label', label);
  dlg.innerHTML = `<div class="sheet__handle"></div>${String(content)}`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  showLayer(dlg, onClose);
  dlg.scrollTop = 0; // the browser scrolls to the first button otherwise
  return dlg;
}


/**
 * Static single-pose thumbnail markup for an exercise (uses only the <pt-figure> contract
 * attributes: poses, props, band, mirror, static). Shows the "working" (last) keyframe.
 */
export function figureThumb(ex) {
  const f = ex?.figure;
  if (!f?.poses?.length) return html`<span class="thumb-empty" aria-hidden="true">${raw(ICON.target)}</span>`;
  const pose = f.poses[f.poses.length - 1];
  return html`<pt-figure static poses="${JSON.stringify([pose])}" props="${JSON.stringify(f.props || [])}" ${f.band ? html`band="${JSON.stringify(f.band)}"` : ''} ${f.mirror ? 'mirror' : ''} aria-label="${ex.name}"></pt-figure>`;
}
