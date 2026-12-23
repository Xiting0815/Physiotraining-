// Warning card for red pain while training (v5.6.1, docs/SPEC.md §21.1). Logic: js/logic/pain-stop.js.
// Pure markup – the session view paints it into its slot and handles `data-act="pain-choose"` / `"pain-undo"`.
import { html } from '../render.js';
import { LIGHT_LABELS } from '../logic/traffic-light.js';
import { loadsKnee, painOptions, painPending } from '../logic/pain-stop.js';

const CHOSEN = {
  easier: 'Leichter weiter', 'skip-knee': 'Knie-Übungen ausgelassen', 'skip-exercise': 'Übung ausgelassen', end: 'Training beenden', continue: 'Trotzdem weiter',
};

/** Button texts per choice. `next` = name of the exercise that would follow ('' = none). */
export function painOptionText(key, { cardio = false, rowing = false } = {}) {
  switch (key) {
    case 'skip-knee': return { icon: '🦵', label: 'Knie-Übungen auslassen', hint: 'Weiter ohne Belastung fürs Knie' };
    case 'skip-exercise': return { icon: '↷', label: 'Diese Übung auslassen', hint: 'Weiter mit der nächsten Übung' };
    case 'easier': return { icon: '🪶', label: 'Leichter weitermachen', hint: 'Stufe runter oder weniger Sätze' };
    case 'end': return { icon: '💚', label: cardio ? 'Rudern beenden' : 'Training beenden', hint: rowing ? 'Minuten eintragen, dann Abschluss' : 'Alles bleibt gespeichert' };
    default: return { icon: '➜', label: 'Trotzdem weiter', hint: 'Bei Stechen sofort aufhören' };
  }
}

/**
 * @param {any} session @param {number} index @param {any} settings @param {any} content
 * @returns {import('../render.js').SafeHtml|string} '' when nothing has to be shown
 */
export function painCardHtml(session, index, settings, content) {
  const e = session?.exercises?.[index];
  if (!e) return '';
  const pending = painPending(e, settings);
  if (!pending && !e.painChoice) return '';
  if (!pending) {
    return html`<section class="card ses-pain-chosen" data-pain-chosen="${e.painChoice.key}"><span>Schmerz gemeldet · <strong>${CHOSEN[e.painChoice.key] ?? 'Weiter'}</strong></span>
      <button type="button" class="btn btn--outline" data-act="pain-undo">Ändern</button></section>`;
  }
  const knee = loadsKnee(e, content);
  const doctor = !!session.postOp && knee;
  const rowing = e.section === 'cardio';
  const what = e.sharpPain ? 'Stechender Schmerz' : `Schmerz ${e.painDuring}/10`;
  const opts = painOptions(session, index, content);
  return html`<section class="card stop-card ses-pain-stop ${doctor ? 'ses-doctor' : ''}" role="alert" data-pain-stop>
    <span class="traffic traffic--${doctor ? 'stop' : 'red'}">${LIGHT_LABELS[doctor ? 'stop' : 'red']}</span>
    <h2 class="card__title mt-2">${doctor ? 'Bitte Arzt kontaktieren' : knee ? 'Das Knie meldet sich deutlich' : 'Dein Körper meldet sich deutlich'}</h2>
    <p class="mb-0"><strong>${what}.</strong> ${doctor ? 'In der Entlastungsphase ist das ein Warnzeichen. Hör für heute auf und melde dich bei deinem Arzt oder in der Klinik.'
      : 'Hör jetzt kurz auf und wähle, wie es weitergeht. Aufhören kostet dich keine Punkte.'}</p>
    <div class="ses-choices">${opts.map((k, i) => {
      const t = painOptionText(k, { cardio: session.kind === 'cardio', rowing });
      return html`<button type="button" class="btn ${i === 0 ? 'btn--primary' : k === 'continue' ? 'btn--ghost' : 'btn--outline'} btn--block" data-act="pain-choose" data-key="${k}"><span aria-hidden="true">${t.icon}</span><span>${t.label}<small>${t.hint}</small></span></button>`;
    })}</div>
  </section>`;
}
