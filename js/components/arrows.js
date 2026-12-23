// The week as an end of arrows on the target (SPEC §23.3). Pure string builders; colours are the World Archery ring
// colours plus gold (strength) and blue (rowing). Never more than 12 arrows are drawn, the number says the rest.

const RINGS = ['white', 'white', 'black', 'black', 'blue', 'blue', 'red', 'red', 'gold', 'gold'];
/** Arrow tips relative to the centre (radius 176), a loose group in the gold and red on the visible left side. */
const TIPS = [[-8, 8], [-34, -16], [14, -30], [-24, 34], [8, 42], [-56, 12], [-44, -46], [36, 6], [-10, -62], [-66, -20], [-50, 52], [26, -58]];

/** One arrow stuck in the target; seen from the shooter, nock towards the upper left. */
function shotArrow([x, y], kind, i) {
  const turn = [0, -7, 9, 5, -11, 12, -4, 7, -9, 3, 10, -6][i % 12];
  return `<g class="wt-arrow wt-arrow--${kind}" style="--i:${i}" transform="translate(${x} ${y}) rotate(${22 + turn})">
    <path d="M1 3-54 54" class="wt-shade" transform="rotate(${-22 - turn})"/>
    <path d="M0 0h-74" class="wt-shaft"/><path d="M-6-1h-66" class="wt-shine"/>
    <path d="M-38-2-48-15-66-13-70-2zM-38 2-48 15-66 13-70 2z" class="wt-vane"/>
    <path d="M-73 0h-8" class="wt-nock"/></g>`;
}

/** @param {{strength: number, cardio: number}} done units of this week */
export function weekTargetSvg({ strength = 0, cardio = 0 } = {}) {
  let s = '<svg class="wt" viewBox="-178 -178 356 356" aria-hidden="true" focusable="false">';
  RINGS.forEach((c, i) => { s += `<circle r="${(176 * (10 - i)) / 10}" class="wt-ring wt-ring--${c}"/>`; });
  s += '<circle r="8.8" class="wt-x"/>';
  const kinds = [];
  for (let i = 0; i < Math.max(strength, cardio); i++) { if (i < strength) kinds.push('strength'); if (i < cardio) kinds.push('cardio'); }
  return `${s}${kinds.slice(0, 12).map((k, i) => shotArrow(TIPS[i], k, i)).join('')}</svg>`;
}

/** After the operation: six calm rings, one per week, no arrows. @param {number} weeks finished weeks 0–6 */
export function restTargetSvg(weeks = 0) {
  let s = '<svg class="wt wt--rest" viewBox="-178 -178 356 356" aria-hidden="true" focusable="false">';
  for (let i = 0; i < 6; i++) s += `<circle r="${174 - i * 27}" class="wt-week${i < weeks ? ' is-done' : ''}"/>`;
  return `${s}</svg>`;
}

const OPEN = '<path d="M12 7V68" class="ar-shaft"/><path d="M10 8 3 14v12l7 12zM14 8l7 6v12l-7 12z" class="ar-vane"/><path d="M12 1v6" class="ar-nock"/><path d="M10 67h4L12 75z" class="ar-tip"/>';
const GONE = '<path d="M12 4V66M10.5 8 4 13v12l6.5 11zM13.5 8 20 13v12l-6.5 11z" class="ar-gone"/>';
/** Arrow in the quiver: still there (coloured) or already shot (outline). */
export const arrowSvg = (kind, shot) => `<svg class="ar ar--${kind}${shot ? ' is-shot' : ''}" viewBox="0 0 24 76" aria-hidden="true" focusable="false">${shot ? GONE : OPEN}</svg>`;
