// Fortschritt (SPEC §23.6): score sheet of the weeks first, then pain curve, records, badges and all units.
import { html, raw, render as paint } from '../render.js';
import { todayISO, formatDE, addDays } from '../util/date.js';
import { restPhase, restWindow } from '../logic/schedule.js';
import { streak, isPausedWeek, trends, personalRecords, totalHoldSeconds, sessionLight, dayOf, doneSessions } from '../logic/stats.js';
import { sessionScore, levelFor, dailyQuote } from '../logic/motivation.js';
import { scoreSheet } from '../logic/score-sheet.js';
import { opReadiness } from '../logic/insights.js';
import { shapeSvg } from '../components/shapes.js';
import { getWorkout } from '../logic/progression.js';
import { rowingTotals, rowingRecords, pacePer500 } from '../logic/cardio.js';
import { sessionKcal, bodyWeightKg } from '../logic/energy.js';
import { sessionKind, fmtNum, fmtDistance, fmtClock, fmtPace, KCAL_METHOD_LABEL, meter } from './v2-shared.js';
import { lineChart, barChart, calendarHeatmap } from '../components/charts.js';
import { targetFace } from '../components/celebrate.js';
import {
  ICON, applyFontScale, pageHeader, trafficPill, shortDate, monthTitle, shiftMonth, humanSeconds,
  sessionMinutes, bandInfo, openSheet, confirmDialog, toast,
  safeData, fmtDuration, fmtMinutes, fmtInt, gearLink, badgeTile, MONTHS,
} from './ui.js';

export const title = 'Fortschritt';

/**
 * Hint text for a locked badge (progress towards it).
 * @param {any} badge @param {any} data
 */
export function badgeHint(badge, data) {
  const rule = badge?.rule || {};
  const done = doneSessions(data?.sessions);
  switch (rule.type) {
    case 'sessionsCount': return `noch ${Math.max(0, (rule.n ?? 1) - done.length)}`;
    case 'totalHoldSeconds': {
      const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
      const n = rule.n ?? 300;
      return `${fmt(Math.min(n, totalHoldSeconds(done)))} / ${fmt(n)}`;
    }
    case 'weekSessions': return `${rule.n ?? 3} in einer Woche`;
    case 'phaseCompleted': return 'Phase abschließen';
    case 'checkedWeek': return 'Wochenziel + Folgetag-Checks';
    case 'personalRecord': return 'Rekord verbessern';
    case 'comeback': return `nach ${rule.n ?? 10} Tagen Pause`;
    case 'cardioCount': return `noch ${Math.max(0, (rule.n ?? 1) - done.filter((s) => sessionKind(s) === 'cardio').length)} Rudereinheit`;
    case 'rowingDistance': {
      const km = (m) => (Math.round(m / 100) / 10).toLocaleString('de-DE');
      return `${km(Math.min(rule.n ?? 10000, rowingTotals(done).distanceM))} / ${km(rule.n ?? 10000)} km`;
    }
    case 'customWorkout': return 'eigenes Workout bauen';
    default: return badge?.description ?? '';
  }
}

/** Remove a session from a data draft (and its XP). Pure on the draft. */
export function deleteSession(d, id) {
  const s = d.sessions.find((x) => x.id === id);
  if (!s) return d;
  d.sessions = d.sessions.filter((x) => x.id !== id);
  d.state.xp = Math.max(0, (d.state.xp || 0) - (s.xpEarned || 0));
  return d;
}

const RANGE = { '6w': 42, '3m': 91 };

/** Filter chips of the session list/calendar. */
export const KIND_FILTERS = [['all', 'Alle'], ['strength', 'Kraft'], ['cardio', 'Rudern'], ['short', 'Kurz'], ['custom', 'Eigene'], ['relief', 'Entlastung'], ['balance', 'Balance']];

/** Sessions matching a kind filter ('all' | 'strength' | 'cardio' | 'short' | 'custom'). */
export function filterSessions(sessions, kind = 'all') {
  return (sessions || []).filter((s) => kind === 'all' || sessionKind(s) === kind);
}

/** Display name of a session's workout (content, custom, deleted custom). */
export function sessionTitle(s, content, state) {
  const w = getWorkout(s?.workoutId, content, state);
  if (w?.name) return w.name;
  const k = sessionKind(s);
  return k === 'cardio' ? 'Rudern' : k === 'custom' ? 'Eigenes Workout' : k === 'short' ? 'Kurztraining' : 'Training';
}

/** One-line rowing summary: „4,25 km · 2:21 /500 m“. */
export function rowingLine(s) {
  const r = s?.rowing || {};
  const parts = [];
  if (r.distanceM) parts.push(fmtDistance(r.distanceM));
  const pace = pacePer500(r);
  if (pace) parts.push(fmtPace(pace));
  else if (r.durationSec) parts.push(fmtDuration(r.durationSec));
  return parts.join(' · ');
}

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, query }) {
  const today = todayISO();
  let month = today.slice(0, 7);
  let range = '6w';
  let showAll = false;
  let allWeeks = false;
  let kind = KIND_FILTERS.some(([k]) => k === query.filter) ? query.filter : 'all';
  let barMode = 'strength';
  const exName = (id) => content.exercises.find((e) => e.id === id)?.name ?? id;
  const sTitle = (s) => sessionTitle(s, content, safeData(store.get()).state);
  const kcalOf = (s, data) => sessionKcal(s, bodyWeightKg(data.settings), content);

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const { settings, state } = data;
    const done = doneSessions(data.sessions);
    const st = streak(done, settings.weeklyGoal, today, { pause: restWindow(settings, state) });
    const rest = restPhase(settings, state, today);
    const hold = humanSeconds(totalHoldSeconds(done));
    const tr = trends(done, { days: RANGE[range], today });
    const recs = personalRecords(done, settings);
    const lvl = levelFor(state.xp || 0);
    const minMonth = done.length ? dayOf(done[0]).slice(0, 7) : today.slice(0, 7);
    const shown = filterSessions(done, kind);
    const monthCount = shown.filter((s) => dayOf(s).startsWith(month)).length;
    const list = shown.slice().reverse();
    const rows = rowingTotals(done);
    const rrec = rowingRecords(done);
    const recDate = (rec) => { const hit = rec && done.find((x) => x.id === rec.sessionId); return hit ? { date: dayOf(hit) } : null; };
    const kindCount = Object.fromEntries(KIND_FILTERS.map(([k]) => [k, filterSessions(done, k).length]));
    const visible = showAll ? list : list.slice(0, 8);
    const lightsCount = { green: 0, yellow: 0, red: 0, stop: 0 };
    for (const s of done) { const l = sessionLight(s); if (l) lightsCount[l] += 1; }
    const greenPct = done.length ? Math.round((lightsCount.green / done.length) * 100) : 0;
    const m7 = tr.mean7, p7 = tr.prevMean7;
    const trendNote = m7.post != null && p7.post != null
      ? (m7.post < p7.post ? `Schmerz nachher im Schnitt gesunken, von ${fmt1(p7.post)} auf ${fmt1(m7.post)}.`
        : m7.post > p7.post ? `Schmerz nachher etwas höher, ${fmt1(m7.post)} statt ${fmt1(p7.post)}. Gut beobachten.`
          : `Schmerz nachher stabil bei ${fmt1(m7.post)}.`)
      : m7.post != null ? `Schmerz nachher im Schnitt der letzten 7 Tage: ${fmt1(m7.post)}.` : '';

    const sheet = scoreSheet(data, today);
    if (!done.length) {
      paint(root, html`${pageHeader({ title: 'Fortschritt', actions: gearLink() })}
        <div class="bignum"><p class="bignum__n">0</p><div><p class="bignum__t">volle Passen</p><p class="bignum__s">Eine volle Passe ist eine Woche mit allen ${sheet.goals.total} Einheiten.</p></div></div>
        ${sheetBox(sheet, 7)}
        <p class="mt-4">Hier wächst bald dein Schießzettel, dazu Schmerzkurve und Rekorde.</p>
        <a class="btn btn--strong btn--block" href="#/heute">Zum Training</a>
        ${badgeSection(data, lvl)}`);
      return;
    }
    const prehab = !rest.active && (content.phases.find((p) => p.id === state.phaseId)?.kind ?? 'prehab') === 'prehab';
    const ready = prehab ? opReadiness(data, content, today) : null;
    const sinceMonth = MONTHS[Number(sheet.since?.slice(5, 7)) - 1] ?? '';

    paint(root, html`
      ${pageHeader({ title: 'Fortschritt', actions: gearLink() })}
      <div class="cols"><div>
      <div class="bignum"><p class="bignum__n">${sheet.fullWeeks}</p><div><p class="bignum__t">${sheet.fullWeeks === 1 ? 'volle Passe' : 'volle Passen'}</p>
        <p class="bignum__s">Wochen mit allen ${sheet.goals.total} Einheiten${sinceMonth ? `, seit ${sinceMonth}` : ''}</p></div></div>
      ${sheetBox(sheet, allWeeks ? Infinity : 7)}
      ${rest.active ? html`<p class="mt-4" data-rest>${rest.label}. Die Serie ist pausiert, es gibt kein Wochenziel.</p>` : ''}

      <ul class="rows mt-4">
        <li><a class="row-link" href="#/auswertung" data-insights><span class="grow"><span class="row-link__title">Auswertung</span><span class="row-link__sub">${ready ? `OP-Bereitschaft ${ready.score} von 100, Wochenbericht, Belastung und Knie` : 'Wochenbericht, Belastung und Knie'}</span></span>${raw(ICON.chev)}</a></li>
      </ul>
      <dl class="kvs">
        <div class="kv"><dt>Einheiten insgesamt</dt><dd>${done.length}</dd></div>
        <div class="kv"><dt>Haltezeit insgesamt</dt><dd>${hold.value} ${hold.unit}</dd></div>
        <div class="kv"><dt>Serie${rest.active ? ', pausiert' : ''}</dt><dd>${st.weeks} ${st.weeks === 1 ? 'Woche' : 'Wochen'} mit Kraftziel</dd></div>
        <div class="kv"><dt>Grüne Ampel</dt><dd>${greenPct} % der Einheiten</dd></div>
      </dl>

      <section class="sect"><h2 class="section-title">Schmerzverlauf</h2>
        <div class="segmented" role="radiogroup" aria-label="Zeitraum">
          <label><input type="radio" name="range" value="6w" ${range === '6w' ? 'checked' : ''}><span>6 Wochen</span></label>
          <label><input type="radio" name="range" value="3m" ${range === '3m' ? 'checked' : ''}><span>3 Monate</span></label>
        </div>
        <div class="mt-4" data-line></div>
        <div class="chart-legend"><span><i style="--c:var(--chart-1)"></i>vorher</span><span><i style="--c:var(--chart-2)"></i>nachher</span><span><i style="--c:var(--chart-3, var(--accent))"></i>Folgetag</span><span><i style="--c:var(--text)"></i>Schnitt 7 Tage</span></div>
        ${trendNote ? html`<p>${trendNote}</p>` : ''}
      </section>
      <section class="sect"><h2 class="section-title">Einheiten pro Woche</h2>
        ${rows.sessions ? html`<div class="segmented" role="radiogroup" aria-label="Art der Einheiten">
          <label><input type="radio" name="barmode" value="strength" ${barMode === 'strength' ? 'checked' : ''}><span>Kraft</span></label>
          <label><input type="radio" name="barmode" value="cardio" ${barMode === 'cardio' ? 'checked' : ''}><span>Rudern</span></label>
        </div>` : ''}
        <div class="mt-4" data-bar></div>
        ${rest.active ? '' : html`<p class="field__hint">Ziel: ${barMode === 'cardio' ? settings.cardioGoalPerWeek ?? 3 : settings.weeklyGoal} pro Woche</p>`}
      </section></div>

      <div>
      ${rows.sessions ? html`<section class="sect"><h2 class="section-title is-blue">Rudern</h2>
        <dl class="kvs">
          <div class="kv"><dt>Gesamte Strecke</dt><dd>${fmtDistance(rows.distanceM)}</dd></div>
          <div class="kv"><dt>Einheiten</dt><dd>${rows.sessions}${rows.durationSec ? `, ${fmtDuration(rows.durationSec)}` : ''}</dd></div>
          ${rows.kcalDisplay ? html`<div class="kv"><dt>Kalorien laut Anzeige</dt><dd>${fmtInt(rows.kcalDisplay)}</dd></div>` : ''}
          ${recordRow('Weiteste Strecke', rrec.distanceM ? fmtDistance(rrec.distanceM.value) : null, recDate(rrec.distanceM))}
          ${recordRow('Beste Leistung im Schnitt', rrec.avgWatt ? `${fmtNum(rrec.avgWatt.value, 0)} Watt` : null, recDate(rrec.avgWatt))}
          ${recordRow('Längste Fahrt', rrec.durationSec ? fmtDuration(rrec.durationSec.value) : null, recDate(rrec.durationSec))}
        </dl></section>` : ''}
      <section class="sect"><h2 class="section-title">Persönliche Rekorde</h2>
        <dl class="kvs">
          ${recordRow('Längstes Halten', recs.longestHold ? `${recs.longestHold.seconds} s` : null, recs.longestHold, exName)}
          ${recordRow('Meiste Wiederholungen', recs.mostReps ? `${recs.mostReps.reps}` : null, recs.mostReps, exName)}
          ${recordRow('Stärkstes Band', recs.strongestBand ? (bandInfo(settings, recs.strongestBand.band)?.label ?? recs.strongestBand.band) : null, recs.strongestBand, exName, recs.strongestBand ? bandInfo(settings, recs.strongestBand.band)?.color : null)}
        </dl></section>
      ${badgeSection(data, lvl)}

      <section class="sect"><h2 class="section-title">Alle Einheiten</h2>
      <div class="chip-row" role="group" aria-label="Einheiten filtern">
        ${KIND_FILTERS.filter(([k]) => k === 'all' || kindCount[k]).map(([k, label]) => html`<button type="button" class="chip chip--filter" data-kind="${k}" aria-pressed="${String(kind === k)}">${label} <span class="num">${kindCount[k]}</span></button>`)}
      </div>
        <div class="stepnav mt-4">
          <button type="button" class="btn btn--icon btn--outline" data-month="-1" aria-label="Vorheriger Monat" ${month <= minMonth ? 'disabled' : ''}>${raw(ICON.left)}</button>
          <div class="center"><h3>${monthTitle(month)}</h3><p class="muted mb-0">${monthCount} ${monthCount === 1 ? 'Einheit' : 'Einheiten'}</p></div>
          <button type="button" class="btn btn--icon btn--outline" data-month="1" aria-label="Nächster Monat" ${month >= today.slice(0, 7) ? 'disabled' : ''}>${raw(ICON.right)}</button>
        </div>
        <div data-cal></div>
        <div class="chart-legend cal-legend">
          <span><i class="is-dot" style="--c:var(--green)"></i>Grün</span><span><i class="is-tri" style="--c:var(--yellow)"></i>Gelb</span><span><i class="is-sq" style="--c:var(--red)"></i>Rot</span><span><i class="is-sq" style="--c:var(--stop)"></i>Stopp</span>
        </div>
      ${shown.length ? '' : html`<p class="muted">Keine Einheiten in diesem Filter.</p>`}
      <ul class="rows mt-4">
        ${visible.map((s) => {
          const k = sessionKind(s);
          const kc = kcalOf(s, data).kcal;
          const min = sessionMinutes(s) ? fmtMinutes(sessionMinutes(s)) : '';
          const sub = [shortDate(dayOf(s)), k === 'cardio' ? rowingLine(s) || min : min, kc ? `etwa ${fmtInt(kc)} kcal` : ''].filter(Boolean).join(', ');
          return html`<li><button type="button" class="row-link" data-session="${s.id}"><i class="kdot is-${k}" aria-hidden="true"></i>
          <span class="grow"><span class="row-link__title">${sTitle(s)}</span><span class="row-link__sub">${sub}</span></span>${trafficPill(sessionLight(s))}</button></li>`;
        })}
      </ul>
      ${list.length > visible.length ? html`<button type="button" class="btn btn--outline btn--block mt-4" data-more>Alle ${list.length} anzeigen</button>` : ''}
      </section>
      <p class="quote-line">${dailyQuote(today, content.quotes)}</p>
      </div></div>
    `);

    calendarHeatmap(root.querySelector('[data-cal]'), shown.map((s) => ({ date: dayOf(s), value: 1, traffic: sessionLight(s) })), { month, today, label: `Trainingskalender ${monthTitle(month)}` });
    lineChart(root.querySelector('[data-line]'), {
      series: [
        { name: 'vorher', color: 'var(--chart-1)', points: tr.pre },
        { name: 'nachher', color: 'var(--chart-2)', points: tr.post },
        { name: 'Folgetag', color: 'var(--chart-3, var(--accent))', points: tr.nextDay },
      ],
      yMax: 10,
    }, { label: 'Schmerzverlauf vorher, nachher, Folgetag', greenMax: settings.painThresholds?.greenMax, yellowMax: settings.painThresholds?.yellowMax, from: chartFrom(tr, today, RANGE[range]), to: today });
    const weeks = tr.perWeek.slice(-8);
    // no goal line for weeks in the pause after the operation
    const pause = restWindow(settings, state);
    const goalOf = (w, g) => (isPausedWeek(w.weekStart, pause) ? undefined : g);
    const cardioMode = barMode === 'cardio' && rows.sessions;
    barChart(root.querySelector('[data-bar]'), weeks.map((w) => (cardioMode
      ? { label: `KW${w.week.slice(-2)}`, value: w.cardio ?? 0, goal: goalOf(w, settings.cardioGoalPerWeek ?? 3) }
      : { label: `KW${w.week.slice(-2)}`, value: w.count, goal: goalOf(w, settings.weeklyGoal) })), { label: cardioMode ? 'Rudereinheiten pro Woche' : 'Krafteinheiten pro Woche' });
  };

  const openSession = (id) => {
    const data = safeData(store.get());
    const s = data.sessions.find((x) => x.id === id);
    if (!s) return;
    const settings = data.settings;
    const score = sessionScore(s, settings, content);
    const light = sessionLight(s);
    const minutes = sessionMinutes(s);
    const cardio = sessionKind(s) === 'cardio';
    const kc = kcalOf(s, data);
    const r = s.rowing || {};
    const pace = pacePer500(r);
    const wName = () => sTitle(s);
    const secName = { warmup: 'Aufwärmen', knee: 'Knie', archery: 'Bogen', cooldown: 'Dehnen', cardio: 'Rudern' };
    const facts = [
      cardio ? ['Strecke', r.distanceM ? fmtDistance(r.distanceM) : '–'] : ['Punkte', score.max ? `${score.points} von ${score.max}` : '–'],
      ...(cardio ? [['Zeit', r.durationSec ? fmtClock(r.durationSec) : minutes ? `${minutes}:00` : '–'], ['Tempo', pace ? fmtPace(pace) : '–'], ['Schläge pro Minute', r.avgSpm ?? '–'],
        ['Leistung im Schnitt', r.avgWatt != null ? `${fmtNum(r.avgWatt, 0)} Watt` : '–'], ['Puls im Schnitt', r.avgHr != null ? `${r.avgHr}${r.maxHr ? `, höchstens ${r.maxHr}` : ''}` : '–']] : []),
      ['Kalorien', `etwa ${fmtInt(kc.kcal)} (${KCAL_METHOD_LABEL[kc.method] ?? kc.method})`],
      ['Knieschmerz vorher', s.pre?.pain ?? '–'], ['Knieschmerz nachher', s.post?.pain ?? '–'], ['Knieschmerz am nächsten Tag', s.nextDay?.pain ?? '–'],
      ...(s.post?.rpe != null ? [['Anstrengung', `${s.post.rpe} von 10`]] : []),
      ...(s.post?.swelling ? [['Schwellung', s.post.swelling === 1 ? 'leicht' : 'deutlich']] : []),
      ...(s.xpEarned ? [['Erfahrungspunkte', `+${s.xpEarned}`]] : []),
    ];
    const dlg = openSheet(html`
      <h2 class="sheet__title">${wName()}</h2>
      <p class="muted">${formatDE(dayOf(s))}${minutes ? `, ${fmtMinutes(minutes)}` : ''}${s.taper ? ', OP-Woche' : ''}</p>
      <p class="sess-light">${trafficPill(light, { long: true })} <span class="muted">${s.traffic?.final ? '' : 'vorläufig, bis zur Knie-Frage am nächsten Tag'}</span></p>
      ${(s.traffic?.reasons || []).length ? html`<ul class="plain">${s.traffic.reasons.map((x) => html`<li>${x}</li>`)}</ul>` : ''}
      ${cardio || !score.max ? '' : html`<div class="sess-target" data-target></div><p class="center strong">${score.headline}</p>`}
      <dl class="kvs">${facts.map(([k, v]) => html`<div class="kv"><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
      ${s.post?.note ? html`<p class="mt-4">Deine Notiz: „${s.post.note}“</p>` : ''}
      <details class="fold mt-4"><summary>Übungen (${(s.exercises || []).length})</summary>
        <dl class="kvs">${(s.exercises || []).map((e) => {
          const doneSets = (e.sets || []).filter((x) => x?.done).length;
          return html`<div class="kv"><dt>${exName(e.exerciseId)}<span class="row-link__sub">${secName[e.section] ?? ''}</span></dt>
            <dd>${e.skipped ? (e.skipReason === 'pain' ? 'wegen Schmerz ausgelassen' : 'übersprungen') : e.section === 'cardio' || (e.sets || []).some((x) => x?.seconds && !x?.reps) ? fmtDuration((e.sets || []).reduce((a, x) => a + (x?.done ? x.seconds || 0 : 0), 0)) : `${doneSets} ${doneSets === 1 ? 'Satz' : 'Sätze'}`}${e.painDuring != null ? `, Schmerz ${e.painDuring}` : ''}${e.rpe != null ? `, Anstrengung ${e.rpe}` : ''}${e.sharpPain ? ', stechender Schmerz' : ''}</dd></div>`;
        })}</dl>
      </details>
      <div class="sheet__actions">
        <button type="button" class="btn btn--strong btn--block" data-close>Schließen</button>
        <button type="button" class="btn btn--danger btn--block" data-delete="${s.id}">${raw(ICON.trash)} Einheit löschen</button>
      </div>
    `, { label: `Einheit vom ${formatDE(dayOf(s))}` });
    dlg.querySelector('[data-target]')?.appendChild(targetFace(score.results));
    dlg.querySelector('[data-delete]').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Einheit löschen?', text: `${wName()} vom ${formatDE(dayOf(s), { weekday: false })} wird entfernt, die Punkte dieser Einheit werden abgezogen. Das lässt sich nicht rückgängig machen.`, confirm: 'Löschen', danger: true });
      if (!ok) return;
      dlg.close();
      store.update((d) => deleteSession(d, s.id));
      toast('Einheit gelöscht');
    });
  };

  const onClick = (e) => {
    const m = e.target.closest('[data-month]');
    if (m) { month = shiftMonth(month, Number(m.dataset.month)); draw(); return; }
    if (e.target.closest('[data-weeks]')) { allWeeks = true; draw(); return; }
    if (e.target.closest('[data-more]')) { showAll = true; draw(); return; }
    const kb = e.target.closest('[data-kind]');
    if (kb) {
      kind = kb.dataset.kind;
      showAll = false;
      history.replaceState(null, '', `#/verlauf${kind !== 'all' ? `?filter=${kind}` : ''}`);
      draw();
      return;
    }
    const s = e.target.closest('[data-session]');
    if (s) { openSession(s.dataset.session); return; }
    const cell = e.target.closest('.cell[data-date]');
    if (cell) {
      const hit = filterSessions(doneSessions(safeData(store.get()).sessions), kind).filter((x) => dayOf(x) === cell.dataset.date).at(-1);
      if (hit) openSession(hit.id);
    }
  };
  const onChange = (e) => {
    if (e.target.name === 'range') { range = e.target.value; draw(); }
    if (e.target.name === 'barmode') { barMode = e.target.value; draw(); }
  };

  draw();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  const unsub = store.subscribe(draw);
  if (query.session) setTimeout(() => openSession(query.session), 50);
  if (query.show === 'badges') setTimeout(() => root.querySelector('#badges')?.scrollIntoView({ block: 'start' }), 60);
  return () => {
    unsub();
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    document.querySelectorAll('dialog.sheet[open], dialog.modal[open]').forEach((d) => d.close());
  };

  /** Score sheet: one row per week, a filled cell per unit (opens it), an empty one per open unit. */
  function sheetBox(sheet, max) {
    const { goals, rows } = sheet;
    const list = rows.slice(-max);
    const cols = (k) => Math.max(1, goals[k], ...list.map((r) => r[k].length));
    const cS = goals.strength || list.some((r) => r.strength.length) ? cols('strength') : 0;
    const cC = goals.cardio || list.some((r) => r.cardio.length) ? cols('cardio') : 0;
    const names = { strength: 'Kraft', cardio: 'Rudern' };
    const group = (r, k, n) => (n ? html`<div class="ss-group is-${k}" style="--n:${n}">${Array.from({ length: n }, (_, i) => {
      const u = r[k][i];
      return u ? html`<button type="button" class="ss-cell is-hit" data-session="${u.id}" aria-label="${names[k]} am ${shortDate(u.day)}">${u.weekday}</button>`
        : i < goals[k] && !r.rest ? html`<span class="ss-cell"></span>` : html`<span></span>`;
    })}</div>` : '');
    const knees = { ok: 'Knie ruhig', warn: 'Knie gereizt', stop: 'Knie zu viel' };
    const used = Object.keys(knees).filter((k) => list.some((r) => r.knee === k));
    return html`<div class="ss" style="--gcols:${cS && cC ? `minmax(0, ${cS}fr) minmax(0, ${cC}fr)` : 'minmax(0, 1fr)'}">
      <div class="ss-row ss-head"><span>ab</span>${cS ? html`<span>Kraft</span>` : ''}${cC ? html`<span>Rudern</span>` : ''}<span class="ss-knee">Knie</span></div>
      ${list.map((r) => html`<div class="ss-row${r.full ? ' is-full' : ''}" role="group" aria-label="${r.current ? 'Diese Woche' : `Woche ab ${shortDate(r.weekStart)}`}: ${r.count} Einheiten${r.full ? ', volle Passe' : ''}${r.knee ? `, ${knees[r.knee]}` : ''}">
        <span class="ss-date">${r.current ? html`<strong>Jetzt</strong>` : `${Number(r.weekStart.slice(8, 10))}.${Number(r.weekStart.slice(5, 7))}.`}</span>
        ${r.rest && !r.count ? html`<span class="ss-rest">Entlastung</span>` : html`${group(r, 'strength', cS)}${group(r, 'cardio', cC)}`}
        <span class="ss-count">${r.rest && !r.count ? '' : r.count}</span><span class="ss-shape">${r.knee ? raw(shapeSvg(r.knee, 20)) : ''}</span></div>`)}
      </div>
      ${used.length ? html`<p class="ss-legend">${used.map((k) => html`<span>${raw(shapeSvg(k, 20))}${knees[k]}</span>`)}</p>` : ''}
      ${rows.length > list.length ? html`<button type="button" class="hd-link" data-weeks>Alle ${rows.length} Wochen zeigen</button>` : ''}`;
  }

  function badgeSection(data, lvl) {
    const have = data.state.badges || {};
    const n = content.badges.filter((b) => have[b.id]).length;
    const xp = data.state.xp || 0;
    return html`<section class="sect"><h2 class="section-title" id="badges">Abzeichen und Stufe</h2>
      <p class="part__head"><span class="strong">${lvl.title}</span><span class="num muted">${lvl.next == null ? `${fmtInt(xp)} Punkte` : `${fmtInt(xp)} von ${fmtInt(lvl.next)} Punkten`}</span></p>${meter(lvl.progress)}
      <p class="mt-4">${n} von ${content.badges.length} Abzeichen</p>
      <ul class="badge-grid">
        ${content.badges.map((b) => badgeTile(b, { locked: !have[b.id], hint: have[b.id] ? shortDate(isoDay(have[b.id])).replace(/^\S+\s/, '') : badgeHint(b, data) }))}
      </ul></section>`;
  }
}

/**
 * Start of the pain chart's x-axis (P2-21): the first data point inside the range, but at least a 2-week span –
 * with little data the curve no longer gets squeezed against the right edge.
 * @param {{pre?: {x: string}[], post?: {x: string}[], nextDay?: {x: string}[]}} tr @param {string} today @param {number} days
 */
export function chartFrom(tr, today, days) {
  const rangeStart = addDays(today, -(days - 1));
  const minSpanStart = addDays(today, -13);
  const xs = [...(tr?.pre || []), ...(tr?.post || []), ...(tr?.nextDay || [])]
    .map((p) => p?.x).filter((x) => typeof x === 'string' && x >= rangeStart).sort();
  if (!xs.length) return minSpanStart < rangeStart ? rangeStart : minSpanStart;
  const first = xs[0] < minSpanStart ? xs[0] : minSpanStart;
  return first < rangeStart ? rangeStart : first;
}

function isoDay(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return todayISO();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const fmt1 = (n) => (Number.isFinite(Number(n)) ? (Math.round(n * 10) / 10).toLocaleString('de-DE') : '–');

function recordRow(label, value, rec, exName = null, swatch = null) {
  return html`<div class="kv"><dt>${label}<span class="row-link__sub">${rec?.date ? `${exName ? `${exName(rec.exerciseId)}, ` : ''}${shortDate(rec.date)}` : 'Noch kein Rekord'}</span></dt>
    <dd>${swatch ? html`<i class="tr-swatch" style="--band:${swatch}"></i> ` : ''}${value ?? '–'}</dd></div>`;
}
