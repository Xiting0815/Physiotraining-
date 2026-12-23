// Auswertung (#/auswertung) – training-only insights: OP-Bereitschaft, Wochenbericht, Trainingslast ↔ Knie.
// See docs/SPEC.md §12.11, §14. Query `?focus=bereitschaft|bericht|last` scrolls to the card.
import { html, raw, render as paint } from '../render.js';
import { todayISO, addDays, startOfIsoWeek, isoWeekKey } from '../util/date.js';
import { weeklyReport, opReadiness, loadVsPain, MIN_POINTS } from '../logic/insights.js';
import { restPhase } from '../logic/schedule.js';
import { currentPhase } from '../logic/progression.js';
import { doneSessions } from '../logic/stats.js';
import { barChart } from '../components/charts.js';
import { ICON, applyFontScale, pageHeader, shortDate, trafficPill, safeData, fmtMinutes
} from './ui.js';
import { fmtNum, fmtDistance, meter } from './v2-shared.js';

export const title = 'Auswertung';

export const PART_LABEL = {
  criteria: 'Ausstiegskriterien der Phasen',
  strength: 'Kraftstufen Knie & Stütz',
  swellingFree: 'Ohne Schwellung (14 Tage)',
  regularity: 'Regelmäßigkeit (4 Wochen)',
};

/**
 * Tip for the weekly report: open strength/rowing goal (current week) → report note → readiness tip → generic.
 * @param {ReturnType<typeof weeklyReport>} rep @param {{tips: string[]}|null} readiness @param {boolean} isCurrent
 */
export function reportTip(rep, readiness, isCurrent) {
  if (rep.rest) return rep.notes[0] ?? (isCurrent ? 'Jetzt zählt nur die Heilung. Es gibt kein Wochenpensum, und deine Serie bleibt stehen, bis du wieder loslegen darfst.' : 'Erholungswoche nach der OP – ohne Wochenpensum.');
  if (isCurrent) {
    const s = rep.strength.goal - rep.strength.done;
    const c = rep.cardio.goal - rep.cardio.done;
    if (s > 0 && c > 0) return `Noch ${s}× Kraft und ${c}× Rudern bis zu deinen Wochenzielen – gern auf verschiedene Tage verteilt.`;
    if (s > 0) return `Noch ${s} Kraft-Einheit${s === 1 ? '' : 'en'} bis zum Wochenziel – ein Kurztraining zählt auch.`;
    if (c > 0) return `Noch ${c}× Rudern bis zum Ruder-Ziel – locker 15 Minuten reichen.`;
  }
  if (rep.notes.length) return rep.notes[0];
  if (readiness?.tips?.length) return readiness.tips[0];
  return 'Weiter so – Konstanz schlägt Intensität.';
}

/** View model of a correlation result. */
export function corrView(res) {
  if (res && res.r == null && res.n >= MIN_POINTS) return { enough: true, n: res.n, r: null, text: res.text };
  if (!res || res.r == null) return { enough: false, n: res?.n ?? 0, need: MIN_POINTS, text: `Noch zu wenige Daten (${res?.n ?? 0}/${MIN_POINTS})` };
  return { enough: true, n: res.n, r: res.r, text: res.text };
}

const FOCUS = { bereitschaft: 'bereitschaft', bericht: 'bericht', last: 'last' };

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, query }) {
  const today = todayISO();
  const ui = { weekOf: today };

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const phase = currentPhase(data.state, content.phases);
    const prehab = (phase?.kind ?? 'prehab') === 'prehab';
    const rest = restPhase(data.settings, data.state, today);
    const ready = prehab && !rest.active ? opReadiness(data, content, today) : null;
    const rep = weeklyReport(data, content, today, { weekOf: ui.weekOf });
    const isCurrent = rep.weekStart === startOfIsoWeek(today);
    const tip = reportTip(rep, ready, isCurrent);
    const lvp = loadVsPain(data.sessions, { today });
    const cv = corrView(lvp);
    const painDelta = rep.avgNextDayPain != null && rep.prevAvgNextDayPain != null ? rep.avgNextDayPain - rep.prevAvgNextDayPain : null;
    const loadDelta = rep.prevLoad && !rep.rest ? Math.round(((rep.load - rep.prevLoad) / rep.prevLoad) * 100) : null;
    const empty = !doneSessions(data.sessions).length;

    const fact = (label, value, met = false) => html`<div class="kv"><dt>${label}</dt><dd>${value}${met ? html`<span class="kv__met"> geschafft</span>` : ''}</dd></div>`;
    const goalText = (x) => (rep.rest ? `${x.done}` : `${x.done} von ${x.goal}`);
    const met = (x) => !rep.rest && x.goal > 0 && x.done >= x.goal;
    paint(root, html`
      ${pageHeader({ title: 'Auswertung', back: '#/verlauf', backLabel: 'Zurück zum Fortschritt' })}
      ${empty ? html`<p class="note__text">Noch keine Einheiten. Nach den ersten Trainings füllt sich die Auswertung von selbst.</p>` : ''}
      <div class="cols"><div>
      ${ready ? html`<section class="sect" id="bereitschaft">
        <h2 class="section-title">OP-Bereitschaft</h2>
        <div class="bignum"><p class="bignum__n">${ready.score}</p><div><p class="bignum__t">${ready.label}</p><p class="bignum__s">von 100 Punkten. ${ready.score >= 80 ? 'Du bist gut vorbereitet, halte das Niveau.' : ready.score >= 60 ? 'Jede Einheit bringt dich weiter.' : 'Regelmäßigkeit macht den Unterschied.'}</p></div></div>
        <div class="parts">${Object.entries(ready.parts).map(([k, p]) => html`<div class="part">
          <div class="part__head"><span>${PART_LABEL[k] ?? k}</span><span class="num">${p.score} %</span></div>
          ${meter(p.score / 100)}<p class="part__sub">Anteil am Ergebnis ${p.weight} %</p></div>`)}</div>
        ${ready.tips.length ? html`<ul class="plain">${ready.tips.map((t) => html`<li>${t}</li>`)}</ul>` : ''}
        <p class="field__hint">Eine Faustregel zum Einordnen, keine medizinische Beurteilung.</p>
      </section>` : rest.active ? html`<p class="note__text">${rest.label}. Die OP-Bereitschaft ist ausgeblendet, jetzt zählt nur die Heilung.</p>` : ''}

      <section class="sect" id="last">
        <h2 class="section-title">Belastung und Knie am nächsten Tag</h2>
        <p data-corr>${cv.enough ? cv.text : `${cv.text}. Mit jeder Antwort auf die Knie-Frage am nächsten Tag wird das Bild klarer.`}</p>
        ${cv.enough ? '' : meter(cv.n / cv.need)}
        ${lvp.weekly.length ? html`<h3 class="mt-4">Belastung pro Woche</h3><p class="field__hint">Anstrengung (0 bis 10) mal Minuten</p><div data-c-load></div>` : ''}
        <p class="field__hint">Nur Tendenzen aus den letzten 8 Wochen, kein Beweis für Ursache und Wirkung.</p>
      </section></div>

      <div><section class="sect" id="bericht">
        <h2 class="section-title">Wochenbericht</h2>
        <div class="stepnav">
          <button type="button" class="btn btn--icon btn--outline" data-week="-1" aria-label="Vorherige Woche">${raw(ICON.left)}</button>
          <div class="center"><h3>Woche ${isoWeekKey(rep.weekStart).slice(-2)}</h3>
            <p class="muted mb-0">${shortDate(rep.weekStart)} bis ${shortDate(rep.weekEnd)}${isCurrent ? ', läuft noch' : ''}</p>
            ${rep.rest ? html`<p class="mb-0" data-rest>${isCurrent && rep.rest.active ? rep.rest.label : 'Entlastung nach der OP'}</p>` : ''}</div>
          <button type="button" class="btn btn--icon btn--outline" data-week="1" aria-label="Nächste Woche" ${isCurrent ? 'disabled' : ''}>${raw(ICON.right)}</button>
        </div>
        <p class="tip" data-tip>${tip}</p>
        <dl class="kvs">
          ${fact('Kraft-Einheiten', goalText(rep.strength), met(rep.strength))}
          ${fact('Rudereinheiten', goalText(rep.cardio), met(rep.cardio))}
          ${fact('Gerudert', rep.cardio.distanceM || rep.cardio.minutes ? [rep.cardio.distanceM ? fmtDistance(rep.cardio.distanceM) : '', rep.cardio.minutes ? fmtMinutes(rep.cardio.minutes) : ''].filter(Boolean).join(', ') : '–')}
          ${rep.cardio.inSessionMinutes ? fact('Rudern im Krafttraining', `${fmtMinutes(rep.cardio.inSessionMinutes)}${rep.cardio.inSessionDistanceM ? `, ${fmtDistance(rep.cardio.inSessionDistanceM)}` : ''}`) : ''}
          ${fact('Kalorien im Training', `etwa ${fmtNum(rep.kcal)}`)}
          ${fact('Belastung', `${fmtNum(rep.load)}${loadDelta == null ? '' : `, ${loadDelta > 0 ? '+' : loadDelta < 0 ? '−' : '±'}${Math.abs(loadDelta)} % zur Vorwoche`}`)}
          ${fact('Knie am nächsten Tag, im Schnitt', rep.avgNextDayPain == null ? '–' : `${fmtNum(rep.avgNextDayPain, 1)} von 10${painDelta == null ? '' : painDelta < -0.2 ? ', besser' : painDelta > 0.2 ? ', höher' : ', stabil'}`)}
          ${['green', 'yellow', 'red', 'stop'].some((l) => rep.lights[l]) ? html`<div class="kv"><dt>Ampel</dt><dd class="kv__lights">${['green', 'yellow', 'red', 'stop'].filter((l) => rep.lights[l]).map((l) => html`<span>${rep.lights[l]} ${trafficPill(l)}</span>`)}</dd></div>` : ''}
        </dl>
        ${rep.cardio.inSessionMinutes ? html`<p class="field__hint">Rudern beim Aufwärmen und als Finisher zählt nicht als Rudereinheit.</p>` : ''}
        ${rep.highlights.length ? html`<ul class="plain is-good">${rep.highlights.map((h) => html`<li>${raw(ICON.check)}<span>${h}</span></li>`)}</ul>` : ''}
        ${rep.notes.filter((n) => n !== tip).length ? html`<ul class="plain">${rep.notes.filter((n) => n !== tip).map((h) => html`<li>${h}</li>`)}</ul>` : ''}
      </section></div></div>
    `);
    const box = root.querySelector('[data-c-load]');
    if (box) {
      barChart(box, lvp.weekly.map((w) => ({ label: `KW${isoWeekKey(w.weekStart).slice(-2)}`, value: w.load })), {
        label: 'Trainingslast pro Woche', format: (v) => fmtNum(v), highlightLast: true,
      });
    }
  };

  const onClick = (e) => {
    const wb = e.target.closest('[data-week]');
    if (!wb) return;
    const next = addDays(startOfIsoWeek(ui.weekOf), 7 * Number(wb.dataset.week));
    if (next <= today) { ui.weekOf = next; draw(); }
  };

  draw();
  root.addEventListener('click', onClick);
  const unsub = store.subscribe(draw);
  const focus = FOCUS[query?.focus];
  if (focus) setTimeout(() => root.querySelector(`#${focus}`)?.scrollIntoView({ block: 'start' }), 60);
  return () => {
    unsub();
    root.removeEventListener('click', onClick);
  };
}
