// Heute (SPEC §23.3): one screen, one recommendation, one button. Order of precedence:
// welcome (first run) → interrupted session → next-day question → states around the operation → recommendation.
// Everything else startable is one tap away in the sheet „Etwas anderes machen“; notices share one slim row.
import { html, raw, render as paint } from '../render.js';
import { todayISO, formatDE, daysBetween, addDays, parseISODate } from '../util/date.js';
import { applyRecommendation, getWorkout, phaseWorkouts, plannedWorkoutMinutes } from '../logic/progression.js';
import { ownsRowingMachine } from '../logic/equipment.js';
import { weeklyProgress, dayOf, cardioProgress, sameDayLoadHint, isCardioSession, countsAsStrength } from '../logic/stats.js';
import { opCountdown } from '../logic/motivation.js';
import { taperActive } from '../logic/traffic-light.js';
import { estimateWorkoutMinutes } from '../logic/duration.js';
import { weeklyReport } from '../logic/insights.js';
import { suggestedSurgeryDate, postOpStatus, canEnterPhase, clearance, restPhase, POSTOP_DAYS } from '../logic/schedule.js';
import { recommend, startable, unitTitle, cardioTone, postOpCardMode } from '../logic/recommend.js';
import { confetti } from '../components/celebrate.js';
import { shapeSvg } from '../components/shapes.js';
import { weekTargetSvg, restTargetSvg, arrowSvg } from '../components/arrows.js';
import { switchPhase } from './plan.js';
import { getSync } from '../sync/engine.js';
import { syncDot, remoteActiveText } from '../sync/ui.js';
import { emptyDraft, nextDayFields, readNextDayField, saveNextDay, nextDayMessage } from './next-day.js';
import * as H from './session-helpers.js';
import {
  ICON, applyFontScale, shortDate, toast, bandChip, confirmDialog, fmtMinutes, num, safeData, openSheet, gearLink, MONTHS, trafficPill,
} from './ui.js';

export const title = 'Heute';
export { postOpCardMode };

/**
 * Pending, actionable recommendations of the most recent sessions (latest per exercise).
 * @param {any[]} sessions
 * @returns {{sessionId: string, index: number, rec: any}[]}
 */
export function pendingRecommendations(sessions) {
  const out = [];
  const seen = new Set();
  const recent = (sessions || []).filter((s) => s?.status === 'done').slice(-3).reverse();
  for (const s of recent) {
    (s.recommendations || []).forEach((rec, index) => {
      if (rec?.status !== 'pending' || rec.action === 'hold' || !rec.action) return;
      if ((rec.action === 'progress' || rec.action === 'regress') && !rec.exerciseId) return;
      const key = rec.exerciseId ?? `__${rec.action}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ sessionId: s.id, index, rec });
    });
  }
  return out;
}

/**
 * Custom workouts for quick access: most recently used first, then most recently edited.
 * @param {any[]} customWorkouts @param {any[]} sessions @param {number} [n]
 */
export function recentCustomWorkouts(customWorkouts, sessions, n = 3) {
  const lastUsed = new Map();
  for (const s of sessions || []) if (s?.status === 'done' && s.workoutId) lastUsed.set(s.workoutId, s.endedAt || s.startedAt || '');
  return (customWorkouts || []).slice()
    .sort((a, b) => {
      const ua = lastUsed.get(a.id) ?? '';
      const ub = lastUsed.get(b.id) ?? '';
      if (ua !== ub) return ua < ub ? 1 : -1;
      return String(a.updatedAt ?? '') < String(b.updatedAt ?? '') ? 1 : -1;
    })
    .slice(0, n);
}

/** Monday (ISO weekday 1) for "YYYY-MM-DD". */
export const isMonday = (iso) => parseISODate(iso).getDay() === 1;

/** „Di., 22. Dezember“ */
export function longDay(iso) {
  const d = parseISODate(iso);
  return `${['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'][d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
}

const REC_TEXT = { progress: 'Steigern', regress: 'Zurückgehen', reduce: 'Umfang reduzieren', consult: 'Rücksprache halten' };
const GROUPS = [
  ['strength', 'Kraft'], ['cardio', 'Rudern'], ['easy', 'Leicht und locker'], ['custom', 'Eigene Workouts'],
];
const groupOf = (kind) => (kind === 'short' ? 'strength' : ['relief', 'balance', 'breath'].includes(kind) ? 'easy' : kind);
const startHref = (id) => `#/session?workout=${encodeURIComponent(id)}`;

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content }) {
  const exName = (id) => content.exercises.find((e) => e.id === id)?.name ?? id;
  let renderedDay = '';
  let clearChecked = false;
  let clearNote = '';
  let draft = emptyDraft();
  let draftFor = null;
  let sheet = null;

  /** Everything the screen needs, derived from the stored data. */
  function model() {
    const data = safeData(store.get());
    const { settings, state, sessions } = data;
    const now = new Date();
    const today = todayISO(now);
    const phase = content.phases.find((p) => p.id === state.phaseId) ?? content.phases[0];
    const done = sessions.filter((s) => s.status === 'done');
    const active = state.activeSession;
    const post = postOpStatus(settings, state, today);
    const nd = H.pendingNextDay(sessions, now);
    return {
      data, settings, state, sessions, now, today, phase, done, active, post,
      rec: recommend(data, content, today),
      op: opCountdown(settings, today),
      rest: restPhase(settings, state, today),
      postMode: postOpCardMode(post, phase),
      firstRun: !done.length && !active && !state.welcomeDone,
      nd: nd?.due ? nd : null,
      ndSkipped: state.nextDaySkip === today,
      p4: content.phases.find((p) => (p.kind ?? 'prehab') === 'postop'),
      wk: weeklyProgress(sessions, settings.weeklyGoal, today),
      cd: cardioProgress(sessions, settings.cardioGoalPerWeek ?? 3, today),
      rower: ownsRowingMachine(settings),
    };
  }

  const minutesOf = (w, m) => plannedWorkoutMinutes(w, m.state, content, m.settings).minutes || estimateWorkoutMinutes(w, content, m.state, m.settings);

  /* ---------------------------------------------------------------- notices */

  function hintsOf(m) {
    const { settings, state, today, sessions, done, now } = m;
    const out = [];
    const remote = remoteActiveText(state, now.getTime());
    if (remote) out.push({ id: 'remote', title: remote.title, text: remote.text, attr: 'data-remote-active' });
    if (m.active) return out;
    if (m.nd && m.ndSkipped) out.push({ id: 'nd', title: 'Knie-Frage nachholen', text: `Zum Training vom ${shortDate(dayOf(m.nd.session))}.`, href: '#/folgetag' });
    const taper = taperActive(settings.surgeryDate, today);
    // after surgery, open suggestions from the time before no longer apply (different protocol)
    const recSessions = m.phase?.kind === 'postop' ? sessions.filter((s) => s.postOp) : m.post.surgeryPassed ? [] : sessions;
    const recs = pendingRecommendations(recSessions).filter((r) => !(taper && r.rec.action === 'progress'));
    if (recs.length) {
      out.push({ id: 'recs', recs, title: recs.length === 1 ? `Vorschlag: ${recTitle(recs[0].rec)}` : `${recs.length} Vorschläge für deine Übungen` });
    }
    const owned = new Set(settings.ownedEquipment || []);
    const noSeat = !owned.has('chair-fixed') && !owned.has('office-chair');
    if (state.seatNotice !== 'seen' && (state.seatNotice === 'pending' || noSeat)) {
      out.push({ id: 'seat', title: 'Sitzgelegenheit angeben – fester Stuhl oder PC-Stuhl mit Rollen?', short: 'Welchen Stuhl hast du?', text: 'Übungen wie Aufstehen oder Stütz-Dips brauchen einen festen Stuhl. Mit PC-Stuhl gibt es sichere Varianten.', href: '#/ausruestung', attr: 'data-seat-notice', dismiss: 'data-seat-dismiss' });
    }
    if (state.equipmentNotice === 'pending') {
      out.push({ id: 'eq', title: 'Deine Ausrüstung steuert den Plan', text: 'Hake ab, was du hast, zum Beispiel Schlingentrainer, Türanker oder Rudergerät.', href: '#/ausruestung', attr: 'data-eq-notice', dismiss: 'data-eq-dismiss' });
    }
    if (m.op.stage === 'none') {
      const sug = suggestedSurgeryDate(settings);
      out.push({ id: 'op', title: 'OP-Termin bestätigen', text: sug ? `Vorgeschlagen ist der ${formatDE(sug, { weekday: false })}.` : 'Danach richten sich Countdown und Phasen.', href: '#/mehr?focus=surgeryDate', action: sug ? { attr: `data-op-suggest="${sug}"`, label: `${formatDE(sug, { weekday: false })} übernehmen` } : null });
    }
    if (isMonday(today) && done.length) {
      const r = weeklyReport(m.data, content, today, { weekOf: addDays(today, -7) });
      if (r?.strength && r.cardio) out.push({ id: 'report', title: 'Wochenbericht ist da', text: r.rest ? 'Erholungswoche nach der OP.' : `Letzte Woche: Kraft ${r.strength.done} von ${r.strength.goal}, Rudern ${r.cardio.done} von ${r.cardio.goal}.`, href: '#/auswertung?focus=bericht' });
    }
    if (taper) out.push({ id: 'taper', title: 'OP-Woche: weniger Umfang, gleiche Qualität', short: 'OP-Woche: weniger Umfang', text: 'Sätze werden automatisch weniger, es gibt keine Steigerungen und nichts Neues. Rudern bleibt bis zum OP-Tag möglich.' });
    if (!m.rower && !m.post.surgeryPassed && !m.rest.active && phaseWorkouts(m.phase, content.workouts).cardio.length) {
      out.push({ id: 'row', title: 'Rudern ist ausgeblendet', text: 'Hake das Rudergerät unter Ausrüstung ab, dann gibt es Rudereinheiten, Aufwärmen und Finisher.', href: '#/ausruestung', attr: 'data-row-hint' });
    }
    return out;
  }
  function recTitle(rec) {
    const name = rec.exerciseId ? exName(rec.toExerciseId || rec.exerciseId) : REC_TEXT[rec.action] ?? 'Hinweis';
    if ((rec.action === 'progress' || rec.action === 'regress') && rec.exerciseId) return rec.toExerciseId ? `${name} (neue Übung)` : `${name} Stufe ${num(rec.fromLevel, 0) + 1} → ${num(rec.toLevel, 0) + 1}`;
    return rec.exerciseId ? `${name}, ${REC_TEXT[rec.action] ?? ''}` : name;
  }

  const hintRow = (list) => {
    if (!list.length) return '';
    const h = list[0];
    return html`<button type="button" class="hd-hint" data-act="hints" data-hint="${h.id}" ${h.attr ? raw(h.attr) : ''}>
      <span class="hd-hint__text">${h.short ?? h.title}</span>${list.length > 1 ? html`<span class="hd-hint__more">+${list.length - 1}</span>` : ''}${raw(ICON.chev)}</button>`;
  };

  function hintSheetHtml(list) {
    return html`<h2 class="sheet__title">Hinweise</h2><ul class="rows">${list.map((h) => html`<li class="note" data-note="${h.id}">
        ${h.recs ? html`<h3 class="note__title">${h.recs.length === 1 ? 'Vorschlag für deine Übungen' : 'Vorschläge für deine Übungen'}</h3>
          <p class="note__text">Die App schlägt nur vor. Zurück geht jederzeit.</p>
          ${h.recs.map(({ sessionId, index, rec }) => html`<div class="note__rec"><p class="note__recname">${recTitle(rec)}</p>${rec.reason ? html`<p class="note__text">${rec.reason}</p>` : ''}
            <div class="btn-row"><button type="button" class="btn btn--outline" data-rec="dismissed" data-sid="${sessionId}" data-i="${index}">Verwerfen</button>
            <button type="button" class="btn btn--strong" data-rec="accepted" data-sid="${sessionId}" data-i="${index}">${rec.action === 'consult' ? 'Verstanden' : 'Übernehmen'}</button></div></div>`)}`
        : html`<h3 class="note__title">${h.title}</h3>${h.text ? html`<p class="note__text">${h.text}</p>` : ''}
          ${h.href || h.action || h.dismiss ? html`<div class="btn-row">
            ${h.dismiss ? html`<button type="button" class="btn btn--outline" ${raw(h.dismiss)}>Ausblenden</button>` : ''}
            ${h.action ? html`<button type="button" class="btn btn--strong" ${raw(h.action.attr)}>${h.action.label}</button>` : ''}
            ${h.href ? html`<a class="btn ${h.action ? 'btn--outline' : 'btn--strong'}" href="${h.href}" ${h.attr ? raw(h.attr) : ''}>${h.action ? 'Anderes Datum' : 'Ansehen'}</a>` : ''}</div>` : ''}`}
      </li>`)}</ul>`;
  }

  /* ---------------------------------------------------------------- „Etwas anderes machen“ */

  function otherSheetHtml(m) {
    const list = startable(m.data, content, m.today);
    const todays = m.done.filter((s) => dayOf(s) === m.today);
    const mix = todays.some(isCardioSession) !== todays.some(countsAsStrength)
      ? sameDayLoadHint(m.sessions, m.today, todays.some(isCardioSession) ? 'strength' : 'cardio') : null;
    const row = (x) => {
      const w = getWorkout(x.id, content, m.state);
      if (!w) return '';
      const min = minutesOf(w, m);
      const letter = unitTitle(w, content.phases);
      const name = x.kind === 'strength' && letter !== w.name ? letter : w.name.replace(/\s*\([^)]*Min\.\)$/, '');
      const sub = x.kind === 'cardio' ? cardioTone(w, content, m.state)
        : x.kind === 'strength' ? (x.next ? 'Als Nächstes an der Reihe' : '')
          : x.kind === 'short' ? 'Das Wichtigste, zählt fürs Wochenziel'
            : x.kind === 'relief' ? 'Bei Druck über der Kniescheibe' : x.kind === 'balance' ? 'Schwingplatte oder Kissen'
              : x.kind === 'breath' ? 'Zur Ruhe kommen' : '';
      return html`<li><a class="row-link" href="${startHref(x.id)}" data-start="${x.kind}"><span class="grow"><span class="row-link__title">${name}</span>${sub ? html`<span class="row-link__sub">${sub}</span>` : ''}</span>
        <span class="row-link__num">${min ? fmtMinutes(min) : ''}</span>${raw(ICON.play)}</a></li>`;
    };
    return html`<h2 class="sheet__title">Etwas anderes machen</h2>
      ${m.rest.active || m.rec.optional ? html`<p class="note__text">Alles freiwillig, nur wenn es sich gut anfühlt.</p>` : ''}
      ${mix ? html`<p class="note__text">${mix}</p>` : ''}
      ${GROUPS.map(([id, label]) => {
        const items = list.filter((x) => groupOf(x.kind) === id);
        if (id === 'custom') items.sort((a, b) => order(a.id) - order(b.id));
        return items.length ? html`<h3 class="rows-title${id === 'cardio' ? ' is-blue' : ''}">${label}</h3><ul class="rows">${items.map(row)}</ul>` : '';
      })}
      <ul class="rows mt-4"><li><a class="row-link" href="#/eigene/neu"><span class="grow"><span class="row-link__title">Eigenes Training zusammenstellen</span></span>${raw(ICON.chev)}</a></li>
      <li><a class="row-link" href="#/plan"><span class="grow"><span class="row-link__title">Was steckt in den Einheiten?</span></span>${raw(ICON.chev)}</a></li></ul>`;
    function order(id) { return recentCustomWorkouts(m.state.customWorkouts, m.sessions, 99).findIndex((c) => c.id === id); }
  }

  /* ---------------------------------------------------------------- building blocks */

  const top = (m) => {
    const { op, post, settings } = m;
    const line = m.firstRun ? '' : op.stage === 'none' ? 'Kein OP-Termin eingetragen'
      : op.stage === 'today' ? 'Heute ist die OP'
        : post.surgeryPassed ? `OP war am ${formatDE(settings.surgeryDate, { weekday: false })}`
          : op.daysLeft === 1 ? 'Morgen ist die OP' : `OP in ${op.daysLeft} Tagen`;
    return html`<header class="hd-top"><div class="grow"><p class="hd-date">${longDay(m.today)}</p>${line ? html`<p class="hd-op">${line}</p>` : ''}</div>
      <span data-sync-dot-host>${syncDot(getSync()?.getStatus() ?? null, m.now.getTime())}</span>${gearLink()}</header>`;
  };

  /** Number + target: the end of this week, or the calm rings after the operation. */
  const stage = (m) => {
    if (m.rest.active || m.rec.mode === 'after') {
      const day = Math.max(0, m.rest.day ?? m.post.daysSince ?? 0);
      const within = day <= POSTOP_DAYS && m.rest.active;
      const label = day === 0 ? '' : within ? html`von ${POSTOP_DAYS} Tagen<br>Entlastung` : html`${day === 1 ? 'Tag' : 'Tage'} seit<br>der OP`;
      return html`<div class="hd-stage" data-rest>${raw(restTargetSvg(Math.min(6, Math.floor(day / 7))))}
        <div class="hd-count" role="group" aria-label="${m.rest.active ? m.rest.label : `Tag ${day} nach der OP`}">${day ? html`<p class="hd-num">${day}</p><p class="hd-of">${label}</p>` : ''}</div></div>`;
    }
    const goal = m.wk.goal + (m.rower ? m.cd.goal : 0);
    const n = m.wk.done + (m.rower ? m.cd.done : 0);
    const full = m.rec.goalsMet && n >= goal;
    return html`<div class="hd-stage">${raw(weekTargetSvg({ strength: m.wk.done, cardio: m.rower ? m.cd.done : 0 }))}
      <div class="hd-count" role="group" aria-label="${n} von ${goal} Einheiten diese Woche"><p class="hd-num">${n}</p>
      <p class="hd-of">${n > goal ? html`Pfeile diese Woche,<br>${goal} waren geplant` : full ? html`von ${goal} Pfeilen<br><strong>Volle Passe</strong>` : html`von ${goal} Pfeilen<br>diese Woche`}</p></div></div>`;
  };

  const rack = (m) => {
    const group = (kind, label, p) => {
      if (!p.goal) return '';
      const total = Math.min(8, Math.max(p.goal, p.done));
      return html`<div class="hd-rack__group" style="--n:${total}"><span class="hd-rack__arrows" aria-hidden="true">${Array.from({ length: total }, (_, i) => raw(arrowSvg(kind, i < p.done)))}</span>
        <span class="hd-rack__text"><span>${label}</span> <strong>${p.done} von ${p.goal}</strong></span></div>`;
    };
    return html`<a class="hd-rack" href="#/verlauf" aria-label="Diese Woche: Kraft ${m.wk.done} von ${m.wk.goal}${m.rower ? `, Rudern ${m.cd.done} von ${m.cd.goal}` : ''}. Zum Fortschritt">${group('strength', 'Kraft', m.wk)}${m.rower ? group('cardio', 'Rudern', m.cd) : ''}</a>`;
  };

  const warn = (m) => html`<div class="hd-warn"><span aria-hidden="true">${raw(shapeSvg('stop', 26))}</span><p><strong>Warnzeichen:</strong> ${m.p4?.redFlagNote ?? 'Neue Schwellung, Rötung, Überwärmung, Fieber oder Schmerz über 5/10: Arzt kontaktieren.'}</p></div>`;

  const frame = (m, { mode, mid = '', main, foot, hints = [] }) => html`<div class="hd" data-mode="${mode}">
      <div class="hd-a">${top(m)}${stage(m)}</div>
      <div class="hd-b">${mid}<section class="hd-rec">${main}</section>${hintRow(hints)}<div class="hd-foot">${foot}</div></div></div>`;

  const cta = (label, attrs, { quiet = false, icon = ICON.play } = {}) => html`<${raw(attrs.startsWith('href') ? 'a' : 'button type="button"')} class="hd-cta${quiet ? ' is-quiet' : ''}" ${raw(attrs)}>${icon ? raw(icon) : ''}<span>${label}</span></${raw(attrs.startsWith('href') ? 'a' : 'button')}>`;
  const other = (label = 'Etwas anderes machen') => html`<button type="button" class="hd-other" data-act="other">${label}</button>`;

  /* ---------------------------------------------------------------- states */

  function welcome(m) {
    const { settings, state, today } = m;
    const suggested = suggestedSurgeryDate(settings);
    const bandsOk = !!state.bandsConfirmed;
    const owned = settings.ownedEquipment.length;
    const w = getWorkout(m.rec.workoutId, content, state);
    const step = (n, ok, body) => html`<li class="wl-step${ok ? ' is-done' : ''}"><span class="wl-num" aria-hidden="true">${ok ? raw(ICON.check) : n}</span><div class="grow">${body}</div></li>`;
    return html`<div class="wl">${top(m)}
      <h1 class="wl-title">Willkommen beim PhysioBogen</h1>
      <p class="wl-lead">Dein Plan bis zur OP: Kraft für Knie, Rücken und Schultern, dazu Rudern für die Ausdauer. Jede Einheit ist ein Pfeil, die Woche eine Passe.</p>
      <ol class="wl-steps">
        ${step(1, !!settings.surgeryDate, html`<label class="wl-step__title" for="welcome-op">OP-Termin ${settings.surgeryDate ? 'eingetragen' : 'bestätigen'}</label>
          <input id="welcome-op" class="input" type="date" data-welcome-op value="${settings.surgeryDate ?? suggested ?? ''}" min="${today}">
          <p class="wl-hint">${settings.surgeryDate ? 'Countdown und Phasen richten sich danach.' : 'Bitte prüfen. Geht auch später in den Einstellungen.'}</p>
          ${settings.surgeryDate ? '' : html`<button type="button" class="btn btn--strong" data-welcome-op-confirm>Termin bestätigen</button>`}`)}
        ${step(2, bandsOk, html`<p class="wl-step__title">Deine Bänder, von leicht bis schwer</p>
          <div class="chip-row">${settings.bands.map((b) => bandChip(settings, b.id, { sm: false }))}</div>
          ${bandsOk ? '' : html`<div class="btn-row mt-2"><a class="btn btn--outline" href="#/mehr/geraete">Anpassen</a><button type="button" class="btn btn--strong" data-welcome-bands>Passt so</button></div>`}`)}
        ${step(3, !!owned, html`<p class="wl-step__title">Deine Ausrüstung</p><p class="wl-hint">${owned ? `${owned} ${owned === 1 ? 'Gerät' : 'Geräte'} abgehakt. Dein Plan nutzt sie automatisch.` : 'Rudergerät, Schlingentrainer, Türanker? Was du hast, steuert deinen Plan.'}</p>
          <a class="btn btn--outline" href="#/ausruestung" data-welcome-eq>${owned ? 'Ansehen' : 'Abhaken'}</a>`)}
        ${step(4, false, html`<p class="wl-step__title">Auf dein Knie hören</p><p class="wl-hint">Die Ampel hilft dir bei der Dosierung, auch beim Rudern. Bei stechendem Schmerz, Blockade oder starker Schwellung: aufhören und Rücksprache halten. Die App ersetzt keine ärztliche oder physiotherapeutische Beratung.</p>`)}
      </ol>
      <div class="hd-foot">${w ? cta('Erstes Training starten', `href="${startHref(w.id)}"`) : ''}
        <button type="button" class="hd-other" data-welcome-hide>Später einrichten</button></div></div>`;
  }

  function resume(m) {
    const a = m.active;
    const w = getWorkout(a.workoutId, content, m.state);
    const exs = Array.isArray(a.exercises) ? a.exercises : [];
    const step = a.cursor?.step;
    const idx = Number.isInteger(a.cursor?.index) ? a.cursor.index : 0;
    const where = step === 'pre' ? 'Knie-Frage vor dem Start' : step === 'post' || step === 'summary' ? 'Fast fertig, nur noch der Abschluss'
      : exs.length ? `Übung ${Math.min(idx + 1, exs.length)} von ${exs.length}` : '';
    const t = new Date(a.startedAt);
    const from = Number.isNaN(t.getTime()) ? '' : `Begonnen ${dayOf(a) === m.today ? 'heute' : `am ${shortDate(dayOf(a))}`} um ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')} Uhr.`;
    return frame(m, {
      mode: 'resume', mid: m.rest.active ? '' : rack(m), hints: hintsOf(m),
      main: html`<h1 class="hd-title">${unitTitle(w, content.phases) || 'Dein Training'} läuft</h1><p class="hd-meta">${where}</p><p class="hd-why">${from} Es geht genau da weiter, wo du warst.</p>`,
      foot: cta('Weiter trainieren', 'href="#/session"'),
    });
  }

  function question(m) {
    const group = m.nd.sessions?.length ? m.nd.sessions : [m.nd.session];
    const postOp = group.some((s) => !!s.postOp);
    if (draftFor !== m.nd.session.id) { draftFor = m.nd.session.id; draft = emptyDraft(postOp); }
    const names = group.map((s) => unitTitle(getWorkout(s.workoutId, content, m.state), content.phases) || 'Training');
    const ago = daysBetween(dayOf(m.nd.session), m.today);
    return html`<div class="hd hd--ask" data-mode="ask">${top(m)}
      <section class="hd-ask"><h1 class="hd-title">Wie geht es dem Knie heute?</h1>
      <p class="hd-why">Nach ${names.join(' und ')} ${ago === 1 ? 'von gestern' : `vom ${shortDate(dayOf(m.nd.session))}`}.</p>
      ${nextDayFields(draft, { postOp })}</section>
      <div class="hd-foot">${cta('Speichern', `data-act="nd-save"${draft.pain == null ? ' aria-disabled="true"' : ''}`, { icon: null })}
        <button type="button" class="hd-other" data-act="nd-skip">Heute überspringen</button></div></div>`;
  }

  function clearanceForm(m) {
    const late = (m.post.daysSince ?? 0) > POSTOP_DAYS;
    return html`<div class="hd hd--form" data-mode="clearance">${top(m)}
      <section class="hd-ask"><h1 class="hd-title">Erst die Freigabe</h1>
      <p class="hd-why">${m.post.daysSince != null ? `Tag ${m.post.daysSince} nach der OP. ` : ''}Gute Besserung! ${late ? 'Übungen gibt es hier erst' : 'Die Entlastungsphase mit Übungen im Sitzen und Liegen beginnt'}, wenn dein Arzt oder deine Physio sie freigegeben hat.</p>
      ${warn(m)}
      <p class="wl-hint">${m.p4?.clearanceNote ?? ''}</p>
      <label class="check-row"><input type="checkbox" data-clear-check ${clearChecked ? 'checked' : ''}><span>Mein Arzt oder meine Physio hat die Übungen freigegeben</span></label>
      <div class="field mt-2"><label class="field__label" for="clear-note">Notiz <span class="muted">(freiwillig)</span></label>
        <textarea id="clear-note" class="textarea" rows="2" maxlength="500" data-clear-note placeholder="z. B. Beugung bis 90°, Bodenkontakt erlaubt">${clearNote}</textarea></div></section>
      <div class="hd-foot"><button type="button" class="hd-cta" data-clear-confirm ${clearChecked ? '' : 'disabled'}><span>Freigabe bestätigen</span></button></div></div>`;
  }

  function daily(m) {
    const r = m.rec;
    const hints = hintsOf(m);
    const list = startable(m.data, content, m.today);
    const w = r.workoutId ? getWorkout(r.workoutId, content, m.state) : null;
    const plan = w ? plannedWorkoutMinutes(w, m.state, content, m.settings) : null;
    const cardio = r.kind === 'cardio';
    const meta = !w ? '' : `${plan.minutes} Minuten${cardio ? `, ${cardioTone(w, content, m.state)}` : plan.rowWarmup ? ', mit Rudern' : ''}`;
    const post = m.rest.active || r.mode === 'after' || r.mode === 'postop';
    const mid = post ? (r.mode === 'opday' ? '' : warn(m)) : rack(m);

    if (r.mode === 'enter') {
      return frame(m, { mode: 'enter', mid, hints,
        main: html`<h1 class="hd-title">${r.title}</h1><p class="hd-why">${r.reason} Das operierte Bein wird nicht belastet, Rudern pausiert.</p>`,
        foot: cta('Entlastungsphase starten', 'data-enter-p4') });
    }
    if (r.mode === 'after') {
      const canRelief = m.phase?.kind !== 'postop' && m.p4 && !list.length;
      return frame(m, { mode: 'after', mid, hints,
        main: html`<h1 class="hd-title">${m.post.daysSince >= POSTOP_DAYS ? r.title : 'Entlastung beendet'}</h1><p class="hd-why">${r.reason} Diese App hat kein Programm für die Zeit danach. Bis dahin gilt, was ihr besprochen habt.</p>`,
        foot: html`${canRelief ? html`<button type="button" class="hd-cta is-quiet" data-enter-p4><span>Entlastungsübungen öffnen</span></button>` : list.length ? html`<button type="button" class="hd-cta is-quiet" data-act="other"><span>${m.phase?.kind === 'postop' ? 'Übungen im Sitzen und Liegen' : 'Training wählen'}</span></button>` : ''}
          <a class="hd-other" href="#/plan">Phase selbst wählen</a>` });
    }
    const pendingConsult = r.mode === 'consult' ? hints.find((h) => h.recs)?.recs.find((x) => x.rec.action === 'consult') : null;
    const start = w ? cta('Los geht’s', `href="${startHref(w.id)}"`, { quiet: r.optional })
      : pendingConsult ? html`<button type="button" class="hd-cta is-quiet" data-rec="accepted" data-sid="${pendingConsult.sessionId}" data-i="${pendingConsult.index}"><span>Verstanden</span></button>` : '';
    const name = r.mode === 'train' || r.mode === 'relief' ? `Heute: ${r.title}` : r.title;
    const otherLabel = w ? 'Etwas anderes machen' : 'Trotzdem etwas machen';
    return frame(m, {
      mode: r.mode, mid, hints: r.mode === 'opday' ? [] : pendingConsult ? hints.filter((h) => !(h.recs?.length === 1)) : hints,
      main: html`<h1 class="hd-title${name.length > 24 ? ' is-long' : ''}">${name}</h1>${meta ? html`<p class="hd-meta${cardio ? ' is-blue' : ''}">${meta}</p>` : ''}<p class="hd-why">${r.reason}</p>
        ${post && !m.post.ended && r.mode === 'postop' ? html`<button type="button" class="hd-link" data-act="postop-info">Gehen mit Krücken, Ende der Entlastung</button>` : ''}`,
      foot: html`${start}${list.length ? (start ? other(otherLabel) : html`<button type="button" class="hd-cta is-quiet" data-act="other"><span>${otherLabel}</span></button>`) : ''}`,
    });
  }

  const draw = () => {
    const m = model();
    applyFontScale(m.settings);
    renderedDay = m.today;
    const view = m.active ? resume(m) : m.firstRun ? welcome(m)
      : m.nd && !m.ndSkipped ? question(m)
        : m.rec.mode === 'clearance' ? clearanceForm(m) : daily(m);
    paint(root, view);
    if (sheet?.kind === 'hints') {
      const list = hintsOf(m);
      if (list.length) sheet.dlg.querySelector('[data-body]').innerHTML = String(hintSheetHtml(list)); else sheet.dlg.close();
    }
  };

  /* ---------------------------------------------------------------- events */

  const open = (kind, markup, label) => {
    const dlg = openSheet(html`<div data-body>${markup}</div>`, { label, onClose: () => { if (sheet?.dlg === dlg) sheet = null; } });
    dlg.addEventListener('click', onClick);
    sheet = { kind, dlg };
  };

  const onInput = (e) => { if (e.target.matches?.('[data-clear-note]')) clearNote = e.target.value; };
  const onChange = (e) => {
    const t = e.target;
    if (readNextDayField(t, draft, e)) {
      const b = root.querySelector('[data-act="nd-save"]');
      if (b && draft.pain != null) b.removeAttribute('aria-disabled');
      return;
    }
    // changing the date in the welcome list counts as confirming it
    if (t.matches?.('[data-welcome-op]')) { store.update((d) => { d.settings.surgeryDate = t.value || null; }); return; }
    if (t.matches?.('[data-clear-check]')) {
      clearChecked = t.checked;
      const btn = root.querySelector('[data-clear-confirm]');
      if (btn) btn.disabled = !clearChecked;
    }
  };

  const setOp = (v) => { store.update((d) => { d.settings.surgeryDate = v; }); toast(`OP-Termin gespeichert: ${formatDE(v, { weekday: false })}`); };

  async function onClick(e) {
    const hit = (sel) => e.target.closest(sel);
    // the links themselves navigate to #/ausruestung
    if (hit('[data-seat-dismiss]') || hit('a[data-seat-notice]')) { store.update((d) => { d.state.seatNotice = 'seen'; }); return; }
    if (hit('[data-eq-dismiss]') || hit('a[data-eq-notice]')) { store.update((d) => { d.state.equipmentNotice = 'seen'; }); return; }
    const act = hit('[data-act]')?.dataset.act;
    if (act === 'hints') { const m = model(); open('hints', hintSheetHtml(hintsOf(m)), 'Hinweise'); return; }
    if (act === 'other') { open('other', otherSheetHtml(model()), 'Etwas anderes machen'); return; }
    if (act === 'postop-info') {
      const m = model();
      open('postop', html`<h2 class="sheet__title">Entlastungsphase</h2>${m.p4?.gaitNote ? html`<p>${m.p4.gaitNote}</p>` : ''}<p>${m.p4?.clearanceNote ?? ''}</p>
        <div class="sheet__actions"><a class="btn btn--outline btn--block" href="#/plan">Übungen passend zum Protokoll wählen</a>
        <button type="button" class="btn btn--outline btn--block" data-end-clear>Arzt hat die Entlastung vorzeitig beendet</button></div>`, 'Entlastungsphase');
      return;
    }
    if (act === 'nd-skip') { const t = todayISO(); store.update((d) => { d.state.nextDaySkip = t; }); window.scrollTo(0, 0); return; }
    if (act === 'nd-save') {
      if (draft.pain == null) { toast('Bitte zuerst den Schmerz wählen.', { kind: 'accent' }); return; }
      const m = model();
      const out = saveNextDay(store, m.nd, draft, content);
      if (!out) return;
      window.scrollTo(0, 0);
      const light = out.result.traffic;
      if (light === 'green') toast('Gespeichert. Das Knie ist gut erholt.');
      else {
        const msg = nextDayMessage(out);
        open('result', html`<div class="mb-2">${trafficPill(light, { long: true })}</div><h2 class="sheet__title">${msg.title}</h2><p>${msg.text}</p>
          <ul class="ses-reasons">${out.result.reasons.map((x) => html`<li>${x}</li>`)}</ul>
          <div class="sheet__actions"><button type="button" class="btn btn--strong btn--block" data-close>Verstanden</button></div>`, 'Ergebnis');
      }
      return;
    }
    if (hit('[data-welcome-op-confirm]')) {
      const v = root.querySelector('[data-welcome-op]')?.value;
      if (!v) { toast('Bitte ein Datum wählen.', { kind: 'accent' }); return; }
      setOp(v);
      return;
    }
    const sug = hit('[data-op-suggest]');
    if (sug) { setOp(sug.dataset.opSuggest); return; }
    if (hit('[data-welcome-bands]')) { store.update((d) => { d.state.bandsConfirmed = true; }); return; }
    if (hit('[data-welcome-hide]')) {
      store.update((d) => { d.state.welcomeDone = true; });
      toast('OP-Termin, Bänder und Geräte findest du in den Einstellungen.');
      return;
    }
    if (hit('[data-clear-confirm]')) {
      if (!clearChecked) return;
      const note = clearNote.trim();
      store.update((d) => { d.state.postOpClearance = clearance(note); });
      clearChecked = false; clearNote = '';
      toast('Freigabe gespeichert.');
      return;
    }
    if (hit('[data-enter-p4]')) {
      const data = store.get();
      const p4 = content.phases.find((p) => (p.kind ?? 'prehab') === 'postop');
      if (!p4) return;
      const can = canEnterPhase(p4, data.settings, data.state, todayISO());
      if (!can.ok) { toast(can.reasons[0] || 'Noch nicht möglich.', { kind: 'accent', ms: 4000 }); return; }
      store.update((d) => switchPhase(d, p4));
      return;
    }
    if (hit('[data-end-clear]')) {
      const ok = await confirmDialog({
        title: 'Entlastung vorzeitig beendet?',
        text: 'Nur bestätigen, wenn dein Arzt die Entlastungsphase ausdrücklich beendet hat. Danach planst du die Reha mit deiner Physio.',
        confirm: 'Ja, Arzt hat freigegeben',
      });
      if (!ok) return;
      sheet?.dlg.close();
      store.update((d) => { d.state.postOpEndClearance = clearance('Vorzeitige Freigabe durch Arzt'); });
      confetti();
      return;
    }
    const b = hit('[data-rec]');
    if (!b) return;
    const status = b.dataset.rec;
    let consult = false;
    store.update((d) => {
      const s = d.sessions.find((x) => x.id === b.dataset.sid);
      const rec = s?.recommendations?.[Number(b.dataset.i)];
      if (!rec) return;
      consult = rec.action === 'consult';
      rec.status = status;
      if (status === 'accepted') d.state = applyRecommendation(d.state, rec);
    });
    toast(consult ? 'Zur Kenntnis genommen' : status === 'accepted' ? 'Übernommen. Zurück geht jederzeit.' : 'Verworfen');
  }

  // the tab may stay open over midnight (PWA in the background) → re-render on a new day
  const onVisible = () => { if (document.visibilityState !== 'hidden' && todayISO() !== renderedDay) draw(); };
  // only the small sync dot follows the sync status (no full redraw)
  const onSync = () => {
    const host = root.querySelector('[data-sync-dot-host]');
    if (host) host.innerHTML = String(syncDot(getSync()?.getStatus() ?? null));
  };
  const onSyncTap = (e) => {
    if (!e.target.closest?.('[data-sync-reauth-quick]')) return;
    getSync()?.syncNow({ interactive: true }).then((r) => { if (r?.ok) toast('Abgeglichen'); });
  };

  draw();
  const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined';
  if (hasDom) document.body.classList.add('is-today');
  root.addEventListener('click', onClick);
  root.addEventListener('click', onSyncTap);
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  if (hasDom) { document.addEventListener('visibilitychange', onVisible); window.addEventListener('focus', onVisible); window.addEventListener('pt-sync-status', onSync); }
  const unsub = store.subscribe(draw);
  return () => {
    unsub();
    if (hasDom) {
      document.body.classList.remove('is-today');
      window.removeEventListener('pt-sync-status', onSync);
      document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible);
    }
    root.removeEventListener('click', onClick);
    root.removeEventListener('click', onSyncTap);
    root.removeEventListener('change', onChange);
    root.removeEventListener('input', onInput);
  };
}
