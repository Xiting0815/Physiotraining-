// Eigene Workouts (list) – see docs/SPEC.md §12.5, §12.12.
import { html, raw, render as paint } from '../render.js';
import { todayISO } from '../util/date.js';
import { estimateWorkoutMinutes, MAX_SESSION_MIN } from '../logic/duration.js';
import { toWorkout, deleteCustomWorkout, duplicateAsCustom } from '../logic/custom-workouts.js';
import { phaseWorkouts, currentPhase } from '../logic/progression.js';
import { ICON, applyFontScale, pageHeader, workoutSplit, shortDate, toast, confirmDialog, safeData, fmtMinutes
} from './ui.js';
import { ICON2, awardBadges, celebrateBadges } from './v2-shared.js';

export const title = 'Eigene Workouts';

/**
 * Summary of a custom workout for list cards.
 * @returns {{count: number, minutes: number, split: {warmup: number, knee: number, archery: number, cooldown: number, total: number}, over: boolean}}
 */
export function customSummary(cw, content, state, settings) {
  const split = workoutSplit(cw);
  let minutes = 0;
  try { minutes = split.total ? estimateWorkoutMinutes(toWorkout(cw, state), content, state, settings) : 0; } catch { minutes = 0; }
  return { count: split.total, minutes, split, over: minutes > MAX_SESSION_MIN };
}

/** Local day of an ISO timestamp. */
const isoDay = (ts) => {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, navigate }) {

  const usage = (sessions, id) => (sessions || []).filter((s) => s?.status === 'done' && s.workoutId === id).length;

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const { state, settings, sessions } = data;
    const list = (state.customWorkouts || []).slice().sort((a, b) => (String(a.updatedAt) < String(b.updatedAt) ? 1 : -1));
    const phase = currentPhase(state, content.phases);
    const pw = phaseWorkouts(phase, content.workouts);
    const templates = [...pw.rotation, ...(pw.short ? [pw.short] : [])];

    paint(root, html`
      ${pageHeader({ title: 'Eigene Workouts', back: '#/plan', backLabel: 'Zurück zum Plan' })}
      ${list.length ? '' : html`<p class="hd-why">Stell dir deine Lieblingsübungen zusammen, zum Beispiel eine Knie-Runde für zwischendurch. Die App schätzt die Dauer und achtet auf deinen 30-Minuten-Rahmen.</p>`}
      <a class="btn btn--strong btn--block mt-4" href="#/eigene/neu">${raw(ICON.plus)} ${list.length ? 'Neues Workout' : 'Erstes Workout bauen'}</a>
      <div class="cw-list">
      ${list.map((cw) => {
        const sum = customSummary(cw, content, state, settings);
        const used = usage(sessions, cw.id);
        const changed = isoDay(cw.updatedAt);
        const parts = [`${sum.count} ${sum.count === 1 ? 'Übung' : 'Übungen'}`, `etwa ${fmtMinutes(sum.minutes)}`, sum.split.knee ? `${sum.split.knee} Knie` : '', sum.split.archery ? `${sum.split.archery} Bogen` : ''].filter(Boolean).join(', ');
        return html`<article class="cw" data-cw="${cw.id}">
          <h2 class="cw__name">${cw.name}</h2>
          <p class="mb-0">${parts}</p>
          <p class="muted mb-0">${used ? `${used}-mal trainiert` : 'Noch nicht trainiert'}${changed ? `, geändert ${shortDate(changed)}` : ''}${sum.over ? '. Über 30 Minuten, beim Start werden Sätze gekürzt' : ''}</p>
          <div class="btn-row cw__acts">
            <a class="btn btn--strong" href="#/session?workout=${encodeURIComponent(cw.id)}">${raw(ICON.play)} Starten</a>
            <a class="btn btn--outline" href="#/eigene/${encodeURIComponent(cw.id)}" aria-label="${cw.name} bearbeiten">Bearbeiten</a>
            <button type="button" class="btn btn--outline btn--icon" data-dup="${cw.id}" aria-label="${cw.name} duplizieren">${raw(ICON2.copy)}</button>
            <button type="button" class="btn btn--outline btn--icon" data-del="${cw.id}" aria-label="${cw.name} löschen">${raw(ICON.trash)}</button>
          </div>
        </article>`;
      })}</div>
      ${templates.length ? html`<h2 class="section-title">Aus dem Plan kopieren</h2>
        <p>Nimm eine Einheit der aktuellen Phase und passe sie an.</p>
        <ul class="rows">${templates.map((w) => html`<li><button type="button" class="row-link" data-tpl="${w.id}"><span class="grow"><span class="row-link__title">${w.name}</span><span class="row-link__sub">${workoutSplit(w).total} Übungen, etwa ${fmtMinutes(estimateWorkoutMinutes(w, content, state, settings))}</span></span>${raw(ICON2.copy)}</button></li>`)}</ul>` : ''}
      <p class="field__hint mt-4">Auch eigene Workouts nutzen Ampel, Stufen und Pausen. Rudern startest du als eigene Einheit auf „Heute“.</p>
    `);
  };

  const onClick = async (e) => {
    const dup = e.target.closest('[data-dup]');
    const tpl = e.target.closest('[data-tpl]');
    if (dup || tpl) {
      const id = (dup || tpl).dataset.dup || (tpl && tpl.dataset.tpl);
      let created = null;
      let badges = [];
      try {
        store.update((d) => {
          const r = duplicateAsCustom(d.state, id, content, { settings: d.settings });
          d.state = r.state;
          created = r.workout;
          badges = awardBadges(d, content.badges, todayISO());
        });
      } catch (err) {
        toast(err.message || 'Kopieren fehlgeschlagen', { kind: 'accent' });
        return;
      }
      toast(`„${created.name}“ angelegt`);
      celebrateBadges(badges, content.badges);
      if (tpl) navigate(`/eigene/${created.id}`);
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const cw = (store.getState().customWorkouts || []).find((x) => x.id === del.dataset.del);
      if (!cw) return;
      const ok = await confirmDialog({ title: 'Workout löschen?', text: `„${cw.name}“ wird entfernt. Bereits trainierte Einheiten bleiben im Verlauf erhalten.`, confirm: 'Löschen', danger: true });
      if (!ok) return;
      store.update((d) => { d.state = deleteCustomWorkout(d.state, cw.id); });
      toast('Workout gelöscht');
    }
  };

  draw();
  root.addEventListener('click', onClick);
  const unsub = store.subscribe(draw);
  return () => {
    unsub();
    root.removeEventListener('click', onClick);
    document.querySelectorAll('dialog.modal[open]').forEach((d) => d.close());
  };
}
