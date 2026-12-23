// <pt-pain-scale value label min max kind="pain|rpe" green-max yellow-max> – event change {value}.
// See docs/SPEC.md §7.5 and §22.4. Accessible radiogroup (roving tabindex, arrows/Home/End).
// pain: three rows Gut / Vorsicht / Zu viel, each with shape + word (never colour alone).
// rpe: three answers locker / fordernd / zu schwer, stored as 5 / 7 / 9 so that the level logic (≤ 6, 7–8, ≥ 9) and old
// data stay valid; a stored 1–10 value shows as the answer whose band it falls into.
import { escape } from '../render.js';
import { shapeSvg } from './shapes.js';
import { EFFORTS, effortOf } from '../logic/effort.js';

const Base = globalThis.HTMLElement ?? class {};

/** Color class for a pain value (default thresholds). */
export function painClass(v, greenMax = 2, yellowMax = 5) {
  if (v == null) return '';
  return v <= greenMax ? 'is-green' : v <= yellowMax ? 'is-yellow' : 'is-red';
}

/** German word for a pain value 0–10. */
export function painWord(v) {
  if (v == null) return '';
  if (v === 0) return 'kein Schmerz';
  if (v <= 2) return 'leicht';
  if (v <= 5) return 'mäßig';
  if (v <= 7) return 'stark';
  return 'sehr stark';
}

let uid = 0;

export class PtPainScale extends Base {
  static get observedAttributes() { return ['value', 'label', 'min', 'max', 'kind', 'green-max', 'yellow-max']; }

  get value() {
    const v = this.getAttribute('value');
    return v === null || v === '' ? null : Number(v);
  }
  set value(v) {
    if (v === null || v === undefined || v === '') this.removeAttribute('value');
    else this.setAttribute('value', String(v));
  }

  connectedCallback() {
    this._render();
    if (this._bound) return;
    this._bound = true;
    this.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement} */ (e.target).closest?.('button[data-v]');
      if (!b || !this.contains(b)) return;
      this._select(Number(b.dataset.v), true);
    });
    this.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      let v = this.value;
      if (e.key === 'Home') v = this._values()[0];
      else if (e.key === 'End') v = this._values().at(-1);
      else {
        const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        const vals = this._values();
        const i = vals.indexOf(this._shown(v));
        v = v == null ? vals.at(d > 0 ? 0 : -1) : vals[Math.max(0, Math.min(vals.length - 1, i + d))];
      }
      this._select(v, true);
    });
  }

  attributeChangedCallback(name) {
    if (!this.isConnected || !this._built) return;
    if (name === 'value') this._sync();
    else this._render();
  }

  _range() {
    const kind = this.getAttribute('kind') === 'rpe' ? 'rpe' : 'pain';
    const min = Number(this.getAttribute('min') ?? (kind === 'rpe' ? 1 : 0));
    const max = Number(this.getAttribute('max') ?? 10);
    const greenMax = Number(this.getAttribute('green-max') ?? 2);
    const yellowMax = Number(this.getAttribute('yellow-max') ?? 5);
    return { min, max, kind, greenMax, yellowMax };
  }

  /** Selectable values in order. */
  _values() {
    const { min, max, kind } = this._range();
    return kind === 'rpe' ? EFFORTS.map((e) => e.value) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
  }

  /** The button value that stands for a stored value (rpe: its band). */
  _shown(v) { return v != null && this._range().kind === 'rpe' ? effortOf(v).value : v; }

  _word(v) { return this._range().kind === 'rpe' ? effortOf(v).label : painWord(v); }

  _select(v, focus = false) {
    const changed = v !== this.value;
    this.value = v;
    this._sync();
    if (focus) /** @type {HTMLElement|null} */ (this.querySelector(`button[data-v="${v}"]`))?.focus();
    if (changed) this.dispatchEvent(new CustomEvent('change', { detail: { value: v }, bubbles: true }));
  }

  _sync() {
    const cur = this._shown(this.value);
    const first = this._values()[0];
    for (const b of this.querySelectorAll('button[data-v]')) {
      const v = Number(/** @type {HTMLElement} */ (b).dataset.v);
      const sel = v === cur;
      b.setAttribute('aria-checked', String(sel));
      b.setAttribute('tabindex', sel || (cur == null && v === first) ? '0' : '-1');
    }
  }

  _render() {
    const { min, max, kind, greenMax, yellowMax } = this._range();
    const label = this.getAttribute('label') || (kind === 'rpe' ? 'Wie anstrengend war es?' : 'Schmerz');
    const id = this._id || (this._id = `pps-${++uid}`);
    const btn = (v, text, cls = '') => `<button type="button" role="radio" class="pain-scale__btn ${cls}" data-v="${v}" aria-checked="false" tabindex="-1" aria-label="${kind === 'rpe' ? escape(text) : `${v}, ${escape(this._word(v))}`}">${escape(text)}</button>`;
    let body;
    if (kind === 'rpe') body = EFFORTS.map((e) => btn(e.value, e.label)).join('');
    else {
      const rows = [['ok', 'Gut', min, greenMax], ['warn', 'Vorsicht', greenMax + 1, yellowMax], ['stop', 'Zu viel', yellowMax + 1, max]];
      body = rows.filter(([, , a, b]) => b >= a).map(([shape, word, a, b]) => `<div class="pain-scale__row pain-scale__row--${shape}" role="presentation"><span class="pain-scale__word">${shapeSvg(shape)}${word}</span>${
        Array.from({ length: b - a + 1 }, (_, i) => btn(a + i, String(a + i), painClass(a + i, greenMax, yellowMax))).join('')}</div>`).join('');
    }
    this.innerHTML = `<div class="pain-scale pain-scale--${kind}">
  <div class="pain-scale__label" id="${id}-l">${escape(label)}</div>
  <div class="pain-scale__buttons" role="radiogroup" aria-labelledby="${id}-l">${body}</div>
</div>`;
    this._built = true;
    this._sync();
  }
}

if (globalThis.customElements && !customElements.get('pt-pain-scale')) customElements.define('pt-pain-scale', PtPainScale);
