// Which side is trained: LINKS / RECHTS on the screen and in the voice. PURE. See docs/SPEC.md §21.5.
//
// Single source for the running set (pt-timer), the session header, the chips and the cue plan. The order follows
// the exercise text ("Erst rechts, dann links" → right first); without a side in the text it is left, then right.

/** What the side refers to, for the spoken words: „Linkes Bein“, „Linker Arm“, „Linke Seite“, „Nach links“. */
const SAY = {
  leg: { left: 'Linkes Bein', right: 'Rechtes Bein' },
  arm: { left: 'Linker Arm', right: 'Rechter Arm' },
  side: { left: 'Linke Seite', right: 'Rechte Seite' },
  direction: { left: 'Nach links', right: 'Nach rechts' },
};
const NAME = { left: 'Links', right: 'Rechts' };

/** Body part where the block default (knee = leg, archery = arm, others = side) does not fit. */
const PART = {
  leg: ['knee-pendulum', 'leg-swing-front', 'leg-swing-side', 'ankle-circles-seated', 'calf-stretch-wall', 'hamstring-stretch-seated', 'hamstring-stretch-band',
    'hip-flexor-stretch-standing', 'hip-flexor-stretch-supine', 'figure-4-stretch-supine', 'prone-quad-lengthening-band'],
  arm: ['doorway-pec-stretch', 'cross-body-shoulder-stretch', 'forearm-flexor-stretch', 'lat-side-stretch'],
  side: ['side-plank-elevated', 'pallof-press', 'sling-pallof-press'],
  direction: ['lateral-band-walk', 'side-bend-low', 'neck-side-stretch', 'neck-stretch-low'],
};
/** Per-side exercises whose text starts with the right side. */
const RIGHT_FIRST = new Set(['lateral-band-walk', 'standing-hip-abduction', 'standing-hip-extension', 'er-towel', 'er-90-90', 'sidelying-er', 'single-arm-high-row',
  'sling-single-arm-row', 'figure-4-stretch-supine', 'lat-side-stretch', 'neck-side-stretch', 'cross-body-shoulder-stretch', 'side-bend-low']);

/** @param {any} exercise @returns {'leg'|'arm'|'side'|'direction'} */
export function sidePart(exercise) {
  for (const [part, ids] of Object.entries(PART)) if (ids.includes(exercise?.id)) return /** @type {any} */ (part);
  return exercise?.block === 'knee' ? 'leg' : exercise?.block === 'archery' ? 'arm' : 'side';
}

/**
 * The sides of one set, in training order: [] (both sides together), one or two entries.
 * A two-sided exercise can have one-sided levels („Einbeinig links · 3 × 8“).
 * @param {any} exercise @param {number} [level] 0-based
 * @returns {{key: 'left'|'right', label: string, big: string, say: string}[]}
 *   `label` „Links“, `big` „LINKS“ (running set), `say` „Linkes Bein“
 */
export function sidesFor(exercise, level = 0) {
  const s = exercise?.side;
  let keys = [];
  if (s === 'left' || s === 'right') keys = [s];
  else if (s === 'perSide') keys = RIGHT_FIRST.has(exercise.id) ? ['right', 'left'] : ['left', 'right'];
  else {
    const m = /^einbeinig (links|rechts)/i.exec(exercise?.levels?.[level]?.label ?? '');
    if (m) keys = [m[1].toLowerCase() === 'links' ? 'left' : 'right'];
  }
  const part = sidePart(exercise);
  return keys.map((key) => ({ key, label: NAME[key], big: NAME[key].toUpperCase(), say: SAY[part][key] }));
}

/** Header chip and detail chip: { short: 'Links' | 'je Seite' | …, long: 'Erst links, dann rechts' | … } or null. */
export function sideLabels(exercise, level = 0) {
  if (exercise?.side === 'alternate') return { short: 'abwechselnd', long: 'Abwechselnd' };
  const sides = sidesFor(exercise, level);
  if (!sides.length) return null;
  if (sides.length === 2) return { short: 'je Seite', long: `Erst ${sides[0].label.toLowerCase()}, dann ${sides[1].label.toLowerCase()}` };
  const op = sides[0].key === 'left' && sidePart(exercise) === 'leg';
  return { short: sides[0].label, long: `${sides[0].label}${op ? ' (OP-Seite)' : ''}` };
}

/** „Seite wechseln“ + new side → „Seite wechseln, rechts“. */
export const switchSay = (word, side) => (side ? `${word}, ${side.label.toLowerCase()}` : word);
