// Plan (SPEC §23.5): the way as one vertical line (last units → today → suggestions → phases → surgery),
// then the units of the phase, its criteria and all phases.
import { html, raw, render as paint } from '../render.js';
import { todayISO, formatDE, parseISODate } from '../util/date.js';
import { phaseProgress, nextWorkout, levelOf, phaseWorkouts, exerciseAvailable, plannedWorkoutMinutes, buildSessionPlan, cardioWorkoutsFor, balanceWorkoutFor, getWorkout } from '../logic/progression.js';
import { ownsRowingMachine, missingEquipment, EQUIPMENT_INFO } from '../logic/equipment.js';
import { estimateWorkoutMinutes } from '../logic/duration.js';
import { cardioMainLabel } from '../logic/cardio.js';
import { duplicateAsCustom } from '../logic/custom-workouts.js';
import { evaluateBadges, XP } from '../logic/motivation.js';
import { phaseSchedule, scheduleHint, canEnterPhase, postOpStatus } from '../logic/schedule.js';
import { recommend, planAhead, startable, unitTitle, cardioTone } from '../logic/recommend.js';
import { dayOf, sessionLight } from '../logic/stats.js';
import { shapeSvg, shapeForLight } from '../components/shapes.js';
import {
  ICON, BLOCK_LONG, TRAFFIC_SHORT, applyFontScale, pageHeader, gearLink, doseText, bandInfo, workoutItems,
  workoutSplit, confirmDialog, toast, awardBadges, shortDate, safeData, fmtMinutes,
} from './ui.js';
import { confetti } from '../components/celebrate.js';

export const title = 'Plan';

/**
 * Switch the current phase (pure on a data draft): sets phaseId, resets rotation to A, records
 * phaseHistory. Returns the draft.
 * @param {any} d data draft  @param {any} phase target phase
 */
export function switchPhase(d, phase, today = todayISO()) {
  d.state.phaseId = phase.id;
  d.state.nextWorkoutId = phase.workouts?.A ?? d.state.nextWorkoutId;
  d.state.phaseHistory = [...(d.state.phaseHistory || []), { phaseId: phase.id, startedAt: today }];
  return d;
}

/** Toggle exit criterion index for a phase (pure on a draft). */
export function toggleCriterion(d, phaseId, index) {
  const cur = new Set(d.state.exitCriteriaDone?.[phaseId] || []);
  if (cur.has(index)) cur.delete(index); else cur.add(index);
  d.state.exitCriteriaDone = { ...(d.state.exitCriteriaDone || {}), [phaseId]: [...cur].sort((a, b) => a - b) };
  return d;
}

/**
 * New `exerciseToggles` after switching an exercise on/off (pure).
 * Allowed exercises: off → `false`, on → key removed. Exercises with `postOpAllowed: false`: on → `true`
 * (explicitly enabled for the post-op phase), off → key removed (blocked again by default).
 * @param {Record<string, boolean>} toggles @param {{id: string, postOpAllowed?: boolean}} ex @param {boolean} on
 */
export function setToggle(toggles, ex, on) {
  const next = { ...(toggles || {}) };
  if (ex.postOpAllowed === false) { if (on) next[ex.id] = true; else delete next[ex.id]; }
  else if (on) delete next[ex.id];
  else next[ex.id] = false;
  return next;
}

/** Unique exercise ids of a list of workouts (session order). */
export function exerciseIdsOf(workouts) {
  const out = [];
  for (const w of workouts || []) for (const it of workoutItems(w)) if (!out.includes(it.exerciseId)) out.push(it.exerciseId);
  return out;
}

const fmtRange = (s) => (s?.start && s?.end ? `${shortDate(s.start)} bis ${shortDate(s.end)}` : '');
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const dm = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
const kindClass = (kind) => (kind === 'cardio' ? 'is-cardio' : kind === 'strength' || kind === 'short' || kind === 'custom' ? 'is-strength' : 'is-easy');
const REST_WORD = { pause: 'Pause', relief: 'Pause oder Knie-Entlastung', consult: 'Pause', opday: 'OP', clearance: 'Freigabe fehlt noch', enter: 'Entlastungsphase starten', after: 'Plan von Physio oder Arzt' };

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, navigate }) {
  const open = new Set();

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const { state, settings, sessions } = data;
    const today = todayISO();
    const phases = content.phases;
    const phase = phases.find((p) => p.id === state.phaseId) ?? phases[0];
    if (!phase) { paint(root, html`${pageHeader({ title: 'Plan', actions: gearLink() })}<p class="placeholder">Keine Phasen geladen.</p>`); return; }
    const pIdx = phases.indexOf(phase);
    const nextPhase = phases[pIdx + 1];
    const isPostOp = (phase.kind ?? 'prehab') === 'postop';
    const prog = phaseProgress(state, phase, sessions, { today, settings, surgeryDate: settings.surgeryDate });
    const metCount = prog.criteria.filter((c) => c.ticked || c.met === true).length;
    const nextW = nextWorkout(state, phases, content.workouts);
    const sched = phaseSchedule(phases, settings.surgeryDate, { prehabStart: settings.prehabStart });
    const schedOf = (id) => sched?.find((x) => x.phaseId === id) ?? null;
    const hint = scheduleHint(phases, settings, state, today);
    const post = postOpStatus(settings, state, today);
    const rec = recommend(data, content, today);
    // surgery is over and no other phase was chosen: the units of the old phase stay readable, but nothing starts here
    const can = new Set(startable(data, content, today).map((x) => x.id));
    const pw = phaseWorkouts(phase, content.workouts);
    const hasRower = ownsRowingMachine(settings);
    const rowingInPhase = pw.cardio.length > 0;
    pw.cardio = cardioWorkoutsFor(phase, content.workouts, settings);
    const balanceInPhase = !!pw.balance;
    pw.balance = balanceWorkoutFor(phase, content.workouts, settings);
    // as planned at the session start (rowing warm-up per default, fitted to the time budget)
    const minutes = (w) => (w.phaseId === state.phaseId ? plannedWorkoutMinutes(w, state, content, settings).minutes : estimateWorkoutMinutes(w, content, state, settings));
    const withRow = (w) => w.phaseId === state.phaseId && plannedWorkoutMinutes(w, state, content, settings).rowWarmup;
    const nextGate = nextPhase ? canEnterPhase(nextPhase, settings, state, today) : { ok: true, reasons: [] };
    const exOf = (id) => content.exercises.find((e) => e.id === id);
    const exName = (id) => exOf(id)?.name ?? id;

    /* ---------------- the way: last units → today → suggestions → phases → surgery ---------------- */
    const node = ({ date, cls = '', title: t, sub = '', trail = '', href = '', attrs = '' }) => {
      const body = html`<span class="tl__date">${date}</span><span class="tl__mark" aria-hidden="true"></span>
        <span class="tl__body"><span class="tl__title">${t}</span>${sub ? html`<span class="tl__sub">${sub}</span>` : ''}</span>${trail ? html`<span class="tl__trail">${trail}</span>` : ''}`;
      return html`<li class="tl__item ${cls}" ${raw(attrs)}>${href ? html`<a class="tl__row" href="${href}">${body}</a>` : html`<div class="tl__row">${body}</div>`}</li>`;
    };
    const dayLabel = (iso) => html`${WD[parseISODate(iso).getDay()]} <span class="tl__dm">${dm(iso)}</span>`;
    const lightOf = (s) => { const l = sessionLight(s); return l ? html`${raw(shapeSvg(shapeForLight(l), 20))}<span class="visually-hidden">Ampel ${TRAFFIC_SHORT[l]}</span>` : ''; };
    const past = sessions.filter((s) => s.status === 'done').slice().sort((x, y) => (dayOf(x) < dayOf(y) ? -1 : dayOf(x) > dayOf(y) ? 1 : 0)).slice(-4);
    const sName = (s) => { const w = getWorkout(s.workoutId, content, state); return w ? unitTitle(w, phases) : 'Training'; };
    const recW = rec.workoutId ? getWorkout(rec.workoutId, content, state) : null;
    const planned = (r) => {
      const w = r.workoutId ? getWorkout(r.workoutId, content, state) : null;
      return r.mode === 'train' && w ? { title: r.title, sub: `${fmtMinutes(minutes(w))}${r.kind === 'cardio' ? `, ${cardioTone(w, content, state)}` : ''}`, cls: kindClass(r.kind) } : { title: REST_WORD[r.mode] ?? 'Frei, wenn du magst', sub: '', cls: 'is-pause' };
    };
    const calm = ['train', 'pause', 'relief'].includes(rec.mode);
    const ahead = calm ? planAhead(data, content, today, 7).slice(1).filter((r) => !settings.surgeryDate || r.date < settings.surgeryDate) : [];
    const later = phases.slice(pIdx + 1);
    const surgeryNode = settings.surgeryDate && !post.surgeryPassed ? node({ date: dm(settings.surgeryDate), cls: 'is-op', title: 'OP', sub: formatDE(settings.surgeryDate, { weekday: false }) }) : '';
    const phaseNode = (p) => { const s = schedOf(p.id); return node({ date: s && s.start > today ? `ab ${dm(s.start)}` : '', cls: 'is-phase', title: p.name, sub: s ? (s.start <= today ? `seit ${dm(s.start)} vorgesehen` : '') : p.plannedWeeks ? `etwa ${String(p.plannedWeeks).replace('.', ',')} Wochen` : '' }); };
    const way = html`<ol class="tl" aria-label="Dein Weg">
      ${past.map((s) => node({ date: dayLabel(dayOf(s)), cls: `is-past ${kindClass(s.kind ?? 'strength')}`, title: sName(s), trail: lightOf(s), href: `#/verlauf?session=${encodeURIComponent(s.id)}` }))}
      ${node({ date: 'Heute', cls: `is-today ${recW ? kindClass(rec.kind) : 'is-pause'}`, title: state.activeSession ? 'Training läuft' : rec.title, sub: recW && !state.activeSession ? fmtMinutes(minutes(recW)) : '', href: state.activeSession ? '#/session' : '#/heute', trail: raw(ICON.chev), attrs: 'aria-current="date"' })}
      ${ahead.map((r) => { const x = planned(r); return node({ date: dayLabel(r.date), cls: `is-ahead ${x.cls}`, title: x.title, sub: x.sub }); })}
      ${ahead.length ? html`<li class="tl__note">Die kommenden Tage sind ein Vorschlag. Heute passt sich jeden Tag an dein Knie an.</li>` : ''}
      ${later.filter((p) => (p.kind ?? 'prehab') === 'prehab' && !post.surgeryPassed).map(phaseNode)}
      ${surgeryNode}
      ${later.filter((p) => (p.kind ?? 'prehab') === 'postop').map(phaseNode)}
    </ol>`;

    /* ---------------- units ---------------- */
    /** Items as the session would plan them (upgrades / fallbacks for the owned equipment), current phase only. */
    const planItems = (w) => {
      if ((w.kind ?? 'strength') === 'cardio' || w.phaseId !== state.phaseId) return workoutItems(w);
      const plan = buildSessionPlan(w, state, content, { settings, rowWarmup: false, rowFinisher: false, fit: false });
      return plan.exercises.map((e) => ({ exerciseId: e.exerciseId, section: e.section, note: e.note, upgradedFrom: e.upgradedFrom, upgradeChip: e.upgradeChip, newVariant: e.newVariant, fallbackFrom: e.fallbackFrom }));
    };
    const exRow = (it) => {
      const ex = exOf(it.exerciseId);
      if (!ex) return '';
      const li = levelOf(state, ex.id, ex);
      const lvl = ex.levels[li];
      const off = !exerciseAvailable(ex, phase, state);
      const missing = missingEquipment(ex, settings);
      const variant = `${it.newVariant ? 'neu: ' : ''}${it.upgradeChip || 'Variante'}`;
      const from = it.fallbackFrom ? `${it.upgradedFrom ? `${variant}, ` : ''}statt ${exName(it.fallbackFrom)} (${missingEquipment(exOf(it.fallbackFrom), settings).length ? 'Gerät fehlt' : 'Schulter-Schutz'})`
        : it.upgradedFrom ? `${variant}, statt ${exName(it.upgradedFrom)}` : '';
      const notes = [off ? 'deaktiviert' : '', from, missing.length ? `fehlt: ${missing.map((m) => EQUIPMENT_INFO[m]?.label ?? m).join(', ')}` : '', it.note, isPostOp ? ex.postOpNote : ''].filter(Boolean);
      return html`<li><a class="row-link ex-row${off ? ' is-off' : ''}" href="#/uebung/${encodeURIComponent(ex.id)}?from=plan">
        <span class="grow"><span class="row-link__title ex-row__name">${ex.name}</span>
          <span class="row-link__sub">${doseText(ex, lvl)}${ex.levels.length > 1 ? `, Stufe ${li + 1} von ${ex.levels.length}` : ''}${lvl.band ? html` <i class="tr-swatch" style="--band:${bandInfo(settings, lvl.band).color}"></i>${bandInfo(settings, lvl.band).label}` : ''}</span>
          ${notes.map((n) => html`<span class="row-link__sub">${n}</span>`)}</span>${raw(ICON.chev)}</a></li>`;
    };

    /** One unit (A/B/C, short, rowing, relief, balance). @param {any} w */
    const unit = (w) => {
      const kind = w.kind ?? 'strength';
      const isNext = nextW?.id === w.id && can.has(w.id);
      const split = workoutSplit(w);
      const items = planItems(w);
      const secs = kind === 'cardio' ? ['warmup', 'cardio', 'cooldown'] : ['warmup', 'knee', 'archery', 'cooldown'];
      const groups = secs.map((sec) => ({ sec, items: items.filter((i) => i.section === sec) })).filter((g) => g.items.length);
      const blockTitle = (sec) => (['knee', 'archery', 'cardio'].includes(sec) ? w.blocks.find((x) => x.id === sec)?.title ?? BLOCK_LONG[sec] : BLOCK_LONG[sec]);
      const lbl = kind === 'cardio' ? String(cardioMainLabel(w, content, state) ?? '').replace(/\s*·\s*RPE .*$/, '') : '';
      const sub = kind === 'cardio' ? `${fmtMinutes(minutes(w))}${lbl ? `, ${lbl}` : ''}`
        : kind === 'relief' ? `${fmtMinutes(minutes(w))}, sanft und jederzeit`
          : kind === 'balance' ? `${fmtMinutes(minutes(w))}, ${split.knee} Balance-Übungen`
            : `${fmtMinutes(minutes(w))}${withRow(w) ? ' mit 10 min Rudern' : ''}, ${split.knee} Knie, ${split.archery} Bogen`;
      return html`<details class="fold unit" data-wid="${w.id}" ${open.has(w.id) ? 'open' : ''}>
        <summary><span class="grow"><span class="unit__name">${w.name}</span><span class="row-link__sub">${sub}</span>${isNext ? html`<span class="unit__next">Als Nächstes</span>` : ''}</span></summary>
        ${w.description ? html`<p class="unit__desc">${w.description}</p>` : ''}
        ${groups.map((g) => html`<h4 class="unit__sec${g.sec === 'cardio' ? ' is-blue' : ''}">${blockTitle(g.sec)}</h4><ul class="rows">${g.items.map(exRow)}</ul>`)}
        <div class="btn-row unit__acts">
          ${can.has(w.id) ? html`<a class="btn btn--strong" href="#/session?workout=${encodeURIComponent(w.id)}">${raw(ICON.play)} Starten</a>` : ''}
          ${kind === 'strength' && !isNext ? html`<button type="button" class="btn btn--outline" data-pick="${w.id}">Als Nächstes setzen</button>` : ''}
          ${!['cardio', 'relief', 'balance'].includes(kind) ? html`<button type="button" class="btn btn--outline" data-copy="${w.id}">Als eigenes Workout kopieren</button>` : ''}
        </div></details>`;
    };

    const units = html`<section class="units" aria-labelledby="units-title"><h2 class="section-title" id="units-title">Kraft</h2>
        ${pw.rotation.map(unit)}${pw.short ? unit(pw.short) : ''}
      ${pw.cardio.length ? html`<h2 class="section-title is-blue">Rudern</h2>${pw.cardio.map(unit)}
          <details class="fold"><summary>Warum rudern?</summary><p>Eigene Ausdauer-Einheiten neben der Kraft. Die Schmerz-Ampel gilt auch beim Rudern. „Grundlage lang“ hilft beim Abnehmen: Die Kalorien kommen vor allem aus dem Wochenumfang, der größte Hebel bleibt die Ernährung.</p></details>`
        : isPostOp ? html`<h2 class="section-title is-blue">Rudern</h2><p>In der Entlastungsphase nicht erlaubt. Es kommt erst wieder, wenn dein Team es freigibt.</p>`
          : rowingInPhase && !hasRower ? html`<h2 class="section-title is-blue">Rudern</h2><a class="row-link" href="#/ausruestung" data-row-hint><span class="grow">Rudern ist ausgeblendet. <strong>Rudergerät in Ausrüstung abhaken</strong>, dann kommen Rudereinheiten, Aufwärmen und Finisher dazu.</span>${raw(ICON.chev)}</a>` : ''}
      ${pw.relief || pw.balance || balanceInPhase ? html`<h2 class="section-title">Leicht und locker</h2>
        ${pw.relief ? html`${unit(pw.relief)}` : ''}
        ${pw.balance ? unit(pw.balance) : balanceInPhase && !isPostOp ? html`<a class="row-link" href="#/ausruestung" data-balance-hint><span class="grow">Balance ist ausgeblendet. <strong>Schwingplatte oder Balance-Kissen in Ausrüstung abhaken</strong>, dann kommen die Einheit und die Varianten im Krafttraining dazu.</span>${raw(ICON.chev)}</a>` : ''}
        <p class="field__hint">Zählt nicht fürs Wochenziel. Knie-Entlastung ersetzt keine Behandlung: Bei stärkerem Schmerz oder Schwellung Physio fragen.${pw.balance ? ' Balance: beide Beine, links höchstens Schmerz 3 von 10.' : ''}</p>` : ''}
    </section>`;

    /* ---------------- current phase ---------------- */
    const lockReasons = (reasons) => html`<ul class="pv-reasons">${reasons.map((r) => html`<li>${r}</li>`)}</ul>`;
    const cur = schedOf(phase.id);
    const phaseBox = html`<section aria-labelledby="phase-title">
      <h2 class="section-title" id="phase-title">${phase.name}</h2>
      ${cur ? html`<p class="muted mb-0">${fmtRange(cur)}</p>` : ''}
      <p class="phase-facts">${prog.sessionsInPhase} ${prog.sessionsInPhase === 1 ? 'Einheit' : 'Einheiten'} in ${prog.weeksInPhase ?? 0} ${(prog.weeksInPhase ?? 0) === 1 ? 'Woche' : 'Wochen'}${prog.sessionsInPhase ? `, ${Math.round(prog.greenRatio * 100)} % grün` : ''}</p>
      ${isPostOp ? html`<p class="hd-warn"><span aria-hidden="true">${raw(shapeSvg('stop', 26))}</span><span><strong>Nur nach Freigabe durch Arzt/Physio, deren Protokoll hat Vorrang.</strong> ${phase.redFlagNote ?? ''}</span></p>
        <p>${post.week ? `Woche ${Math.min(6, post.week)} von 6. ` : ''}${post.ended ? (post.message ?? phase.endNote) : 'Sechs Wochen ohne Belastung des operierten Beins. Training im Sitzen und Liegen.'}</p>${phase.gaitNote ? html`<p>${phase.gaitNote}</p>` : ''}` : ''}
      ${hint.text ? html`<p>${hint.text}</p>` : !settings.surgeryDate ? html`<a class="row-link" href="#/mehr?focus=surgeryDate"><span class="grow">Mit OP-Termin zeigt der Plan, wann welche Phase dran ist.</span>${raw(ICON.chev)}</a>` : ''}
      <details class="fold" data-pid="about" ${open.has('ph:about') ? 'open' : ''}><summary>Worum es geht</summary><p>${phase.description}</p></details>
      ${phase.exitCriteria?.length ? html`<details class="fold" data-pid="crit" ${open.has('ph:crit') || prog.suggestReady ? 'open' : ''}><summary><span class="grow">Bereit für die nächste Phase?</span><span class="num muted">${metCount} von ${prog.criteriaTotal}</span></summary>
        <p class="muted">Hake ab, was du sicher schaffst. Manches erkennt die App aus deinen Daten.</p>
        <ul class="rows crits">${prog.criteria.map((c) => {
          const auto = c.met === true && !c.ticked;
          return html`<li><label class="check-row"><input type="checkbox" data-crit="${c.index}" ${c.ticked || auto ? 'checked' : ''}><span class="grow">${c.text}${c.hint || auto ? html`<span class="row-link__sub">${auto ? 'Aus deinen Daten erfüllt. ' : c.met === false ? 'Noch nicht erfüllt. ' : ''}${c.hint}</span>` : ''}</span></label></li>`;
        })}</ul>
        ${nextPhase ? (!nextGate.ok ? html`<div class="mt-4"><p class="strong mb-0">„${nextPhase.name}“ ist noch gesperrt</p>${lockReasons(nextGate.reasons)}<p class="field__hint">Nach der OP bestätigst du die Freigabe auf „Heute“. Bis dahin gilt: ausgeruht und ohne Schwellung in die OP.</p></div>`
          : prog.suggestReady ? html`<button type="button" class="btn btn--strong btn--block mt-4" data-advance>Nächste Phase starten</button><p class="field__hint mt-2">Du entscheidest, am besten nach Rücksprache mit deiner Physio.</p>`
            : html`<p class="field__hint mt-4">Wenn alles erfüllt ist, kannst du hier in „${nextPhase.name}“ wechseln.</p>`) : ''}
      </details>` : ''}
    </section>`;

    /** Exercise toggles for the post-op phase. */
    const togglesBox = () => {
      const ids = exerciseIdsOf([...pw.rotation, pw.short].filter(Boolean));
      const inPlan = ids.map(exOf).filter(Boolean);
      const blocked = content.exercises.filter((e) => e.postOpAllowed === false && e.block !== 'cardio' && !ids.includes(e.id));
      const row = (ex) => {
        const on = exerciseAvailable(ex, phase, state);
        return html`<label class="switch-row"><span class="grow">${ex.name}<span class="row-link__sub">${ex.postOpAllowed === false ? (on ? 'Von dir freigeschaltet' : 'Nach der OP gesperrt (Belastung des linken Beins)') : on ? 'Für mich freigegeben' : 'Deaktiviert, wird übersprungen'}</span></span>
          <input type="checkbox" class="switch" data-toggle-ex="${ex.id}" ${on ? 'checked' : ''} aria-label="${ex.name} ${on ? 'deaktivieren' : 'freigeben'}"></label>`;
      };
      return html`<h2 class="section-title">Übungen nach deinem Protokoll</h2>
        <p class="muted">Jedes OP-Team arbeitet etwas anders, zum Beispiel beim erlaubten Beugewinkel. Schalte aus, was dein Arzt oder deine Physio noch nicht möchte.</p>
        <div class="rows toggles">${inPlan.map(row)}</div>
        ${blocked.length ? html`<details class="fold" data-pid="blocked" ${open.has('ph:blocked') ? 'open' : ''}><summary>Gesperrte Übungen (${blocked.length})</summary>
          <p class="muted">Diese Übungen belasten das operierte Bein. Nur einschalten, wenn dein Team es ausdrücklich erlaubt.</p><div class="rows toggles">${blocked.map(row)}</div></details>` : ''}`;
    };

    /** Other phases: dates, units, switch. */
    const phaseItem = (p, i) => {
      const s = schedOf(p.id);
      const pk = (p.kind ?? 'prehab') === 'postop';
      const gate = canEnterPhase(p, settings, state, today);
      const ws = phaseWorkouts(p, content.workouts);
      const isCur = i === pIdx;
      const status = isCur ? 'Aktuelle Phase' : i < pIdx ? 'Vorbei' : pk && !gate.ok ? 'Gesperrt bis nach der OP' : 'Kommt noch';
      const bal = balanceWorkoutFor(p, content.workouts, settings);
      const all = [...ws.rotation, ws.short, ...cardioWorkoutsFor(p, content.workouts, settings), bal].filter(Boolean);
      return html`<details class="fold" data-pid="${p.id}" ${open.has(`ph:${p.id}`) ? 'open' : ''}>
        <summary><span class="grow"><span class="unit__name">${p.name}</span><span class="row-link__sub">${status}${s ? `, ${fmtRange(s)}` : p.plannedWeeks ? `, etwa ${String(p.plannedWeeks).replace('.', ',')} Wochen` : ''}</span></span></summary>
        <ul class="facts">${all.map((w) => html`<li><span class="grow">${w.name}</span><span class="num muted">${fmtMinutes(minutes(w))}</span></li>`)}</ul>
        ${pk && p.clearanceNote ? html`<p class="muted">${p.clearanceNote}</p>` : ''}
        ${pk && !gate.ok ? html`<p class="strong mb-0">Noch gesperrt</p>${lockReasons(gate.reasons)}` : ''}
        ${isCur ? '' : html`<button type="button" class="btn btn--outline" data-phase="${p.id}" ${gate.ok ? '' : 'disabled'}>${i < pIdx ? 'Zurück zu dieser Phase' : 'Zu dieser Phase wechseln'}</button>`}
      </details>`;
    };

    paint(root, html`
      ${pageHeader({ title: 'Plan', actions: gearLink() })}
      <nav class="twolinks" aria-label="Übungen und eigene Workouts"><a href="#/uebungen">Alle Übungen${raw(ICON.chev)}</a><a href="#/eigene">Eigene Workouts${raw(ICON.chev)}</a></nav>
      <div class="cols"><div>${way}${phaseBox}</div>
      <div>${units}${isPostOp ? togglesBox() : ''}
      <h2 class="section-title">Alle Phasen</h2>${phases.map(phaseItem)}</div></div>`);
  };

  const onClick = async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const id = pick.dataset.pick;
      store.update((d) => { d.state.nextWorkoutId = id; });
      toast(`${content.workouts.find((w) => w.id === id)?.name ?? 'Training'} ist jetzt als Nächstes dran`);
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      e.preventDefault();
      const data = store.get();
      try {
        const res = duplicateAsCustom(data.state, copy.dataset.copy, content, { settings: data.settings });
        store.update((d) => {
          d.state = res.state;
          awardBadges(d, content.badges, evaluateBadges, { today: todayISO(), xpPerBadge: XP.badge });
        });
        toast(`„${res.workout.name}“ angelegt – jetzt anpassen`);
        navigate(`/eigene/${encodeURIComponent(res.workout.id)}`);
      } catch (err) {
        toast(err?.message || 'Kopieren fehlgeschlagen', { kind: 'accent' });
      }
      return;
    }
    if (e.target.closest('[data-advance]')) {
      const data = safeData(store.get());
      const phases = content.phases;
      const cur = phases.findIndex((p) => p.id === data.state.phaseId);
      const next = phases[cur + 1];
      if (!next) return;
      const gate = canEnterPhase(next, data.settings, data.state, todayISO());
      if (!gate.ok) { toast(gate.reasons[0] || 'Noch gesperrt', { kind: 'accent' }); return; }
      const ok = await confirmDialog({ title: `${next.name} starten?`, text: 'Neue Übungen und Dosierungen. Deine bisherigen Stufen bleiben erhalten. Du kannst jederzeit zurückwechseln.', confirm: 'Nächste Phase starten', cancel: 'Noch nicht' });
      if (!ok) return;
      store.update((d) => switchPhase(d, next));
      confetti();
      toast(`${next.name} hat begonnen`);
      return;
    }
    const ph = e.target.closest('[data-phase]');
    if (ph) {
      const target = content.phases.find((p) => p.id === ph.dataset.phase);
      const data = safeData(store.get());
      const gate = canEnterPhase(target, data.settings, data.state, todayISO());
      if (!gate.ok) { toast(gate.reasons[0] || 'Noch gesperrt', { kind: 'accent' }); return; }
      const curOrder = content.phases.find((p) => p.id === data.state.phaseId)?.order ?? 0;
      const back = target.order < curOrder;
      const ok = await confirmDialog({
        title: `Zu „${target.name}“ wechseln?`,
        text: back ? 'Ein Schritt zurück ist völlig okay – zum Beispiel nach einer Reizung. Die Rotation startet wieder bei Training A.' : 'Die Ausstiegskriterien der aktuellen Phase sind noch nicht alle erfüllt. Wechsle nur nach Rücksprache.',
        confirm: 'Wechseln',
      });
      if (!ok) return;
      store.update((d) => switchPhase(d, target));
      toast(`Phase gewechselt: ${target.name}`);
    }
  };

  const onChange = async (e) => {
    const tog = e.target.closest('[data-toggle-ex]');
    if (tog) {
      const ex = content.exercises.find((x) => x.id === tog.dataset.toggleEx);
      if (!ex) return;
      const on = tog.checked;
      if (on && ex.postOpAllowed === false) {
        const ok = await confirmDialog({
          title: `${ex.name} freischalten?`,
          text: 'Diese Übung belastet das operierte Bein. Nur einschalten, wenn dein Team es ausdrücklich erlaubt.',
          confirm: 'Team hat es erlaubt',
        });
        if (!ok) { tog.checked = false; return; }
      }
      store.update((d) => { d.state.exerciseToggles = setToggle(d.state.exerciseToggles, ex, on); });
      toast(on ? `${ex.name}: freigegeben` : `${ex.name}: deaktiviert`);
      return;
    }
    const cb = e.target.closest('[data-crit]');
    if (!cb) return;
    const data = safeData(store.get());
    const phaseId = data.state.phaseId;
    const idx = Number(cb.dataset.crit);
    const ticked = (data.state.exitCriteriaDone?.[phaseId] || []).includes(idx);
    // auto-met criteria: unchecking has no effect unless they were ticked manually
    if (!ticked && !cb.checked) { cb.checked = true; toast('Dieses Kriterium ist laut deinen Daten bereits erfüllt.'); return; }
    store.update((d) => toggleCriterion(d, phaseId, idx));
  };

  const onToggle = (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement)) return;
    const key = d.dataset.wid ?? (d.dataset.pid ? `ph:${d.dataset.pid}` : null);
    if (!key) return;
    if (d.open) open.add(key); else open.delete(key);
  };

  draw();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('toggle', onToggle, true);
  const unsub = store.subscribe(draw);
  return () => {
    unsub();
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    root.removeEventListener('toggle', onToggle, true);
  };
}
