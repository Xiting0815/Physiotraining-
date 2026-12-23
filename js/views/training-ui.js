// Big training screens (docs/SPEC.md §22.2): markup of the modes Vorbereiten / Läuft / Pause and their painters.
// Pure markup plus two small DOM helpers (runPainter, countdown); all decisions stay in views/session.js.
import { html, raw } from '../render.js';
import { poseAt, readout, setProgress, sideAfter } from '../logic/stage-sync.js';

const svg = (d, fill = false) => `<svg viewBox="0 0 24 24" aria-hidden="true" class="${fill ? 'is-fill' : ''}">${d}</svg>`;
export const TR_ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  list: svg('<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>'),
  chev: svg('<path d="M9 5l7 7-7 7"/>'),
  play: svg('<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z"/>', true),
  pause: svg('<rect x="5" y="4" width="5.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="5.5" height="16" rx="1.5"/>', true),
  skip: svg('<path d="M4 5v14a1 1 0 0 0 1.5.86l11-7a1 1 0 0 0 0-1.72l-11-7A1 1 0 0 0 4 5zM18.5 4H21v16h-2.5z"/>', true),
  check: svg('<path d="M4.5 12.5l5 5L20 7"/>'),
};
const CTA_ICON = { start: 'play', resume: 'play', pause: 'pause', 'skip-rest': 'skip', next: 'skip', finish: 'check', 'set-done': 'check', 'row-done': 'check', 'fin-yes': 'play', 'fin-no': 'skip' };

/** Content of the one big button. */
export const ctaInner = (st) => html`${CTA_ICON[st.key] ? raw(TR_ICON[CTA_ICON[st.key]]) : ''}<span>${st.label}</span>`;
export const ctaButton = (st, act = 'cta') => html`<button type="button" class="btn btn--primary tr-cta" data-act="${act}" data-cta="${st.key}">${ctaInner(st)}</button>`;

/** „Name (Zusatz)“ → name + smaller addition; size class by length, so long names stay on two lines. */
export function nameParts(name) {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(name || '');
  const main = m ? m[1] : name || '';
  return { main, add: m ? m[2] : '', size: main.length > 30 ? 'is-long' : main.length > 17 ? 'is-mid' : '' };
}
const nameHtml = (name, tag = 'h1') => {
  const n = nameParts(name);
  const inner = html`${n.main}${n.add ? html` <small>${n.add}</small>` : ''}`;
  return tag === 'h1' ? html`<h1 class="tr-name ${n.size}" data-top-ex>${inner}</h1>` : html`<p class="tr-name tr-name--next ${n.size}" data-next-name>${inner}</p>`;
};

export const topBar = (title, { menu = true } = {}) => html`<header class="tr-top">
  <button type="button" class="tr-icon" data-act="menu" aria-label="Pausieren oder abbrechen">${raw(TR_ICON.close)}</button>
  <p class="tr-top__title" data-top-title>${title}</p>
  ${menu ? html`<button type="button" class="tr-icon" data-act="more" aria-label="Optionen und Übersicht">${raw(TR_ICON.list)}</button>` : html`<span></span>`}
</header>`;

const figure = ({ ex, level, band, ghost = false, still = false }) => html`<div class="tr-fig" data-slot="figure"><pt-figure stage ${ghost ? 'ghost' : ''} ${still ? 'static' : ''} exercise-id="${ex.id}" level="${level ?? 0}" ${band ? html`band-id="${band}"` : ''} aria-label="${ex.name}"></pt-figure></div>`;

const doseLine = (dose, cls = 'tr-dose') => html`<p class="${cls}" data-dose-label>${dose.band ? html`<i class="tr-swatch" style="--band:${dose.band.color}" aria-hidden="true"></i>` : ''}${dose.text}</p>`;

/** Vorbereiten */
export const prepMarkup = ({ ex, level, dose, tags, warn, short, steps, chosen }) => html`
  <div class="tr-a">
    ${nameHtml(ex.name)}
    ${doseLine(dose)}
    ${tags.length ? html`<p class="tr-tags" data-tags>${tags.join(' · ')}</p>` : ''}
  </div>
  ${figure({ ex, level, band: dose.band?.id, ghost: true })}
  <div class="tr-b">
    ${warn ? html`<p class="tr-warn">${warn}</p>` : ''}
    <div data-slot="painstop">${chosen || ''}</div>
    <div class="tr-how" data-howto>
      ${short ? html`<p class="tr-short" data-short>${short}</p>` : ''}
      <ol class="tr-steps" data-steps>${steps.map((x) => html`<li>${x}</li>`)}</ol>
    </div>
    <div class="tr-links">
      <button type="button" class="tr-link" data-act="howto">Mehr zur Übung ${raw(TR_ICON.chev)}</button>
      <button type="button" class="tr-link tr-link--muted" data-act="skip">Auslassen</button>
    </div>
    <div class="tr-auto" data-slot="auto" hidden><p class="tr-auto__text" role="status">Startet in <strong data-auto>0</strong> s</p>
      <button type="button" class="tr-link" data-act="not-yet">Noch nicht</button></div>
  </div>`;

const dots = (done, sets) => (sets < 2 ? html`<span class="tr-sets"><span class="tr-setno"><span data-part></span></span></span>` : html`<span class="tr-sets"><span class="tr-dots" aria-hidden="true">${Array.from({ length: Math.min(6, sets) }, (_, i) => html`<i class="${i <= done ? 'is-on' : ''}"></i>`)}</span><span class="tr-setno"><span data-setno>Satz ${Math.min(sets, done + 1)} von ${sets}</span><span data-part></span></span></span>`);

/** Läuft. `manual`: the user counts, no timer. `sides`: labels of the trained sides when nothing times them. */
export const runMarkup = ({ ex, level, dose, done, sets, manual, sides = [] }) => html`
  <div class="tr-a">
    <p class="tr-side" data-side-row hidden><strong data-side></strong><span data-side-next></span></p>
    ${manual && sides.length ? html`<p class="tr-side" data-sides><strong>${sides[0].big}</strong>${sides[1] ? html`<span>danach ${sides[1].big.toLowerCase()}</span>` : ''}</p>` : ''}
  </div>
  ${figure({ ex, level, band: dose.band?.id })}
  <div class="tr-b tr-run">
    <p class="tr-cue" data-cue>${manual ? 'Selbst zählen' : ''}</p>
    <div class="tr-count"><span class="tr-num" data-num>${manual ? dose.num : ''}</span><span class="tr-of" data-of>${manual ? 'Wdh.' : ''}</span>${dots(done, sets)}</div>
    <div class="tr-bar" ${manual ? 'hidden' : ''}><i data-bar></i></div>
  </div>`;

/** Pause (between sets and after the last set of an exercise). `clock` false = waits for the button. */
export const restMarkup = ({ title, clock, question, next, chosen, done = null }) => html`
  <div class="tr-a tr-resthead">
    <div class="tr-resthead__row"><h1 class="tr-resthead__word" data-rest-title>${title}</h1>${clock ? html`<span class="tr-clock" data-clock role="timer" aria-live="off"></span>` : ''}</div>
    ${clock ? html`<div class="tr-bar"><i data-bar></i></div>` : ''}
    <div data-slot="painstop">${chosen || ''}</div>
    ${question || ''}
  </div>
  <div class="tr-b tr-next" data-slot="next">
    ${next ? html`<p class="tr-next__label">${next.label}</p>
      ${nameHtml(next.name, 'p')}
      ${next.dose ? doseLine(next.dose, 'tr-next__dose') : html`<span></span>`}` : ''}
  </div>
  ${next?.ex ? figure({ ex: next.ex, level: next.level, band: next.dose?.band?.id, still: false }) : done ? html`<div class="tr-fig tr-fig--done"><pt-figure stage static exercise-id="${done.ex.id}" level="${done.level ?? 0}" aria-hidden="true"></pt-figure></div>` : ''}`;

/** The one question of a pause. */
export const painQuestion = ({ value, sharp, label = 'Wie weh tut das Knie?', same = null }) => html`<section class="tr-q" data-slot="pain">
    <pt-pain-scale label="${label}" data-f="painDuring" ${value != null ? html`value="${value}"` : ''}></pt-pain-scale>
    <div class="tr-links">
      <button type="button" class="tr-link ses-sharp" data-act="sharp" aria-pressed="${String(!!sharp)}">Stechender Schmerz ${raw(TR_ICON.chev)}</button>
      ${same != null && value == null ? html`<button type="button" class="tr-link" data-act="pain-same" data-v="${same}" data-pain-same>Wie eben: ${same}</button>` : ''}
    </div>
  </section>`;
export const effortQuestion = ({ value }) => html`<section class="tr-q" data-slot="rpe">
    <pt-pain-scale kind="rpe" label="Wie schwer war es?" data-f="rpe" ${value != null ? html`value="${value}"` : ''}></pt-pain-scale>
    <div class="tr-links"><button type="button" class="tr-link" data-act="pain-open">Tut etwas weh? ${raw(TR_ICON.chev)}</button></div>
  </section>`;
export const noQuestion = () => html`<div class="tr-links tr-links--rest"><button type="button" class="tr-link" data-act="pain-open">Tut etwas weh? ${raw(TR_ICON.chev)}</button></div>`;

/* ------------------------------------------------------------------ DOM helpers */

const put = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
const SIDE = { left: 'LINKS', right: 'RECHTS' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Paint the running set from the timer: cue word, number, side, bar and the pose of the figure.
 * @param {HTMLElement} root @param {any} timer pt-timer @param {{free?: boolean}} o
 * @returns {{paint: () => void, stop: () => void}}
 */
export function runPainter(root, timer, { free = false } = {}) {
  const q = (s) => /** @type {HTMLElement|null} */ (root.querySelector(s));
  const el = { cue: q('[data-cue]'), num: q('[data-num]'), of: q('[data-of]'), part: q('[data-part]'), bar: q('[data-bar]'), row: q('[data-side-row]'), side: q('[data-side]'), after: q('[data-side-next]'), fig: /** @type {any} */ (q('pt-figure')) };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cls = (e, name, on) => { if (e && e.classList.contains(name) !== on) e.classList.toggle(name, on); };
  let raf = 0;
  let last = -1e9;
  let bar = -1;
  let state = '';
  const paint = () => {
    const p = timer.position;
    const paused = p.state === 'paused';
    const r = readout(p.phase ?? p.phases.at(-1), p.remainingMs);
    const n = paused ? 0 : r.cue.length;
    put(el.cue, paused ? 'Angehalten' : r.cue);
    cls(el.cue, 'is-mid', n > 10);
    cls(el.cue, 'is-long', n > 13);
    cls(el.cue, 'is-xlong', n > 22);
    const tone = paused ? 'paused' : r.tone;
    if (el.cue && el.cue.dataset.tone !== tone) el.cue.dataset.tone = tone;
    if (state !== p.state) { state = p.state; root.toggleAttribute('data-paused', paused); el.fig?.freeze?.(paused); }
    put(el.num, r.num);
    cls(el.num, 'is-long', r.num.length > 2);
    put(el.of, r.of);
    put(el.part, r.part);
    const done = setProgress(p.phases, p.elapsed);
    // coarse steps with a CSS transition: few writes, still smooth
    if (el.bar && (Math.abs(done - bar) >= 0.01 || done === 1) && done !== bar) { bar = done; el.bar.style.transform = `scaleX(${done.toFixed(3)})`; }
    const side = SIDE[p.phase?.side] || '';
    if (el.row && el.row.hidden === !!side) el.row.hidden = !side;
    put(el.side, side);
    const after = sideAfter(p.phases, p.index);
    put(el.after, side && after ? `danach ${SIDE[after].toLowerCase()}` : '');
    el.fig?.follow?.(poseAt(p.phase, p.u, { free, still }));
  };
  // 25 pictures per second are enough for slow movements and keep an older tablet cool
  const loop = (now = 0) => {
    if (!now || now - last >= 39) { last = now; paint(); }
    raf = timer.running ? requestAnimationFrame(loop) : 0;
  };
  loop();
  return { paint: () => { if (raf) cancelAnimationFrame(raf); loop(); }, stop: () => { if (raf) cancelAnimationFrame(raf); raf = 0; } };
}

/** Remaining time + bar of a pause. */
export function paintClock(root, remainingMs, totalMs) {
  put(root.querySelector('[data-clock]'), mmss(Math.max(0, Math.ceil(remainingMs / 1000))));
  const bar = /** @type {HTMLElement|null} */ (root.querySelector('[data-bar]'));
  if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, totalMs > 0 ? remainingMs / totalMs : 0)).toFixed(3)})`;
}

/**
 * Countdown that waits while `hold()` is true (open sheet, page in the background).
 * @param {number} seconds @param {{onTick?: (leftMs: number) => void, onEnd: () => void, hold?: () => boolean}} o
 */
export function countdown(seconds, { onTick, onEnd, hold = () => false }) {
  let left = seconds * 1000;
  let last = Date.now();
  const id = setInterval(() => {
    const now = Date.now();
    const dt = now - last;
    last = now;
    if (hold() || dt > 3000) return; // the page slept → go on counting from here, never jump
    left -= dt;
    onTick?.(left);
    if (left <= 0) { clearInterval(id); onEnd(); }
  }, 200);
  onTick?.(left);
  return { cancel: () => clearInterval(id), get left() { return left; } };
}
