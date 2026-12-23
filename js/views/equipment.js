// Meine Ausrüstung – v5 (SPEC §16): owned equipment steers the plan. Toggles for the optional equipment first,
// shopping ideas (data/equipment.json, optional) for what is still missing below. See also §6.6.
import { html, raw, render as paint } from '../render.js';
import {
  ICON, applyFontScale, pageHeader, equipmentItems, normPriority, PRIORITY_ORDER, PRIORITY_LABEL,
  budgetSum, parsePriceRange, toast,
  safeData,
} from './ui.js';
import { OPTIONAL_EQUIPMENT, BASE_EQUIPMENT, EQUIPMENT_INFO, normalizeOwned, nameList } from '../logic/equipment.js';
import { equipmentPlanChanges } from '../logic/progression.js';

export const title = 'Meine Ausrüstung';

const PRIORITY_INFO = {
  muss: { text: 'Lohnt sich sofort und macht die meisten Übungen erst richtig möglich.' },
  sinnvoll: { text: 'Bringt spürbar mehr Abwechslung und Sicherheit.' },
  nice: { text: 'Schön zu haben, aber kein Muss.' },
};

/** „15–30 (Paar) / 40“ → „15–30 € (Paar) / 40 €“ */
const withEuro = (t) => String(t).split(' / ').map((p) => (/\d/.test(p) ? p.replace(/^((?:ca\. )?\d+(?:–\d+)?)/, '$1 €') : p)).join(' / ');
const euro = ([lo, hi]) => (lo === hi ? `${lo} €` : `${lo}–${hi} €`);

/** Group items by normalised priority, in order muss → sinnvoll → nice. */
export function groupByPriority(items) {
  const groups = PRIORITY_ORDER.map((p) => ({ priority: p, items: [] }));
  for (const it of items || []) groups.find((g) => g.priority === normPriority(it.priority)).items.push(it);
  return groups.filter((g) => g.items.length);
}

/** Equipment ids a shopping item provides (v5 `item.equipment`, else its (legacy) id mapped). */
export const itemEquipment = (it) => normalizeOwned(Array.isArray(it?.equipment) && it.equipment.length ? it.equipment : [it?.id]);

/** A shopping item is owned when every equipment id it provides is ticked (items without known ids never are). */
export function itemOwned(it, owned) {
  const ids = itemEquipment(it);
  return ids.length > 0 && ids.every((id) => owned.has(id));
}

/**
 * Toast text for a plan diff (pure): „Neu in deinem Plan: A, B, C …“ / „Entfernt: …“ or a neutral line.
 * @param {{added: string[], removed: string[]}} diff
 */
export function changeText(diff, { removedFirst = false } = {}) {
  const added = diff.added.length ? `Neu in deinem Plan: ${nameList(diff.added)}` : '';
  const removed = diff.removed.length ? `Entfernt: ${nameList(diff.removed)}` : '';
  const parts = (removedFirst ? [removed, added] : [added, removed]).filter(Boolean);
  return parts.join(' · ') || 'Gespeichert – an deinem aktuellen Plan ändert sich dadurch nichts.';
}

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { content, store }) {
  const items = equipmentItems(content.equipment);
  const open = new Set();
  /** @type {{added: string[], removed: string[], label: string}|null} */
  let lastChange = null;

  if (store.getState().equipmentNotice === 'pending') store.update((d) => { d.state.equipmentNotice = 'seen'; });
  if (store.getState().seatNotice === 'pending') store.update((d) => { d.state.seatNotice = 'seen'; }); // v5.3

  const draw = () => {
    const settings = store.getSettings();
    applyFontScale(settings);
    const owned = new Set(normalizeOwned(settings.ownedEquipment));
    const missing = items.filter((it) => !itemOwned(it, owned));
    const groups = groupByPriority(missing);
    const ownedItems = items.filter((it) => itemOwned(it, owned));
    const openSum = budgetSum(missing);
    const mussSum = budgetSum(missing.filter((it) => normPriority(it.priority) === 'muss'));
    const bandList = (kind) => settings.bands.filter((b) => b.kind === kind);

    paint(root, html`
      ${pageHeader({ title: 'Meine Ausrüstung', back: '#/mehr/geraete', backLabel: 'Zurück zu Geräte und Bänder' })}
      <p>Was du abhakst, verändert deinen Plan: bessere Varianten, Rudern zum Aufwärmen und als eigene Einheit, passende Aufbau-Anleitungen.</p>
      ${lastChange ? html`<div class="tip" role="status" data-eq-change>
        <strong>${lastChange.label}.</strong>
        ${(lastChange.removedFirst ? ['removed', 'added'] : ['added', 'removed']).map((k) => lastChange[k].length ? html` ${k === 'added' ? 'Neu in deinem Plan' : 'Entfernt'}: ${lastChange[k].join(', ')}.` : '')}
        ${!lastChange.added.length && !lastChange.removed.length ? 'An deinem aktuellen Plan ändert sich dadurch nichts.' : ''} <a href="#/plan">Zum Plan</a>
      </div>` : ''}
      <div class="cols"><div>
      <h2 class="section-title"><span class="grow">Das hast du</span><span class="muted"><span data-owned-count>${owned.size}</span> von ${OPTIONAL_EQUIPMENT.length}</span></h2>
      <div aria-label="Ausrüstung abhaken" role="group">
        ${OPTIONAL_EQUIPMENT.map((e) => html`<label class="set-row"><span class="grow">${e.label}<span class="row-link__sub">${e.hint}</span></span>
            <input type="checkbox" class="switch" data-own-eq="${e.id}" ${owned.has(e.id) ? 'checked' : ''} aria-label="${e.label} vorhanden"></label>`)}
      </div>
      <h2 class="section-title">Immer dabei</h2>
      <p>${BASE_EQUIPMENT.filter((id) => id !== 'none' && id !== 'theraband' && id !== 'loop').map((id) => EQUIPMENT_INFO[id].label).join(', ')}. ${[['theraband', 'TheraBand'], ['loop', 'Loop-Bänder']].map(([k, t]) => (bandList(k).length ? `${t}: ${bandList(k).map((b) => b.label).join(', ')}. ` : '')).join('')}Damit läuft der ganze Grundplan.</p>
      <a class="row-link" href="#/mehr/geraete"><span class="grow">Reihenfolge der Bänder</span>${raw(ICON.chev)}</a>
      </div><div>
      ${missing.length ? html`
        <h2 class="section-title">Einkaufsideen</h2>
        <p>Offen: ${euro(openSum)}, davon wichtig: ${euro(mussSum)}.</p>
        ${groups.map((g) => html`
          <h3 class="mt-4">${PRIORITY_LABEL[g.priority]}, ${euro(budgetSum(g.items))}</h3><p class="muted">${PRIORITY_INFO[g.priority].text}</p>
          ${g.items.map((it) => {
            const range = parsePriceRange(it.priceEur);
            const extra = range && String(it.priceEur).replace(/\s/g, '') !== `${range[0]}–${range[1]}` && String(it.priceEur).trim() !== String(range[0]);
            return html`<details class="fold" data-buy="${it.id}" ${open.has(it.id) ? 'open' : ''}><summary><span class="grow"><span class="unit__name">${it.name ?? it.label ?? it.id}</span>${range ? html`<span class="row-link__sub">${extra ? withEuro(it.priceEur) : euro(range)}</span>` : ''}</span></summary>
              ${it.why || it.description ? html`<p>${it.why ?? it.description}</p>` : ''}
              ${(it.enables || []).length ? html`<p>Damit möglich: ${it.enables.join(', ')}.</p>` : ''}
              ${it.tips ? html`<p class="muted">Kauftipp: ${it.tips}</p>` : ''}
              ${itemEquipment(it).length ? html`<button type="button" class="btn btn--outline mb-4" data-own-item="${it.id}">Hab ich</button>` : ''}
            </details>`;
          })}`)}` : html`<p>Alles aus der Einkaufsliste ist abgehakt.</p>`}
      ${ownedItems.length ? html`<p class="field__hint mt-4">Abgehakt aus der Liste: ${ownedItems.map((it) => it.name ?? it.id).join(', ')}</p>` : ''}
      ${content.equipment?.note ? html`<p class="field__hint">${content.equipment.note}</p>` : ''}
      ${content.equipment?.updated ? html`<p class="field__hint">Preise Stand ${content.equipment.updated}, Richtwerte, keine Werbung.</p>` : ''}
      </div></div>
    `);
  };

  /** Apply a change to the owned list, then report what it changes in the current phase's plans. */
  const setOwned = (mutate, label, removedFirst = false) => {
    const before = safeData(store.get());
    const next = new Set(normalizeOwned(before.settings.ownedEquipment));
    mutate(next);
    const list = normalizeOwned([...next]);
    const after = { ...before.settings, ownedEquipment: list };
    let diff = { added: [], removed: [] };
    try { diff = equipmentPlanChanges(before.state, content, before.settings, after); } catch (err) { console.warn('Plan-Vergleich fehlgeschlagen', err); }
    lastChange = { ...diff, label, removedFirst };
    store.update((d) => { d.settings.ownedEquipment = list; });
    toast(changeText(diff, { removedFirst }), { kind: diff.added.length || diff.removed.length ? 'accent' : 'success', ms: 5200 });
  };

  const onChange = (e) => {
    const t = e.target.closest?.('[data-own-eq]');
    if (!t) return;
    const id = t.dataset.ownEq;
    const on = t.checked;
    setOwned((set) => { if (on) set.add(id); else set.delete(id); }, `${EQUIPMENT_INFO[id]?.label ?? id} ${on ? 'abgehakt' : 'entfernt'}`, !on);
  };

  const onClick = (e) => {
    const b = e.target.closest('[data-own-item]');
    if (!b) return;
    const it = items.find((x) => x.id === b.dataset.ownItem);
    if (!it) return;
    setOwned((set) => { for (const id of itemEquipment(it)) set.add(id); }, `${it.name ?? it.id} abgehakt`);
  };

  draw();
  const onToggle = (e) => { const id = e.target.dataset?.buy; if (id) { if (e.target.open) open.add(id); else open.delete(id); } };
  root.addEventListener('toggle', onToggle, true);
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  const unsub = store.subscribe(draw);
  return () => { unsub(); root.removeEventListener('toggle', onToggle, true); root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); };
}
