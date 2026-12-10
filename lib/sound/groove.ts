// The currents groove: an original 125 bpm psychedelic loop, written as
// pure data and timing math so the engine's scheduler stays small and the
// arithmetic is testable without an AudioContext. Sixteen bars of four
// chords, with the drums, bass and arpeggio varying across the bars so the
// loop does not feel like four bars on repeat.

export const BPM = 125;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = 16;
export const LOOP_BARS = 16;
export const LOOP_STEPS = LOOP_BARS * STEPS_PER_BAR;

/** Seconds per sixteenth note. */
export const stepSeconds = (bpm = BPM) => 60 / bpm / STEPS_PER_BEAT;

/** Context time at which `step` (counted from the loop start) sounds. */
export const stepTime = (start: number, step: number, bpm = BPM) =>
  start + step * stepSeconds(bpm);

/** Beats elapsed since `start` at context time `time` (negative before it). */
export const beatAt = (start: number, time: number, bpm = BPM) =>
  ((time - start) * bpm) / 60;

/** A step that is late by up to this much still plays (now, slightly late). */
export const LATE_GRACE_S = 0.03;

/**
 * The run of steps a scheduler tick should place: [first, end). `next` is the
 * first step not yet scheduled; steps more than LATE_GRACE_S in the past are
 * skipped (a throttled timer must not dump a backlog at once); `end` is the
 * first step at or after `horizon`.
 */
export function stepsToSchedule(
  start: number,
  next: number,
  now: number,
  horizon: number,
  bpm = BPM,
): { first: number; end: number } {
  const d = stepSeconds(bpm);
  const due = Math.ceil((now - LATE_GRACE_S - start) / d - 1e-9);
  const first = Math.max(next, due);
  const end = Math.max(first, Math.ceil((horizon - start) / d - 1e-9));
  return { first, end };
}

/** MIDI note → Hz. */
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * One chord per bar, cycling every four bars: Am9, Fmaj7, Dm9, Esus4.
 * `root` is the bass note (octave 2), `pad` the four voiced pad notes.
 */
export const CHORDS: readonly { root: number; pad: readonly number[] }[] = [
  { root: 45, pad: [60, 64, 67, 71] },
  { root: 41, pad: [57, 60, 64, 69] },
  { root: 38, pad: [57, 60, 64, 65] },
  { root: 40, pad: [57, 59, 62, 64] },
];

export const chordAt = (step: number) =>
  CHORDS[Math.floor(wrap(step) / STEPS_PER_BAR) % CHORDS.length]!;

const wrap = (step: number) => ((step % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;

/** Bass per sixteenth: semitones above the chord root, or null for a rest. */
// prettier-ignore
const BASS: readonly (number | null)[] = [
  0, null, null, 0, null, null, 12, null,
  null, null, 7, null, null, 10, 12, null,
];
/** The turnaround bar walks down into the next chord instead. */
// prettier-ignore
const BASS_TURN: readonly (number | null)[] = [
  0, null, null, 0, null, null, 12, null,
  7, null, 5, null, 3, null, 2, null,
];
/** Length of each bass note in steps (held until the next note, max 3). */
const noteLength = (row: readonly (number | null)[], s: number) => {
  let n = 1;
  while (n < 3 && s + n < row.length && row[s + n] === null) n += 1;
  return n;
};

/** Bass note (MIDI) starting at this step, or -1. */
export function bassAt(step: number): number {
  const s = wrap(step);
  const bar = Math.floor(s / STEPS_PER_BAR);
  const row = bar % 4 === 3 ? BASS_TURN : BASS;
  const off = row[s % STEPS_PER_BAR];
  return off === null || off === undefined ? -1 : chordAt(s).root + off;
}

/** How many steps the bass note at `step` holds (1..3). */
export function bassLength(step: number): number {
  const s = wrap(step);
  const bar = Math.floor(s / STEPS_PER_BAR);
  return noteLength(bar % 4 === 3 ? BASS_TURN : BASS, s % STEPS_PER_BAR);
}

/** Four on the floor, except the very last beat of the loop (a breath). */
export function kickAt(step: number): boolean {
  const s = wrap(step);
  return s % STEPS_PER_BEAT === 0 && s !== LOOP_STEPS - 4;
}

/**
 * Hi-hat velocity (0 = none): offbeat eighths always; quiet sixteenth ghost
 * notes in the second half of the loop; an open hat ending every fourth bar.
 */
export function hatAt(step: number): { level: number; open: boolean } | null {
  const s = wrap(step);
  const inBar = s % STEPS_PER_BAR;
  const bar = Math.floor(s / STEPS_PER_BAR);
  if (inBar === 14 && bar % 4 === 3) return OPEN_HAT;
  if (s % STEPS_PER_BEAT === 2) return HAT;
  if (bar >= 8 && s % 2 === 1) return GHOST_HAT;
  return null;
}
const HAT = { level: 0.55, open: false } as const;
const GHOST_HAT = { level: 0.18, open: false } as const;
const OPEN_HAT = { level: 0.5, open: true } as const;

/** Clap on beats two and four, after a four-bar intro. */
export function clapAt(step: number): boolean {
  const s = wrap(step);
  return s >= 4 * STEPS_PER_BAR && s % 8 === 4;
}

/** Arpeggio order through the chord (indices into pad, +12 when ≥ 4). */
const ARP = [0, 2, 1, 3, 4, 3, 2, 5, 0, 2, 1, 3, 6, 5, 3, 2];

/** Arpeggio note (MIDI) at this step, or -1; plays in bars 5-8 and 13-16. */
export function arpAt(step: number): number {
  const s = wrap(step);
  const bar = Math.floor(s / STEPS_PER_BAR);
  if (bar % 8 < 4) return -1;
  const k = ARP[s % ARP.length]!;
  const pad = chordAt(s).pad;
  return pad[k % pad.length]! + 12 * (1 + Math.floor(k / pad.length));
}
