import type { NoteEvent } from '../types';

/**
 * Hand reach rules: keep every hand's job physically possible.
 *
 * Added in v17 (Dec 2026). Two rules, applied to a song's notes AFTER the difficulty level has
 * picked them and BEFORE the play screen uses them. Saved songs are never changed: the rules run
 * fresh every time a song starts.
 *
 *  1. Held notes (all levels): if a hand has to start a new note too far from a note it is still
 *     holding, the held note ends at that moment ("let go, then move"). No notes are dropped or
 *     moved. Why: audio-converted songs often give notes very long lengths (the pedal ringing),
 *     so a falling bar said "keep holding" while the same hand's next note was far away, up to
 *     53 keys apart on Easy. Measured on the 125 library songs: about 7% of Easy/Medium notes.
 *
 *  2. Wide chords (in practice Hard and Expert, because Easy and Medium never give one hand two
 *     notes at once): when one hand's notes that start together span too wide, keep the most important one (top note for the right hand, which is usually
 *     the tune; bottom note for the left hand, the bass) plus any others within reach of it. The
 *     rest become backing notes: the player doesn't play them, but "Fill In Extra Notes" still does.
 *
 * Release rules (added in v17 too), applied FIRST. They decide when a finger can let go, so a
 * falling bar shows a realistic hold:
 *  A. Pedal: if the sustain pedal is down when the same hand starts its next note, the earlier
 *     note's bar ends there (the pedal keeps it ringing; the finger is free). Songs carry their
 *     pedal from the file (MIDI CC 64). The audio converter writes it; most downloaded MIDIs don't.
 *     Measured on the 58 pedal songs: 34% of notes rang on into the same hand's next note, and the
 *     pedal explained 86% of those (50% ended exactly at a pedal lift, 36% had the pedal down).
 *  B. One note at a time: when a hand never plays two notes at once in this chart (Easy and
 *     Medium always), each of its notes ends when that hand's next note starts. In a single line
 *     you let go as the next note comes.
 * Anything else keeps its written length (likely a real finger hold), subject only to the reach
 * rules below. The SOUND is not shortened: a shortened note keeps its full length in
 * soundDuration, which Listen and "Fill In Extra Notes" use.
 *
 * "Too far" (in semitones between the lowest and highest key, so 12 = an octave, 13 keys):
 *   - everyone: more than an octave (no adult hand holds one note and plays another that far away)
 *   - Little Hands players: more than a 5th (C up to G: 5 white keys, 8 keys counting black)
 *
 * With the everyone limit, rule 2 only touched 3 chords in the whole library (all Expert); with the
 * Little Hands limit it trims about 6% of Hard notes and 14% of Expert notes.
 *
 * TO UNDO (e.g. many versions later): set a limit below to null.
 *   - REACH_LIMITS.everyone = null      -> both rules off for normal players (old behaviour)
 *   - REACH_LIMITS.littleHands = null   -> Little Hands does nothing (players keep the switch,
 *                                          it just has no effect; remove the switch separately)
 *   - RELEASE_RULES.pedal = false / .singleLine = false -> that release rule off
 * Nothing is stored by these rules, so switching them off fully restores the old charts.
 */
export const REACH_LIMITS: { everyone: number | null; littleHands: number | null } = {
  everyone: 12,
  littleHands: 7,
};

export const RELEASE_RULES = {
  pedal: true, // A: pedal down at the hand's next note -> the earlier note's bar ends there
  singleLine: true, // B: a hand that never plays two notes at once -> each note ends at its next
};

const CHORD_WINDOW_SEC = 0.035; // notes starting this close together count as one chord
const MIN_HELD_SEC = 0.08; // a shortened held note is normally at least this long...
const MIN_HELD_TIGHT_SEC = 0.02; // ...unless the next note comes even sooner (it must still end first)

/** Shorten a note's bar so it ends just before `time`, keeping its full ringing length for playback. */
function endBarBefore(n: NoteEvent, time: number) {
  const gap = time - n.time;
  const dur = gap - 0.02 >= MIN_HELD_SEC ? gap - 0.02 : Math.max(MIN_HELD_TIGHT_SEC, gap - 0.005);
  if (dur >= n.duration) return;
  if (n.soundDuration === undefined) n.soundDuration = n.duration;
  n.duration = dur;
}

const pedalDownAt = (pedal: [number, number][] | undefined, t: number) =>
  !!pedal && pedal.some(([a, b]) => t >= a && t < b);

/**
 * Returns new note objects (the input is not changed).
 * littleHands: use the Little Hands limit (a 5th) instead of the everyone limit (an octave).
 * pedal: the song's sustain pedal intervals, if the file had any.
 */
export function applyHandReach(
  notes: NoteEvent[],
  littleHands: boolean,
  pedal?: [number, number][],
  rightLittleHands?: boolean
): NoteEvent[] {
  if (notes.length === 0) return notes;

  const out = notes.map((n) => ({ ...n }));
  for (const hand of ['left', 'right'] as const) {
    const useLittle = hand === 'right' ? (rightLittleHands ?? littleHands) : littleHands;
    const limit = useLittle ? REACH_LIMITS.littleHands : REACH_LIMITS.everyone;
    const h = out
      .filter((n) => n.hand === hand && !n.backingOnly)
      .sort((a, b) => a.time - b.time || a.midi - b.midi);

    // Release rules A and B: when can each note's finger let go?
    if (RELEASE_RULES.pedal || RELEASE_RULES.singleLine) {
      // group this hand's notes into moments (chords)
      const moments: NoteEvent[][] = [];
      for (let i = 0; i < h.length; ) {
        let j = i + 1;
        while (j < h.length && h[j].time - h[i].time <= CHORD_WINDOW_SEC) j++;
        moments.push(h.slice(i, j));
        i = j;
      }
      const singleLine = RELEASE_RULES.singleLine && moments.every((m) => m.length === 1);
      for (let k = 0; k + 1 < moments.length; k++) {
        const nextStart = moments[k + 1][0].time;
        const release =
          singleLine || (RELEASE_RULES.pedal && pedalDownAt(pedal, nextStart));
        if (!release) continue;
        for (const n of moments[k]) {
          if (n.time + n.duration > nextStart) endBarBefore(n, nextStart);
        }
      }
    }

    if (limit === null) continue;

    // Rule 2: wide chords
    {
      for (let i = 0; i < h.length; ) {
        let j = i + 1;
        while (j < h.length && h[j].time - h[i].time <= CHORD_WINDOW_SEC) j++;
        if (j - i >= 2) {
          const chord = h.slice(i, j);
          const pitches = chord.map((n) => n.midi);
          const anchor = hand === 'right' ? Math.max(...pitches) : Math.min(...pitches);
          for (const n of chord) {
            if (Math.abs(n.midi - anchor) > limit) n.backingOnly = true;
          }
        }
        i = j;
      }
    }

    // Rule 1: a held note ends when the same hand must start a note too far from it
    const playable = h.filter((n) => !n.backingOnly);
    for (let i = 1; i < playable.length; i++) {
      const next = playable[i];
      for (let q = i - 1; q >= 0; q--) {
        const held = playable[q];
        if (next.time - held.time > 30) break; // nothing held that long; stop looking back
        if (held.time >= next.time - CHORD_WINDOW_SEC) continue; // same chord, not "held"
        if (held.time + held.duration <= next.time) continue; // already released
        if (Math.abs(held.midi - next.midi) > limit) endBarBefore(held, next.time);
      }
    }
  }
  return out;
}
