// Body weight for the kcal estimate (settings page „Training und Plan“, SPEC §12.2, §23.7). Weight and health data are tracked elsewhere.
import { MET, DEFAULT_WEIGHT_KG } from '../logic/energy.js';

export const WEIGHT_MIN = 30;
export const WEIGHT_MAX = 300;

/** Parse a German/English decimal ("82,5") → number|null (NaN when not a number). */
export function parseNum(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Validate the body weight input. Empty → null (allowed, kcal then use 80 kg).
 * @param {any} input
 * @returns {{ok: boolean, weightKg: number|null, error: string|null}}
 */
export function validateWeight(input) {
  const n = parseNum(input);
  if (n == null) return { ok: true, weightKg: null, error: null };
  if (Number.isNaN(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) return { ok: false, weightKg: null, error: `Bitte ${WEIGHT_MIN}–${WEIGHT_MAX} kg.` };
  return { ok: true, weightKg: Math.round(n * 10) / 10, error: null };
}

/** Rough kcal examples for the hint („Schätzung“): 30 min strength, 20 min rowing. */
export function kcalExamples(weightKg) {
  const kg = typeof weightKg === 'number' ? weightKg : DEFAULT_WEIGHT_KG;
  return { strength30: Math.round(MET.strength * kg * 0.5), rowing20: Math.round((MET.rowModerate * kg) / 3) };
}
