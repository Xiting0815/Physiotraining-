// Exercise detail (SPEC §23.8).
import { html, raw, render as paint } from '../render.js';
import { levelOf } from '../logic/progression.js';
import { equipmentNeeds, missingEquipment, upgradeRules, fallbackRules } from '../logic/equipment.js';
import { dayOf } from '../logic/stats.js';
import { shoulderProtect, isShoulderExercise, SHOULDER_NOTE, DRAW_NOTE } from '../logic/shoulder.js';
import { shortFor, stepsFor, feelFor, setupFor } from '../logic/exercise-text.js';
import { shapeSvg } from '../components/shapes.js';
import { lineChart } from '../components/charts.js';
import { rowingPhases, INTENSITY_LABELS } from '../logic/cardio.js';
import {
  ICON, SIDE_LABEL, applyFontScale, pageHeader, doseText,
  bandInfo, workoutItems, shortDate, confirmDialog, toast,
  safeData, fmtDuration
} from './ui.js';
import { availability, blockLabel, equipLabel, fmtClock } from './v2-shared.js';

/**
 * Rowing level preview: timer phases (from cardio.rowingPhases) + totals.
 * @returns {{phases: {label: string, seconds: number, intensity: string, kind: string}[], totalSec: number, workSec: number}}
 */
export function rowingLevelPreview(ex, levelIndex, content) {
  const phases = rowingPhases({ exercises: [{ exerciseId: ex.id, level: levelIndex }] }, content);
  return {
    phases: phases.map((p) => ({ label: p.label, seconds: p.seconds, intensity: p.intensity, kind: p.kind })),
    totalSec: phases.reduce((a, p) => a + p.seconds, 0),
    workSec: phases.filter((p) => p.kind === 'work').reduce((a, p) => a + p.seconds, 0),
  };
}

/** Human description of a rowing level, e.g. „6 × 1:00 zügig, dazwischen 1:00 locker rudern“. */
export function rowingLevelText(ex, lvl) {
  if (!lvl) return '';
  const it = INTENSITY_LABELS[lvl.intensity] ?? '';
  if (Array.isArray(lvl.phases) && lvl.phases.length) return lvl.phases.map((p) => `${p.label} (${fmtClock(p.seconds)})`).join(' → ');
  if ((lvl.sets ?? 1) > 1) {
    const rest = lvl.rest ? `, dazwischen ${fmtClock(lvl.rest)} ${lvl.restActive ? 'locker rudern' : 'Pause'}` : '';
    return `${lvl.sets} × ${fmtClock(lvl.seconds)} ${it}${rest}`;
  }
  return `${fmtDuration(lvl.seconds)} ${it} am Stück`.replace(/\s+/g, ' ').trim();
}

export const title = 'Übung';

/**
 * Per-session history of one exercise (done sessions, oldest first).
 * metric: hold → longest hold (s); timed → total seconds; reps → total reps of done sets.
 * @param {any[]} sessions @param {any} ex
 * @returns {{date: string, sessionId: string, level: number, sets: number, reps: number, hold: number, seconds: number, value: number, painDuring: number|null, rpe: number|null, band: string|null}[]}
 */
export function exerciseHistory(sessions, ex) {
  const out = [];
  for (const s of sessions || []) {
    if (s?.status !== 'done') continue;
    for (const e of s.exercises || []) {
      if (e.exerciseId !== ex.id || e.skipped) continue;
      const done = (e.sets || []).filter((x) => x?.done);
      if (!done.length) continue;
      const reps = done.reduce((a, x) => a + (x.reps || 0), 0);
      const hold = done.reduce((a, x) => Math.max(a, x.hold || 0), 0);
      const seconds = done.reduce((a, x) => a + (x.seconds || 0), 0);
      const band = done.map((x) => x.band).filter(Boolean).at(-1) ?? null;
      const value = ex.type === 'hold' ? hold : ex.type === 'timed' ? seconds : reps;
      out.push({ date: dayOf(s), sessionId: s.id, level: e.level ?? 0, sets: done.length, reps, hold, seconds, value, painDuring: e.painDuring ?? null, rpe: e.rpe ?? null, band });
    }
  }
  return out;
}

const plainLabel = (t) => String(t ?? '').replace(/^Stufe \d+\s*·\s*/, '').replace(/\s*·\s*RPE .*$/, '');
const squash = (t) => String(t ?? '').replace(/\s+/g, '').toLowerCase();
const sameText = (label, dose) => !!dose && squash(label).includes(squash(dose));

const niceMax = (v) => {
  if (v <= 10) return 10;
  const steps = [12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 300, 400, 600];
  return steps.find((s) => s >= v) ?? Math.ceil(v / 100) * 100;
};

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, params, query }) {
  const ex = content.exercises.find((e) => e.id === params.id);
  const back = query.from === 'plan' ? '#/plan' : query.from === 'verlauf' ? '#/verlauf' : '#/uebungen';
  if (!ex) {
    paint(root, html`${pageHeader({ title: 'Übung nicht gefunden', back })}
      <p>Diese Übung gibt es nicht (mehr).</p><a class="btn btn--strong" href="#/uebungen">Alle Übungen</a>`);
    return undefined;
  }
  document.title = `${ex.name} · Physio`;
  // v5: a sling variant counts as „enthalten“ where its base exercise is planned (it replaces it when owned)
  const baseIds = new Set([ex.id, ...[...upgradeRules(content.exercises)].filter(([, rules]) => rules.some((r) => r.exerciseId === ex.id)).map(([from]) => from)]);
  const usedIn = content.workouts.filter((w) => workoutItems(w).some((it) => baseIds.has(it.exerciseId)) && (ex.postOpAllowed !== false || content.phases.find((p) => p.id === w.phaseId)?.kind !== 'postop' || baseIds.size === 1));
  const exById = (id) => content.exercises.find((e) => e.id === id);
  const cardio = ex.block === 'cardio';

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const { settings, state } = data;
    const li = levelOf(state, ex.id, ex);
    const lvl = ex.levels[li];
    const hist = exerciseHistory(data.sessions, ex).map((h) => (ex.block === 'cardio' ? { ...h, value: Math.round(h.seconds / 60) } : h));
    const best = hist.reduce((a, h) => Math.max(a, h.value), 0);
    const unit = ex.block === 'cardio' ? 'min' : ex.type === 'hold' ? 's' : ex.type === 'timed' ? 's' : 'Wdh.';
    const metricName = ex.block === 'cardio' ? 'Minuten gerudert' : ex.type === 'hold' ? 'längstes Halten' : ex.type === 'timed' ? 'Sekunden insgesamt' : 'Wiederholungen insgesamt';
    const regress = ex.regressTo ? exById(ex.regressTo) : null;
    const progress = ex.progressTo ? exById(ex.progressTo) : null;
    const band = bandInfo(settings, lvl.band);
    const av = availability(ex, state, content.phases);
    const toggle = state.exerciseToggles?.[ex.id];
    const curPhase = content.phases.find((p) => p.id === state.phaseId);
    const postop = curPhase?.kind === 'postop';
    const rp = cardio ? rowingLevelPreview(ex, li, content) : null;
    // v5 (SPEC §16): what the exercise needs vs. „Meine Ausrüstung“, fallback / upgrade variants
    const needs = equipmentNeeds(ex, settings);
    const missing = missingEquipment(ex, settings);
    const fbId = ex.fallback || fallbackRules(content.exercises).get(ex.id);
    const fallback = fbId ? exById(fbId) : null;
    const setupList = setupFor(ex, settings, { level: li });
    const variants = (upgradeRules(content.exercises).get(ex.id) || []).map((r) => ({ ex: exById(r.exerciseId), owned: missingEquipment(exById(r.exerciseId), settings).length === 0 })).filter((v) => v.ex);

    const note = (title, text, kind = '') => html`<div class="exnote${kind ? ` is-${kind}` : ''}">${kind ? html`<span aria-hidden="true">${raw(shapeSvg(kind, 24))}</span>` : ''}<div><h3>${title}</h3><p>${text}</p></div></div>`;
    const dose = cardio ? [[Math.round(rp.totalSec / 60), 'Minuten'], lvl.targetSpm && [`${lvl.targetSpm[0]}–${lvl.targetSpm[1]}`, 'Schläge pro Minute'], lvl.targetRpe && [`${lvl.targetRpe[0]}–${lvl.targetRpe[1]}`, 'Anstrengung von 10']]
      : [[lvl.sets, lvl.sets === 1 ? 'Satz' : 'Sätze'], lvl.reps != null && [lvl.reps, `Wiederholungen${ex.side === 'perSide' ? ' pro Seite' : ''}`], lvl.hold && [`${lvl.hold} s`, 'halten'], lvl.seconds && [`${lvl.seconds} s`, 'Dauer'],
        [`${Number.isFinite(settings.restDefault) && lvl.rest !== 0 ? settings.restDefault : (lvl.rest ?? 0)} s`, 'Pause']];
    const levelSub = (l, i) => (cardio ? [fmtDuration(rowingLevelPreview(ex, i, content).totalSec), INTENSITY_LABELS[l.intensity], l.targetSpm && `${l.targetSpm[0]}–${l.targetSpm[1]} Schläge pro Minute`, l.targetRpe && `Anstrengung ${l.targetRpe[0]}–${l.targetRpe[1]}`]
      : [sameText(l.label, doseText(ex, l)) ? '' : doseText(ex, l), l.tempo && `Tempo ${l.tempo}`, l.band && bandInfo(settings, l.band)?.label]).filter(Boolean).join(', ');
    const tags = [blockLabel(ex.block), ex.side && ex.side !== 'both' ? SIDE_LABEL[ex.side] ?? ex.side : '', av.kind === 'ok' ? '' : av.text].filter(Boolean).join(', ');

    paint(root, html`
      ${pageHeader({ title: ex.name, sub: tags, back })}
      <div class="cols"><div>
      <div class="ex-stage"><pt-figure exercise-id="${ex.id}" level="${li}" ${lvl.tempo ? html`tempo="${lvl.tempo}"` : ''} aria-label="Animation: ${ex.name}"></pt-figure></div>
      <dl class="exdose" aria-label="Deine Dosis">${dose.filter(Boolean).map(([v, l]) => html`<div><dt>${l}</dt><dd>${v}</dd></div>`)}</dl>
      <p class="muted">Stufe ${li + 1} von ${ex.levels.length}${band ? html`, <i class="tr-swatch" style="--band:${band.color}"></i> ${band.label}` : ''}${lvl.tempo ? `, Tempo ${lvl.tempo}` : ''}</p>
      ${cardio ? html`<p>${rowingLevelText(ex, lvl)}</p>${rowPhasesBar(rp)}` : ''}

      ${shortFor(ex, li) ? html`<p class="ex-short" data-short>${shortFor(ex, li)}</p>` : ''}
      <section class="sect" data-howto>
        ${setupList.length ? html`<h2 class="section-title">Ausgangsposition</h2>
        <ul class="bullets" data-setup>${setupList.map((x) => html`<li>${x}</li>`)}</ul>` : ''}
        <h2 class="section-title">Ablauf</h2>
        <ol class="steps" data-steps>${stepsFor(ex, li).map((x) => html`<li>${x}</li>`)}</ol>
        ${feelFor(ex) ? html`<p class="tip" data-feel>${feelFor(ex)}</p>` : ''}
        ${ex.description && ex.description !== shortFor(ex, li) ? html`<p class="muted">${ex.description}</p>` : ''}
      </section>
      ${(ex.cues || []).length ? html`<section class="sect"><h2 class="section-title">Darauf achten</h2><ul class="bullets">${ex.cues.map((c) => html`<li>${c}</li>`)}</ul></section>` : ''}
      ${(ex.mistakes || []).length ? html`<section class="sect"><h2 class="section-title">Typische Fehler</h2><ul class="bullets">${ex.mistakes.map((c) => html`<li>${c}</li>`)}</ul></section>` : ''}
      </div><div>

      ${ex.kneeNote ? note('Fürs Knie', ex.kneeNote) : ''}
      ${shoulderProtect(settings) && (isShoulderExercise(ex) || ex.archeryDraw) ? html`<div data-shoulder-note>${note('Für die Schulter', ex.archeryDraw ? DRAW_NOTE : SHOULDER_NOTE)}</div>` : ''}
      ${ex.postOpNote ? note('Nach der OP', ex.postOpNote, postop ? 'warn' : '') : ''}
      ${ex.postOpAllowed === false ? note(av.kind === 'enabled' ? 'Nach der OP für dich freigegeben' : postop ? 'In der Entlastungsphase gesperrt' : 'Nach der OP pausiert',
        cardio ? 'Rudern ist in den 6 Wochen ohne Belastung (Krücken) nicht vorgesehen. Bis zum OP-Tag darfst du rudern, die Ampel gilt.' : av.kind === 'enabled' ? 'Du hast die Übung freigegeben. Nur so, wie dein Team es erlaubt.' : 'In der Entlastungsphase nach der OP wird die Übung übersprungen, außer dein Arzt oder deine Physio erlaubt sie ausdrücklich.',
        av.kind === 'enabled' ? 'warn' : postop ? 'stop' : '') : ''}

      ${needs.length ? html`<section class="sect" aria-label="Benötigte Ausrüstung"><h2 class="section-title">Du brauchst</h2>
        <ul class="facts">${needs.map((n) => html`<li class="${!n.owned && !n.optional ? 'is-missing' : ''}"><span class="grow">${n.label}</span><span class="muted">${n.owned ? (n.optional ? 'vorhanden, optional' : 'vorhanden') : n.optional ? 'optional' : 'fehlt'}</span></li>`)}</ul>
        ${missing.length ? html`<p>${fallback ? html`Ohne ${missing.map(equipLabel).join(', ')} trainierst du im Plan stattdessen <a href="#/uebung/${encodeURIComponent(fallback.id)}">${fallback.name}</a>. ` : 'Ohne diese Ausrüstung wird die Übung im Plan übersprungen. '}<a href="#/ausruestung">Ausrüstung abhaken</a></p>` : ''}
        ${variants.length ? html`<p>Mit ${variants.map((v, i) => html`${i ? ', ' : ''}<a href="#/uebung/${encodeURIComponent(v.ex.id)}">${v.ex.name}</a>`)} gibt es eine Variante${variants.some((v) => v.owned) ? ', die dein Plan bereits nutzt.' : html`. <a href="#/ausruestung">Ausrüstung abhaken</a>`}</p>` : ''}
      </section>` : ''}

      <section class="sect"><h2 class="section-title">Stufen</h2>
        <ol class="rows levels">${ex.levels.map((l, i) => html`<li><button type="button" class="row-link${i === li ? ' is-current' : ''}" data-level="${i}" ${i === li ? raw('aria-current="true"') : ''}>
          <span class="levels__n">${i + 1}</span><span class="grow"><span class="row-link__title">${plainLabel(l.label)}</span><span class="row-link__sub">${levelSub(l, i)}</span>${cardio ? rowPhasesBar(rowingLevelPreview(ex, i, content)) : ''}</span>${i === li ? html`<span class="unit__next">Aktuell</span>` : ''}</button></li>`)}</ol>
        <div class="btn-row mt-4">
          <button type="button" class="btn btn--outline" data-step="-1" ${li === 0 ? 'disabled' : ''}>Leichter</button>
          <button type="button" class="btn btn--outline" data-step="1" ${li >= ex.levels.length - 1 ? 'disabled' : ''}>Schwerer</button>
        </div>
      </section>

      ${regress || progress ? html`<section class="sect"><h2 class="section-title">Verwandte Übungen</h2><ul class="rows">
          ${regress ? html`<li><a class="row-link" href="#/uebung/${encodeURIComponent(regress.id)}"><span class="grow"><span class="row-link__sub">Leichter</span><span class="row-link__title">${regress.name}</span></span>${raw(ICON.chev)}</a></li>` : ''}
          ${progress ? html`<li><a class="row-link" href="#/uebung/${encodeURIComponent(progress.id)}"><span class="grow"><span class="row-link__sub">Nächster Schritt</span><span class="row-link__title">${progress.name}</span></span>${raw(ICON.chev)}</a></li>` : ''}
        </ul></section>` : ''}

      <section class="sect"><h2 class="section-title">Dein Verlauf</h2>
        <p>${hist.length ? `${hist.length}-mal trainiert. Rekord: ${best} ${unit} (${metricName})` : 'Noch nicht trainiert. Nach dem ersten Mal siehst du hier deine Entwicklung.'}</p>
        ${hist.length >= 2 ? html`<div data-chart></div>` : ''}
        ${hist.length ? html`<dl class="kvs">${hist.slice(-5).reverse().map((h) => html`<div class="kv"><dt>${shortDate(h.date)}<span class="row-link__sub">Stufe ${h.level + 1}</span></dt>
            <dd>${h.sets} ${h.sets === 1 ? 'Satz' : 'Sätze'}, ${ex.type === 'hold' ? `${h.hold} s` : ex.type === 'timed' ? fmtDuration(h.seconds) : `${h.reps} Wdh.`}${h.painDuring != null ? `, Schmerz ${h.painDuring}` : h.rpe != null ? `, Anstrengung ${h.rpe}` : ''}</dd></div>`)}</dl>` : ''}
      </section>

      <section class="sect"><h2 class="section-title">Für mich</h2>
        <label class="set-row"><span class="grow">In meinen Trainings verwenden<span class="row-link__sub">${toggle === false ? 'Aus: wird in allen Phasen übersprungen.' : 'An: erscheint, wenn sie im Plan vorkommt.'}</span></span>
          <input type="checkbox" class="switch" data-toggle="active" ${toggle === false ? '' : 'checked'}></label>
        ${ex.postOpAllowed === false && !cardio ? html`<label class="set-row"><span class="grow">Nach der OP freigegeben<span class="row-link__sub">Nur, wenn dein Arzt oder deine Physio es ausdrücklich erlaubt.</span></span>
          <input type="checkbox" class="switch" data-toggle="postop" ${toggle === true ? 'checked' : ''} ${toggle === false ? 'disabled' : ''}></label>` : ''}
        ${usedIn.length ? html`<p class="field__hint mt-4">Enthalten in: ${usedIn.map((w) => content.phases.find((p) => p.id === w.phaseId)?.name.split('–')[0].trim() + ' ' + w.name.split('–')[0].trim()).join(', ')}</p>` : ''}
      </section>
      </div></div>
    `);

    const chartEl = root.querySelector('[data-chart]');
    if (chartEl) {
      lineChart(chartEl, { series: [{ name: metricName, color: 'var(--primary)', points: hist.map((h) => ({ x: h.date, y: h.value })) }], yMax: niceMax(best) }, { label: `${metricName} über die Zeit`, bands: false, mean: false });
    }
  };

  const setLevel = async (to) => {
    const cur = levelOf(safeData(store.get()).state, ex.id, ex);
    if (to === cur || to < 0 || to >= ex.levels.length) return;
    const harder = to > cur;
    const ok = await confirmDialog({
      title: `${harder ? 'Steigern' : 'Zurückgehen'} auf Stufe ${to + 1}?`,
      text: `${plainLabel(ex.levels[to].label)}. ${harder ? 'Nur steigern, wenn die aktuelle Stufe sicher grün war.' : 'Ein Schritt zurück ist klug, wenn das Knie gereizt ist.'} Du kannst jederzeit wechseln.`,
      confirm: harder ? 'Steigern' : 'Zurückgehen',
    });
    if (!ok) return;
    store.update((d) => { d.state.exerciseLevels = { ...(d.state.exerciseLevels || {}), [ex.id]: to }; });
    toast(`Stufe ${to + 1} gesetzt`);
  };

  const onClick = (e) => {
    const lv = e.target.closest('[data-level]');
    if (lv) { setLevel(Number(lv.dataset.level)); return; }
    const st = e.target.closest('[data-step]');
    if (st) setLevel(levelOf(safeData(store.get()).state, ex.id, ex) + Number(st.dataset.step));
  };

  const setToggle = (val) => store.update((d) => {
    const t = { ...(d.state.exerciseToggles || {}) };
    if (val === undefined) delete t[ex.id]; else t[ex.id] = val;
    d.state.exerciseToggles = t;
  });
  const onChange = async (e) => {
    const sw = e.target.closest('[data-toggle]');
    if (!sw) return;
    if (sw.dataset.toggle === 'active') {
      setToggle(sw.checked ? undefined : false);
      toast(sw.checked ? `${ex.name} ist wieder aktiv` : `${ex.name} deaktiviert`);
      return;
    }
    if (sw.checked) {
      sw.checked = false;
      const ok = await confirmDialog({ title: 'Nach der OP freigeben?', text: 'Nur, wenn dein Team (Arzt/Physio) die Übung in der Entlastungsphase ausdrücklich erlaubt. Deren Protokoll hat immer Vorrang.', confirm: 'Ja, ist erlaubt' });
      if (!ok) return;
      setToggle(true);
      toast('Für die Zeit nach der OP freigegeben');
    } else {
      setToggle(undefined);
      toast('Freigabe zurückgenommen');
    }
  };

  draw();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  const unsub = store.subscribe(draw);
  return () => { unsub(); root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); };
}

function rowPhasesBar(pv) {
  if (!pv?.phases?.length) return '';
  return html`<span class="phasebar" role="img" aria-label="Ablauf: ${pv.phases.map((p) => `${p.label} ${fmtClock(p.seconds)}`).join(', ')}">${pv.phases.map((p) => html`<span class="is-${p.intensity}" style="flex:${p.seconds}" title="${p.label} · ${fmtClock(p.seconds)}">${pv.phases.length <= 8 && p.seconds >= 60 ? fmtClock(p.seconds) : ''}</span>`)}</span>`;
}
