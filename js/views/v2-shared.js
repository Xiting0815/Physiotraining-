// Shared helpers for the v2 screens (Eigene Workouts, Auswertung, Rudern in Verlauf/Übungen).
// Not a route. Pure helpers are Node-testable; DOM helpers only touch `document` when called.
// Labels and badge awarding delegate to ui.js; only v2-specific helpers live here.
import { html, raw } from '../render.js';
import { BLOCK_LABEL, EQUIPMENT_LABEL, toast, awardBadges as uiAwardBadges } from './ui.js';
import { confetti } from '../components/celebrate.js';
import { exerciseAvailable } from '../logic/progression.js';
import { evaluateBadges, XP } from '../logic/motivation.js';
import { isCardioSession } from '../logic/stats.js';

/* ------------------------------------------------------------------ */
/* Labels & formatting                                                 */
/* ------------------------------------------------------------------ */

/** Equipment label (labels live in ui.js, incl. „Rudergerät“). */
export const equipLabel = (id) => EQUIPMENT_LABEL[id] ?? id;
/** Block label incl. cardio („Rudern“). */
export const blockLabel = (b) => BLOCK_LABEL[b] ?? b;

/** German number format (`1.234,5`). */
export function fmtNum(n, digits = 0) {
  if (n == null || !Number.isFinite(Number(n))) return '–';
  return Number(n).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** Metres → „4,25 km“ (or „850 m“ below 1 km). */
export function fmtDistance(m) {
  if (m == null || !Number.isFinite(m)) return '–';
  return m >= 1000 ? `${fmtNum(m / 1000, m >= 100000 ? 0 : 2)} km` : `${fmtNum(m)} m`;
}
/** Seconds → „m:ss“. */
export function fmtClock(sec) {
  if (sec == null || !Number.isFinite(sec)) return '–';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
/** Pace seconds per 500 m → „2:05 /500 m“. */
export const fmtPace = (sec) => (sec == null ? '–' : `${fmtClock(sec)} /500 m`);

/** Session kind for filters: 'cardio' | 'short' | 'custom' | 'strength'. */
export function sessionKind(s) {
  if (isCardioSession(s)) return 'cardio';
  if (['short', 'custom', 'relief', 'balance'].includes(s?.kind)) return s.kind;
  return 'strength';
}

export const KCAL_METHOD_LABEL = { display: 'Anzeige Rudergerät', watt: 'aus Watt berechnet', met: 'MET-Schätzung' };

/* ------------------------------------------------------------------ */
/* Availability (phase / post-op)                                      */
/* ------------------------------------------------------------------ */

/**
 * Availability info of an exercise for the current state (for chips/badges).
 * kind: 'cardio-only' (rowing in builder), 'phase' (phaseMin above current), 'off' (user disabled),
 * 'blocked' (post-op phase, not allowed), 'enabled' (post-op allowed by user toggle), 'postop-later'
 * (prehab now, paused after surgery), 'ok'.
 * @returns {{kind: string, text: string, tone: 'warn'|'stop'|'info'|'ok'}}
 */
export function availability(ex, state, phases) {
  const phase = (phases || []).find((p) => p.id === state?.phaseId) ?? (phases || [])[0];
  const order = (id) => (phases || []).find((p) => p.id === id)?.order ?? null;
  const t = state?.exerciseToggles?.[ex?.id];
  if (t === false) return { kind: 'off', text: 'Von dir deaktiviert', tone: 'stop' };
  if (phase?.kind === 'postop') {
    if (ex?.postOpAllowed === false) {
      return exerciseAvailable(ex, phase, state)
        ? { kind: 'enabled', text: 'Für dich freigegeben', tone: 'ok' }
        : { kind: 'blocked', text: 'Nach der OP gesperrt', tone: 'stop' };
    }
  }
  const cur = order(phase?.id);
  const min = order(ex?.phaseMin);
  if (cur != null && min != null && cur < min) {
    const p = (phases || []).find((x) => x.id === ex.phaseMin);
    return { kind: 'phase', text: `ab ${p ? p.name.split('–')[0].trim() : ex.phaseMin}`, tone: 'warn' };
  }
  if (phase?.kind !== 'postop' && ex?.postOpAllowed === false) return { kind: 'postop-later', text: 'nach OP pausiert', tone: 'info' };
  return { kind: 'ok', text: '', tone: 'ok' };
}

/** Chip markup for availability (empty for 'ok'). */
export function availabilityChip(info) {
  if (!info || info.kind === 'ok') return '';
  const cls = info.tone === 'stop' ? 'v2-chip--stop' : info.tone === 'warn' ? 'v2-chip--warn' : info.tone === 'ok' ? 'chip--green' : 'chip--outline';
  const icon = info.tone === 'stop' ? '⛔ ' : info.tone === 'warn' ? '⏳ ' : info.tone === 'ok' ? '✓ ' : '🩼 ';
  return html`<span class="chip chip--sm ${cls}">${icon}${info.text}</span>`;
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

/**
 * Award newly earned badges on a data draft (mutates): adds to state.badges + XP.badge each.
 * @returns {string[]} new badge ids
 */
export function awardBadges(d, badgeDefs, today, now = new Date()) {
  return uiAwardBadges(d, badgeDefs, evaluateBadges, { today, now, xpPerBadge: XP.badge });
}

/**
 * Toast + confetti for newly earned badges. More than two are combined into one toast.
 * @param {string[]} ids @param {any[]} badgeDefs
 */
export function celebrateBadges(ids, badgeDefs) {
  const list = (ids || []).map((id) => (badgeDefs || []).find((b) => b.id === id)).filter(Boolean);
  if (!list.length) return;
  if (list.length <= 2) for (const b of list) toast(`Neues Abzeichen: ${b.name}`, { kind: 'gold', ms: 3800 });
  else toast(`${list.length} neue Abzeichen: ${list.map((b) => b.name).join(', ')}`, { kind: 'gold', ms: 4200 });
  confetti();
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON2 = {
  row: svg('<circle cx="15" cy="5" r="2"/><path d="M14 8l-3 5h5l3 4M11 13l-5 1M3 20h18M7 20l2-3"/><path d="M4 11l9-2"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
  fire: svg('<path d="M12 21c-4 0-6.5-2.7-6.5-6.2 0-3.3 2.4-5 3.4-8 1.6 1.5 2.2 3 2.2 4.4 1.1-1 1.8-2.6 1.9-4.7 3 2.2 5.5 5.2 5.5 8.6 0 3.4-2.5 5.9-6.5 5.9z"/>'),
  sparkles: svg('<path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
};


/** A small meter bar (0..1). */
export function meter(ratio, cls = '') {
  const p = Math.max(0, Math.min(1, ratio || 0));
  return html`<div class="v2-meter ${cls}" aria-hidden="true"><i style="width:${(p * 100).toFixed(1)}%"></i></div>`;
}

export { raw };
