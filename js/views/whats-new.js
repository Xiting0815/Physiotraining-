// „Neu in dieser Version“: shown once after the update (SPEC §23.9), later reachable from the settings.
import { html } from '../render.js';
import { dayOf } from '../logic/stats.js';
import { openSheet } from './ui.js';

export const WHATS_NEW = '6.0.0';

export const RELEASED = '2026-12-24';

/** Show it? Only to people who trained with an older version, never while a training is open. @param {import('../types.js').Data} data */
export const whatsNewDue = (data) => data?.state?.whatsNew !== WHATS_NEW && !data?.state?.activeSession
  && (data?.sessions || []).some((s) => s?.status === 'done' && dayOf(s) < RELEASED);

/** @param {() => void} [onClose] */
export function openWhatsNew(onClose) {
  return openSheet(html`<h2 class="sheet__title">Neu in dieser Version</h2>
    <ul class="news">
      <li><strong>Heute</strong> zeigt dir eine Empfehlung. Alles andere findest du unter „Etwas anderes machen“.</li>
      <li><strong>Übungen und eigene Workouts</strong> sind jetzt oben im Plan.</li>
      <li><strong>Einstellungen</strong> öffnest du mit dem Zahnrad.</li>
      <li><strong>Automatisch weiter:</strong> Im Training kommt die nächste Übung von selbst. Abschalten geht unter Einstellungen, Training und Plan.</li>
    </ul>
    <div class="sheet__actions"><button type="button" class="btn btn--strong btn--block" data-close>Verstanden</button></div>`, { label: 'Neu in dieser Version', onClose });
}
