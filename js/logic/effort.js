// Three-step effort question. PURE. The stored number stays on the RPE scale 1–10 (SPEC §22.4), so the level logic of
// traffic-light.js (≤ 6 easy, 7–8 hold, ≥ 9 too hard), energy and load estimates and old sessions keep working.
export const EFFORTS = /** @type {const} */ ([
  { key: 'easy', label: 'locker', value: 5 },
  { key: 'firm', label: 'fordernd', value: 7 },
  { key: 'hard', label: 'zu schwer', value: 9 },
]);
/** Band of a stored RPE value 1–10; null when nothing is stored. */
export function effortOf(rpe) {
  if (typeof rpe !== 'number' || !Number.isFinite(rpe)) return null;
  return rpe <= 6 ? EFFORTS[0] : rpe <= 8 ? EFFORTS[1] : EFFORTS[2];
}
