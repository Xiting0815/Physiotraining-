// Training session flow – see docs/SPEC.md §4.2 (WP-Session-flow).
// Steps: pre-check → exercises (warmup → knee → archery → cooldown) → post-check → summary.
// v2 (§12): any workout kind (strength/short/custom via the same flow; cardio = pre-check → guided
// rowing timer (step "row") → display values (step "rowlog") → post-check → summary with kcal).
// Post-op sessions (session.postOp) additionally ask redness + fever and show „Arzt kontaktieren“.
// The active session lives in store.state.activeSession and is persisted after every tap
// (cursor {index, set, step}); reloading #/session resumes it. Summary: #/session?summary=<id>.
import { html, raw, render as paint } from '../render.js';
import { nextWorkout, buildSessionPlan, getWorkout, workoutKind, canRowWarmup, finisherPlan, finisherEligible, appendFinisher } from '../logic/progression.js';
import { ownsRowingMachine, officeChairOnly, OFFICE_CHAIR_NOTE } from '../logic/equipment.js';
import { shortFor, stepsFor, feelFor, setupFor, setupHeadline } from '../logic/exercise-text.js';
import { shoulderProtect, isShoulderExercise, SHOULDER_NOTE, DRAW_NOTE } from '../logic/shoulder.js';
import { estimateWorkoutMinutes } from '../logic/duration.js';
import { rowingPhases, validateRowing } from '../logic/cardio.js';
import { sameDayLoadHint } from '../logic/stats.js';
import { taperActive, LIGHT_LABELS } from '../logic/traffic-light.js';
import { sessionScore, LEVELS } from '../logic/motivation.js';
import { todayISO, formatDuration } from '../util/date.js';
import { unlock } from '../util/audio.js';
import { say, cancel as voiceCancel, unlock as voiceUnlock, cueVibrate } from '../util/voice.js';
import { targetFace, confetti } from '../components/celebrate.js';
import { xpBar } from '../components/charts.js';
import { cueWordsFor } from '../logic/cues.js';
import { painPending, applyPainChoice, undoPainChoice, lightenEntry, loadsKnee } from '../logic/pain-stop.js';
import { autoAdvance, autoStartSeconds, questionFor, openQuestions, answerQuestion, CHANGE_SECONDS } from '../logic/auto-flow.js';
import { entryPainLight } from '../logic/traffic-light.js';
import { painCardHtml } from './pain-card.js';
import { sidesFor, sideLabels } from '../logic/side.js';
import * as H from './session-helpers.js';
import { TR_ICON, ctaInner, ctaButton, topBar, nameParts, prepMarkup, runMarkup, restMarkup, painQuestion, effortQuestion, noQuestion, runPainter, paintClock, countdown } from './training-ui.js';

export const title = 'Training';

const ICON = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  check: '<svg class="set-check__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  done: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M10 2h4"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M4 6h16M4 18h10"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>',
};

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, ctx) {
  H.ensureStyles();
  const { store, content, query, navigate } = ctx;
  const settings = () => store.getSettings();
  const exById = (id) => content.exercises.find((e) => e.id === id);
  const workoutOf = (s) => getWorkout(s?.workoutId, content, store.getState());
  const titleOf = (s) => H.sessionTitle(s, content, store.getState());
  const isCardio = () => session?.kind === 'cardio';
  const phaseOf = (s) => content.phases.find((p) => p.id === s?.phaseId);
  /** v4: rowing warm-up / finisher entry inside a strength-type session (runs with the rowing timer). */
  const isRowEntry = (e) => !!e && e.section === 'cardio' && !isCardio();

  /** @type {any} working copy of the active session */
  let session = null;
  let saved = false;         // activeSession exists in the store
  let leaving = false;
  let disposed = false; // view left (route change) – no more dialogs
  let actions = {};          // data-act → handler, per screen
  let onChange = () => {};   // change events, per screen
  let screen = {};           // per-screen transient state (timers, nudges)

  let lastBeat = 0;         // Date.now() of the last write (heartbeat throttle)
  const persist = () => {
    if (!session) return;
    saved = true;
    if (!session.pausedAt) session.lastActiveAt = new Date().toISOString();
    lastBeat = Date.now();
    const copy = clone(session);
    store.update((d) => { d.state.activeSession = copy; });
  };
  /** true when the last store write reached storage (WP-1: store.save() returns a boolean; older store: undefined = ok). */
  const savedOk = () => {
    try {
      if (typeof store.lastSaveOk === 'function') return store.lastSaveOk() !== false;
      return typeof store.save !== 'function' || store.save() !== false;
    } catch { return false; }
  };
  const saveReadonly = () => { try { return store.getLastSaveError?.()?.code === 'readonly'; } catch { return false; } };
  const setCta = (on) => document.body.classList.toggle('has-cta', on);
  /** Full-height training screens (css/training.css) – no page padding, own button bar. */
  const setTraining = (on) => { document.body.classList.toggle('is-training', on); if (on) setCta(false); };
  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  const smooth = (el) => el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });

  // ------------------------------------------------------------------ delegation
  // P1-1 double taps: after a (re-)render, a second tap on the same spot within the guard window is swallowed
  // (it would hit the button that just appeared under the finger: „Los geht’s“ → „Nächste Übung“ …).
  const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let lastTap = { x: 0, y: 0, t: -1e9 };
  let guard = { until: 0, x: null, y: null };
  /** Swallow taps for `ms` near the tap that caused the re-render. */
  const armGuard = (ms = 450) => {
    if (perfNow() - lastTap.t > 1000) return; // re-render not caused by a tap (boot, timer) → nothing to guard
    guard = { until: perfNow() + ms, x: lastTap.x, y: lastTap.y };
  };
  const onGuard = (e) => {
    if (e.detail === 0) return; // keyboard activation
    const t = perfNow();
    if (t < guard.until) {
      const near = (Math.abs(e.clientX - guard.x) < 60 && Math.abs(e.clientY - guard.y) < 60);
      if (near) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    }
    lastTap = { x: e.clientX, y: e.clientY, t };
  };
  const onClick = (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.('[data-act]');
    if (!b || !root.contains(b) || b.closest('pt-timer')) return;
    const fn = actions[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b, e); }
  };
  const onChangeEvt = (e) => onChange(e);
  root.addEventListener('click', onGuard, true);
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChangeEvt);
  root.addEventListener('input', onChangeEvt);

  // ------------------------------------------------------------------ shared markup
  const segmented = (name, value, label) => html`
    <div class="segmented" role="radiogroup" aria-label="${label}">
      ${H.SWELLING_LABELS.map((l, i) => html`<label><input type="radio" name="${name}" value="${i}" ${i === value ? 'checked' : ''}><span>${l}</span></label>`)}
    </div>`;

  const checkRow = (key, label, checked, hint = '') => html`
    <label class="check-row"><input type="checkbox" data-f="${key}" ${checked ? 'checked' : ''}> <span>${label}${hint ? html`<br><small class="muted">${hint}</small>` : ''}</span></label>`;

  const nudge = (el, msg) => {
    if (!el) return;
    el.hidden = false;
    smooth(el);
    el.classList.remove('ses-shake');
    void el.offsetWidth;
    el.classList.add('ses-shake');
    if (msg) H.toast(msg, { kind: '' });
  };

  // ------------------------------------------------------------------ pain stop (SPEC §21.1)
  const isPainPending = (idx) => painPending(session.exercises[idx], settings());
  /** Pain or sharp pain of the entry on screen changed: store, stop the running set, show the warning. */
  function painChanged(idx) {
    const entry = session.exercises[idx];
    if (entryPainLight(entry, settings()) !== 'red' && (entry.painChoice || entry.stopped)) undoPainChoice(session, idx);
    persist();
    const pending = isPainPending(idx);
    if (pending) {
      const work = /** @type {any} */ (root.querySelector('pt-timer[data-role="work"]'));
      if (work?.running) work.pause();
      say('Stopp. Wähle in Ruhe, wie es weitergeht.', { priority: 'high', interrupt: true, cue: 'relax' });
    }
    screen.onPain?.(pending);
  }
  /** Red pain without a decision anywhere before `target` → stay on / go back to that exercise. */
  function heldByPain(target, from) {
    const end = target < 0 ? session.exercises.length : target;
    const p = session.exercises.findIndex((e, i) => i < end && H.isVisible(e) && isPainPending(i));
    if (p < 0) return false;
    if (p !== from || session.cursor.step !== 'exercise') goTo(p, from);
    nudge(root.querySelector('[data-pain-stop]'), 'Bitte erst wählen, wie es weitergeht.');
    return true;
  }

  // ------------------------------------------------------------------ menu (pause / abort)
  async function openMenu() {
    const choice = await H.openDialog(String(html`
      <div class="sheet__handle"></div>
      <h2 class="sheet__title">Kurz durchatmen?</h2>
      <p class="muted">Dein Fortschritt ist gespeichert. Du kannst jederzeit genau hier weitermachen.</p>
      <div class="sheet__actions">
        <button type="button" class="btn btn--primary btn--block btn--session" data-value="resume">Weiter trainieren</button>
        <button type="button" class="btn btn--outline btn--block btn--session" data-value="pause">Pausieren &amp; später fortsetzen</button>
        <button type="button" class="btn btn--danger btn--block" data-value="abort">Training abbrechen</button>
      </div>`), { className: 'sheet ses-dlg' });
    if (choice === 'pause') {
      if (saved) { session.pausedAt = new Date().toISOString(); persist(); }
      leaving = true;
      H.toast(saved ? 'Pausiert – auf „Heute“ geht’s weiter.' : 'Bis gleich!', { kind: '' });
      navigate('/heute');
    } else if (choice === 'abort') {
      const sure = !saved ? 'yes' : await H.openDialog(String(html`
        <h2 class="modal__title">Training abbrechen?</h2>
        <p class="muted">Diese Einheit wird nicht gespeichert. Pausieren behält deinen Fortschritt.</p>
        <div class="modal__actions">
          <button type="button" class="btn btn--danger btn--block btn--session" data-value="yes">Ja, abbrechen</button>
          <button type="button" class="btn btn--outline btn--block btn--session" data-value="no">Zurück</button>
        </div>`), { className: 'modal modal--center ses-dlg' });
      if (sure !== 'yes') return;
      leaving = true;
      session = null;
      if (saved) store.update((d) => { d.state.activeSession = null; });
      navigate('/heute');
    }
  }

  // ------------------------------------------------------------------ 1+2. start & pre-check
  function renderPre() {
    const w = workoutOf(session);
    const t = titleOf(session);
    const phase = phaseOf(session);
    const cardio = isCardio();
    const postOp = !!session.postOp;
    const draft = screen.pre = session.pre ? clone(session.pre) : (screen.pre || H.withPostOpFlags({
      pain: null, swelling: 0, mechanical: { locking: false, givingWay: false }, nightPain: false, swellingOver48h: false,
    }, postOp));
    const vis = session.exercises.filter(H.isVisible);
    const count = (sec) => vis.filter((e) => e.section === sec).length;
    const minutes = estimateWorkoutMinutes(session, content, store.getState(), settings());
    // v4: rowing warm-up toggle (p1–p3 strength only, before any set is done)
    const rowOpt = !cardio && session.kind === 'strength' && !!w && canRowWarmup(w, store.getState(), content, settings())
      && !session.exercises.some((e) => H.doneCount(e) > 0);
    const loadHint = sameDayLoadHint(store.getSessions(), todayISO(), cardio ? 'cardio' : 'strength');
    const eyebrow = t.kind === 'strength' ? (phase?.name ?? '') : `${t.kindLabel}${phase ? ` · ${phase.name}` : ''}`;
    const bow = count('archery');
    const parts = cardio ? '' : [count('knee') ? `${count('knee')} fürs Knie` : '', bow ? `${bow} für den Bogen` : ''].filter(Boolean).join(', ');
    paint(root, html`<div class="tr tr--form" data-mode="pre">
      ${topBar('Vor dem Training', { menu: false })}
      <div class="tr-body">
        <div class="tr-a">
          <h1 class="tr-name is-mid">${t.title}</h1>
          <p class="tr-dose">ca. <span class="num" data-min>${minutes}</span> Min · ${cardio ? `${rowingPhases(session, content).length} Teile` : html`<span class="num" data-count>${vis.length}</span> Übungen`}</p>
          <p class="tr-tags">${[eyebrow, parts].filter(Boolean).join(' · ')}</p>
        </div>
        ${session.taper ? html`<p class="tr-warn">OP-Woche: weniger Umfang, gleiche Qualität.</p>` : ''}
        ${loadHint ? html`<p class="tr-warn">${loadHint}</p>` : ''}
        ${postOp && phase?.redFlagNote ? html`<p class="tr-warn tr-warn--stop">${phase.redFlagNote}</p>` : ''}
        <section class="tr-q">
          <pt-pain-scale label="Wie weh tut das Knie jetzt?" data-f="pain" ${draft.pain != null ? html`value="${draft.pain}"` : ''}></pt-pain-scale>
          <div class="ses-field"><span class="field__label">Schwellung</span>${segmented('pre-swelling', draft.swelling, 'Schwellung')}</div>
        </section>
        <section class="tr-sec ses-check">
          <h2>Seit dem letzten Training</h2>
          ${checkRow('locking', 'Knie blockiert oder hakt', draft.mechanical.locking)}
          ${checkRow('givingWay', 'Knie knickt weg oder gibt nach', draft.mechanical.givingWay)}
          ${checkRow('nightPain', 'Nachtschmerz', draft.nightPain)}
          ${checkRow('swellingOver48h', 'Schwellung seit mehr als 48 h', draft.swellingOver48h)}
          ${postOp ? html`${checkRow('redness', 'Rötung oder Überwärmung am Knie', draft.redness)}${checkRow('fever', 'Fieber (über 38 °C)', draft.fever)}` : ''}
        </section>
        ${rowOpt ? html`<section class="tr-sec">
          <label class="switch-row"><span>Mit 10 Min Rudern aufwärmen<small class="muted ses-rowopt__hint" data-row-hint>${rowHint(session.rowWarmup)}</small></span>
            <input type="checkbox" class="switch" data-f="rowWarmup" ${session.rowWarmup ? 'checked' : ''}></label>
        </section>` : ''}
        <div data-slot="stop"></div>
      </div>
      <div class="tr-foot" data-slot="cta">${ctaButton({ key: 'start', label: cardio ? 'Rudern starten' : 'Los geht’s' }, 'pre-go')}</div>
    </div>`);
    setTraining(true);

    onChange = (e) => {
      const t = /** @type {any} */ (e.target);
      if (e.type === 'input') return;
      if (t.dataset?.f === 'rowWarmup') { setRowWarmup(t.checked); return; }
      if (t.tagName === 'PT-PAIN-SCALE' && t.dataset.f === 'pain') draft.pain = e.detail?.value ?? t.value;
      else if (t.name === 'pre-swelling') draft.swelling = Number(t.value);
      else if (t.dataset?.f === 'locking') draft.mechanical.locking = t.checked;
      else if (t.dataset?.f === 'givingWay') draft.mechanical.givingWay = t.checked;
      else if (['nightPain', 'swellingOver48h', 'redness', 'fever'].includes(t.dataset?.f)) draft[t.dataset.f] = t.checked;
      else return;
      if (session.pre) { session.pre = clone(draft); persist(); }
    };

    const assess = (hist) => H.assessPreCheck(session.pre, settings(), hist, { postOp });
    actions = {
      menu: openMenu,
      'pre-go': () => {
        if (draft.pain == null) { nudge(root.querySelector('pt-pain-scale'), 'Bitte zuerst den Knieschmerz wählen'); return; }
        unlock();
        voiceUnlock();
        session.pre = clone(draft);
        persist();
        const a = assess(store.getSessions());
        if (a.showCard) showStopCard(a);
        else startExercises();
      },
      upper: () => { H.applyUpperBodyOnly(session, content); H.toast('Nur Oberkörper, das Knie hat Pause', { kind: '' }); startExercises(); },
      lighter: () => {
        if (cardio) { H.applyLighterCardio(session, content); H.toast('Lockerer und kürzer', { kind: '' }); }
        else { H.applyLighterVariants(session, content); H.toast('Knie-Übungen eine Stufe leichter', { kind: '' }); }
        startExercises();
      },
      'as-planned': () => startExercises(),
      'pause-today': () => {
        leaving = true;
        session = null;
        store.update((d) => { d.state.activeSession = null; });
        H.toast('Gute Entscheidung. Gönn dem Knie Ruhe.', { kind: '', ms: 3200 });
        navigate('/heute');
      },
    };
    // resumed after the pre-check was answered → show the decision again
    if (session.pre) {
      const a = assess(store.getSessions().filter((s) => s.id !== session.id));
      if (a.showCard) showStopCard(a, false);
    }
  }

  const rowHint = (on) => (on ? 'Statt Mobilisation · danach kurz Schultern für den Bogen' : 'Aus: Mobilisation (3–4 Min)');

  /** v4: rebuild the plan with/without the rowing warm-up (start screen toggle); updates „ca. N Min“ live. */
  function setRowWarmup(on) {
    const w = workoutOf(session);
    const data = store.get();
    if (!w) return;
    const keep = { id: session.id, kind: session.kind, workoutName: session.workoutName, pausedMs: session.pausedMs || 0, startedAt: session.startedAt, pre: session.pre, cursor: session.cursor };
    session = Object.assign(buildSessionPlan(w, data.state, content, { taper: !!session.taper, history: data.sessions, settings: data.settings, rowWarmup: on, rowFinisher: false }), keep);
    if (saved) persist();
    const min = root.querySelector('[data-min]');
    if (min) min.textContent = String(estimateWorkoutMinutes(session, content, data.state, settings()));
    const cnt = root.querySelector('[data-count]');
    if (cnt) cnt.textContent = String(session.exercises.filter(H.isVisible).length);
    const hint = root.querySelector('[data-row-hint]');
    if (hint) hint.textContent = rowHint(session.rowWarmup);
  }

  function showStopCard(a, scroll = true) {
    const stop = a.light === 'stop';
    const cardio = isCardio();
    const doctor = !!a.doctor;
    // post-op red flags (fever, redness, new swelling, pain > 5): no „upper body only“ offer – see a doctor first
    const hasUpper = !cardio && !doctor && session.exercises.some((e) => !H.isKneeEntry(e, content));
    const slot = root.querySelector('[data-slot="stop"]');
    const title = doctor ? 'Bitte Arzt kontaktieren' : stop ? 'Heute lieber pausieren und Rücksprache halten' : cardio ? 'Heute locker rudern' : 'Heute schonend trainieren';
    paint(slot, html`
      <section class="stop-card tr-stopcard ${doctor ? 'ses-doctor' : ''}" role="alert">
        <span class="traffic traffic--${doctor ? 'stop' : a.light}">${LIGHT_LABELS[doctor ? 'stop' : a.light]}</span>
        <h2>${title}</h2>
        <ul class="ses-reasons">${a.reasons.map((r) => html`<li>${r}</li>`)}</ul>
        ${doctor ? html`<p class="ses-consult">In der Entlastungsphase nach der OP sind Rötung, Überwärmung, Fieber, neue Schwellung oder starker Schmerz Warnzeichen. Bitte melde dich heute noch bei deinem Arzt bzw. in der Klinik – bei hohem Fieber oder starken Beschwerden sofort.</p>`
          : stop ? html`<p class="ses-consult">Bitte lass das Knie ärztlich oder physiotherapeutisch abklären, bevor du es wieder belastest.${hasUpper ? ' Oberkörper geht trotzdem – du entscheidest.' : ''}</p>`
          : html`<p>Dein Knie meldet sich. Wähle, wie du heute trainieren möchtest.</p>`}
        <div class="ses-choices">
          <button type="button" class="btn ${doctor || stop ? 'btn--primary' : 'btn--outline'} btn--block" data-act="pause-today"><span>Heute pausieren<small>Erholung ist auch Training</small></span></button>
          ${hasUpper ? html`<button type="button" class="btn btn--outline btn--block" data-act="upper"><span>Nur Oberkörper (Bogen-Block)<small>Knie-Übungen werden heute ausgelassen</small></span></button>` : ''}
          ${doctor ? '' : html`<button type="button" class="btn btn--outline btn--block" data-act="lighter"><span>${cardio ? 'Lockerer und kürzer rudern' : 'Leichtere Varianten'}<small>${cardio ? 'Eine Stufe leichter bzw. kürzer' : 'Knie-Übungen eine Stufe leichter'}</small></span></button>`}
          ${stop ? '' : html`<button type="button" class="btn btn--ghost btn--block" data-act="as-planned"><span>Trotzdem wie geplant</span></button>`}
        </div>
      </section>`);
    const cta = root.querySelector('[data-slot="cta"]');
    if (cta) cta.remove();
    setCta(false);
    armGuard();
    if (scroll) smooth(slot.firstElementChild);
  }

  function startExercises() {
    if (isCardio()) {
      session.cursor = { index: Math.max(0, H.mainCardioIndex(session)), set: 0, step: 'row' };
      persist();
      show();
      scrollTop();
      return;
    }
    const i = H.firstIndex(session);
    session.cursor = i < 0 ? { index: 0, set: 0, step: 'post' } : { index: i, set: H.doneCount(session.exercises[i]), step: 'exercise' };
    persist();
    show({ auto: true });
    scrollTop();
  }

  // ------------------------------------------------------------------ 4. exercise: Vorbereiten / Läuft / Pause (SPEC §22.2)
  const sheetOpen = () => !!document.querySelector('dialog.ses-dlg[open]');
  /** Automatic steps wait while a sheet is open or the page is in the background. */
  const autoHeld = () => sheetOpen() || document.visibilityState !== 'visible' || leaving;
  const workTimer = () => /** @type {any} */ (root.querySelector('pt-timer[data-role="work"]'));
  let nameOpen = false; // „Übung fertig.“ was said without the name of the next exercise (rowing question in between)

  function doseView(entry, ex, dose = H.doseFor(entry, ex, settings())) {
    const band = H.bandInfo(settings(), dose.band);
    let text = H.doseLabel(entry, ex, dose);
    if (band && !/band|loop/i.test(text) && !text.toLowerCase().includes(band.label.toLowerCase())) text += ` · Band ${band.label.toLowerCase()}`;
    if (band && band.kind !== 'loop' && text.startsWith(`${band.label} `)) text = `Band ${band.label.toLowerCase()}${text.slice(band.label.length)}`;
    return { text, band, num: String(dose.reps ?? '') };
  }

  /** Short words under the dose; the full sentences stand in „Mehr zur Übung“. */
  function tagsFor(entry, ex, dose) {
    const done = H.doneCount(entry);
    return [
      done > 0 && done < dose.sets ? `Satz ${done + 1} von ${dose.sets}` : '',
      session.taper ? 'OP-Woche, weniger Sätze' : '',
      entry.lighter ? 'Leichtere Variante' : '',
      entry.upgradedFrom ? `${entry.newVariant ? 'Neu: ' : ''}${entry.upgradeChip || 'Variante'}` : '',
      entry.trimmed ? `Gekürzt für ${workoutOf(session)?.maxMinutes ?? 30} Min` : '',
      shoulderProtect(settings()) && (isShoulderExercise(ex) || ex.archeryDraw) ? 'Schulter tief lassen' : '',
      officeChairOnly(ex, settings()) ? 'Stuhl an die Wand' : '',
    ].filter(Boolean);
  }

  const postOpText = (ex) => (session.postOp && ex.postOpNote ? `${/^nach der op/i.test(ex.postOpNote) ? '' : 'Nach der OP: '}${ex.postOpNote}` : '');
  const chosenHtml = (idx) => (session.exercises[idx].painChoice && !isPainPending(idx) ? painCardHtml(session, idx, settings(), content) : '');

  /** The timer is the engine only (voice, cues, wake lock); the big readout is painted from it. */
  function timerMarkup(dose, entry) {
    const blk = H.timerBlock(entry?.section);
    if (dose.type === 'hold') return html`<pt-timer mode="hold" block="${blk}" seconds="${dose.hold ?? 10}" reps="${(dose.reps ?? 1) * (dose.perSide ? 2 : 1)}" rest-between="${dose.restBetween}" data-role="work"></pt-timer>`;
    if (dose.type === 'timed') return html`<pt-timer mode="set" block="${blk}" seconds="${dose.seconds ?? 30}" data-role="work"></pt-timer>`;
    return H.tempoCoachActive(dose, entry) ? html`<pt-timer compact mode="set" block="${blk}" reps="${dose.reps ?? 10}" tempo="${dose.tempo}" data-role="work"></pt-timer>` : '';
  }

  /** What follows after exercise `idx`: exercise, rowing question or the final check. */
  function nextView(idx) {
    const n = H.nextIndex(session, idx);
    if (finisherAhead(n, idx)) return { label: 'Danach', name: 'Noch kurz rudern? (freiwillig)', ex: null };
    if (n < 0) return { label: 'Danach', name: 'Kurzer Knie-Check zum Abschluss', ex: null };
    const e = session.exercises[n];
    const ex = exById(e.exerciseId);
    if (!ex) return null;
    const dose = isRowEntry(e) ? { text: H.rowingBrief(e, ex).title, band: null } : doseView(e, ex);
    return { label: 'Gleich', name: ex.name, ex, level: e.level, dose };
  }

  function renderExercise({ auto = false } = {}) {
    const idx = session.cursor.index;
    const entry = session.exercises[idx];
    const ex = entry && exById(entry.exerciseId);
    if (!entry || !ex) { // unknown content → skip forward
      const n = H.nextIndex(session, idx);
      session.cursor = n < 0 ? { index: idx, set: 0, step: 'post' } : { index: n, set: 0, step: 'exercise' };
      return show();
    }
    leaveScreen();
    const dose = H.doseFor(entry, ex, settings());
    const pos = H.positionOf(session, idx);
    const knee = entry.section === 'knee';
    const next = H.nextIndex(session, idx);
    screen = { idx, entry, ex, dose, mode: '', plan: H.cuePlanFor(entry, ex, settings()), lastDoneAt: -1e9 };
    paint(root, html`<div class="tr" data-section="${entry.section}">
        ${topBar('')}
        <div class="tr-body" data-slot="mode"></div>
        <div class="tr-foot"><button type="button" class="btn btn--primary tr-cta" data-act="cta" data-cta=""></button></div>
        <div class="tr-engine">${timerMarkup(dose, entry)}<div data-slot="resttimer"></div></div>
      </div>`);
    setTraining(true);
    armGuard();
    const tr = /** @type {HTMLElement} */ (root.querySelector('.tr'));
    const slot = /** @type {HTMLElement} */ (root.querySelector('[data-slot="mode"]'));
    const allDone = () => H.doneCount(entry) >= screen.dose.sets;
    // the figure moves by itself inside the hold where balancing is the exercise
    const free = (ex.equipment || []).includes('swing-platform');

    const ctaFacts = () => ({
      painPending: isPainPending(idx),
      allDone: allDone(),
      hasNext: next >= 0,
      resting: screen.mode === 'rest',
      counting: screen.mode === 'manual',
      timerLed: !!workTimer(),
      timerState: workTimer()?.dataset?.state || 'idle',
    });
    screen.refreshCta = () => {
      const b = root.querySelector('[data-act="cta"]');
      if (!b) return;
      const st = H.ctaState(ctaFacts());
      if (b.dataset.cta !== st.key) { b.dataset.cta = st.key; paint(b, ctaInner(st)); }
      b.classList.toggle('is-held', st.key === 'pain');
    };

    /** @param {'prep'|'run'|'manual'|'rest'|'change'|'stop'} mode */
    screen.setMode = (mode, { clock = true } = {}) => {
      stopClocks();
      screen.mode = mode;
      const view = mode === 'manual' ? 'run' : mode === 'change' ? 'rest' : mode;
      tr.dataset.mode = view;
      tr.removeAttribute('data-paused');
      tr.toggleAttribute('data-question', (view === 'rest') && (knee || mode === 'change') && !!(knee || entry.section === 'archery'));
      const t = root.querySelector('[data-top-title]');
      if (t) t.textContent = view === 'run' ? `${nameParts(ex.name).main} · ${pos.pos} von ${pos.total}` : `Übung ${pos.pos} von ${pos.total}`;
      const base = { ex, level: entry.level ?? 0, dose: doseView(entry, ex, screen.dose) };
      if (view === 'prep') {
        const note = [postOpText(ex), entry.note && entry.note.length <= 90 ? entry.note : ''].filter(Boolean).join(' ');
        paint(slot, prepMarkup({ ...base, tags: tagsFor(entry, ex, screen.dose), warn: note, short: shortFor(ex, entry.level ?? 0), steps: stepsFor(ex, entry.level ?? 0), chosen: chosenHtml(idx) }));
      } else if (view === 'run') {
        paint(slot, runMarkup({ ...base, done: H.doneCount(entry), sets: screen.dose.sets, manual: mode === 'manual', sides: sidesFor(ex, entry.level ?? 0) }));
        if (mode === 'run') screen.painter = runPainter(tr, workTimer(), { free });
      } else if (view === 'rest') {
        const question = entry.painChoice ? '' : knee ? painQuestion({ value: entry.painDuring, sharp: entry.sharpPain, same: H.prevKneePain(session, idx, content) })
          : mode === 'change' && entry.section === 'archery' ? effortQuestion({ value: entry.rpe }) : noQuestion();
        const nxt = mode === 'rest'
          ? { label: 'Gleich', name: `Satz ${H.doneCount(entry) + 1} von ${screen.dose.sets}`, ex, level: entry.level, dose: base.dose }
          : nextView(idx);
        paint(slot, restMarkup({ title: mode === 'rest' || clock ? 'Pause' : 'Geschafft', clock, question, next: nxt, chosen: chosenHtml(idx) }));
      } else {
        paint(slot, html`<div class="tr-b tr-stop"><div data-slot="painstop">${painCardHtml(session, idx, settings(), content)}</div>
          <div class="tr-links"><button type="button" class="tr-link" data-act="pain-open">Vertippt? Wert ändern ${raw(TR_ICON.chev)}</button></div></div>`);
      }
      screen.refreshCta();
      scrollTop();
    };

    /** Pause between two sets: the rest timer speaks, the clock is painted from it. */
    screen.startRest = (nextSet) => {
      const d = screen.dose;
      if (!(d.rest > 0)) {
        say(`${d.type === 'hold' ? 'Loslassen. ' : ''}Satz geschafft`, { priority: 'high', interrupt: true, cue: 'set-done' });
        screen.afterRest();
        return;
      }
      const host = root.querySelector('[data-slot="resttimer"]');
      paint(host, html`<pt-timer mode="rest" seconds="${d.rest}" data-role="rest"></pt-timer>`);
      const t = /** @type {any} */ (host.querySelector('pt-timer'));
      screen.setMode('rest');
      // spoken: "Satz geschafft. Pause, 45 Sekunden" … "Gleich geht's weiter" (+ 3-2-1 when no prep follows)
      t.plan = [{ phase: 'rest', seconds: d.rest, say: H.restAnnouncement(d), setIndex: nextSet - 1, repIndex: null, countdown: !workTimer() }];
      t.addEventListener('done', (e) => { if (e.target === t) screen.afterRest(); });
      t.start();
      const tick = () => { const p = t.position; paintClock(tr, p.remainingMs, p.phase?.ms ?? d.rest * 1000); };
      tick();
      screen.clock = setInterval(tick, 200);
      if (isPainPending(idx)) screen.setMode('stop');
    };

    screen.afterRest = () => {
      stopRestTimer();
      if (isPainPending(idx)) { screen.setMode('stop'); return; } // no next set before the decision
      if (allDone()) { screen.finished(); return; }
      screen.startSet();
      if (screen.mode === 'manual') say(H.nextSetAnnouncement(H.doneCount(entry) + 1, screen.dose.sets), { priority: 'high', interrupt: true, cue: 'tense' });
    };

    screen.startSet = () => {
      const work = workTimer();
      if (!work) { screen.setMode('manual'); return; }
      applyWorkPlan(work, entry);
      work.reset();
      work.start(); // starts with „Satz n von m. Bereit machen“ + 3-2-1
      screen.setMode('run');
    };

    /** Last set done: question with a short pause, else straight on. */
    screen.finished = () => {
      announceExerciseDone(entry);
      if (isPainPending(idx)) { screen.setMode('stop'); return; }
      const auto = autoAdvance(settings());
      if (auto && !questionFor(entry) && !sheetOpen()) { actions.next(); return; }
      screen.startChange(auto);
    };
    screen.startChange = (clock) => {
      screen.setMode('change', { clock });
      if (clock) screen.count = countdown(CHANGE_SECONDS, { hold: autoHeld, onTick: (ms) => paintClock(tr, ms, CHANGE_SECONDS * 1000), onEnd: () => actions.next() });
    };

    screen.onPain = (pending) => {
      if (pending) { stopRestTimer(); screen.setMode('stop'); return; }
      if (screen.mode !== 'stop') { const c = root.querySelector('[data-slot="painstop"]'); if (c) paint(c, html`${chosenHtml(idx)}`); screen.refreshCta(); return; }
      screen.goOn();
    };
    /** Back from the warning: paused set → stays paused, else before the next set. */
    screen.goOn = () => {
      if (allDone()) screen.startChange(autoAdvance(settings()));
      else if (workTimer()?.dataset.state === 'paused') screen.setMode('run');
      else screen.setMode('prep');
    };

    workTimer()?.addEventListener('done', (e) => {
      if (e.target !== workTimer()) return;
      const open = H.nextOpenSet(entry, screen.dose.sets);
      if (open >= 0) completeSet(open);
    });
    if (workTimer()) applyWorkPlan(workTimer(), entry);

    onChange = (e) => {
      const t = /** @type {any} */ (e.target);
      if (t.tagName !== 'PT-PAIN-SCALE' || e.type !== 'change') return;
      const v = e.detail?.value ?? t.value;
      if (t.dataset.f === 'painDuring') { entry.painDuring = v; const s = root.querySelector('[data-pain-same]'); if (s) s.hidden = true; painChanged(idx); }
      if (t.dataset.f === 'rpe') { entry.rpe = v; persist(); }
    };

    actions = {
      menu: openMenu,
      more: () => openMore(),
      howto: () => openHowto(entry, ex),
      cta: () => {
        // P1-1 double taps: the label changes under the finger – ignore a second tap for a moment
        if (perfNow() - (screen.ctaAt ?? -1e9) < 700) return;
        screen.ctaAt = perfNow();
        unlock();
        voiceUnlock();
        const st = H.ctaState(ctaFacts());
        const work = workTimer();
        if (st.key === 'pain') nudge(root.querySelector('[data-pain-stop]'), 'Bitte erst wählen, wie es weitergeht.');
        else if (st.key === 'next' || st.key === 'finish') actions.next();
        else if (st.key === 'skip-rest') screen.afterRest();
        else if (st.key === 'start') screen.startSet();
        else if (st.key === 'pause') { work.pause(); screen.painter?.paint(); }
        else if (st.key === 'resume') { work.start(); screen.painter?.paint(); }
        else if (st.key === 'set-done') { const open = H.nextOpenSet(entry, screen.dose.sets); if (open >= 0) completeSet(open); }
        screen.refreshCta?.();
      },
      'not-yet': () => stopAuto(),
      'pain-open': () => openPain(),
      'pain-same': (b) => {
        entry.painDuring = Number(b.dataset.v);
        root.querySelector('[data-slot="pain"] pt-pain-scale')?.setAttribute('value', b.dataset.v);
        b.hidden = true;
        painChanged(idx);
      },
      sharp: (b) => {
        entry.sharpPain = !entry.sharpPain;
        b.setAttribute('aria-pressed', String(entry.sharpPain));
        painChanged(idx);
      },
      'pain-choose': (b) => {
        const key = b.dataset.key;
        applyPainChoice(session, idx, key, content);
        voiceCancel();
        if (key === 'end') { goTo(-1, idx); return; }
        if (key === 'skip-knee' || key === 'skip-exercise') {
          H.toast(key === 'skip-knee' ? 'Das Knie hat Pause' : 'Übung ausgelassen', { kind: '' });
          go(H.nextIndex(session, idx), idx, { auto: true });
          return;
        }
        persist();
        if (key === 'easier') { H.toast('Leichter weiter: eine Stufe runter oder weniger Sätze', { kind: '' }); renderExercise(); return; }
        screen.goOn();
      },
      'pain-undo': () => {
        undoPainChoice(session, idx);
        persist();
        if (isPainPending(idx)) { workTimer()?.pause(); stopRestTimer(); screen.setMode('stop'); } else screen.onPain(false);
      },
      skip: () => {
        if (heldByPain(next, idx)) return;
        // red pain must stay visible for the traffic light → „stopped“, not „skipped“
        if (entryPainLight(entry, settings()) === 'red') entry.stopped = 'pain';
        else if (H.doneCount(entry) === 0) entry.skipped = true;
        voiceCancel();
        H.toast(H.doneCount(entry) ? 'Restliche Sätze ausgelassen' : 'Übung ausgelassen', { kind: '' });
        go(next, idx, { auto: true });
      },
      prev: () => { const p = H.prevIndex(session, idx); if (p >= 0) go(p, idx); },
      next: () => { if (!heldByPain(next, idx)) go(next, idx, { auto: true }); },
    };

    if (isPainPending(idx)) screen.setMode('stop');
    else if (allDone()) screen.setMode('change', { clock: false });
    else screen.setMode('prep');
    if (auto && screen.mode === 'prep') beginAuto(idx, ex);
  }

  /** „Startet in 15 s“ with „Noch nicht“ (warm-up and cool-down only, logic/auto-flow.js). */
  function beginAuto(idx, ex) {
    const sec = autoStartSeconds(session, idx, ex, settings(), { timerLed: !!workTimer() });
    const row = /** @type {HTMLElement|null} */ (root.querySelector('[data-slot="auto"]'));
    if (!sec || !row) return;
    row.hidden = false;
    say(`Startet in ${sec} Sekunden`, { priority: 'normal' });
    screen.count = countdown(sec, {
      hold: autoHeld,
      onTick: (ms) => { const o = row.querySelector('[data-auto]'); if (o) o.textContent = String(Math.max(0, Math.ceil(ms / 1000))); },
      onEnd: () => { if (screen.mode === 'prep' && !isPainPending(idx)) screen.startSet(); },
    });
  }
  function stopAuto() {
    screen.count?.cancel();
    const row = root.querySelector('[data-slot="auto"]');
    if (row) row.hidden = true;
  }
  function stopClocks() {
    screen.count?.cancel();
    screen.painter?.stop();
    clearInterval(screen.clock);
    screen.count = screen.painter = null;
  }
  function stopRestTimer() {
    clearInterval(screen.clock);
    const host = root.querySelector('[data-slot="resttimer"]');
    if (host) host.innerHTML = '';
  }

  function completeSet(i) {
    const { entry, dose } = screen;
    H.markSet(entry, i, H.setValues(dose));
    if (!entry.painChoice) delete entry.stopped;
    session.cursor.set = H.doneCount(entry);
    persist();
    try { navigator.vibrate?.(30); } catch { /* ignore */ }
    const open = H.nextOpenSet(entry, dose.sets);
    if (open >= 0) screen.startRest(open);
    else screen.finished();
  }

  /** "Übung fertig. Nächste Übung: <Name>" (or the last-exercise variant). */
  function announceExerciseDone(entry) {
    const idx = session.exercises.indexOf(entry);
    if (isPainPending(idx)) return; // the pain card asks what comes next
    const n = H.nextIndex(session, idx < 0 ? session.cursor.index : idx);
    const nextEx = n >= 0 ? exById(session.exercises[n].exerciseId) : null;
    const ex = exById(entry.exerciseId);
    // holds (stretches/isometrics) end with the release word first: „Lösen. Übung fertig …“
    const rw = ex?.type === 'hold' ? cueWordsFor(ex).release : '';
    const release = rw ? `${rw}. ` : '';
    nameOpen = finisherAhead(n, idx); // the rowing question comes first – never announce an exercise before it
    cueVibrate('exercise-done');
    say(release + (nameOpen ? 'Übung fertig.' : H.exerciseDoneAnnouncement(nextEx?.name)), { priority: 'high', interrupt: true, cue: 'exercise-done' });
  }

  /** Give the work timer the cue-plan steps of the next open set (prep → work → relax). */
  function applyWorkPlan(t, entry) {
    const ex = exById(entry.exerciseId);
    const dose = H.doseFor(entry, ex, settings());
    if (!screen.plan) screen.plan = H.cuePlanFor(entry, ex, settings());
    const open = H.nextOpenSet(entry, dose.sets);
    const steps = H.timerCuePlan(screen.plan, open < 0 ? 0 : open);
    if (steps) t.plan = steps;
  }

  function go(target, from, o = {}) {
    if (heldByPain(target, from)) return;
    if (maybeOfferFinisher(target, from)) return;
    goTo(target, from, o);
  }

  /** @param {{auto?: boolean}} [o] `auto`: reached by the flow (not by „Zurück“/Übersicht) → may start itself */
  function goTo(target, from, { auto = false } = {}) {
    if (target < 0) session.cursor = { index: from, set: 0, step: 'post' };
    else session.cursor = { index: target, set: H.doneCount(session.exercises[target]), step: 'exercise' };
    persist();
    if (nameOpen && target >= 0) say(`Nächste Übung: ${exById(session.exercises[target].exerciseId)?.name ?? ''}`, { priority: 'high', interrupt: true });
    nameOpen = false;
    show({ auto });
    scrollTop();
  }

  /** Plan of the rowing finisher when leaving the strength part (next target = cool-down or the end), else null. */
  function finisherAt(target, from) {
    if (isCardio() || (session.kind ?? 'strength') !== 'strength' || session.finisherAsked || session.exercises.some((e) => e.finisher)) return null;
    const cool = session.exercises.findIndex((e) => e.section === 'cooldown');
    const boundary = cool < 0 ? session.exercises.length : cool;
    if (!(from < boundary && (target < 0 || target >= boundary))) return null;
    return finisherPlan(workoutOf(session), store.getState(), content, { taper: !!session.taper, settings: settings() });
  }
  const finisherAhead = (target, from) => !!finisherAt(target, from) && finisherEligible(session, settings()).ok;

  /**
   * v4 (SPEC §15.6): offer the rowing finisher once, only at a green knee light (finisherEligible) and when the phase
   * has one (finisherPlan).
   * @returns {boolean} true when the offer screen is shown
   */
  function maybeOfferFinisher(target, from) {
    if (!finisherAt(target, from)) return false;
    session.finisherAsked = true;
    const el = finisherEligible(session, settings());
    if (!el.ok) { session.finisherSkipped = el.reasons; return false; }
    delete session.finisherSkipped;
    session.cursor = { index: from, set: 0, step: 'finisher', target };
    persist();
    show();
    scrollTop();
    return true;
  }

  function renderFinisherOffer() {
    const from = session.cursor.index;
    const target = session.cursor.target ?? -1;
    const w = workoutOf(session);
    const f = finisherPlan(w, store.getState(), content, { taper: !!session.taper, settings: settings() });
    const ex = f && exById(f.exerciseId);
    if (!f || !ex) { session.cursor = { index: from, set: 0, step: 'exercise' }; goTo(target, from); return; }
    const lvl = ex.levels[f.level] || {};
    const yes = !!settings().rowFinisherDefault;
    const YES = { key: 'fin-yes', label: 'Ja, rudern' };
    const NO = { key: 'fin-no', label: target < 0 ? 'Ohne Rudern fertig' : 'Weiter ohne Rudern' };
    const [main, other] = yes ? [YES, NO] : [NO, YES];
    paint(root, html`<div class="tr" data-mode="ask">
      ${topBar('Kraftteil geschafft', { menu: false })}
      <div class="tr-body">
        <div class="tr-a"><h1 class="tr-name is-mid">Noch kurz rudern?</h1><p class="tr-dose">${lvl.label || ex.name} · ca. ${f.minutes} Min</p></div>
        <div class="tr-fig"><pt-figure stage exercise-id="${ex.id}" level="${f.level}" aria-label="${ex.name}"></pt-figure></div>
        <div class="tr-b"><p class="tr-short">Dein Knie ist im grünen Bereich. Das Rudern ist freiwillig.</p>
          <p class="tr-tags">Stopp bei Schmerz über 5, Stechen, Blockieren oder Wegknicken</p>
          <div class="tr-links"><button type="button" class="tr-link tr-link--muted" data-act="fin-back">Zurück zur letzten Übung</button></div>
          <button type="button" class="btn btn--outline btn--block tr-second" data-act="${other.key}">${other.label}</button></div>
      </div>
      <div class="tr-foot">${ctaButton(main, main.key)}</div>
    </div>`);
    setTraining(true);
    say('Kraftteil geschafft. Noch fünf bis zehn Minuten rudern?', { priority: 'high', interrupt: true, cue: 'exercise-done' });
    onChange = () => {};
    actions = {
      menu: openMenu,
      'fin-yes': () => {
        unlock();
        voiceUnlock();
        session = appendFinisher(session, w, store.getState(), content, settings());
        session.finisherAccepted = true;
        nameOpen = false;
        const i = session.exercises.findIndex((e) => e.finisher);
        session.cursor = { index: i, set: 0, step: 'exercise' };
        persist();
        show();
        scrollTop();
      },
      'fin-no': () => {
        session.finisherDeclined = true;
        nameOpen = true;
        goTo(target, from, { auto: true });
      },
      'fin-back': () => {
        session.finisherAsked = false;
        nameOpen = false;
        goTo(from, from);
      },
    };
  }

  // ------------------------------------------------------------------ sheets of the training
  /** Sheet whose [data-act] buttons work in place (`on` = act → handler); resolves with the chosen [data-value]. */
  const openSheet = (markup, on = {}, onChg = null) => H.openDialog(String(markup), {
    className: 'sheet ses-dlg tr-sheet',
    onOpen: (dlg) => {
      dlg.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement} */ (e.target).closest('[data-act]');
        if (b) on[b.dataset.act]?.(b, dlg);
      });
      if (onChg) dlg.addEventListener('change', (e) => onChg(e, dlg));
    },
  });
  const sheetRow = (value, label, sub = '') => html`<button type="button" class="tr-row" data-value="${value}"><span>${label}${sub ? html`<small>${sub}</small>` : ''}</span>${raw(TR_ICON.chev)}</button>`;

  /** Everything that is not the next step: sets, timer, dose, own counting, easier variant, pain, way back, overview. */
  async function openMore() {
    const { idx, entry, ex } = screen;
    const mode = screen.mode;
    const timed = !!workTimer();
    let changed = false;
    const setRows = () => {
      const n = Math.max(screen.dose.sets, (entry.sets || []).length);
      return html`${Array.from({ length: n }, (_, i) => {
        const s = entry.sets?.[i];
        const done = !!s?.done;
        return html`<li class="tr-setrow"><button type="button" class="tr-check" data-act="set" data-set="${i}" aria-pressed="${String(done)}"><span class="tr-check__box">${done ? raw(TR_ICON.check) : ''}</span><span>Satz ${i + 1}<small>${done ? 'erledigt' : 'offen'}</small></span></button>
          ${done ? html`<button type="button" class="tr-link" data-value="fix-${i}" aria-label="Satz ${i + 1} ändern">Ändern</button>` : ''}</li>`;
      })}`;
    };
    const coach = !!screen.dose.tempo && screen.dose.type !== 'hold' && screen.dose.type !== 'timed';
    const live = () => (screen.mode === 'rest' ? root.querySelector('pt-timer[data-role="rest"]') : workTimer());
    const adjustable = mode === 'rest' || (timed && !coach);
    const v = await openSheet(html`<div class="sheet__handle"></div>
      <h2 class="sheet__title">${nameParts(ex.name).main}</h2>
      <ul class="tr-setlist" data-slot="sets">${setRows()}</ul>
      ${adjustable ? html`<div class="tr-timerow"><span>${mode === 'rest' ? 'Pause' : 'Timer'}</span>
        <button type="button" class="btn btn--outline" data-act="t-minus" aria-label="15 Sekunden weniger">−15 s</button>
        <button type="button" class="btn btn--outline" data-act="t-plus" aria-label="15 Sekunden mehr">+15 s</button></div>` : ''}
      <div class="tr-rows">
        ${mode === 'run' ? sheetRow('restart', 'Satz von vorn beginnen') : ''}
        ${sheetRow('adjust', 'Vorgabe ändern', 'Wiederholungen, Haltezeit, Band – nur heute')}
        ${coach ? (timed ? sheetRow('manual', 'Lieber selbst zählen', 'Ohne Taktansage, du tippst nach dem Satz') : sheetRow('coach', 'Wieder mit Takt', `Die Ansage zählt für dich (${screen.dose.tempo})`)) : ''}
        ${entry.lighter || H.doneCount(entry) >= screen.dose.sets ? '' : sheetRow('easier', 'Leichtere Variante', 'Eine Stufe runter oder weniger Sätze')}
        ${sheetRow('pain', 'Schmerz eintragen')}
        ${sheetRow('howto', 'Mehr zur Übung')}
        ${H.prevIndex(session, idx) >= 0 ? sheetRow('prev', 'Vorherige Übung') : ''}
        ${sheetRow('skip', H.doneCount(entry) ? 'Restliche Sätze auslassen' : 'Übung auslassen')}
        ${sheetRow('overview', 'Übersicht', 'Alle Übungen dieser Einheit')}
      </div>
      <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Schließen</button></div>`, {
      set: (b, dlg) => {
        const i = Number(b.dataset.set);
        if (entry.sets?.[i]?.done) H.unmarkSet(entry, i); else H.markSet(entry, i, H.setValues(screen.dose));
        session.cursor.set = H.doneCount(entry);
        changed = true;
        persist();
        paint(dlg.querySelector('[data-slot="sets"]'), setRows());
      },
      't-minus': () => live()?.adjust(-15),
      't-plus': () => live()?.adjust(15),
    });
    if (disposed || !session || screen.entry !== entry) return;
    if (changed && !['skip', 'prev', 'overview'].includes(v || '')) { voiceCancel(); renderExercise(); }
    if (v?.startsWith('fix-')) openAdjust(entry, ex, Number(v.slice(4)));
    else if (v === 'restart') screen.startSet();
    else if (v === 'adjust') openAdjust(entry, ex, null);
    else if (v === 'manual' || v === 'coach') {
      entry.manualTempo = v === 'manual';
      delete entry.tempoCoach;
      persist();
      voiceCancel();
      renderExercise();
    } else if (v === 'easier') {
      lightenEntry(entry, ex, { taper: !!session.taper });
      persist();
      voiceCancel();
      H.toast('Leichtere Variante für heute', { kind: '' });
      renderExercise();
    } else if (v === 'pain') openPain();
    else if (v === 'howto') openHowto(entry, ex);
    else if (v === 'prev' || v === 'skip') actions[v]();
    else if (v === 'overview') openOverview();
  }

  /** Pain for the exercise on screen, reachable from every mode. A red value closes the sheet and shows the warning. */
  function openPain() {
    const { idx, entry } = screen;
    const knee = loadsKnee(entry, content);
    const store1 = (dlg) => { const pending = isPainPending(idx); painChanged(idx); if (pending) dlg.close(); };
    return openSheet(html`<div class="sheet__handle"></div>
      ${painQuestion({ value: entry.painDuring, sharp: entry.sharpPain, label: knee ? 'Wie weh tut das Knie?' : 'Wie weh tut es dabei?' })}
      <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Fertig</button></div>`, {
      sharp: (b, dlg) => { entry.sharpPain = !entry.sharpPain; b.setAttribute('aria-pressed', String(entry.sharpPain)); store1(dlg); },
    }, (e, dlg) => {
      if (e.target.tagName !== 'PT-PAIN-SCALE') return;
      entry.painDuring = e.detail?.value ?? e.target.value;
      store1(dlg);
    });
  }

  function openHowto(entry, ex) {
    const level = entry.level ?? 0;
    const dose = H.doseFor(entry, ex, settings());
    const setup = setupFor(ex, settings(), { chair: false, level });
    const feel = feelFor(ex);
    const nameOf = (id) => exById(id)?.name ?? '';
    const facts = [
      `Stufe ${level + 1} von ${ex.levels.length}`,
      dose.tempo ? `Takt ${dose.tempo}` : '',
      sideLabels(ex, level)?.long || '',
      dose.rest ? `Pause ${dose.rest} s` : '',
    ].filter(Boolean);
    const notes = [
      entry.note,
      entry.upgradedFrom ? `Mit deiner Ausrüstung statt ${nameOf(entry.upgradedFrom)}.` : '',
      entry.trimmed ? 'Sätze gekürzt, damit die Einheit in deine Zeit passt.' : '',
      officeChairOnly(ex, settings()) ? OFFICE_CHAIR_NOTE : '',
      shoulderProtect(settings()) && (isShoulderExercise(ex) || ex.archeryDraw) ? (ex.archeryDraw ? DRAW_NOTE : SHOULDER_NOTE) : '',
      entry.fallbackFrom ? `Statt ${nameOf(entry.fallbackFrom)}, passend zu deiner Ausrüstung oder Schulter.` : '',
      postOpText(ex),
    ].filter(Boolean);
    const list = (head, items, attr = '') => (items?.length ? html`<h3>${head}</h3><ul ${raw(attr)}>${items.map((x) => html`<li>${x}</li>`)}</ul>` : '');
    return openSheet(html`<div class="sheet__handle"></div>
      <h2 class="sheet__title">${ex.name}</h2>
      <p class="tr-tags">${facts.join(' · ')}</p>
      <div class="tr-more" data-more>
        ${notes.map((n) => html`<p class="tr-warn">${n}</p>`)}
        ${list('So stehst oder liegst du', setup, 'data-setup-list')}
        ${feel ? html`<h3>Das spürst du</h3><p data-feel>${feel}</p>` : ''}
        ${list('Darauf achten', ex.cues)}
        ${list('Typische Fehler', ex.mistakes)}
        ${ex.kneeNote ? html`<h3>Fürs Knie</h3><p>${ex.kneeNote}</p>` : ''}
        ${ex.description && ex.description !== shortFor(ex, level) ? html`<h3>Wozu</h3><p>${ex.description}</p>` : ''}
      </div>
      <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Schließen</button></div>`);
  }

  // ------------------------------------------------------------------ rowing: no timer, minutes + one button (SPEC §18.5, §22.6)
  // Warm-up, finisher and separate rowing sessions. The user rows by the display of the machine, checks the minutes
  // (pre-filled with the goal) and taps the one button; display values are optional (sheet). Stored in the same fields
  // as before (sets with seconds, warmupRowing / finisherRowing / rowing).
  const ROW_FIELDS = [
    ['distanceM', 'Distanz', 'm', 'numeric', 'z. B. 3200'],
    ['kcalDisplay', 'Kalorien', 'kcal', 'numeric', 'z. B. 160'],
    ['avgWatt', 'Ø Leistung', 'Watt', 'decimal', 'z. B. 85'],
    ['avgSpm', 'Ø Schlagzahl', 'SPM', 'decimal', 'z. B. 21'],
    ['avgHr', 'Ø Puls', 'bpm', 'numeric', 'optional'],
  ];

  function renderRow() {
    const seg = !isCardio();
    const segIdx = seg ? session.cursor.index : -1;
    const idxs = seg ? [segIdx] : session.exercises.map((e, i) => i).filter((i) => !!exById(session.exercises[i].exerciseId));
    const entries = idxs.map((i) => session.exercises[i]).filter(Boolean);
    if (!entries.length) {
      if (seg) { goTo(H.nextIndex(session, segIdx), segIdx); return; }
      session.cursor = { index: 0, set: 0, step: 'post' }; persist(); return show();
    }
    const mainIdx = seg ? segIdx : Math.max(0, H.mainCardioIndex(session));
    const main = session.exercises[mainIdx];
    const mainEx = exById(main.exerciseId);
    const briefs = entries.map((e) => ({ e, ex: exById(e.exerciseId), b: H.rowingBrief(e, exById(e.exerciseId)) }));
    const mainBrief = H.rowingBrief(main, mainEx);
    const plannedSec = briefs.reduce((a, x) => a + (x.b.seconds || 0), 0);
    const planMin = Math.round(plannedSec / 60);
    const key = seg ? (main.finisher ? 'finisherRowing' : 'warmupRowing') : 'rowing';
    const stored = session[key] || {};
    const next = seg ? H.nextIndex(session, segIdx) : -1;
    const pos = seg ? H.positionOf(session, segIdx) : null;
    const draft = screen.rowDraft = screen.rowDraft || {
      minutes: String(Math.max(1, Math.round((stored.durationSec ?? plannedSec) / 60))),
      ...Object.fromEntries(ROW_FIELDS.map(([k]) => [k, stored[k] != null ? String(stored[k]).replace('.', ',') : ''])),
    };
    const isDone = () => entries.some((e) => H.doneCount(e) > 0);
    const pending = isPainPending(mainIdx);
    const how = mainBrief.title.replace(/^\d+(:\d+)? Min\. /, '').replace(/^./, (c) => c.toUpperCase());
    const parts = seg || briefs.length === 1 ? (mainBrief.detail.length > 1 ? mainBrief.detail : []) : briefs.map((x) => `${x.ex.name}: ${x.b.title}`);
    const segName = !seg ? 'Rudern' : main.finisher ? 'Rudern zum Schluss' : 'Rudern zum Aufwärmen';
    const chosen = main.painChoice && !pending ? painCardHtml(session, mainIdx, settings(), content) : '';
    paint(root, html`<div class="tr" data-mode="${pending ? 'stop' : 'row'}" data-section="cardio">
      ${topBar(pos ? `Übung ${pos.pos} von ${pos.total}` : titleOf(session).title)}
      <div class="tr-body">${pending ? html`<div class="tr-b tr-stop"><div data-slot="painstop">${painCardHtml(session, mainIdx, settings(), content)}</div>
          <div class="tr-links"><button type="button" class="tr-link" data-act="pain-open">Vertippt? Wert ändern ${raw(TR_ICON.chev)}</button></div></div>`
        : html`<div class="tr-a">
          <h1 class="tr-name ${planMin > 9 ? 'is-mid' : 'is-mid'}">${segName}</h1>
          <p class="tr-dose"><strong class="tr-blue">${planMin} Min</strong> · ${how}</p>
          ${parts.length ? html`<ul class="tr-parts">${parts.map((x) => html`<li>${x}</li>`)}</ul>` : ''}
        </div>
        <div class="tr-fig"><pt-figure stage exercise-id="${mainEx.id}" level="${main.level ?? 0}" aria-label="${mainEx.name}"></pt-figure></div>
        <div class="tr-b">
          <div class="tr-min" data-slot="minutes"><span class="tr-min__label">Gerudert</span>
            <button type="button" class="tr-min__btn" data-act="row-minus" aria-label="1 Minute weniger">${raw(ICON.minus)}</button>
            <input class="tr-min__val" type="text" inputmode="numeric" autocomplete="off" data-row="minutes" value="${draft.minutes}" aria-label="Minuten gerudert"><span>Min</span>
            <button type="button" class="tr-min__btn" data-act="row-plus" aria-label="1 Minute mehr">${raw(ICON.plus)}</button></div>
          <span class="ses-err" data-err="durationSec" role="alert" hidden></span>
          <div data-slot="painstop">${chosen}</div>
          ${painQuestion({ value: main.painDuring, sharp: main.sharpPain, label: 'Wie ging es dem Knie?' })}
          <div class="tr-links"><button type="button" class="tr-link" data-act="row-display">Werte vom Display ${raw(TR_ICON.chev)}</button>
            <button type="button" class="tr-link tr-link--muted" data-act="row-omit">Auslassen</button></div>
        </div>`}
      </div>
      <div class="tr-foot"><button type="button" class="btn btn--primary tr-cta" data-act="cta" data-cta=""></button></div>
    </div>`);
    setTraining(true);
    armGuard();
    if (session.rowAnnounced !== (seg ? segIdx : 'all')) {
      session.rowAnnounced = seg ? segIdx : 'all';
      say(`Rudern: ${(seg ? mainBrief.title : `${planMin} Minuten`).replace(/Min\./g, 'Minuten').replace(/–/g, ' bis ')}. Tippe unten, wenn du fertig bist.`, { priority: 'normal', interrupt: true });
    }
    screen.idx = mainIdx;
    screen.entry = main;
    screen.ex = mainEx;
    screen.refreshCta = () => {
      const held = isPainPending(mainIdx);
      const st = H.ctaState({ rowEntry: true, rowDone: isDone(), hasNext: seg ? next >= 0 : true, painPending: held });
      const b = root.querySelector('[data-act="cta"]');
      if (b) { b.dataset.cta = st.key; paint(b, ctaInner(st)); b.classList.toggle('is-held', held); }
    };
    screen.refreshCta();
    const redraw = () => { const keep = screen.rowDraft; screen = { rowDraft: keep }; renderRow(); };
    screen.onPain = (p) => { if (p || root.querySelector('.tr')?.dataset.mode === 'stop' || root.querySelector('[data-pain-chosen]')) redraw(); else screen.refreshCta(); };

    const parsed = () => {
      const minutes = Number(String(draft.minutes).replace(',', '.'));
      return validateRowing({ durationSec: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60) : 'x', ...Object.fromEntries(ROW_FIELDS.map(([k]) => [k, draft[k]])) });
    };
    /** validate + store the minutes and display values; returns false (with a hint) when something is missing */
    const save = () => {
      const res = parsed();
      if (!res.ok) {
        if (res.errors.durationSec) {
          const el = root.querySelector('[data-err="durationSec"]');
          if (el) { el.textContent = 'Bitte die Minuten eintragen (mindestens 1).'; el.hidden = false; }
          nudge(root.querySelector('[data-slot="minutes"]'));
        } else openDisplay();
        return false;
      }
      H.applyRowedDuration(session, idxs, res.value.durationSec, content);
      session[key] = res.value; // never session.rowing on strength sessions (SPEC §15.3)
      persist();
      return true;
    };
    async function openDisplay() {
      const before = { ...draft };
      const field = ([k, label, unit, mode, ph]) => html`<label class="field"><span class="field__label">${label} <span class="muted">(${unit})</span></span>
        <input class="input" type="text" inputmode="${mode}" autocomplete="off" data-row="${k}" value="${draft[k]}" placeholder="${ph}"><span class="ses-err" data-err="${k}" hidden></span></label>`;
      const showErrors = (dlg) => {
        const errs = parsed().errors || {};
        let ok = true;
        for (const [k] of ROW_FIELDS) {
          const el = dlg.querySelector(`[data-err="${k}"]`);
          el.textContent = errs[k] || '';
          el.hidden = !errs[k];
          if (errs[k]) ok = false;
        }
        return ok;
      };
      const v = await openSheet(html`<div class="sheet__handle"></div><h2 class="sheet__title">Werte vom Display</h2>
        <p class="muted">Alles freiwillig. Mit den Kalorien vom Display wird die Schätzung genauer.</p>
        <div class="row-form grid-2">${ROW_FIELDS.map(field)}</div>
        <div class="sheet__actions"><button type="button" class="btn btn--primary btn--block btn--session" data-act="row-apply">Übernehmen</button>
          <button type="button" class="btn btn--outline btn--block" data-value="cancel">Abbrechen</button></div>`, {
        'row-apply': (_b, dlg) => { if (showErrors(dlg)) { dlg.returnValue = 'ok'; draft.applied = true; dlg.close(); } },
      }, (e) => { const k = e.target.dataset?.row; if (k) draft[k] = e.target.value; });
      if (!draft.applied && v !== 'ok') Object.assign(draft, before);
      delete draft.applied;
    }
    const leave = () => {
      screen.rowDraft = null;
      if (seg) { nameOpen = next >= 0; go(next, segIdx, { auto: true }); return; }
      session.cursor = { ...session.cursor, step: 'post' };
      persist();
      show();
      scrollTop();
    };
    onChange = (e) => {
      const el = /** @type {any} */ (e.target);
      if (el.tagName === 'PT-PAIN-SCALE') {
        if (e.type !== 'change') return;
        main.painDuring = e.detail?.value ?? el.value;
        painChanged(mainIdx);
        return;
      }
      if (el.dataset?.row !== 'minutes') return;
      draft.minutes = el.value;
      const err = root.querySelector('[data-err="durationSec"]');
      if (err) err.hidden = true;
    };
    const step = (d) => {
      const cur = Number(String(draft.minutes).replace(',', '.'));
      draft.minutes = String(Math.max(1, Math.min(240, Math.round((Number.isFinite(cur) ? cur : planMin) + d))));
      const inp = root.querySelector('[data-row="minutes"]');
      if (inp) inp.value = draft.minutes;
    };
    const openTechnique = () => openSheet(html`<div class="sheet__handle"></div><h2 class="sheet__title">Technik: Beine, Körper, Arme</h2>
      <div class="tr-more">${mainEx.setup ? html`<p>${mainEx.setup}</p>` : ''}<ol class="tr-steps">${stepsFor(mainEx).map((x) => html`<li>${x}</li>`)}</ol>
      ${mainBrief.rpe ? html`<p>Anstrengung: ${mainBrief.rpe}</p>` : ''}${mainEx.kneeNote ? html`<h3>Fürs Knie</h3><p>${mainEx.kneeNote}</p>` : ''}
      <p>Stopp bei Schmerz über 5, stechendem Schmerz, Blockieren oder Wegknicken.</p></div>
      <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Schließen</button></div>`);
    actions = {
      menu: openMenu,
      more: async () => {
        const back = seg && H.prevIndex(session, segIdx) >= 0;
        const v = await openSheet(html`<div class="sheet__handle"></div><h2 class="sheet__title">${segName}</h2>
          <div class="tr-rows">${sheetRow('display', 'Werte vom Display', 'Distanz, Kalorien, Watt, Schlagzahl, Puls')}${sheetRow('tech', 'Technik und Knie')}
            ${back ? sheetRow('prev', 'Vorherige Übung') : ''}${sheetRow('omit', 'Heute nicht gerudert', 'Auslassen')}${seg ? sheetRow('overview', 'Übersicht', 'Alle Übungen dieser Einheit') : ''}</div>
          <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Schließen</button></div>`);
        if (v === 'display') openDisplay();
        else if (v === 'tech') openTechnique();
        else if (v === 'prev') actions.prev();
        else if (v === 'omit') actions['row-omit']();
        else if (v === 'overview') openOverview();
      },
      prev: () => { const p = H.prevIndex(session, segIdx); if (p >= 0) { screen.rowDraft = null; go(p, segIdx); } },
      'row-minus': () => step(-1),
      'row-plus': () => step(1),
      'row-display': openDisplay,
      'pain-open': () => openPain(),
      sharp: (b) => {
        main.sharpPain = !main.sharpPain;
        b.setAttribute('aria-pressed', String(main.sharpPain));
        painChanged(mainIdx);
      },
      'pain-choose': (b) => {
        const k = b.dataset.key;
        // a rowing session has no other exercises to leave out: „beenden“ only leads to the minutes + final check
        if (session.kind === 'cardio') main.painChoice = { key: k, pain: main.painDuring ?? null, sharp: !!main.sharpPain, at: new Date().toISOString() };
        else applyPainChoice(session, mainIdx, k, content);
        persist();
        voiceCancel();
        redraw();
        if (k !== 'continue') H.toast('Trag noch ein, wie viele Minuten du gerudert bist', { kind: '', ms: 3600 });
      },
      'pain-undo': () => { undoPainChoice(session, mainIdx); persist(); redraw(); },
      'row-omit': () => {
        if (isPainPending(mainIdx)) { nudge(root.querySelector('[data-pain-stop]'), 'Bitte erst wählen, wie es weitergeht.'); return; }
        voiceCancel();
        for (const e of entries) { e.sets = []; if (e === main && entryPainLight(main, settings()) === 'red') e.stopped = 'pain'; else e.skipped = true; }
        delete session[key];
        H.toast(seg ? 'Rudern ausgelassen' : 'Heute nicht gerudert', { kind: '' });
        if (!seg) session.rowing = null;
        leave();
      },
      cta: () => {
        if (perfNow() - (screen.ctaAt ?? -1e9) < 700) return;
        screen.ctaAt = perfNow();
        unlock();
        voiceUnlock();
        if (isPainPending(mainIdx)) { nudge(root.querySelector('[data-pain-stop]'), 'Bitte erst wählen, wie es weitergeht.'); return; }
        for (const e of entries) e.skipped = false;
        if (save()) leave();
      },
    };
  }

  // ------------------------------------------------------------------ adjust sheet
  async function openAdjust(entry, ex, setIdx) {
    const dose = H.doseFor(entry, ex, settings());
    const set = setIdx != null ? entry.sets?.[setIdx] : null;
    const isDone = !!set?.done;
    const vals = {
      reps: isDone && set.reps != null ? set.reps : dose.reps,
      hold: isDone && set.hold != null ? set.hold : dose.hold,
      seconds: isDone && set.seconds != null ? set.seconds : dose.seconds,
      band: isDone && 'band' in set ? set.band : dose.band,
    };
    const lvlBand = ex.levels?.[entry.level ?? 0]?.band ?? ex.levels?.find((l) => l.band)?.band ?? null;
    const usesBand = lvlBand != null || (ex.equipment || []).some((q) => q === 'theraband' || q === 'loop');
    const kind = String(lvlBand || '').startsWith('loop') || (ex.equipment || []).includes('loop') && !(ex.equipment || []).includes('theraband') ? 'loop' : 'theraband';
    const bands = (settings().bands || []).filter((b) => (b.kind || 'theraband') === kind);
    const stepper = (key, label, unit, step) => html`<div class="ses-adj"><span class="field__label">${label}</span>
      <div class="stepper stepper--session"><button type="button" class="stepper__btn" data-step="${key}" data-d="${-step}" aria-label="${label} weniger">${raw(ICON.minus)}</button>
      <output class="stepper__value" data-out="${key}">${vals[key]}</output><span class="stepper__unit">${unit}</span>
      <button type="button" class="stepper__btn" data-step="${key}" data-d="${step}" aria-label="${label} mehr">${raw(ICON.plus)}</button></div></div>`;
    const res = await H.openDialog(String(html`
      <div class="sheet__handle"></div>
      <h2 class="sheet__title">${isDone ? `Satz ${setIdx + 1} anpassen` : 'Vorgabe anpassen'}</h2>
      <p class="muted">${isDone ? 'Korrigiert diesen Satz und gilt für alle weiteren Sätze.' : 'Gilt für alle weiteren Sätze dieser Übung – nur heute.'}</p>
      ${dose.type !== 'timed' && vals.reps != null ? stepper('reps', 'Wiederholungen', '', 1) : ''}
      ${dose.type === 'hold' && vals.hold != null ? stepper('hold', 'Halten', 's', 5) : ''}
      ${dose.type === 'timed' && vals.seconds != null ? stepper('seconds', 'Dauer', 's', 5) : ''}
      ${usesBand ? html`<p class="field__label mt-4 mb-2">Band</p><div class="ses-band-pick" role="radiogroup" aria-label="Band">
        <button type="button" class="chip chip--filter" data-band="" aria-pressed="${String(vals.band == null)}">Ohne</button>
        ${bands.map((b) => html`<button type="button" class="chip chip--filter chip--band" style="--band:${b.color}" data-band="${b.id}" aria-pressed="${String(vals.band === b.id)}"><i class="chip__swatch"></i>${b.label}</button>`)}
      </div>` : ''}
      <div class="sheet__actions">
        <button type="button" class="btn btn--primary btn--block btn--session" data-value="ok">Übernehmen</button>
        <button type="button" class="btn btn--outline btn--block" data-value="cancel">Abbrechen</button>
      </div>`), {
      className: 'sheet ses-dlg',
      onOpen: (dlg) => dlg.addEventListener('click', (e) => {
        const s = /** @type {HTMLElement} */ (e.target).closest('[data-step]');
        if (s) {
          const k = s.dataset.step;
          const min = k === 'reps' ? 1 : 5;
          vals[k] = Math.max(min, Math.min(k === 'reps' ? 100 : 600, (vals[k] ?? min) + Number(s.dataset.d)));
          dlg.querySelector(`[data-out="${k}"]`).textContent = String(vals[k]);
          return;
        }
        const b = /** @type {HTMLElement} */ (e.target).closest('[data-band]');
        if (b) {
          vals.band = b.dataset.band || null;
          dlg.querySelectorAll('[data-band]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }
      }),
    });
    if (res !== 'ok') return;
    const o = { ...(entry.override || {}) };
    if (dose.type !== 'timed' && vals.reps != null) o.reps = vals.reps;
    if (dose.type === 'hold' && vals.hold != null) o.hold = vals.hold;
    if (dose.type === 'timed' && vals.seconds != null) o.seconds = vals.seconds;
    if (usesBand) o.band = vals.band;
    entry.override = o;
    if (isDone) Object.assign(entry.sets[setIdx], H.setValues(H.doseFor(entry, ex, settings())));
    persist();
    H.toast('Geändert', { kind: '' });
    if (screen.entry === entry && screen.mode === 'rest') { // keep the running pause, only the next set changes
      screen.dose = H.doseFor(entry, ex, settings());
      screen.plan = null;
      const d = root.querySelector('[data-dose-label]');
      if (d) d.textContent = doseView(entry, ex).text;
      return;
    }
    voiceCancel();
    renderExercise();
  }

  // ------------------------------------------------------------------ overview sheet
  async function openOverview() {
    const cur = session.cursor.index;
    let lastSec = null;
    const rows = session.exercises.map((e, i) => {
      const ex = exById(e.exerciseId);
      const head = e.section !== lastSec ? html`<li><p class="section-title" style="margin:var(--s-3) 0 var(--s-1)">${H.SECTION_LABELS[e.section]}</p></li>` : '';
      lastSec = e.section;
      const d = H.doneCount(e);
      const status = !H.isVisible(e) ? (e.skipReason === 'pain' ? 'wegen Schmerz ausgelassen' : 'heute ausgelassen') : e.stopped === 'pain' ? `wegen Schmerz beendet · ${d} Sätze` : e.skipped ? 'übersprungen' : `${d}/${e.plannedSets ?? 1} Sätze`;
      const icon = e.section === 'archery' ? '🏹' : e.section === 'knee' ? '🦵' : e.section === 'warmup' ? '🔥' : e.section === 'cardio' ? '🚣' : '🧘';
      return html`${head}<li><button type="button" class="list-item ${i === cur ? 'is-cur' : ''}" ${H.isVisible(e) ? html`data-value="${i}"` : 'disabled'} style="width:100%;text-align:left">
        <span class="list-item__icon ${e.section === 'archery' ? 'list-item__icon--accent' : e.section === 'knee' ? '' : 'list-item__icon--neutral'}">${d >= (e.plannedSets ?? 1) ? '✓' : icon}</span>
        <span class="list-item__body"><span class="list-item__title">${ex?.name ?? e.exerciseId}</span><span class="list-item__sub">${status}</span></span></button></li>`;
    });
    const v = await H.openDialog(String(html`<div class="sheet__handle"></div><h2 class="sheet__title">Übersicht</h2>
      <ul class="list ses-overview" style="max-height:60vh;overflow:auto">${rows}</ul>
      <div class="sheet__actions"><button type="button" class="btn btn--outline btn--block" data-value="close">Schließen</button></div>`), { className: 'sheet ses-dlg' });
    if (v != null && v !== 'close' && Number(v) !== cur) go(Number(v), cur);
  }

  // ------------------------------------------------------------------ 5. post-check
  function renderPost() {
    const cardio = isCardio();
    const postOp = !!session.postOp;
    const phase = phaseOf(session);
    const draft = session.post ? clone(session.post) : H.withPostOpFlags({
      pain: null, swelling: session.pre?.swelling ?? 0, rpe: null, note: '', mechanical: { locking: false, givingWay: false },
    }, postOp);
    const last = cardio ? 0 : H.prevIndex(session, session.exercises.length);
    const asked = openQuestions(session).map((q) => ({ ...q, answered: false }));
    const tot = H.setTotals(session);
    const rowedMin = Math.round((session.rowing?.durationSec ?? H.rowedSecondsFromLog(session.rowTimer?.log)) / 60);
    const askName = (q) => exById(q.exerciseId)?.name ?? 'Übung';
    /** Questions that stayed open while training, one after the other; none of them blocks. */
    const openHtml = () => {
      const q = asked.find((x) => !x.answered);
      if (!q) return asked.length ? html`<p class="tr-short" role="status">Alle offenen Fragen sind beantwortet.</p>` : '';
      const n = asked.indexOf(q) + 1;
      return html`<p class="tr-tags">Noch offen${asked.length > 1 ? ` · ${n} von ${asked.length}` : ''}</p>
        <pt-pain-scale ${q.kind === 'effort' ? 'kind="rpe"' : ''} label="${q.kind === 'effort' ? 'Wie schwer war' : 'Knie bei'}: ${askName(q)}" data-f="open"></pt-pain-scale>
        <div class="tr-links"><button type="button" class="tr-link tr-link--muted" data-act="open-later">Weiß ich nicht mehr</button></div>`;
    };
    const paintOpen = () => { const slot = root.querySelector('[data-slot="open"]'); if (slot) { paint(slot, html`${openHtml()}`); slot.hidden = !asked.length; } };
    paint(root, html`<div class="tr tr--form" data-mode="post">
      ${topBar(titleOf(session).title, { menu: false })}
      <div class="tr-body">
        <div class="tr-a">
          <h1 class="tr-name is-mid">Geschafft</h1>
          <p class="tr-dose">${cardio ? html`<span class="num">${rowedMin}</span> Min gerudert` : html`<span class="num">${tot.done}</span> Sätze erledigt`}</p>
        </div>
        ${postOp && phase?.redFlagNote ? html`<p class="tr-warn tr-warn--stop">${phase.redFlagNote}</p>` : ''}
        <section class="tr-q">
          <pt-pain-scale label="Wie weh tut das Knie jetzt?" data-f="pain" ${draft.pain != null ? html`value="${draft.pain}"` : ''}></pt-pain-scale>
          <div class="ses-field"><span class="field__label">Schwellung</span>${segmented('post-swelling', draft.swelling, 'Schwellung')}</div>
        </section>
        <section class="tr-q tr-q--plain">
          <pt-pain-scale kind="rpe" label="Wie schwer war es insgesamt?" data-f="rpe" ${draft.rpe != null ? html`value="${draft.rpe}"` : ''}></pt-pain-scale>
        </section>
        <section class="tr-q" data-slot="open" hidden></section>
        <section class="tr-sec ses-check">
          <h2>Während des Trainings</h2>
          ${checkRow('locking', 'Knie hat blockiert', draft.mechanical?.locking)}
          ${checkRow('givingWay', 'Knie ist weggeknickt', draft.mechanical?.givingWay)}
          ${postOp ? html`${checkRow('redness', 'Rötung oder Überwärmung am Knie', draft.redness)}${checkRow('fever', 'Fieber (über 38 °C)', draft.fever)}` : ''}
        </section>
        <section class="tr-sec">
          <label class="field__label" for="ses-note">Notiz (freiwillig)</label>
          <textarea id="ses-note" class="textarea mt-2" data-f="note" rows="2" placeholder="z. B. Band gewechselt, Knie war warm">${draft.note || ''}</textarea>
          ${last < 0 ? '' : html`<div class="tr-links"><button type="button" class="tr-link tr-link--muted" data-act="prev">${cardio ? 'Zurück zum Rudern' : 'Zurück zur letzten Übung'}</button></div>`}
        </section>
      </div>
      <div class="tr-foot">${ctaButton({ key: 'finish', label: 'Training abschließen' }, 'finish')}</div>
    </div>`);
    setTraining(true);
    paintOpen();
    let noteT = 0;
    onChange = (e) => {
      const t = /** @type {any} */ (e.target);
      if (t.dataset?.f === 'note') {
        draft.note = t.value;
        session.post = clone(draft);
        clearTimeout(noteT);
        noteT = setTimeout(persist, 400);
        return;
      }
      if (e.type === 'input') return;
      if (t.dataset?.f === 'open') {
        const q = asked.find((x) => !x.answered);
        if (!q) return;
        answerQuestion(session, q.index, q.kind, e.detail?.value ?? t.value, settings());
        q.answered = true;
        persist();
        setTimeout(() => { if (!disposed) paintOpen(); }, 350); // the chosen value stays visible for a moment
        return;
      }
      if (t.tagName === 'PT-PAIN-SCALE') draft[t.dataset.f] = e.detail?.value ?? t.value;
      else if (t.name === 'post-swelling') draft.swelling = Number(t.value);
      else if (t.dataset?.f === 'locking' || t.dataset?.f === 'givingWay') draft.mechanical = { ...draft.mechanical, [t.dataset.f]: t.checked };
      else if (t.dataset?.f === 'redness' || t.dataset?.f === 'fever') draft[t.dataset.f] = t.checked;
      else return;
      session.post = clone(draft);
      persist();
    };
    actions = {
      menu: openMenu,
      prev: () => {
        session.post = clone(draft);
        if (cardio) { session.cursor = { ...session.cursor, step: 'rowlog' }; persist(); show(); scrollTop(); return; }
        if (last >= 0) go(last, last);
      },
      'open-later': () => { const q = asked.find((x) => !x.answered); if (q) q.answered = true; paintOpen(); },
      finish: () => {
        if (draft.pain == null) { nudge(root.querySelector('pt-pain-scale'), 'Bitte noch den Knieschmerz wählen'); return; }
        session.post = clone(draft);
        finish();
      },
    };
  }

  /** @param {Date} [at] end time (default now; „Jetzt abschließen“ of a stale session: its last activity) */
  function finish(at) {
    const { data, session: s } = H.finishSession(store.get(), session, content, at ? { now: at } : undefined);
    store.update(() => data);
    const ok = savedOk();
    session = null;
    saved = false;
    history.replaceState(null, '', `#/session?summary=${encodeURIComponent(s.id)}`);
    renderSummary(s.id, true, { unsaved: !ok });
    scrollTop();
    say('Training geschafft – super!', { priority: 'high', interrupt: true, cue: 'exercise-done' });
  }

  // ------------------------------------------------------------------ 6. summary
  function renderSummary(id, fresh = false, { unsaved = false } = {}) {
    const s = store.getSessions().find((x) => x.id === id);
    if (!s) { navigate('/heute'); return; }
    const t = titleOf(s);
    const cardio = H.sessionKind(s) === 'cardio';
    const st = settings();
    const sc = cardio ? null : sessionScore(s, st, content);
    const light = s.traffic?.final ?? s.traffic?.provisional ?? 'green';
    const provisional = !s.traffic?.final;
    const cel = s.celebration || { xpBefore: Math.max(0, store.getState().xp - (s.xpEarned || 0)), xpAfter: store.getState().xp, badges: [], records: [] };
    const lc = H.levelChange(cel.xpBefore, cel.xpAfter);
    const gained = cel.xpAfter - cel.xpBefore;
    const durSec = cardio && s.rowing?.durationSec != null ? s.rowing.durationSec : H.durationSec(s);
    const dur = H.formatMinutes(durSec);
    const tot = H.setTotals(s);
    const hold = H.sessionHoldSeconds(s);
    const recs = cel.records || [];
    const rowRecs = cel.rowRecords || [];
    const badges = (cel.badges || []).map((b) => content.badges.find((x) => x.id === b)).filter(Boolean);
    const improved = recs.filter((r) => !r.first).length + rowRecs.filter((r) => !r.first).length;
    const energy = H.energyOf(s, store.get(), content);
    const loadHint = sameDayLoadHint(store.getSessions(), H.sessionDay(s));
    const doctor = H.needsDoctor(s.traffic?.reasons) && (light === 'stop');
    const pace = cardio ? H.paceLabel(s.rowing) : null;
    const r = s.rowing || {};
    const rowParts = cardio ? [] : H.rowingPartsSummary(s); // v4: rowing warm-up / finisher inside the strength session
    const finisherNote = !cardio && s.finisherSkipped?.length ? s.finisherSkipped[0] : '';
    const headline = cardio ? (light === 'green' ? 'Starke Ruderfahrt!' : light === 'yellow' ? 'Gut gerudert – Knie im Blick behalten.' : 'Gut, dass du auf dein Knie hörst.')
      : light === 'red' || light === 'stop' ? 'Gut, dass du auf deinen Körper hörst.' : sc.headline;
    const kindChip = t.kind === 'strength' ? '' : html`<span class="chip chip--${cardio ? 'accent' : 'outline'} chip--sm">${t.kind === 'custom' ? 'Eigenes Workout' : t.kindLabel}</span>`;
    paint(root, html`
      <header class="ses-top"><div class="ses-top__title"><span class="eyebrow truncate">${t.title}</span><strong>${cardio ? 'Rudern abgeschlossen' : t.kind === 'short' ? 'Kurztraining geschafft' : 'Einheit abgeschlossen'}</strong></div>
        <span class="chip chip--gold">⚡ <span class="num">${gained}</span> XP</span></header>
      ${unsaved ? html`<section class="card stop-card ses-savewarn" role="alert" data-slot="savewarn">
          <h2 class="card__title">Konnte nicht gespeichert werden – bitte Sicherung exportieren</h2>
          <p class="mt-2">${saveReadonly() ? 'Die App ist im Nur-Lesen-Modus (Daten aus einer neueren Version). Exportiere eine Sicherung unter „Mehr“, damit dieses Training nicht verloren geht.' : 'Der Speicher des Browsers ist voll oder gesperrt. Lass diese Seite offen, versuch es erneut oder exportiere eine Sicherung unter „Mehr“.'}</p>
          <div class="btn-row"><button type="button" class="btn btn--primary" data-act="save-retry">Erneut speichern</button><a class="btn btn--outline" href="#/mehr">Sicherung exportieren</a></div>
        </section>` : ''}
      ${doctor ? html`<section class="card stop-card ses-doctor" role="alert">
          <div class="row"><span class="ses-doctor__icon" aria-hidden="true">🩺</span><h2 class="card__title mb-0">Bitte Arzt kontaktieren</h2></div>
          <p class="mt-2">In der Entlastungsphase sind das Warnzeichen. Bitte melde dich heute noch bei deinem Arzt bzw. in der Klinik – bei hohem Fieber oder starken Beschwerden sofort.</p>
          <ul class="ses-reasons mb-0">${(s.traffic?.reasons || []).filter((x) => x.startsWith(H.DOC_PREFIX)).map((x) => html`<li>${x}</li>`)}</ul>
        </section>` : ''}
      <section class="card ses-summary">
        <div class="summary-head">
          ${kindChip ? html`<div class="mb-2">${kindChip}</div>` : ''}
          ${cardio ? html`<span class="ses-hero-icon" aria-hidden="true">🚣</span>` : ''}
          <span class="traffic traffic--${light} traffic--lg">${LIGHT_LABELS[light]}</span>
          <p class="text-xs muted mt-2 mb-0">${provisional ? 'Vorläufige Ampel – morgen kurzer Folgetag-Check' : 'Finale Ampel'}</p>
          <h1 class="summary-head__title mt-4">${headline}</h1>
          <p class="summary-head__sub"><span class="xp-gain">+${gained} XP</span>${improved ? html` · ${improved} ${improved === 1 ? 'neuer Rekord' : 'neue Rekorde'}` : ''}${badges.length ? html` · ${badges.length} Abzeichen` : ''}</p>
        </div>
        ${cardio ? '' : html`<div class="target" data-slot="target"></div>`}
      </section>
      ${cardio ? html`
        <div class="grid-2 mt-4">
          <div class="stat"><span class="stat__value">${H.formatClock(durSec)}</span><span class="stat__label">Dauer</span></div>
          <div class="stat"><span class="stat__value">${r.distanceM != null ? H.formatDistance(r.distanceM).replace(/ (m|km)$/, '') : '–'}<span class="stat__unit">${r.distanceM != null ? (r.distanceM >= 10000 ? 'km' : 'm') : ''}</span></span><span class="stat__label">Distanz</span></div>
          <div class="stat"><span class="stat__value">${pace ? pace.replace(' /500 m', '') : '–'}<span class="stat__unit">${pace ? '/500 m' : ''}</span></span><span class="stat__label">Pace</span></div>
          <div class="stat stat--gold" data-kcal><span class="stat__value">${energy.kcal}<span class="stat__unit">kcal</span></span><span class="stat__label">${energy.method === 'display' ? 'Kalorien · vom Display' : 'Kalorien · Schätzung'}</span></div>
        </div>
        ${r.avgSpm != null || r.avgWatt != null || r.avgHr != null ? html`<div class="chip-row mt-2">
          ${r.avgSpm != null ? html`<span class="chip chip--outline">Ø ${String(r.avgSpm).replace('.', ',')} SPM</span>` : ''}
          ${r.avgWatt != null ? html`<span class="chip chip--outline">Ø ${Math.round(r.avgWatt)} W</span>` : ''}
          ${r.avgHr != null ? html`<span class="chip chip--outline">Ø Puls ${r.avgHr}</span>` : ''}
          ${r.maxHr != null ? html`<span class="chip chip--outline">Max. Puls ${r.maxHr}</span>` : ''}
        </div>` : ''}
        <p class="text-xs muted mt-2">Rudern zählt nicht für die A/B/C-Rotation – dein nächstes Krafttraining bleibt unverändert.</p>`
      : html`
        <div class="grid-2 mt-4">
          <div class="stat"><span class="stat__value">${dur.value}<span class="stat__unit">${dur.unit}</span></span><span class="stat__label">${rowParts.length ? 'Gesamtzeit' : 'Dauer'}</span></div>
          <div class="stat"><span class="stat__value">${tot.done}<span class="stat__unit">/${tot.planned}</span></span><span class="stat__label">Sätze</span></div>
          <div class="stat"><span class="stat__value">${hold >= 60 ? formatDuration(hold) : hold}<span class="stat__unit">${hold >= 60 ? 'min' : 's'}</span></span><span class="stat__label">Gehalten</span></div>
          <div class="stat stat--gold" data-kcal><span class="stat__value">${energy.kcal}<span class="stat__unit">kcal</span></span><span class="stat__label">${rowParts.length ? 'Kalorien + Rudern' : 'Kalorien · Schätzung'}</span></div>
        </div>
        ${rowParts.length ? html`<section class="card ses-rowparts mt-4" data-rowparts>
          <p class="field__label mb-2">🚣 Rudern in dieser Einheit</p>
          <p class="mb-0">${rowParts.map((x) => x.text).join('; ')}</p>
          <p class="text-xs muted mt-2 mb-0">Zählt für Ruder-Minuten und Distanz – nicht als eigene Rudereinheit im Wochenziel. Kalorien: Schätzung (mit Display-Wert, wenn eingetragen).</p>
        </section>` : ''}
        ${finisherNote ? html`<p class="text-xs muted mt-2" data-finisher-note>Kein Ruder-Finisher heute: ${finisherNote}</p>` : ''}`}
      ${loadHint ? html`<div class="banner banner--gold mt-4"><span class="banner__icon">⚖️</span><span class="banner__body"><span class="banner__title">Rudern + Kraft am selben Tag</span><span class="banner__text">${loadHint}</span></span></div>` : ''}
      <section class="card mt-4">
        <h2 class="card__title">Warum ${LIGHT_LABELS[light].split(' – ')[0]}?</h2>
        <ul class="ses-reasons mb-0">${(s.traffic?.reasons || []).map((x) => html`<li>${x}</li>`)}</ul>
      </section>
      <section class="card">
        ${raw(xpBar({ xp: cel.xpAfter, level: lc.after, nextTitle: LEVELS[lc.after.index + 1]?.title }))}
        ${lc.up ? html`<div class="ses-levelup"><span style="font-size:28px">🏆</span><span>Neue Stufe: ${lc.after.title}!</span></div>` : ''}
      </section>
      ${recs.length || rowRecs.length ? html`<h2 class="section-title">Bestwerte</h2><div class="ses-records">
        ${rowRecs.map((x) => html`<span class="chip chip--record">★ ${x.first ? 'Erster Bestwert' : 'Neuer Rekord!'} · ${H.ROW_RECORD_LABELS[x.key]} ${H.rowRecordValue(x.key, x.value)}</span>`)}
        ${recs.map((x) => html`<span class="chip chip--record">★ ${x.first ? 'Erster Bestwert' : 'Neuer Rekord!'} · ${H.RECORD_LABELS[x.key]} ${H.recordValue(x.key, x.value, st)}</span>`)}</div>` : ''}
      ${badges.length ? html`<h2 class="section-title">Neue Abzeichen</h2><ul class="ses-badges">${badges.map((b) => html`<li class="badge-tile is-unlocked is-new"><span class="badge-tile__icon">${b.icon}</span><span class="badge-tile__name">${b.name}</span><span class="badge-tile__hint">heute</span></li>`)}</ul>` : ''}
      <h2 class="section-title">Empfehlungen</h2>
      <div class="stack stack--sm" data-slot="recs">${H.recCardsHtml(s, content)}</div>
      <div class="banner banner--gold mt-4"><span class="banner__icon">🌤️</span><span class="banner__body"><span class="banner__title">Morgen: Folgetag-Check</span><span class="banner__text">30 Sekunden – macht die Ampel final. Erinnerung erscheint auf „Heute“.</span></span></div>
      <div class="sticky-cta"><button type="button" class="btn btn--primary btn--block btn--session" data-act="done">Fertig – zu Heute</button></div>
    `);
    setCta(true);
    if (sc) root.querySelector('[data-slot="target"]')?.appendChild(targetFace(sc.results, { label: `Trefferbild: ${sc.points} von ${sc.max} Punkten` }));
    onChange = () => {};
    let warnedLeave = false;
    actions = {
      done: () => {
        if (!warnedLeave && root.querySelector('[data-slot="savewarn"]') && !savedOk()) {
          warnedLeave = true;
          H.toast('Noch nicht gespeichert – erst „Erneut speichern“ oder Sicherung exportieren. Nochmal tippen zum Verlassen.', { icon: '⚠️', kind: 'accent', ms: 4000 });
          return;
        }
        navigate('/heute');
      },
      'save-retry': () => {
        store.update((d) => d);
        if (savedOk()) {
          root.querySelector('[data-slot="savewarn"]')?.remove();
          H.toast('Gespeichert', { icon: '✓', kind: 'success' });
        } else H.toast('Speichern klappt noch nicht – bitte Sicherung exportieren.', { icon: '⚠️', kind: 'accent', ms: 3600 });
      },
      'rec-accept': (b) => decide(id, Number(b.dataset.i), true),
      'rec-dismiss': (b) => decide(id, Number(b.dataset.i), false),
    };
    if (fresh && s.celebration && !s.celebration.shown) celebrate(s, lc, badges, light);
  }

  function decide(id, i, accept) {
    const d = H.decideRecommendation(store.get(), id, i, accept);
    store.update(() => d);
    const s = store.getSessions().find((x) => x.id === id);
    const rec = s?.recommendations?.[i];
    const slot = root.querySelector('[data-slot="recs"]');
    if (slot && s) paint(slot, H.recCardsHtml(s, content));
    if (accept && rec && rec.action !== 'consult') {
      const t = H.recText(rec, content);
      H.toast(`Übernommen: ${t.title} ${t.levels}`.trim(), { icon: '✓', kind: 'success' });
    }
  }

  async function celebrate(s, lc, badges, light) {
    store.update((d) => { const x = d.sessions.find((y) => y.id === s.id); if (x?.celebration) x.celebration.shown = true; });
    if (light !== 'red' && light !== 'stop') { await new Promise((r) => setTimeout(r, 450)); confetti(); }
    if (lc.up || badges.length) await new Promise((r) => setTimeout(r, 900));
    if (lc.up && !leaving && !disposed) {
      confetti({ origin: { x: 0.5, y: 0.3 } });
      await H.openDialog(String(html`<div class="badge-reveal"><span class="badge-tile__icon">🏆</span>
        <h2 class="modal__title">Neue Stufe!</h2><p class="strong mb-0">Lv ${lc.after.index + 1} · ${lc.after.title}</p>
        <p class="muted">Routine schlägt Talent – weiter so.</p></div>
        <div class="modal__actions"><button type="button" class="btn btn--gold btn--block btn--session" data-value="ok">Stark!</button></div>`), { className: 'modal modal--center ses-dlg' });
    }
    for (const b of badges) {
      if (leaving || disposed) break;
      confetti({ origin: { x: 0.5, y: 0.3 } });
      await H.openDialog(String(html`<div class="badge-reveal"><span class="badge-tile__icon">${b.icon}</span>
        <h2 class="modal__title">Neues Abzeichen!</h2><p class="strong mb-0">${b.name}</p><p class="muted">${b.description}</p></div>
        <div class="modal__actions"><button type="button" class="btn btn--primary btn--block btn--session" data-value="ok">Weiter so</button></div>`), { className: 'modal modal--center ses-dlg' });
    }
  }

  // ------------------------------------------------------------------ screen awake during exercises
  // Voice cues and the automatic flow only work while Chrome keeps the page in the foreground → keep the screen on
  // during all exercise screens (not only while a timer runs).
  const AWAKE = new Set(['exercise', 'finisher', 'row', 'rowlog']);
  let exWake = null;
  async function holdScreenAwake() {
    try {
      const wl = navigator.wakeLock;
      if (!wl || exWake || document.visibilityState !== 'visible') return;
      const lock = await wl.request('screen');
      if (disposed || !AWAKE.has(session?.cursor?.step)) { lock.release().catch(() => {}); return; }
      exWake = lock;
      lock.addEventListener?.('release', () => { if (exWake === lock) exWake = null; });
    } catch { /* unsupported / not allowed */ }
  }
  function letScreenSleep() {
    const lock = exWake;
    exWake = null;
    if (lock) lock.release().catch(() => {});
  }
  const onWakeVis = () => { if (document.visibilityState === 'visible' && AWAKE.has(session?.cursor?.step)) holdScreenAwake(); };
  document.addEventListener('visibilitychange', onWakeVis);

  // ------------------------------------------------------------------ dispatcher
  function leaveScreen() {
    stopClocks();
  }

  function show({ auto = false } = {}) {
    leaveScreen();
    screen = {};
    setTraining(false);
    const step = session.cursor?.step || 'pre';
    if (step === 'row') renderRow();
    else if (step === 'rowlog') renderRow(); // v5.3: no separate display-value step any more (old resumes)
    else if (step === 'finisher') renderFinisherOffer();
    else if (step === 'exercise') { if (isRowEntry(session.exercises[session.cursor.index])) renderRow(); else renderExercise({ auto }); }
    else if (step === 'post') renderPost();
    else renderPre();
    armGuard();
    if (AWAKE.has(step)) holdScreenAwake(); else letScreenSleep();
  }

  // ------------------------------------------------------------------ dead time: hide / kill / heartbeat (P1-2)
  // Hidden or killed → `pausedAt` (dead time is excluded from duration and kcal) and the rowing timer pauses.
  // While in use the session stores `lastActiveAt` at least every HEARTBEAT_MS, so a killed app resumes from there.
  const markStopped = () => {
    if (!session || !saved || leaving || disposed) return;
    if (!session.pausedAt) session.pausedAt = new Date().toISOString();
    persist();
  };
  const markResumed = () => {
    if (!session || !saved || leaving || disposed || !session.pausedAt) return;
    H.applyResume(session);
    persist();
  };
  const onLifeVis = () => { if (document.visibilityState === 'hidden') markStopped(); else markResumed(); };
  const onPageHide = () => markStopped();
  const onPageShow = (e) => { if (e.persisted) markResumed(); };
  document.addEventListener('visibilitychange', onLifeVis);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  const heartbeat = setInterval(() => {
    if (!session || !saved || disposed || leaving || session.pausedAt || document.visibilityState !== 'visible') return;
    if (Date.now() - lastBeat >= H.HEARTBEAT_MS) persist();
  }, 5000);

  function cleanup() {
    disposed = true;
    clearInterval(heartbeat);
    leaveScreen();
    letScreenSleep();
    document.removeEventListener('visibilitychange', onWakeVis);
    document.removeEventListener('visibilitychange', onLifeVis);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    voiceCancel();
    root.removeEventListener('click', onGuard, true);
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChangeEvt);
    root.removeEventListener('input', onChangeEvt);
    document.querySelectorAll('dialog.ses-dlg').forEach((d) => d.close());
    setCta(false);
    setTraining(false);
    if (session && saved && !leaving && !session.pausedAt) {
      session.pausedAt = new Date().toISOString();
      persist();
    }
  }

  // ------------------------------------------------------------------ boot
  const paintWaiting = () => paint(root, html`<section class="card"><p class="muted mb-0">Training wird geladen …</p></section>`);
  const fmtWhen = (ms) => {
    try {
      return new Date(ms).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return new Date(ms).toISOString(); }
  };

  /** Legacy (≤ v5.2 rowing timer): rowed seconds of a timer that was still open when a stale session is finished. */
  function flushRowTimer(atMs) {
    const t = session?.rowTimer;
    if (!t || t.restored) return;
    H.rowingPause(t, atMs);
    const seg = !isCardio();
    const segIdx = seg ? (t.entry ?? -1) : -1;
    if (seg && segIdx < 0) return;
    const phases = seg
      ? rowingPhases({ exercises: session.exercises.map((e, i) => (i === segIdx ? { ...e, skipped: false } : { skipped: true })) }, content)
      : rowingPhases(session, content);
    if (!phases.length) return;
    const log = (t.log || []).slice();
    if (!t.done && phases[t.idx]) log[t.idx] = Math.min(phases[t.idx].seconds, Math.round(H.rowPhaseElapsed(t, atMs) / 1000));
    if (log.some((n) => n > 0)) H.applyRowingLog(session, phases, log, content, new Date(atMs).toISOString());
  }

  /** P1-5: the stored session is broken (or was dropped by the store at boot). */
  function renderBroken(active, dropped) {
    const name = (active && typeof active === 'object' && (active.workoutName || '')) || (dropped && typeof dropped === 'object' && (dropped.workoutName || dropped.name || '')) || '';
    paint(root, html`<section class="card stop-card ses-broken" role="alert">
        <h1 class="card__title">Dieses Training kann nicht fortgesetzt werden.</h1>
        <p class="mt-2">Die gespeicherte Einheit${name ? html` „${name}“` : ''} ist unvollständig oder stammt aus einer älteren Version. Deine abgeschlossenen Trainings sind nicht betroffen.</p>
        <div class="ses-choices">
          <button type="button" class="btn btn--primary btn--block btn--session" data-act="broken-discard">Verwerfen</button>
          <button type="button" class="btn btn--outline btn--block btn--session" data-act="broken-home">Zu Heute</button>
        </div>
      </section>`);
    setCta(false);
    armGuard();
    onChange = () => {};
    actions = {
      'broken-discard': () => {
        // droppedActiveSession is shown and reset by app.js (WP-1) – only acknowledge it locally
        brokenAck = true;
        if (active) store.update((d) => { d.state.activeSession = null; });
        H.toast('Verworfen', { icon: '🗑', kind: '' });
        boot();
      },
      'broken-home': () => navigate('/heute'),
    };
  }

  /** P2-2: ?workout=<unknown id> */
  function renderNotFound(id) {
    paint(root, html`<section class="card"><div class="empty"><div class="empty__art" aria-hidden="true" style="font-size:44px">🔎</div>
      <h2 class="empty__title">Kein Training gefunden</h2>
      <p class="empty__text">Das Workout „${id}“ gibt es nicht (mehr) – vielleicht wurde ein eigenes Workout gelöscht. Wähle im Plan ein anderes.</p>
      <a class="btn btn--primary" href="#/plan">Zum Plan</a> <a class="btn btn--outline" href="#/heute">Zu Heute</a></div></section>`);
    setCta(false);
  }

  /** Resume the stored active session (dead time excluded; > 12 h untouched → ask first). */
  async function resume(s) {
    session = s;
    saved = true;
    const info = H.resumeInfo(session);
    if (info.stale) {
      paintWaiting();
      const name = titleOf(session).title;
      const v = await H.openDialog(String(html`
        <h2 class="modal__title">„${name}“ ist noch offen</h2>
        <p class="muted">Zuletzt trainiert: ${fmtWhen(info.stopMs)}. Die Zeit dazwischen zählt nicht als Trainingszeit.</p>
        <div class="modal__actions">
          <button type="button" class="btn btn--primary btn--block btn--session" data-value="resume">Fortsetzen</button>
          <button type="button" class="btn btn--outline btn--block btn--session" data-value="finish">Jetzt abschließen</button>
          <button type="button" class="btn btn--danger btn--block" data-value="discard">Verwerfen</button>
        </div>`), { className: 'modal modal--center ses-dlg' });
      if (disposed) return;
      if (v === 'finish') {
        flushRowTimer(info.stopMs);
        session.pausedAt = new Date(info.stopMs).toISOString();
        finish(new Date(info.stopMs));
        return;
      }
      if (v === 'discard') {
        leaving = true;
        session = null;
        saved = false;
        store.update((d) => { d.state.activeSession = null; });
        H.toast('Training verworfen', { icon: '🗑', kind: '' });
        navigate('/heute');
        return;
      }
    }
    H.applyResume(session);
    persist();
    if (['exercise', 'post', 'row', 'rowlog', 'finisher'].includes(session.cursor?.step)) {
      setTimeout(() => { if (!disposed && !leaving) H.toast('Willkommen zurück, hier geht’s weiter', { kind: '' }); }, 300);
    }
    show();
  }

  /** Plan a new session for `workout` and show the start screen (not stored before „Los geht’s“). */
  function startNew(workout) {
    const data = store.get();
    if (!workout) {
      paint(root, html`<section class="card"><div class="empty"><h2 class="empty__title">Kein Training gefunden</h2><p class="empty__text">Für die aktuelle Phase ist kein Workout hinterlegt.</p><a class="btn btn--primary" href="#/plan">Zum Plan</a> <a class="btn btn--outline" href="#/heute">Zu Heute</a></div></section>`);
      return;
    }
    const kind = workoutKind(workout);
    // Taper (§5.2) only concerns the strength-type prehab sessions; rowing stays as planned up to the OP day.
    const taper = kind !== 'cardio' && taperActive(data.settings.surgeryDate, todayISO());
    // v4: rowing warm-up per settings.rowWarmupDefault (toggle on the start screen); the finisher is always asked
    // after the strength part (renderFinisherOffer), never planned up front.
    const plan = buildSessionPlan(workout, data.state, content, { taper, history: data.sessions, settings: data.settings, rowFinisher: false });
    plan.kind = kind;
    plan.workoutName = workout.name;
    plan.pausedMs = 0;
    if (!plan.exercises.length) {
      const rower = ownsRowingMachine(data.settings);
      const postop = (content.phases.find((p) => p.id === data.state.phaseId) ?? phaseOf(plan))?.kind === 'postop';
      paint(root, html`<section class="card"><div class="empty"><div class="empty__art" aria-hidden="true" style="font-size:44px">${kind === 'cardio' ? '🚣' : '🩺'}</div>
        <h2 class="empty__title">${kind === 'cardio' && postop ? 'Rudern ist gerade gesperrt' : kind === 'cardio' && !rower ? 'Rudergerät nicht abgehakt' : 'Keine Übungen verfügbar'}</h2>
        <p class="empty__text">${postop ? 'In der Entlastungsphase nach der OP sind diese Übungen nicht freigegeben. Bitte halte dich an das Protokoll deines Teams.' : kind === 'cardio' && !rower ? 'Rudergerät in Ausrüstung abhaken, dann kannst du diese Einheit starten.' : 'Alle Übungen dieses Workouts sind deaktiviert, für deine Phase noch nicht freigegeben oder brauchen Ausrüstung, die du nicht abgehakt hast.'}</p>
        ${kind === 'cardio' && !rower && !postop ? html`<a class="btn btn--accent" href="#/ausruestung">Zu Meine Ausrüstung</a> ` : ''}<a class="btn btn--primary" href="#/heute">Zu Heute</a></div></section>`);
      return;
    }
    session = plan;
    saved = false;
    show();
  }

  let brokenAck = false;
  async function boot() {
    const data = store.get();
    const active = data.state.activeSession;
    const dropped = brokenAck ? null : data.state.droppedActiveSession;
    if ((active && !H.validActiveSession(active, content)) || (!active && dropped)) { renderBroken(active, dropped); return; }
    const wanted = query.workout ? getWorkout(query.workout, content, data.state) : null;
    if (active) {
      if (wanted && query.workout !== active.workoutId) {
        // P1-3: another workout was opened while a session is still active → ask, never resume silently
        paintWaiting();
        const oldName = titleOf(active).title;
        const v = await H.openDialog(String(html`
          <h2 class="modal__title">Du hast noch „${oldName}“ offen.</h2>
          <p class="muted">Du kannst dort weitermachen oder es verwerfen und „${wanted.name}“ starten.</p>
          <div class="modal__actions">
            <button type="button" class="btn btn--primary btn--block btn--session" data-value="keep">Weiter mit ${oldName}</button>
            <button type="button" class="btn btn--outline btn--block btn--session" data-value="discard">Verwerfen &amp; ${wanted.name} starten</button>
          </div>`), { className: 'modal modal--center ses-dlg' });
        if (disposed) return;
        if (v === 'discard') {
          store.update((d) => { d.state.activeSession = null; });
          startNew(wanted);
          return;
        }
        try { history.replaceState(null, '', '#/session'); } catch { /* ignore */ }
      }
      await resume(clone(active));
      return;
    }
    if (query.workout && !wanted) { renderNotFound(query.workout); return; }
    startNew(wanted || nextWorkout(data.state, content.phases, content.workouts));
  }

  if (query.summary) {
    renderSummary(query.summary, false);
    return cleanup;
  }
  boot();
  return cleanup;
}
