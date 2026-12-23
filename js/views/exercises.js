// Exercise library (SPEC §23.8): search, area and equipment filters, compact rows.
import { html, raw, render as paint } from '../render.js';
import { levelOf, phasePlanExerciseIds } from '../logic/progression.js';
import { usesEquipment, missingEquipment, EQUIPMENT_INFO } from '../logic/equipment.js';
import { isDipExercise, shoulderOk, shoulderLimit } from '../logic/shoulder.js';
import {
  ICON, figureThumb, applyFontScale, pageHeader, doseText, safeData,
} from './ui.js';
import { availability, blockLabel, equipLabel } from './v2-shared.js';

export const title = 'Übungen';

const BLOCKS = ['knee', 'archery', 'warmup', 'cooldown', 'cardio'];
const BLOCK_ORDER = { warmup: 0, knee: 1, archery: 2, cooldown: 3, cardio: 4 };
const EQUIP_ORDER = ['theraband', 'loop', 'mat', 'seat', 'chair-fixed', 'step', 'wall', 'door', 'bed-edge', 'massage-stick', 'sling-trainer', 'door-anchor', 'band-handles', 'rowing-machine', 'none'];

/** Dose line for library cards: rowing shows the level label (e.g. „12 min gleichmäßig“). */
export function cardDose(ex, lvl) {
  return ex?.block === 'cardio' ? (lvl?.label ?? '') : doseText(ex, lvl);
}

/** Normalise for search: lowercase, umlauts folded. */
export function fold(s) {
  return String(s ?? '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Pure filter for the library.
 * @param {any[]} exercises
 * @param {{q?: string, block?: string|null, equipment?: string[], planIds?: Set<string>|null}} f
 */
export function filterExercises(exercises, { q = '', block = null, equipment = [], planIds = null } = {}) {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  return (exercises || []).filter((ex) => {
    if (block && ex.block !== block) return false;
    if (equipment.length && !equipment.some((e) => usesEquipment(ex, e))) return false;
    if (planIds && !planIds.has(ex.id)) return false;
    if (!terms.length) return true;
    const hay = fold([ex.name, ex.description, ex.category, ...(ex.tags || []), ...(ex.cues || [])].join(' '));
    return terms.every((t) => hay.includes(t));
  }).sort((a, b) => ((BLOCK_ORDER[a.block] ?? 9) - (BLOCK_ORDER[b.block] ?? 9)) || a.name.localeCompare(b.name, 'de'));
}

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, query }) {
  applyFontScale(store.getSettings());
  const f = {
    q: query.q || '',
    block: BLOCKS.includes(query.block) ? query.block : null,
    equipment: query.equipment ? query.equipment.split(',').filter((e) => EQUIP_ORDER.includes(e)) : [],
    plan: query.plan === '1',
  };
  const usedEquip = EQUIP_ORDER.filter((id) => content.exercises.some((e) => usesEquipment(e, id)));

  // v5: exercises as the plans of the current phase use them (upgrades / missing equipment applied)
  const planIds = () => phasePlanExerciseIds(safeData(store.get()).state, content, safeData(store.get()).settings);

  paint(root, html`
    ${pageHeader({ title: 'Übungen', back: '#/plan', backLabel: 'Zurück zum Plan' })}
    <div class="filter">
      <div class="search">${raw(ICON.search)}<input class="input" type="search" placeholder="Übung suchen, z. B. Brücke" aria-label="Übung suchen" value="${f.q}" data-q></div>
      <div class="chip-row chip-row--scroll mt-2" role="group" aria-label="Bereich">
        <button type="button" class="chip chip--filter" data-block="" aria-pressed="${String(!f.block && !f.plan)}">Alle</button>
        <button type="button" class="chip chip--filter" data-plan aria-pressed="${String(!!f.plan)}">Im Plan</button>
        ${BLOCKS.map((b) => html`<button type="button" class="chip chip--filter" data-block="${b}" aria-pressed="${String(f.block === b)}">${blockLabel(b)}</button>`)}
      </div>
    </div>
    <details class="fold filter-eq" ${f.equipment.length ? 'open' : ''}><summary><span class="grow">Geräte</span><span class="muted" data-eq-label></span></summary>
      <div class="chip-row" role="group" aria-label="Geräte">
        ${usedEquip.map((id) => html`<button type="button" class="chip chip--filter" data-eq="${id}" aria-pressed="${String(f.equipment.includes(id))}">${equipLabel(id)}</button>`)}
      </div></details>
    <div data-list></div>
  `);
  const listEl = root.querySelector('[data-list]');

  const drawList = () => {
    const state = safeData(store.get()).state;
    const settings = store.getSettings();
    const list = filterExercises(content.exercises, { q: f.q, block: f.block, equipment: f.equipment, planIds: f.plan ? planIds() : null });
    const groups = [...new Set(list.map((e) => e.block))].map((b) => [b, list.filter((e) => e.block === b)]);
    paint(listEl, html`
      <p class="ex-count" aria-live="polite">${list.length} ${list.length === 1 ? 'Übung' : 'Übungen'}${f.q ? html` für „${f.q}“` : ''}</p>
      ${list.length ? '' : html`<p>Nichts gefunden. Versuch es mit einem anderen Begriff oder weniger Filtern.</p>
        <button type="button" class="btn btn--strong" data-reset>Filter zurücksetzen</button>`}
      ${groups.map(([block, items]) => html`${f.block ? '' : html`<h2 class="section-title${block === 'cardio' ? ' is-blue' : ''}">${blockLabel(block)}</h2>`}<ul class="rows ex-list">${items.map((ex) => {
        const li = levelOf(state, ex.id, ex);
        const lvl = ex.levels[li];
        const av = availability(ex, state, content.phases);
        const miss = missingEquipment(ex, settings);
        const notes = [
          av.kind === 'ok' || av.kind === 'postop-later' ? '' : av.text,
          miss.length ? `fehlt: ${miss.map((m) => EQUIPMENT_INFO[m]?.label ?? m).join(', ')}` : '',
          !shoulderOk(ex, li, settings) ? (isDipExercise(ex) ? 'mit Schulter-Schutz aus' : `über deinem Schulter-Limit von ${shoulderLimit(settings)}°`) : '',
        ].filter(Boolean);
        return html`<li><a class="row-link ex-item${av.kind === 'blocked' || av.kind === 'off' ? ' is-off' : ''}" href="#/uebung/${encodeURIComponent(ex.id)}">
          <span class="ex-thumb">${figureThumb(ex)}</span>
          <span class="grow"><span class="row-link__title">${ex.name}</span>
            <span class="row-link__sub">${cardDose(ex, lvl)}${ex.levels.length > 1 ? `, Stufe ${li + 1} von ${ex.levels.length}` : ''}</span>
            ${notes.length ? html`<span class="row-link__sub">${notes.join(', ')}</span>` : ''}</span>${raw(ICON.chev)}</a></li>`;
      })}</ul>`)}
    `);
  };

  const syncUrl = () => {
    const parts = [];
    if (f.q) parts.push(`q=${encodeURIComponent(f.q)}`);
    if (f.block) parts.push(`block=${f.block}`);
    if (f.plan) parts.push('plan=1');
    if (f.equipment.length) parts.push(`equipment=${f.equipment.join(',')}`);
    history.replaceState(null, '', `#/uebungen${parts.length ? '?' + parts.join('&') : ''}`);
  };

  const syncChips = () => {
    for (const b of root.querySelectorAll('[data-block]')) b.setAttribute('aria-pressed', String((b.dataset.block || null) === f.block && !(b.dataset.block === '' && f.plan)));
    root.querySelector('[data-plan]').setAttribute('aria-pressed', String(f.plan));
    root.querySelector('[data-eq-label]').textContent = f.equipment.length ? f.equipment.map(equipLabel).join(', ') : 'alle';
    for (const b of root.querySelectorAll('[data-eq]')) b.setAttribute('aria-pressed', String(f.equipment.includes(b.dataset.eq)));
  };

  const onClick = (e) => {
    const bl = e.target.closest('[data-block]');
    const pl = e.target.closest('[data-plan]');
    const eq = e.target.closest('[data-eq]');
    if (bl) { f.block = bl.dataset.block || null; if (!f.block) f.plan = false; }
    else if (pl) { f.plan = !f.plan; }
    else if (eq) { const id = eq.dataset.eq; f.equipment = f.equipment.includes(id) ? f.equipment.filter((x) => x !== id) : [...f.equipment, id]; }
    else if (e.target.closest('[data-reset]')) { f.q = ''; f.block = null; f.plan = false; f.equipment = []; root.querySelector('[data-q]').value = ''; }
    else return;
    syncChips(); syncUrl(); drawList();
  };
  const onInput = (e) => {
    if (!e.target.matches('[data-q]')) return;
    f.q = e.target.value.trim();
    syncUrl(); drawList();
  };

  syncChips();
  drawList();
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  const unsub = store.subscribe(drawList);
  return () => { unsub(); root.removeEventListener('click', onClick); root.removeEventListener('input', onInput); };
}
