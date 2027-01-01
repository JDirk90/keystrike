import type { Hand, NoteEvent } from '../types';

/**
 * Automatic hand assignment for songs whose file doesn't say which hand plays what
 * (audio-to-MIDI conversions, merged multi-track MIDIs, single-staff MusicXML).
 *
 * Instead of one fixed dividing line (the old "hand split" slider at Middle C), the line
 * moves with the music. The song is read chord by chord ("moments"). For each moment every
 * way of dividing its notes low|high between the hands is scored for comfort, and a beam
 * search keeps the best few running interpretations of the whole song so far:
 *
 *  - Stretch: a hand covering more than an octave (including keys it is still holding) is
 *    penalised, past a 10th it is close to impossible.
 *  - Crowding: more than five notes in one hand.
 *  - Movement: each hand prefers to stay near where it last played; the penalty shrinks
 *    when the hand has had time to move.
 *  - Home side: left notes far above Middle C and right notes far below cost a little, so
 *    with no other clues it behaves like the old Middle C split.
 *  - Crossing: a hand landing on the far side of the other hand's held keys.
 *
 * Cost: O(moments x beam x notes-per-moment); about 2 ms per thousand notes on a PC.
 * The full reasoning is in docs/KeyStrike Change Log (v16).
 */

const CHORD_WINDOW_SEC = 0.035; // notes starting this close together form one moment
const HOLD_CAP_SEC = 1.0; // pedal-length notes from transcriptions don't pin a hand forever
const MIDDLE_C = 60;

/** Comfort weights (exported so the offline accuracy check can tune them). */
export const HAND_SPLIT_TUNING = {
  comfort: 9, // widest reach (semitones, a 6th) one hand plays with zero penalty
  octaveStretch: 0.5, // gentle nudge from 10..12 semitones (normal 7ths & octaves stay together!)
  stretch: 3.5, // steep penalty per semitone beyond an octave (13..15)
  stretchLimit: 15, // beyond a 10th: practically unplayable
  impossible: 40,
  crowd: 50, // per note beyond five
  move: 0.45, // per semitone of jump (first 2 semitones free)
  home: 0.15, // per semitone onto the other hand's side
  homeMargin: 7, // free zone either side of Middle C
  cross: 15,
  beam: 12, // interpretations kept at each step (12 = same accuracy as 24 at half the time)
};
const W = HAND_SPLIT_TUNING;

interface HandState {
  lo: number;
  hi: number;
  pos: number; // centre of the last thing this hand played
  end: number; // when its held keys are released (capped)
  time: number; // when it last played
}

interface Hyp {
  cost: number;
  left: HandState;
  right: HandState;
  split: number; // notes [0, split) of this moment went to the left hand
  parent: Hyp | null;
}

const NEVER = -1e9;

function handCost(
  pitches: number[],
  from: number,
  to: number,
  t: number,
  hand: HandState,
  isLeft: boolean
): number {
  if (to <= from) return 0;
  const lo = pitches[from];
  const hi = pitches[to - 1];
  let cost = 0;

  // Stretch, counting keys this hand is still holding down
  // Normal 7th/octave chords (10..12 semitones) get only a tiny nudge so the other hand never
  // teleports across the keyboard for one beat to steal the bottom note of an octave chord.
  const holding = hand.end > t + 0.05;
  const span = holding ? Math.max(hi, hand.hi) - Math.min(lo, hand.lo) : hi - lo;
  if (span > W.comfort) {
    const octPart = Math.min(span, 12) - W.comfort;
    if (octPart > 0) cost += octPart * W.octaveStretch;
    if (span > 12) cost += (Math.min(span, W.stretchLimit) - 12) * W.stretch;
  }
  if (span > W.stretchLimit) cost += W.impossible + (span - W.stretchLimit) * W.stretch;

  const count = to - from;
  if (count > 5) cost += (count - 5) * W.crowd;

  // Movement, cheaper the longer the hand has had to get there
  if (hand.time > NEVER) {
    const centre = (lo + hi) / 2;
    const dist = Math.abs(centre - hand.pos);
    const gap = Math.max(0, t - hand.time);
    cost += (W.move * Math.max(0, dist - 2)) / (1 + gap * 1.5);
  }

  // Home side
  if (isLeft) cost += Math.max(0, hi - (MIDDLE_C + W.homeMargin)) * W.home;
  else cost += Math.max(0, MIDDLE_C - W.homeMargin - lo) * W.home;

  return cost;
}

function moved(
  pitches: number[],
  ends: number[],
  from: number,
  to: number,
  t: number,
  hand: HandState
): HandState {
  if (to <= from) return hand;
  const lo = pitches[from];
  const hi = pitches[to - 1];
  let end = t;
  for (let i = from; i < to; i++) end = Math.max(end, ends[i]);
  return { lo, hi, pos: (lo + hi) / 2, end, time: t };
}

/** Returns a copy of `notes`, sorted by time, with `hand` set on every note. */
export function assignHandsAuto(notes: NoteEvent[]): NoteEvent[] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Group into moments, sorting each moment's notes low-to-high by pitch so slightly rolled
  // chords (1-35ms apart) never get a low bass note assigned to Right Hand or high note to Left!
  const moments: { start: number; end: number; t: number }[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].time - sorted[i].time <= CHORD_WINDOW_SEC) j++;
    const slice = sorted.slice(i, j).sort((a, b) => a.midi - b.midi || a.time - b.time);
    for (let k = 0; k < slice.length; k++) sorted[i + k] = slice[k];
    moments.push({ start: i, end: j, t: sorted[i].time });
    i = j;
  }

  const start: HandState = { lo: 0, hi: 0, pos: 0, end: NEVER, time: NEVER };
  let beam: Hyp[] = [
    {
      cost: 0,
      left: { ...start, lo: 48, hi: 48, pos: 48 },
      right: { ...start, lo: 67, hi: 67, pos: 67 },
      split: 0,
      parent: null,
    },
  ];

  for (const m of moments) {
    const n = m.end - m.start;
    const pitches = new Array<number>(n);
    const ends = new Array<number>(n);
    for (let k = 0; k < n; k++) {
      const note = sorted[m.start + k];
      pitches[k] = note.midi;
      ends[k] = note.time + Math.min(note.duration, HOLD_CAP_SEC);
    }
    const t = m.t;

    const next: Hyp[] = [];
    for (const h of beam) {
      for (let split = 0; split <= n; split++) {
        let cost =
          h.cost +
          handCost(pitches, 0, split, t, h.left, true) +
          handCost(pitches, split, n, t, h.right, false);

        // Crossing over the other hand's held keys
        if (split > 0 && h.right.end > t + 0.05 && pitches[split - 1] > h.right.lo) cost += W.cross;
        if (split < n && h.left.end > t + 0.05 && pitches[split] < h.left.hi) cost += W.cross;

        next.push({
          cost,
          left: moved(pitches, ends, 0, split, t, h.left),
          right: moved(pitches, ends, split, n, t, h.right),
          split,
          parent: h,
        });
      }
    }

    // Keep the best few, one per (left position, right position) so the beam stays varied
    next.sort((a, b) => a.cost - b.cost);
    const seen = new Set<number>();
    beam = [];
    for (const h of next) {
      const key = Math.round(h.left.pos) * 256 + Math.round(h.right.pos);
      if (seen.has(key)) continue;
      seen.add(key);
      beam.push(h);
      if (beam.length >= W.beam) break;
    }
  }

  // Walk back along the winning interpretation
  const splits = new Array<number>(moments.length);
  let h: Hyp | null = beam[0];
  for (let i = moments.length - 1; i >= 0 && h; i--) {
    splits[i] = h.split;
    h = h.parent;
  }

  const result: NoteEvent[] = new Array(sorted.length);
  moments.forEach((m, i) => {
    for (let k = m.start; k < m.end; k++) {
      const hand: Hand = k - m.start < splits[i] ? 'left' : 'right';
      result[k] = { ...sorted[k], hand };
    }
  });
  return result.sort((a, b) => a.time - b.time || a.midi - b.midi);
}
