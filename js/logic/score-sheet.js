// Score sheet (SPEC §23.6): one row per ISO week, strength and rowing units by weekday, the knee as the worst light. PURE.
// The goals of today are applied to every week (the app never stored former goals, same as the goal line of the charts).
import { addDays, parseISODate, startOfIsoWeek } from '../util/date.js';
import { cardioSessions, dayOf, isPausedWeek, sessionLight, strengthSessions } from './stats.js';
import { restWindow } from './schedule.js';
import { ownsRowingMachine } from './equipment.js';

const ORDER = ['green', 'yellow', 'red', 'stop'];
const SHAPE = { green: 'ok', yellow: 'warn', red: 'stop', stop: 'stop' };
export const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * @typedef {{id: string, day: string, weekday: string}} Unit
 * @typedef {{weekStart: string, current: boolean, rest: boolean, strength: Unit[], cardio: Unit[], count: number,
 *   full: boolean, knee: 'ok'|'warn'|'stop'|null}} ScoreRow
 * @param {import('../types.js').Data} data @param {string} today
 * @returns {{goals: {strength: number, cardio: number, total: number}, rows: ScoreRow[], fullWeeks: number, since: string|null}}
 *   rows oldest first, from the week of the first unit to the current week
 */
export function scoreSheet(data, today) {
  const settings = data?.settings ?? {};
  const strength = strengthSessions(data?.sessions);
  const cardio = cardioSessions(data?.sessions);
  const goals = { strength: Math.max(0, settings.weeklyGoal ?? 3), cardio: ownsRowingMachine(settings) ? Math.max(0, settings.cardioGoalPerWeek ?? 3) : 0, total: 0 };
  goals.total = goals.strength + goals.cardio;
  const pause = restWindow(settings, data?.state);
  const cur = startOfIsoWeek(today);
  const days = [...strength, ...cardio].map(dayOf).filter((d) => d <= today).sort();
  const since = days[0] ?? null;
  const unit = (s) => ({ id: s.id, day: dayOf(s), weekday: WEEKDAYS[parseISODate(dayOf(s)).getDay()] });
  const rows = [];
  for (let wk = since ? startOfIsoWeek(since) : cur; wk <= cur; wk = addDays(wk, 7)) {
    const end = addDays(wk, 6);
    const of = (list) => list.filter((s) => dayOf(s) >= wk && dayOf(s) <= end).sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0));
    const a = of(strength);
    const b = of(cardio);
    const worst = Math.max(-1, ...[...a, ...b].map((s) => ORDER.indexOf(sessionLight(s))));
    const rest = isPausedWeek(wk, pause);
    rows.push({
      weekStart: wk, current: wk === cur, rest,
      strength: a.map(unit), cardio: b.map(unit), count: a.length + b.length,
      full: !rest && goals.total > 0 && a.length >= goals.strength && b.length >= goals.cardio,
      knee: worst < 0 ? null : SHAPE[ORDER[worst]],
    });
  }
  return { goals, rows, fullWeeks: rows.filter((r) => r.full).length, since };
}
