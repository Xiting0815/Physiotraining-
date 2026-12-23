// What the big training screen shows for one moment of the set timer (docs/SPEC.md §22.2). PURE.
const HOLD_MOVE_MS = 700; // time to move into / out of a hold

const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2);
const unit = (n, one, many) => (n === 1 ? one : many);
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Pose 0 (start) … 1 (end) for the figure; null = it runs its own animation (timed movement, breathing, balancing).
 * @param {{kind: string, ms: number}|null} phase @param {number} u progress of the phase 0…1
 * @param {{free?: boolean, still?: boolean}} [o] `free`: movement inside the hold; `still`: reduced motion → jump
 */
export function poseAt(phase, u, { free = false, still = false } = {}) {
  if (!phase) return 0;
  const t = Math.max(0, Math.min(1, u));
  const into = still ? 1 : ease(Math.min(1, (t * phase.ms) / HOLD_MOVE_MS));
  switch (phase.kind) {
    case 'con': return still ? 1 : ease(t);
    case 'iso': return 1;
    case 'ecc': return still ? 0 : 1 - ease(t);
    case 'hold': return free ? null : into;
    case 'pause': return free ? null : 1 - into;
    case 'work': case 'inhale': case 'bhold': case 'exhale': return null;
    default: return 0;
  }
}

/**
 * Big readout: cue word, main number and what stands beside it.
 * @param {any} phase timer phase @param {number} remainingMs
 * @returns {{cue: string, num: string, of: string, part: string, tone: 'work'|'calm'}}
 */
export function readout(phase, remainingMs) {
  if (!phase) return { cue: '', num: '0', of: '', part: '', tone: 'calm' };
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  const tone = ['prep', 'pause', 'rest', 'setrest'].includes(phase.kind) ? 'calm' : 'work';
  if (['con', 'iso', 'ecc'].includes(phase.kind)) return { cue: phase.label, num: String(phase.rep), of: `von ${phase.totalReps}`, part: '', tone };
  const many = phase.totalReps > 1;
  const name = ['inhale', 'bhold', 'exhale'].includes(phase.kind) ? 'Runde' : phase.kind === 'work' ? 'Teil' : 'Wdh.';
  return {
    cue: phase.label,
    num: sec >= 100 ? clock(sec) : String(sec),
    of: sec >= 100 ? '' : unit(sec, 'Sekunde', 'Sekunden'),
    part: many && phase.kind !== 'prep' ? `${name} ${phase.rep} von ${phase.totalReps}` : '',
    tone,
  };
}

/** Share of the set that is done (0…1), without the „Bereit machen“ lead-in. */
export function setProgress(phases, elapsedMs) {
  const lead = phases[0]?.kind === 'prep' ? phases[0].ms : 0;
  const total = phases.reduce((a, p) => a + p.ms, 0) - lead;
  return total > 0 ? Math.max(0, Math.min(1, (elapsedMs - lead) / total)) : 0;
}

/** The other side that follows in this set (key) or null. */
export function sideAfter(phases, index) {
  const cur = phases[index]?.side;
  if (!cur) return null;
  return phases.slice(index + 1).find((p) => p.side && p.side !== cur)?.side ?? null;
}
