// Eigenes Workout bauen/bearbeiten – see docs/SPEC.md §12.5, §12.12. Route #/eigene/:id ("neu" = new).
import { html, raw, render as paint } from '../render.js';
import { todayISO } from '../util/date.js';
import { estimateWorkoutMinutes, MAX_SESSION_MIN } from '../logic/duration.js';
import { levelOf } from '../logic/progression.js';
import {
  CUSTOM_BLOCKS, MAX_CUSTOM_ITEMS, toWorkout, normalizeCustom, validateCustomWorkout, createCustomWorkout, updateCustomWorkout,
} from '../logic/custom-workouts.js';
import { ICON, applyFontScale, pageHeader, doseText, figureThumb, toast, openSheet, confirmDialog, safeData, fmtMinutes
} from './ui.js';
import { shapeSvg } from '../components/shapes.js';
import { availability, awardBadges, celebrateBadges, blockLabel } from './v2-shared.js';
import { filterExercises } from './exercises.js';

export const title = 'Eigenes Workout';

export const SECTIONS = [
  { id: 'warmup', title: 'Aufwärmen' },
  { id: 'knee', title: CUSTOM_BLOCKS[0].title },
  { id: 'archery', title: CUSTOM_BLOCKS[1].title },
  { id: 'cooldown', title: 'Abschluss' },
];
const PICK_FILTERS = [['', 'Alle'], ['knee', 'Knie'], ['archery', 'Bogen'], ['warmup', 'Aufwärmen'], ['cooldown', 'Abschluss'], ['cardio', 'Rudern']];

/** Fresh empty draft. */
export function emptyDraft() {
  return { name: '', warmup: [], blocks: CUSTOM_BLOCKS.map((b) => ({ id: b.id, title: b.title, items: [] })), cooldown: [] };
}

/** Draft (deep copy) from a stored custom workout. */
export function draftFrom(cw) {
  const n = normalizeCustom(cw, { id: cw.id, createdAt: cw.createdAt });
  return { name: n.name, warmup: n.warmup, blocks: n.blocks, cooldown: n.cooldown };
}

/** Items array of a section in a draft (live reference). */
export function sectionItems(draft, section) {
  if (section === 'warmup' || section === 'cooldown') return draft[section];
  return draft.blocks.find((b) => b.id === section).items;
}

/** Total item count. */
export const totalItems = (draft) => SECTIONS.reduce((a, s) => a + sectionItems(draft, s.id).length, 0);

/** Add an exercise to a section (mutates). Returns false when the 20-item limit is reached. */
export function addItem(draft, section, exerciseId) {
  if (totalItems(draft) >= MAX_CUSTOM_ITEMS) return false;
  sectionItems(draft, section).push({ exerciseId });
  return true;
}

/** Move item by delta within its section (mutates). Returns new index. */
export function moveItem(draft, section, index, delta) {
  const arr = sectionItems(draft, section);
  const to = index + delta;
  if (index < 0 || index >= arr.length || to < 0 || to >= arr.length) return index;
  const [it] = arr.splice(index, 1);
  arr.splice(to, 0, it);
  return to;
}

/** Remove item (mutates). */
export function removeItem(draft, section, index) {
  sectionItems(draft, section).splice(index, 1);
}

/** Default target section for an exercise from the library. */
export const defaultSection = (ex) => (['warmup', 'knee', 'archery', 'cooldown'].includes(ex?.block) ? ex.block : 'knee');

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, params, navigate }) {
  const isNew = !params.id || params.id === 'neu';
  const existing = isNew ? null : (safeData(store.get()).state.customWorkouts || []).find((w) => w.id === params.id);
  const exById = new Map(content.exercises.map((e) => [e.id, e]));

  if (!isNew && !existing) {
    paint(root, html`${pageHeader({ title: 'Workout nicht gefunden', back: '#/eigene' })}
      <p>Dieses Workout gibt es nicht (mehr). Vielleicht wurde es gelöscht.</p><a class="btn btn--strong" href="#/eigene">Zu deinen Workouts</a>`);
    return undefined;
  }

  const draft = existing ? draftFrom(existing) : emptyDraft();
  let showErrors = false;
  let dirty = false;
  let focusAfter = null;
  let focusAlt = null;
  let alive = true;
  if (existing) document.title = `${existing.name} · Physio`;

  const estimate = () => {
    const data = safeData(store.get());
    const clean = { ...draft, blocks: draft.blocks.map((b) => ({ ...b, items: b.items.filter((it) => exById.get(it.exerciseId)?.block !== 'cardio') })) };
    if (!totalItems(clean)) return 0;
    try { return estimateWorkoutMinutes(toWorkout(clean, data.state), content, data.state, data.settings); } catch { return 0; }
  };

  const draw = () => {
    const data = safeData(store.get());
    applyFontScale(data.settings);
    const { state, settings } = data;
    const v = validateCustomWorkout({ ...draft, name: draft.name || 'x' }, content, state, settings);
    const nameErr = !draft.name.trim();
    const errors = [...(nameErr ? ['Bitte gib dem Workout einen Namen.'] : []), ...v.errors];
    const minutes = estimate();
    const count = totalItems(draft);

    paint(root, html`
      ${pageHeader({ title: isNew ? 'Neues Workout' : 'Workout bearbeiten', back: '#/eigene', backLabel: 'Zurück zur Liste' })}
      <div class="field">
        <label class="field__label" for="cw-name">Name</label>
        <input class="input ${showErrors && nameErr ? 'is-invalid' : ''}" id="cw-name" data-name maxlength="60" autocomplete="off" placeholder="z. B. Knie-Runde am Abend" value="${draft.name}">
        <span class="field__hint">${draft.name.length}/60 Zeichen</span>
      </div>
      <div class="cols">
      ${SECTIONS.map((sec) => {
        const items = sectionItems(draft, sec.id);
        return html`<section class="sect cw-sec" aria-labelledby="sec-${sec.id}">
          <div class="cw-sec__head"><h2 class="section-title" id="sec-${sec.id}">${sec.title}</h2>
            <button type="button" class="btn btn--outline" data-add="${sec.id}" aria-label="Übung zu ${sec.title} hinzufügen" ${count >= MAX_CUSTOM_ITEMS ? 'disabled' : ''}>${raw(ICON.plus)} Übung</button></div>
          ${items.length ? html`<ol class="rows cw-items">${items.map((it, i) => {
            const ex = exById.get(it.exerciseId);
            if (!ex) {
              return html`<li><span class="grow"><span class="row-link__title">Unbekannte Übung</span><span class="row-link__sub">${it.exerciseId}</span></span>
                <button type="button" class="btn btn--ghost btn--icon" data-rm="${sec.id}:${i}" aria-label="Entfernen">${raw(ICON.trash)}</button></li>`;
            }
            const lvl = ex.levels[levelOf(state, ex.id, ex)];
            const av = availability(ex, state, content.phases);
            const wrongBlock = (sec.id === 'knee' || sec.id === 'archery') && (ex.block === 'knee' || ex.block === 'archery') && ex.block !== sec.id;
            const notes = [wrongBlock ? `${blockLabel(ex.block)}-Übung` : '', ['ok', 'postop-later'].includes(av.kind) ? '' : av.text, ex.block === 'cardio' ? 'Rudern geht nur als eigene Einheit' : ''].filter(Boolean);
            return html`<li><a class="grow" href="#/uebung/${encodeURIComponent(ex.id)}"><span class="row-link__title">${ex.name}</span><span class="row-link__sub">${doseText(ex, lvl)}${notes.length ? `, ${notes.join(', ')}` : ''}</span></a>
              <span class="cw-btns">
                <button type="button" class="btn btn--ghost btn--icon" data-mv="${sec.id}:${i}:-1" aria-label="${ex.name} nach oben" ${i === 0 ? 'disabled' : ''}>${raw(ICON.up)}</button>
                <button type="button" class="btn btn--ghost btn--icon" data-mv="${sec.id}:${i}:1" aria-label="${ex.name} nach unten" ${i === items.length - 1 ? 'disabled' : ''}>${raw(ICON.down)}</button>
                <button type="button" class="btn btn--ghost btn--icon" data-rm="${sec.id}:${i}" aria-label="${ex.name} entfernen">${raw(ICON.trash)}</button>
              </span></li>`;
          })}</ol>` : html`<p class="muted">${sec.id === 'warmup' || sec.id === 'cooldown' ? 'Noch leer, freiwillig.' : 'Noch keine Übung.'}</p>`}
        </section>`;
      })}</div>

      ${v.warnings.length ? html`<div class="exnote is-warn mt-4" role="status"><span aria-hidden="true">${raw(shapeSvg('warn', 24))}</span><div><h3>Hinweise</h3>${v.warnings.map((w) => html`<p>${w}</p>`)}</div></div>` : ''}
      ${showErrors && errors.length ? html`<div class="exnote is-stop mt-4" role="alert"><span aria-hidden="true">${raw(shapeSvg('stop', 24))}</span><div><h3>Noch nicht speicherbar</h3>${errors.map((w) => html`<p>${w}</p>`)}</div></div>` : ''}

      <div class="savebar" aria-live="polite">
        <p class="mb-0"><strong>etwa ${fmtMinutes(minutes)}</strong><span class="row-link__sub">${count} von ${MAX_CUSTOM_ITEMS} Übungen${minutes > MAX_SESSION_MIN ? '. Über 30 Minuten, beim Start werden Sätze gekürzt' : ''}</span></p>
        <button type="button" class="btn btn--strong" data-save>Speichern</button>
      </div>
    `);
    if (focusAfter) {
      const el = root.querySelector(focusAfter);
      if (el && !el.disabled) el.focus();
      else if (focusAlt) root.querySelector(focusAlt)?.focus();
      focusAfter = null;
      focusAlt = null;
    }
  };

  /* ---------- picker sheet ---------- */
  const openPicker = (section) => {
    const pf = { q: '', block: section };
    const secTitle = SECTIONS.find((s) => s.id === section)?.title ?? '';
    const dlg = openSheet(html`
      <h2 class="sheet__title">Übung zu „${secTitle}“ hinzufügen</h2>
      <div class="pick-head">
        <div class="search">${raw(ICON.search)}<input class="input" type="search" placeholder="Suchen, z. B. Brücke" aria-label="Übung suchen" data-pq></div>
        <div class="chip-row chip-row--scroll mt-2" role="group" aria-label="Filter">
          ${PICK_FILTERS.map(([id, label]) => html`<button type="button" class="chip chip--filter" data-pf="${id}" aria-pressed="${String(pf.block === id)}">${label}</button>`)}
        </div>
      </div>
      <div data-plist></div>
      <div class="sheet__actions"><button type="button" class="btn btn--strong btn--block" data-close>Fertig</button></div>
    `, { label: 'Übung auswählen', onClose: () => { if (!alive) return; focusAfter = `[data-add="${section}"]`; draw(); } });
    const listEl = dlg.querySelector('[data-plist]');
    const drawList = () => {
      const state = store.getState();
      const inSection = new Set(sectionItems(draft, section).map((it) => it.exerciseId));
      const list = filterExercises(content.exercises, { q: pf.q, block: pf.block || null });
      const full = totalItems(draft) >= MAX_CUSTOM_ITEMS;
      paint(listEl, html`
        <p class="ex-count" aria-live="polite">${list.length} ${list.length === 1 ? 'Übung' : 'Übungen'}${full ? ', Maximum von 20 erreicht' : ''}</p>
        ${pf.block === 'cardio' ? html`<p>Rudern läuft als eigene Einheit mit geführtem Timer. Starte sie auf „Heute“, in eigene Workouts kann es nicht aufgenommen werden.</p>` : ''}
        <ul class="rows">${list.map((ex) => {
          const added = inSection.has(ex.id);
          const av = availability(ex, state, content.phases);
          const cardio = ex.block === 'cardio';
          const lvl = ex.levels[levelOf(state, ex.id, ex)];
          return html`<li><button type="button" class="row-link ex-item" data-pick="${ex.id}" ${cardio || (full && !added) ? 'disabled' : ''} aria-label="${ex.name}${added ? ' (bereits enthalten, nochmal hinzufügen)' : ' hinzufügen'}">
            <span class="ex-thumb">${figureThumb(ex)}</span>
            <span class="grow"><span class="row-link__title">${ex.name}</span>
              <span class="row-link__sub">${[blockLabel(ex.block), cardio ? 'nur als eigene Einheit' : doseText(ex, lvl), cardio || ['ok', 'postop-later'].includes(av.kind) ? '' : av.text].filter(Boolean).join(', ')}</span></span>
            ${cardio ? '' : raw(added ? ICON.check : ICON.plus)}
          </button></li>`;
        })}</ul>`);
    };
    dlg.addEventListener('input', (e) => { if (e.target.matches('[data-pq]')) { pf.q = e.target.value.trim(); drawList(); } });
    dlg.addEventListener('click', (e) => {
      const f = e.target.closest('[data-pf]');
      if (f) {
        pf.block = f.dataset.pf;
        dlg.querySelectorAll('[data-pf]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pf === pf.block)));
        drawList();
        return;
      }
      const p = e.target.closest('[data-pick]');
      if (p && !p.disabled) {
        const ex = exById.get(p.dataset.pick);
        if (!addItem(draft, section, ex.id)) { toast('Maximal 20 Übungen pro Workout', { kind: 'accent' }); return; }
        dirty = true;
        toast(`${ex.name} hinzugefügt`, { ms: 1400 });
        drawList();
      }
    });
    drawList();
  };

  /* ---------- save ---------- */
  const save = () => {
    showErrors = true;
    let result = null;
    let badges = [];
    try {
      store.update((d) => {
        const opts = { settings: d.settings };
        result = isNew ? createCustomWorkout(d.state, draft, content, opts) : updateCustomWorkout(d.state, existing.id, draft, content, opts);
        d.state = result.state;
        if (isNew) badges = awardBadges(d, content.badges, todayISO());
      });
    } catch (err) {
      draw();
      toast(err.message || 'Speichern fehlgeschlagen', { kind: 'accent' });
      root.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    dirty = false;
    toast(isNew ? `„${result.workout.name}“ gespeichert` : 'Änderungen gespeichert');
    celebrateBadges(badges, content.badges);
    navigate('/eigene');
  };

  const onClick = (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { openPicker(add.dataset.add); return; }
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const [sec, i, d] = mv.dataset.mv.split(':');
      const to = moveItem(draft, sec, Number(i), Number(d));
      dirty = true;
      focusAfter = `[data-mv="${sec}:${to}:${d}"]`;
      focusAlt = `[data-mv="${sec}:${to}:${-Number(d)}"]`;
      draw();
      return;
    }
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      const [sec, i] = rm.dataset.rm.split(':');
      const name = exById.get(sectionItems(draft, sec)[Number(i)]?.exerciseId)?.name ?? 'Übung';
      removeItem(draft, sec, Number(i));
      dirty = true;
      focusAfter = `[data-add="${sec}"]`;
      draw();
      toast(`${name} entfernt`, { ms: 1400 });
      return;
    }
    if (e.target.closest('[data-save]')) save();
  };
  const onInput = (e) => {
    if (!e.target.matches('[data-name]')) return;
    draft.name = e.target.value.slice(0, 60);
    dirty = true;
    const hint = e.target.parentElement.querySelector('.field__hint');
    if (hint) hint.textContent = `${draft.name.length}/60 Zeichen`;
    if (showErrors && draft.name.trim()) e.target.classList.remove('is-invalid');
  };
  const onBack = async (e) => {
    const a = e.target.closest('a[href="#/eigene"]');
    if (!a || !dirty) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const ok = await confirmDialog({ title: 'Änderungen verwerfen?', text: 'Du hast ungespeicherte Änderungen.', confirm: 'Verwerfen', cancel: 'Weiter bearbeiten', danger: true });
    if (ok) { dirty = false; navigate('/eigene'); }
  };

  draw();
  root.addEventListener('click', onBack, true);
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  return () => {
    alive = false;
    root.removeEventListener('click', onBack, true);
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    document.querySelectorAll('dialog.sheet[open], dialog.modal[open]').forEach((d) => d.close());
  };
}
