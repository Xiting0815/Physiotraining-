// Settings (SPEC §23.7): a short first page (#/mehr) and one page per topic (#/mehr/:section).
// Tablet: list on the left, the chosen topic on the right.
import { html, raw, render as paint } from '../render.js';
import { normalizeOwned, EQUIPMENT_INFO, OPTIONAL_EQUIPMENT } from '../logic/equipment.js';
import { todayISO, formatDE, daysBetween } from '../util/date.js';
import { defaults, corruptBackupKeys, readCorruptBackup } from '../store.js';
import { suggestedSurgeryDate } from '../logic/schedule.js';
import { downloadBackup, readBackupFile } from '../util/export-import.js';
import { voice, voiceSettings, testVoice, DEFAULT_RATE } from '../util/voice.js';
import { getSync, guessDeviceName } from '../sync/engine.js';
import { syncCard } from '../sync/ui.js';
import { shapeSvg } from '../components/shapes.js';
import { isValidClientId } from '../sync/config.js';
import { DEFAULT_WEIGHT_KG } from '../logic/energy.js';
import { validateWeight, kcalExamples } from './profile.js';
import { openWhatsNew } from './whats-new.js';
import {
  ICON, applyFontScale, pageHeader, confirmDialog, toast, openSheet, safeData, fmtNum,
} from './ui.js';

export const title = 'Einstellungen';
export const APP_VERSION = '6.0.0';

const REST_OPTIONS = [null, 30, 45, 60, 90, 120];
const FONT_SCALES = [{ v: 1, l: 'Normal' }, { v: 1.125, l: 'Groß' }, { v: 1.25, l: 'Sehr groß' }];
const VOICE_RATES = [{ v: 0.9, l: 'Ruhig' }, { v: DEFAULT_RATE, l: 'Normal' }, { v: 1.2, l: 'Zügig' }];
const VOICE_VOLUMES = [{ v: 0.5, l: 'Leise' }, { v: 0.8, l: 'Mittel' }, { v: 1, l: 'Laut' }];

/** Status line for the voice section (which German voice, offline or not, or the fallback). */
export function voiceStatus(v, supported) {
  if (!supported) return { ok: false, text: 'Dieser Browser kann nicht sprechen. Du hörst stattdessen unterschiedliche Signaltöne.' };
  if (!v) return { ok: false, text: 'Keine deutsche Stimme gefunden. Du hörst stattdessen unterschiedliche Signaltöne: steigend heißt anspannen, fallend locker lassen, tief Pause. Tipp: In den Android-Einstellungen unter „Sprachausgabe“ die deutschen Sprachdaten laden.' };
  return { ok: true, text: `Stimme: ${v.name}${v.localService ? ', funktioniert offline' : ', braucht eventuell Internet'}` };
}

const BAND_GROUPS = [{ kind: 'theraband', title: 'TheraBand' }, { kind: 'loop', title: 'Loop-Bänder (Blackroll)' }];

/**
 * Move a band one step within its kind group (pure; returns a new array).
 * @param {any[]} bands  @param {string} id  @param {-1|1} dir
 */
export function moveBand(bands, id, dir) {
  const list = bands.slice();
  const i = list.findIndex((b) => b.id === id);
  if (i < 0) return list;
  const kind = list[i].kind;
  let j = i + dir;
  while (j >= 0 && j < list.length && list[j].kind !== kind) j += dir;
  if (j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}

/** Clamp pain thresholds to a consistent set. */
export function normThresholds(t) {
  const greenMax = Math.max(0, Math.min(4, Math.round(t.greenMax ?? 2)));
  const yellowMax = Math.max(greenMax + 1, Math.min(8, Math.round(t.yellowMax ?? 5)));
  const greenStreakToProgress = Math.max(1, Math.min(5, Math.round(t.greenStreakToProgress ?? 2)));
  return { greenMax, yellowMax, greenStreakToProgress };
}

/** „09.11.2026, 18:04“ from a corrupt-copy key `pt.v1.corrupt-<ISO>` (fallback: the key). */
export function corruptLabel(key) {
  const m = String(key).match(/(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)/);
  const d = m ? new Date(m[1]) : null;
  if (!d || Number.isNaN(d.getTime())) return String(key);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())} Uhr`;
}

/** Days since last backup or null (never). */
export function backupAge(settings, today = todayISO()) {
  if (!settings?.lastBackupAt) return null;
  const d = new Date(settings.lastBackupAt);
  if (Number.isNaN(d.getTime())) return null;
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return Math.max(0, daysBetween(day, today));
}

const stepper = (key, value, { min, max, unit = '', label }) => html`<div class="stepper" data-stepper="${key}">
  <button class="stepper__btn" data-delta="-1" aria-label="${label} verringern" ${value <= min ? 'disabled' : ''}>${raw(ICON.minus)}</button>
  <output class="stepper__value" aria-live="polite">${value}${unit ? html`<span class="stepper__unit">${unit}</span>` : ''}</output>
  <button class="stepper__btn" data-delta="1" aria-label="${label} erhöhen" ${value >= max ? 'disabled' : ''}>${raw(ICON.plus)}</button>
</div>`;

const lights = (kind, name, text) => html`<li><span aria-hidden="true">${raw(shapeSvg(kind, 26))}</span><p><strong>${name}</strong><span class="row-link__sub">${text}</span></p></li>`;
const SAFETY = html`
  <h2 class="sheet__title">Sicherheit und Hinweise</h2>
  <p class="strong">Diese App ersetzt keine ärztliche oder physiotherapeutische Beratung.</p>
  <p>Bei starken Schmerzen, Blockieren, zunehmender Schwellung oder Nachtschmerz: Training stoppen und Rücksprache halten.</p>
  <h3 class="mt-4">Sofort stoppen und ärztlich abklären</h3>
  <ul class="bullets">
    <li>Das Knie <strong>blockiert</strong> (lässt sich plötzlich nicht mehr strecken oder beugen)</li>
    <li><strong>Nachtschmerz</strong> oder Ruheschmerz, der dich weckt</li>
    <li><strong>Schwellung länger als 48 Stunden</strong> oder deutlich zunehmend</li>
    <li>Zwei <strong>rote Einheiten in Folge</strong></li>
    <li>Rötung, Überwärmung, Fieber oder Wadenschmerz mit Schwellung</li>
  </ul>
  <h3 class="mt-4">So liest du die Ampel</h3>
  <ul class="lights">
    ${lights('ok', 'Grün: passt', 'Schmerz während und nach dem Training höchstens 2 von 10, keine Schwellung, am nächsten Tag höchstens 1 mehr. Nach zweimal Grün schlägt die App eine Steigerung vor.')}
    ${lights('warn', 'Gelb: halten', 'Schmerz 3 bis 5 oder am nächsten Tag 2 mehr. Stufe beibehalten.')}
    ${lights('stop', 'Rot: zurück', 'Schmerz über 5, scharfer Schmerz, neue Schwellung, Wegknicken oder am nächsten Tag nicht erholt. Eine Stufe zurück.')}
    ${lights('stop', 'Stopp: ärztlich abklären', 'Siehe oben. Du entscheidest, aber bitte mit Rücksprache.')}
  </ul>
  <p>Die App macht nur Vorschläge. Steigerungen, Phasenwechsel und Stufen bestätigst immer du.</p>
  <div class="sheet__actions"><button type="button" class="btn btn--strong btn--block" data-close>Verstanden</button></div>
`;

/** Pages of the settings. `focus` values and old addresses lead to them. */
export const SECTIONS = [
  ['training', 'Training und Plan'], ['geraete', 'Geräte und Bänder'], ['op', 'OP, Knie und Schulter'],
  ['stimme', 'Stimme und Töne'], ['darstellung', 'Darstellung'], ['daten', 'Sync und Daten'],
];
const FOCUS_SECTION = { backup: 'daten', sync: 'daten', surgeryDate: 'op' };
/** Which page does an address show? null = the list. @param {{params?: any, query?: any, route?: any}} ctx */
export function sectionOf({ params = {}, query = {}, path = '' } = {}) {
  if (path === '/profil') return 'training';
  if (SECTIONS.some(([id]) => id === params.section)) return params.section;
  return FOCUS_SECTION[query.focus] ?? null;
}

const setRow = (label, hint, control) => html`<div class="set-row"><span class="grow">${label}${hint ? html`<span class="row-link__sub">${hint}</span>` : ''}</span>${control}</div>`;
const toggle = (name, on, label, hint, { disabled = false } = {}) => html`<label class="set-row"><span class="grow">${label}${hint ? html`<span class="row-link__sub">${hint}</span>` : ''}</span><input type="checkbox" class="switch" name="${name}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}></label>`;
const choice = (name, label, list, isOn) => html`<div class="set-block"><p class="set-label" id="lbl-${name}">${label}</p><div class="segmented" role="radiogroup" aria-labelledby="lbl-${name}">
  ${list.map(([v, l]) => html`<label><input type="radio" name="${name}" value="${v}" ${isOn(v) ? 'checked' : ''}><span>${l}</span></label>`)}</div></div>`;

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, query, params }) {
  const wide = globalThis.matchMedia?.('(min-width: 840px)');
  const chosen = sectionOf({ params, query, path: location.hash.replace(/^#/, '').split('?')[0] });
  let weightErr = null;
  let importMode = 'replace';
  let deleteRemote = false;
  let skipDraw = false;
  const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  const syncCardHtml = () => {
    const sync = store.get().settings.sync || {};
    return syncCard(sync, getSync()?.getStatus() ?? null, { online: isOnline(), showDelete: deleteRemote });
  };

  const draw = () => {
    const data = safeData(store.get());
    const s = data.settings;
    applyFontScale(s);
    const today = todayISO();
    const thr = normThresholds(s.painThresholds || {});
    const age = backupAge(s, today);
    const hasData = data.sessions.length > 0;
    const backupDue = hasData && (age == null || age >= 14);
    const scale = Number(s.fontScale) || 1;
    const suggested = suggestedSurgeryDate(s);
    const ownedList = normalizeOwned(s.ownedEquipment);
    const ownsRower = ownedList.includes('rowing-machine');
    const customCount = (data.state.customWorkouts || []).length;
    const kg = s.profile?.weightKg;
    const vs = voiceSettings(s);
    const vStat = voiceStatus(voice.voice, !!globalThis.speechSynthesis);
    let corrupt = [];
    try { corrupt = typeof corruptBackupKeys === 'function' ? corruptBackupKeys() : []; } catch { corrupt = []; }

    const cg = s.cardioGoalPerWeek ?? 3;
    const maxDeg = s.shoulderMaxElevationDeg ?? 65;
    const kcal = kcalExamples(kg);
    const backupText = age == null ? 'Noch keine Sicherung' : age === 0 ? 'Letzte Sicherung heute' : `Letzte Sicherung vor ${age} ${age === 1 ? 'Tag' : 'Tagen'}`;
    const op = s.surgeryDate ? daysBetween(today, s.surgeryDate) : null;

    const pages = {
      training: () => html`
        ${setRow('Kraft pro Woche', 'Auch Kurztraining und eigene Workouts zählen', stepper('weeklyGoal', s.weeklyGoal, { min: 1, max: 7, label: 'Kraftziel' }))}
        ${setRow('Rudern pro Woche', 'Bis zur OP empfohlen: dreimal 15 bis 20 Minuten', stepper('cardioGoalPerWeek', cg, { min: 0, max: 7, label: 'Ruderziel' }))}
        <h2 class="section-title">Ablauf</h2>
        ${toggle('autoAdvance', s.autoAdvance !== false, 'Automatisch weiter', 'Nach dem letzten Satz kommt die nächste Übung von selbst. Aufwärmen und Dehnen starten nach kurzer Zeit allein, bei roter Schmerzwarnung nie.')}
        <div class="set-block"><label class="set-label" for="restDefault">Pause zwischen Sätzen</label>
          <select id="restDefault" class="select" name="restDefault">
            ${REST_OPTIONS.map((v) => html`<option value="${v ?? ''}" ${(s.restDefault ?? null) === v ? 'selected' : ''}>${v == null ? 'Wie in der Übung vorgesehen' : `${v} Sekunden`}</option>`)}
          </select></div>
        <h2 class="section-title is-blue">Rudern im Krafttraining</h2>
        ${ownsRower ? html`${toggle('rowWarmupDefault', s.rowWarmupDefault !== false, 'Mit 10 Minuten Rudern aufwärmen', 'Vorauswahl in Phase 1 bis 3, vor jedem Training umschaltbar')}
          ${toggle('rowFinisherDefault', s.rowFinisherDefault, 'Rudern zum Abschluss vorschlagen', '„Ja“ ist vorausgewählt, wenn nach dem Kraftteil gefragt wird. Nur bei grüner Ampel.')}`
          : html`<a class="row-link" href="#/ausruestung"><span class="grow">Ausgeblendet. Rudergerät in der Ausrüstung abhaken, dann kommt es dazu.</span>${raw(ICON.chev)}</a>`}
        <h2 class="section-title">Kalorien</h2>
        <div class="set-block"><label class="set-label" for="pf-weight">Körpergewicht für die Schätzung</label>
          <span class="unit-input"><input id="pf-weight" class="input${weightErr ? ' is-invalid' : ''}" inputmode="decimal" name="weightKg" value="${typeof kg === 'number' ? fmtNum(kg, 1, { trim: true }) : ''}" placeholder="z. B. 85" autocomplete="off" aria-describedby="pf-hint"><span>kg</span></span>
          <span class="field__error" role="alert">${weightErr ?? ''}</span>
          <p class="field__hint" id="pf-hint">${typeof kg === 'number' ? '' : `Ohne Angabe rechnet die App mit ${DEFAULT_WEIGHT_KG} kg. `}30 Minuten Kraft sind etwa ${kcal.strength30} kcal, 20 Minuten Rudern etwa ${kcal.rowing20} kcal. Das sind Schätzungen, keine Ernährungsberatung. Beim Rudern zählt bevorzugt die Anzeige des Geräts.</p></div>`,

      geraete: () => html`
        <a class="row-link" href="#/ausruestung" data-my-equipment><span class="grow"><span class="row-link__title">Meine Ausrüstung</span><span class="row-link__sub">${ownedList.length ? ownedList.map((id) => EQUIPMENT_INFO[id].label).join(', ') : 'Noch nichts abgehakt'}</span></span>${raw(ICON.chev)}</a>
        <p class="field__hint">Was du abhakst, steuert deinen Plan${ownsRower ? '' : '. Ohne Rudergerät gibt es kein Rudern'}.</p>
        <h2 class="section-title">Bänder</h2>
        <p>Von leicht nach schwer. Danach richten sich Rekorde und Vorschläge.</p>
        ${BAND_GROUPS.map((g) => {
          const list = s.bands.filter((b) => b.kind === g.kind);
          if (!list.length) return '';
          return html`<h3 class="set-label mt-4">${g.title}</h3>
            <ol class="rows bands">${list.map((b, i) => html`<li>
                <i class="tr-swatch" style="--band:${b.color}"></i><span class="grow">${b.label}</span>
                <button type="button" class="btn btn--icon btn--ghost" data-band="${b.id}" data-dir="-1" aria-label="${b.label} leichter einordnen" ${i === 0 ? 'disabled' : ''}>${raw(ICON.up)}</button>
                <button type="button" class="btn btn--icon btn--ghost" data-band="${b.id}" data-dir="1" aria-label="${b.label} schwerer einordnen" ${i === list.length - 1 ? 'disabled' : ''}>${raw(ICON.down)}</button>
              </li>`)}</ol>`;
        })}
        <button type="button" class="btn btn--outline mt-4" data-band-reset>Standard-Reihenfolge</button>`,

      op: () => html`
        <div class="set-block"><label class="set-label" for="surgeryDate">OP-Termin</label>
          <input id="surgeryDate" class="input" type="date" name="surgeryDate" value="${s.surgeryDate ?? ''}">
          <p class="field__hint">${!s.surgeryDate ? 'Noch nicht eingetragen. Mit Termin zählt Heute die Tage und der Plan kennt die Phasen.' : op > 0 ? `Noch ${op} ${op === 1 ? 'Tag' : 'Tage'}. Danach richten sich Phasen, OP-Woche und Entlastung.` : 'Der Termin ist erreicht. Heute führt dich durch die Entlastung.'}</p>
          ${suggested ? html`<p class="mt-4">Vorgeschlagen ist der <strong>${formatDE(suggested, { weekday: false })}</strong>. Stimmt das?</p><button type="button" class="btn btn--strong" data-use-suggested="${suggested}">Termin übernehmen</button>` : ''}
          ${s.surgeryDate ? html`<button type="button" class="btn btn--outline" data-clear-date>Termin entfernen</button>` : ''}</div>
        <h2 class="section-title">Schmerz-Ampel</h2>
        <p class="hd-warn"><span aria-hidden="true">${raw(shapeSvg('warn', 26))}</span><span><strong>Nur nach Rücksprache mit deiner Physiotherapie ändern.</strong> Die Grenzen steuern Ampel, Steigerungen und Stopp-Hinweise.</span></p>
        ${setRow('Grün bis', `Schmerz 0 bis ${thr.greenMax} passt`, stepper('greenMax', thr.greenMax, { min: 0, max: Math.min(4, thr.yellowMax - 1), label: 'Grün-Grenze' }))}
        ${setRow('Gelb bis', 'Darüber ist Rot', stepper('yellowMax', thr.yellowMax, { min: thr.greenMax + 1, max: 8, label: 'Gelb-Grenze' }))}
        ${setRow('Steigern nach', 'grünen Einheiten in Folge', stepper('greenStreakToProgress', thr.greenStreakToProgress, { min: 1, max: 5, label: 'Grüne Einheiten' }))}
        <button type="button" class="btn btn--outline mt-4" data-thr-reset>Standard: 2, 5 und zweimal grün</button>
        <h2 class="section-title">Schulter</h2>
        ${toggle('shoulderImpingement', s.shoulderImpingement, 'Schulter schützen (Impingement)', `Keine Überkopf-Übungen: Übungen mit Armhebung über ${maxDeg}° werden ersetzt, zum Beispiel Wall Slide durch Wand-Liegestütz. Der Bogenauszug auf Schulterhöhe bleibt. Dazu kommen in jedem Krafttraining Rotatorenmanschette und Schulterblatt-Kontrolle.`)}
        ${s.shoulderImpingement ? html`${setRow('Schmerzarm bis', 'Armhebung nach vorn oder seitlich', stepper('shoulderMaxElevationDeg', maxDeg, { min: 40, max: 120, unit: '°', label: 'Armhebung' }))}
          <p class="field__hint">Höchstens leichter Schmerz (3 von 10), der nicht anhält. Schulter tief, kein Hochziehen. Ersetzt keine ärztliche Beratung.</p>` : ''}`,

      stimme: () => html`
        ${toggle('sound', s.sound, 'Ton', 'Ansagen und Signale. Aus heißt lautlos.')}
        ${toggle('vibration', s.vibration, 'Vibration', 'Wenn das Gerät es unterstützt')}
        <div data-voice-card>
        ${toggle('voiceEnabled', vs.voiceEnabled, 'Ansagen auf Deutsch', '„Anspannen“, „Locker lassen“, „Pause, 45 Sekunden“, ohne aufs Handy zu schauen', { disabled: !s.sound })}
        <p class="field__hint" data-voice-status>${vStat.text}</p>
        ${s.sound ? '' : html`<p>Der Ton ist aus, Ansagen und Signale sind stumm.</p>`}
        ${choice('voiceRate', 'Sprechtempo', VOICE_RATES.map((r) => [r.v, r.l]), (v) => Math.abs(vs.voiceRate - v) < 0.01)}
        ${choice('voiceVolume', 'Lautstärke der Stimme', VOICE_VOLUMES.map((r) => [r.v, r.l]), (v) => Math.abs(vs.voiceVolume - v) < 0.01)}
        ${toggle('beepsWithVoice', vs.beepsWithVoice, 'Leiser Ton zur Ansage', 'Kurzes Ticken bei jedem Wechsel unter der Stimme')}
        <button type="button" class="btn btn--strong btn--block mt-4" data-voice-test ${s.sound ? '' : 'disabled'}>Stimme testen</button>
        <p class="field__hint">Der Bildschirm bleibt während des Trainings an. Bei gesperrtem Bildschirm kann Chrome die Ansagen anhalten.</p></div>`,

      darstellung: () => html`
        ${choice('theme', 'Hell oder dunkel', [['system', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']], (v) => s.theme === v)}
        ${choice('fontScale', 'Schriftgröße', FONT_SCALES.map((f) => [f.v, f.l]), (v) => scale === v)}`,

      daten: () => html`
        <h2 class="section-title" id="sync">Synchronisierung</h2>${syncCardHtml()}
        <h2 class="section-title" id="backup">Sicherung</h2>
        <section data-backup-card aria-labelledby="backup">
        <p>${backupText}. ${data.sessions.length} ${data.sessions.length === 1 ? 'Einheit' : 'Einheiten'} gespeichert. ${s.sync?.enabled ? 'Der Abgleich mit deinem Google Drive ist aktiv, eine eigene Sicherung schadet trotzdem nicht.' : 'Deine Daten liegen nur auf diesem Gerät.'}</p>
        <button type="button" class="btn btn--strong btn--block" data-export>${raw(ICON.download)} Sicherung speichern</button>
        ${choice('importMode', 'Sicherung einlesen', [['replace', 'Ersetzen'], ['merge', 'Zusammenführen']], (v) => importMode === v)}
        <p class="field__hint">${importMode === 'replace' ? 'Alle Daten auf diesem Gerät werden durch die Sicherung ersetzt.' : 'Einheiten werden ergänzt, höhere Stufen und Abzeichen bleiben erhalten.'}</p>
        <label class="btn btn--outline btn--block" style="cursor:pointer">${raw(ICON.upload)} Datei wählen<input type="file" accept="application/json,.json" data-import class="visually-hidden"></label>
        ${corrupt.length ? html`<h3 class="mt-4">Beschädigte Daten (${corrupt.length})</h3><p>Diese Kopien konnten nicht gelesen werden und wurden sicherheitshalber aufgehoben. Zum Retten herunterladen.</p>
          ${corrupt.map((k) => html`<button type="button" class="btn btn--outline btn--block mt-2" data-corrupt="${k}">${raw(ICON.download)} Kopie vom ${corruptLabel(k)}</button>`)}` : ''}
        </section>
        <h2 class="section-title">Alles löschen</h2>
        <p>Entfernt Einheiten, Stufen, Abzeichen und Einstellungen von diesem Gerät.</p>
        <button type="button" class="btn btn--danger btn--block" data-reset>${raw(ICON.trash)} Alle Daten löschen</button>`,
    };
    const themeName = { system: 'Wie das Gerät', light: 'Hell', dark: 'Dunkel' }[s.theme] ?? '';
    const subs = {
      training: `${s.weeklyGoal}-mal Kraft, ${cg}-mal Rudern, ${s.autoAdvance !== false ? 'automatisch weiter' : 'weiter per Knopf'}`,
      geraete: `${ownedList.length} von ${OPTIONAL_EQUIPMENT.length} Extras abgehakt`,
      op: `${s.surgeryDate ? formatDE(s.surgeryDate, { weekday: false }) : 'Kein Termin'}, ${s.shoulderImpingement ? `Schulter-Schutz bis ${maxDeg}°` : 'Schulter-Schutz aus'}`,
      stimme: !s.sound ? 'Lautlos' : vs.voiceEnabled ? 'Ansagen an' : 'Nur Töne',
      darstellung: `${themeName}, Schrift ${(FONT_SCALES.find((f) => f.v === scale)?.l ?? 'normal').toLowerCase()}`,
      daten: `${s.sync?.enabled ? 'Abgleich an' : 'Kein Abgleich'}, ${backupText.charAt(0).toLowerCase()}${backupText.slice(1)}`,
    };
    const isWide = !!wide?.matches;
    const cur = chosen ?? (isWide ? 'training' : null);
    const name = SECTIONS.find(([id]) => id === cur)?.[1];
    const list = html`<nav aria-label="Einstellungen">
      ${backupDue ? html`<button type="button" class="row-link set-due" data-export><span class="grow"><span class="row-link__title">Jetzt sichern</span><span class="row-link__sub">${backupText}. ${s.sync?.enabled ? 'Eine Datei als zweite Kopie schadet nicht.' : 'Deine Daten liegen nur auf diesem Gerät.'}</span></span>${raw(ICON.download)}</button>` : ''}
      <ul class="rows">
      ${SECTIONS.map(([id, label]) => html`<li><a class="row-link" href="#/mehr/${id}" ${cur === id ? raw('aria-current="page"') : ''}><span class="grow"><span class="row-link__title">${label}</span><span class="row-link__sub">${subs[id]}</span></span>${raw(ICON.chev)}</a></li>`)}
      <li><button type="button" class="row-link" data-safety><span class="grow"><span class="row-link__title">Sicherheit und Hinweise</span><span class="row-link__sub">Wann du stoppen solltest, Ampel erklärt</span></span>${raw(ICON.chev)}</button></li>
      <li><button type="button" class="row-link" data-whats-new><span class="grow"><span class="row-link__title">Neu in dieser Version</span><span class="row-link__sub">Version ${APP_VERSION}, funktioniert offline</span></span>${raw(ICON.chev)}</button></li></ul>
      <p class="field__hint">Diese App ersetzt keine ärztliche oder physiotherapeutische Beratung. Bei starken Schmerzen, Blockieren, zunehmender Schwellung oder Nachtschmerz: Training stoppen und Rücksprache halten.</p></nav>`;
    paint(root, isWide ? html`${pageHeader({ title: 'Einstellungen' })}<div class="cols set-cols">${list}<section class="set-page" aria-label="${name}"><h2 class="set-title">${name}</h2>${pages[cur]()}</section></div>`
      : cur ? html`${pageHeader({ title: name, back: '#/mehr', backLabel: 'Zurück zu den Einstellungen' })}<div class="set-page">${pages[cur]()}</div>`
        : html`${pageHeader({ title: 'Einstellungen', back: '#/heute', backLabel: 'Zurück zu Heute' })}${list}`);
  };

  const set = (fn) => store.update((d) => { fn(d.settings); });

  const onChange = async (e) => {
    const t = e.target;
    if (t.name === 'surgeryDate') {
      set((s) => { s.surgeryDate = t.value || null; });
      toast(t.value ? `OP-Termin: ${formatDE(t.value, { weekday: false })}` : 'OP-Termin entfernt');
    } else if (t.name === 'theme') set((s) => { s.theme = t.value; });
    else if (t.name === 'fontScale') set((s) => { s.fontScale = Number(t.value); });
    else if (t.name === 'sound' || t.name === 'vibration' || t.name === 'autoAdvance' || t.name === 'voiceEnabled' || t.name === 'beepsWithVoice' || t.name === 'rowWarmupDefault' || t.name === 'rowFinisherDefault') set((s) => { s[t.name] = t.checked; });
    else if (t.name === 'voiceRate' || t.name === 'voiceVolume') set((s) => { s[t.name] = Number(t.value); });
    else if (t.name === 'shoulderImpingement') {
      set((s) => { s.shoulderImpingement = t.checked; if (!Number.isFinite(s.shoulderMaxElevationDeg)) s.shoulderMaxElevationDeg = 65; });
      toast(t.checked ? 'Schulter-Schutz an' : 'Schulter-Schutz aus');
    } else if (t.name === 'weightKg') {
      const v = validateWeight(t.value);
      weightErr = v.error;
      if (!v.ok) { draw(); root.querySelector('#pf-weight')?.focus(); return; }
      if ((store.get().settings.profile?.weightKg ?? null) === v.weightKg) { draw(); return; }
      set((s) => { s.profile = { ...(s.profile || {}), weightKg: v.weightKg }; });
      toast(v.weightKg == null ? 'Gewicht entfernt' : `Gewicht gespeichert: ${fmtNum(v.weightKg, 1, { trim: true })} kg`);
    }
    else if (t.name === 'ownsRower') {
      set((s) => {
        const owned = new Set(s.ownedEquipment || []);
        if (t.checked) owned.add('rowing-machine'); else owned.delete('rowing-machine');
        s.ownedEquipment = [...owned];
      });
    } else if (t.name === 'restDefault') set((s) => { s.restDefault = t.value ? Number(t.value) : null; });
    else if (t.name === 'importMode') { importMode = t.value; draw(); }
    else if (t.name === 'syncDeleteRemote') { deleteRemote = t.checked; }
    else if (t.name === 'syncDeviceName' || t.name === 'syncClientId') {
      // saved without a redraw: a tap on „Verbinden“ right after typing must still hit the button
      const v = t.value.trim();
      skipDraw = true;
      store.update((d) => {
        const sy = { ...(d.settings.sync || {}) };
        if (t.name === 'syncDeviceName') sy.deviceName = (v || guessDeviceName()).slice(0, 30);
        else sy.clientId = v;
        d.settings.sync = sy;
      });
      skipDraw = false;
      if (t.name === 'syncClientId') {
        const ok = isValidClientId(v);
        const btn = root.querySelector('[data-sync-connect]');
        if (btn) btn.disabled = !(ok && isOnline());
        if (ok && isOnline()) getSync()?.preload();
      }
    }
    else if (t.matches('[data-import]') && t.files?.[0]) {
      const file = t.files[0];
      const replace = importMode === 'replace';
      const ok = await confirmDialog({
        title: replace ? 'Daten ersetzen?' : 'Sicherung zusammenführen?',
        text: replace ? `„${file.name}“ ersetzt alle Daten auf diesem Gerät. Tipp: vorher selbst exportieren.` : `Einheiten aus „${file.name}“ werden ergänzt.`,
        confirm: replace ? 'Ersetzen' : 'Zusammenführen', danger: replace,
      });
      t.value = '';
      if (!ok) return;
      try {
        await readBackupFile(file, { mode: importMode });
        toast('Sicherung importiert');
      } catch (err) {
        toast(err?.message || 'Import fehlgeschlagen', { kind: 'accent', ms: 4500 });
      }
    }
  };

  const onClick = async (e) => {
    const st = e.target.closest('[data-stepper] [data-delta]');
    if (st) {
      const key = st.closest('[data-stepper]').dataset.stepper;
      const delta = Number(st.dataset.delta);
      set((s) => {
        if (key === 'weeklyGoal') s.weeklyGoal = Math.max(1, Math.min(7, (s.weeklyGoal || 3) + delta));
        else if (key === 'cardioGoalPerWeek') s.cardioGoalPerWeek = Math.max(0, Math.min(7, (s.cardioGoalPerWeek ?? 3) + delta));
        else if (key === 'shoulderMaxElevationDeg') s.shoulderMaxElevationDeg = Math.max(40, Math.min(120, (s.shoulderMaxElevationDeg ?? 65) + 5 * delta));
        else {
          const t = { ...(s.painThresholds || {}) };
          t[key] = (t[key] ?? defaults().settings.painThresholds[key]) + delta;
          s.painThresholds = normThresholds(t);
        }
      });
      return;
    }
    const band = e.target.closest('[data-band]');
    if (band) { set((s) => { s.bands = moveBand(s.bands, band.dataset.band, Number(band.dataset.dir)); }); return; }
    if (e.target.closest('[data-band-reset]')) { set((s) => { s.bands = defaults().settings.bands; }); toast('Standard-Reihenfolge wiederhergestellt'); return; }
    if (e.target.closest('[data-thr-reset]')) { set((s) => { s.painThresholds = defaults().settings.painThresholds; }); toast('Ampel-Grenzen zurückgesetzt'); return; }
    const sug = e.target.closest('[data-use-suggested]');
    if (sug) {
      set((s) => { s.surgeryDate = sug.dataset.useSuggested; });
      toast(`OP-Termin: ${formatDE(sug.dataset.useSuggested, { weekday: false })}`);
      return;
    }
    if (e.target.closest('[data-voice-test]')) {
      const spoke = testVoice();
      if (!spoke) toast('Keine deutsche Stimme, du hörst die Signaltöne.', { kind: 'accent', ms: 3500 });
      return;
    }
    const cb = e.target.closest('[data-corrupt]');
    if (cb) {
      const text = readCorruptBackup(cb.dataset.corrupt);
      if (!text) { toast('Kopie nicht mehr vorhanden', { kind: 'accent' }); return; }
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url; a.download = `physio-beschaedigt-${cb.dataset.corrupt.replace(/[^0-9T-]/g, '').slice(0, 15)}.txt`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (e.target.closest('[data-clear-date]')) { set((s) => { s.surgeryDate = null; }); return; }
    if (e.target.closest('[data-export]')) {
      try {
        downloadBackup();
        set((s) => { s.lastBackupAt = new Date().toISOString(); });
        toast('Sicherung gespeichert');
      } catch (err) { toast('Export fehlgeschlagen', { kind: 'accent' }); }
      return;
    }
    if (e.target.closest('[data-sync-connect]')) {
      const sync = getSync();
      if (!sync) { toast('Synchronisierung ist gerade nicht verfügbar.', { kind: 'accent' }); return; }
      const cid = root.querySelector('#syncClientId')?.value.trim() ?? '';
      const name = root.querySelector('#syncDeviceName')?.value.trim() || guessDeviceName();
      const r = await sync.connect({ clientId: cid, deviceName: name });
      if (r?.ok) toast('Verbunden und abgeglichen');
      return;
    }
    if (e.target.closest('[data-sync-now], [data-sync-reauth]')) {
      const sync = getSync();
      if (!sync) { toast('Synchronisierung ist gerade nicht verfügbar.', { kind: 'accent' }); return; }
      const r = await sync.syncNow({ interactive: true });
      if (r?.ok) toast('Abgeglichen');
      return;
    }
    if (e.target.closest('[data-sync-disconnect]')) {
      const sync = getSync();
      const ok = await confirmDialog({
        title: deleteRemote ? 'Trennen und Drive-Daten löschen?' : 'Synchronisierung trennen?',
        text: deleteRemote
          ? 'Die Sync-Datei in deinem Google Drive wird gelöscht. Die Daten auf diesem Gerät bleiben erhalten. Das andere Gerät gleicht danach nicht mehr ab, bis du neu verbindest.'
          : 'Die Daten auf diesem Gerät bleiben erhalten. Die Kopie in Google Drive bleibt ebenfalls liegen.',
        confirm: deleteRemote ? 'Trennen und löschen' : 'Trennen', danger: deleteRemote,
      });
      if (!ok) return;
      if (!sync) {
        store.update((d) => { d.settings.sync = { ...(d.settings.sync || {}), enabled: false, lastSyncAt: null }; d.state.remoteActiveSession = null; });
        return;
      }
      const wiped = deleteRemote;
      const r = await sync.disconnect({ deleteRemote: wiped });
      if (r?.ok) { deleteRemote = false; toast(wiped ? 'Getrennt, Drive-Daten gelöscht' : 'Synchronisierung getrennt'); draw(); }
      return;
    }
    if (e.target.closest('[data-whats-new]')) { openWhatsNew(); return; }
    if (e.target.closest('[data-safety]')) { openSheet(SAFETY, { label: 'Sicherheit und Hinweise' }); return; }
    if (e.target.closest('[data-reset]')) {
      const first = await confirmDialog({ title: 'Alle Daten löschen?', text: 'Einheiten, Stufen, Punkte, Abzeichen und Einstellungen werden von diesem Gerät entfernt.', confirm: 'Weiter', danger: true });
      if (!first) return;
      const second = await confirmDialog({ title: 'Wirklich endgültig?', text: 'Das kann nicht rückgängig gemacht werden. Hast du eine Sicherung exportiert?', confirm: 'Ja, alles löschen', cancel: 'Nein, behalten', danger: true });
      if (!second) return;
      store.reset();
      toast('Alle Daten gelöscht');
    }
  };

  draw();
  root.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  const unsub = store.subscribe(() => { if (!skipDraw) draw(); });
  // sync status changes: re-render only the sync card (keeps focus elsewhere); while typing in it only the status line
  const onSyncStatus = () => {
    const card = root.querySelector('[data-sync-card]');
    if (!card) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = String(syncCardHtml());
    const fresh = tpl.content.firstElementChild;
    if (!fresh) return;
    if (card.contains(document.activeElement) && document.activeElement?.matches?.('input')) {
      card.querySelector('[data-sync-status]')?.replaceWith(fresh.querySelector('[data-sync-status]'));
    } else card.replaceWith(fresh);
  };
  wide?.addEventListener?.('change', draw);
  window.addEventListener('pt-sync-status', onSyncStatus);
  window.addEventListener('online', onSyncStatus);
  window.addEventListener('offline', onSyncStatus);
  const synth = globalThis.speechSynthesis;
  const onVoices = () => {
    const el = root.querySelector('[data-voice-status]');
    if (el) el.textContent = voiceStatus(voice.voice, !!synth).text;
  };
  synth?.addEventListener?.('voiceschanged', onVoices);
  if (query.focus === 'backup') {
    // deep link from the backup reminder (#/mehr?focus=backup): scroll to the section and highlight it briefly
    setTimeout(() => {
      const card = root.querySelector('[data-backup-card]');
      root.querySelector('#backup')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (card) {
        card.classList.add('is-highlight');
        setTimeout(() => card.classList.remove('is-highlight'), 2400);
        card.querySelector('[data-export]')?.focus({ preventScroll: true });
      }
    }, 60);
  }
  if (query.focus === 'surgeryDate') {
    setTimeout(() => { const el = root.querySelector('#surgeryDate'); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }, 60);
  }
  if (query.focus === 'sync') {
    setTimeout(() => root.querySelector('#sync')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  }
  return () => {
    unsub();
    wide?.removeEventListener?.('change', draw);
    window.removeEventListener('pt-sync-status', onSyncStatus);
    window.removeEventListener('online', onSyncStatus);
    window.removeEventListener('offline', onSyncStatus);
    synth?.removeEventListener?.('voiceschanged', onVoices);
    root.removeEventListener('change', onChange);
    root.removeEventListener('click', onClick);
    document.querySelectorAll('dialog.sheet[open], dialog.modal[open]').forEach((d) => d.close());
  };
}
