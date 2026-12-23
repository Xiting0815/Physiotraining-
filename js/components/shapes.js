// Traffic-light shapes: always shape + word, never colour alone (SPEC §22.1).
// ok = filled circle, warn = outlined triangle, stop = octagon with a bar. Inherit currentColor.
const SHAPES = {
  ok: '<circle cx="12" cy="12" r="9" fill="currentColor"/>',
  warn: '<path d="M12 4 21.5 20.5h-19z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>',
  stop: '<path d="M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8z" fill="currentColor"/><path d="M7.5 12h9" stroke="var(--shape-cut,var(--surface))" stroke-width="2.8" stroke-linecap="round"/>',
};
/** @param {'ok'|'warn'|'stop'} kind @param {number} [size] */
export const shapeSvg = (kind, size = 20) => `<svg class="shape shape--${kind}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${SHAPES[kind] || SHAPES.ok}</svg>`;
/** Shape for a light of logic/traffic-light.js. */
export const shapeForLight = (light) => (light === 'green' ? 'ok' : light === 'yellow' ? 'warn' : 'stop');
