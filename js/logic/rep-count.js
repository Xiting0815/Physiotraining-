// The coach counts: which words are spoken at the start of a repetition. PURE. See docs/SPEC.md §21.7.
const ONES = ['', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** 1 → „eins“, 27 → „siebenundzwanzig“ (1–99, else digits). */
export function numberWord(n) {
  if (!Number.isInteger(n) || n < 1 || n > 99) return String(n);
  if (n < 20) return ONES[n];
  const one = n % 10;
  return `${one ? `${one === 1 ? 'ein' : ONES[one]}und` : ''}${TENS[Math.floor(n / 10)]}`;
}

/** Estimated speaking time in ms (deliberately generous: a cue must never run into the next one). */
export const speakMs = (text, rate = 1.05) => (100 + String(text).length * 62 + (String(text).match(/[,.]/g) || []).length * 350) / (rate || 1);

/**
 * Cue at the start of repetition `n`: the movement word stays first and on time, the number follows („Hoch, eins“).
 * When both do not fit into the phase, only the number is spoken – it marks the start just as well and the banner
 * still shows the movement. A number too long for the phase shrinks to its last digit („sieben“ for 27).
 * @param {{n: number, word: string, seconds: number, rate?: number}} o
 */
export function repStartSay({ n, word, seconds, rate }) {
  const fits = (t) => speakMs(t, rate) <= seconds * 1000;
  const num = numberWord(n);
  const both = word ? `${word}, ${num}` : cap(num);
  if (fits(both)) return both;
  if (n > 20 && n % 10 && !fits(num)) return cap(ONES[n % 10]);
  return cap(num);
}
