import type { Hand, NoteEvent } from '../types';
import { isBlackKey } from './musicUtils';

/**
 * Whole-song ergonomic piano fingering solver (1 = thumb .. 5 = pinky).
 *
 * Uses dynamic programming (Viterbi shortest path) across each hand's full phrase
 * so the hand plans ahead for scale runs (thumb-under 3->1 / 4->1), resets cleanly
 * after rests, picks authentic pianist chord grips (1-3-5, 1-2-4-5, 1-5), avoids
 * putting thumb/pinky on black keys when middle fingers fit, and adapts spans for
 * Little Hands players.
 *
 * Preserves any note that already carries an explicit textbook `finger` (Practice warmups).
 */

type Finger = 1 | 2 | 3 | 4 | 5;

const CHORD_WINDOW_SEC = 0.04;
const FULL_RESET_SEC = 2.2;
const LOCAL_RANGE_WINDOW_SEC = 3.0;

// Comfortable natural semitone span [minIdeal, maxIdeal, maxHard] for anatomical finger pairs (loF < hiF)
const PAIR_SPAN: Record<string, [number, number, number]> = {
  '1-2': [1, 5, 8],
  '1-3': [2, 7, 10],
  '1-4': [4, 9, 11],
  '1-5': [5, 12, 13],
  '2-3': [1, 3, 5],
  '2-4': [2, 5, 7],
  '2-5': [4, 7, 9],
  '3-4': [1, 2, 4],
  '3-5': [2, 5, 7],
  '4-5': [1, 3, 5],
};

function pairLimits(fA: Finger, fB: Finger, littleHands: boolean): [number, number, number] {
  const lo = Math.min(fA, fB);
  const hi = Math.max(fA, fB);
  const base = PAIR_SPAN[`${lo}-${hi}`] ?? [1, 4, 7];
  if (!littleHands) return base;
  return [
    base[0],
    Math.max(base[0], Math.round(base[1] * 0.68)),
    Math.max(base[0] + 1, Math.round(base[2] * 0.68)),
  ];
}

/** Generate valid finger assignments for a sorted (low -> high pitch) chord of 1..5 notes. */
function candidateGrips(pitches: number[], isRight: boolean, littleHands: boolean): Finger[][] {
  const n = pitches.length;
  if (n === 1) return [[1], [2], [3], [4], [5]];
  if (n >= 5) {
    const all: Finger[] = isRight ? [1, 2, 3, 4, 5] : [5, 4, 3, 2, 1];
    return [pitches.map((_, i) => all[Math.min(4, i)])];
  }

  // Enumerate all strictly increasing (Right) or strictly decreasing (Left) k-tuples from 1..5
  const grips: Finger[][] = [];
  const rec = (start: number, cur: Finger[]) => {
    if (cur.length === n) {
      grips.push(isRight ? [...cur] : [...cur].reverse());
      return;
    }
    for (let f = start; f <= 5 - (n - cur.length - 1); f++) {
      cur.push(f as Finger);
      rec(f + 1, cur);
      cur.pop();
    }
  };
  rec(1, []);

  // Filter out physically impossible inner spans unless all grips fail
  const feasible = grips.filter((g) => {
    for (let i = 0; i + 1 < n; i++) {
      const semi = pitches[i + 1] - pitches[i];
      const [, , hard] = pairLimits(g[i], g[i + 1], littleHands);
      if (semi > hard + 2) return false;
    }
    return true;
  });
  return feasible.length > 0 ? feasible : grips;
}

/**
 * Intrinsic ergonomic cost of playing a chord/note with these fingers,
 * anchored to where the note sits in the hand's local 3-second pitch range [localLo, localHi].
 */
function staticCost(
  pitches: number[],
  fingers: Finger[],
  isRight: boolean,
  littleHands: boolean,
  localLo: number,
  localHi: number
): number {
  let cost = 0;
  const localSpan = localHi - localLo;
  for (let i = 0; i < pitches.length; i++) {
    const m = pitches[i];
    const f = fingers[i];
    const black = isBlackKey(m);
    if (black) {
      if (f === 1) cost += 3.6;
      else if (f === 5) cost += 1.6;
    }

    // Anchor finger choice to where this note sits in the hand's local neighborhood:
    // RH: bottom of local range -> 1 (thumb), top of local range -> 5 (pinky)
    // LH: bottom of local range -> 5 (pinky), top of local range -> 1 (thumb)
    if (localSpan >= 3) {
      const pos = Math.max(0, Math.min(1, (m - localLo) / localSpan));
      const ideal = isRight ? 1 + 4 * pos : 5 - 4 * pos;
      cost += Math.abs(f - ideal) * 0.55;

      // Never put thumb (1) or index (2) on the extreme outer edge of the hand's range
      // (highest key in RH, lowest key in LH) unless forced by a chord!
      if (pitches.length === 1) {
        if (isRight && m >= localHi && localSpan >= 5 && f <= 2) {
          cost += f === 1 ? 3.5 : 2.2;
        } else if (!isRight && m <= localLo && localSpan >= 5 && f <= 2) {
          cost += f === 1 ? 3.5 : 2.2;
        }
      }
    } else if (pitches.length === 1) {
      // Single-note / narrow neighborhood: gently prefer 3 (or 5 on very low LH bass notes)
      if (!isRight && m < 52) {
        cost += Math.abs(f - 5) * 0.4;
      } else {
        cost += Math.abs(f - 3) * 0.18;
      }
    }
  }
  // Internal chord stretch comfort
  for (let i = 0; i + 1 < pitches.length; i++) {
    const semi = pitches[i + 1] - pitches[i];
    const [minI, maxI, hard] = pairLimits(fingers[i], fingers[i + 1], littleHands);
    if (semi < minI) cost += (minI - semi) * 2.5;
    else if (semi > maxI) cost += (semi - maxI) * 2.8;
    if (semi > hard) cost += 12 + (semi - hard) * 5;
  }
  return cost;
}

/** Ergonomic transition cost moving from (prevPitches, prevFingers) to (curPitches, curFingers). */
function transitionCost(
  prevPitches: number[],
  prevFingers: Finger[],
  curPitches: number[],
  curFingers: Finger[],
  gapSec: number,
  isRight: boolean,
  littleHands: boolean
): number {
  // Long silence (> 2.2s): hand lifts and resets completely
  if (gapSec >= FULL_RESET_SEC) {
    if (prevPitches.length === 1 && curPitches.length === 1 && prevPitches[0] === curPitches[0]) {
      return prevFingers[0] === curFingers[0] ? 0 : 0.4;
    }
    return 0;
  }

  // Smoothly scale continuity across moderate pauses (0.4s..2.2s) instead of wiping hand memory
  const speedFactor =
    gapSec < 0.14 ? 1.35 : gapSec < 0.28 ? 1.0 : gapSec < 0.6 ? 0.65 : gapSec < 1.2 ? 0.4 : 0.22;

  // Compare anchor notes (melody top for right hand chords, bass bottom for left hand chords, or exact single notes)
  const pIdx = isRight ? prevPitches.length - 1 : 0;
  const cIdx = isRight ? curPitches.length - 1 : 0;
  const pMidi = prevPitches[pIdx];
  const cMidi = curPitches[cIdx];
  const pF = prevFingers[pIdx];
  const cF = curFingers[cIdx];
  const diff = cMidi - pMidi; // positive = moving right (up), negative = moving left (down)

  // Repeated exact same key
  if (diff === 0 && prevPitches.length === 1 && curPitches.length === 1) {
    return pF === cF ? 0 : 2.2 * speedFactor;
  }

  // Same finger forced to jump quickly to a different key
  if (pF === cF) {
    const jump = Math.abs(diff);
    return (3.8 + jump * 0.9) * speedFactor;
  }

  // Signed anatomical direction: positive when moving toward pinky (up for RH, down for LH)
  const dirPitch = isRight ? diff : -diff;
  const dirFinger = cF - pF; // positive = toward pinky (e.g. 1->3), negative = toward thumb (e.g. 3->1)
  const absPitch = Math.abs(diff);

  // Normal same-direction movement without crossing (fingers stay in natural anatomical order!)
  if ((dirPitch > 0 && dirFinger > 0) || (dirPitch < 0 && dirFinger < 0)) {
    const [minI, maxI, hard] = pairLimits(pF, cF, littleHands);
    let c = 0;
    if (absPitch < minI) c += (minI - absPitch) * 2.2;
    else if (absPitch > maxI) c += (absPitch - maxI) * 2.4;
    if (absPitch > hard) c += 9 + (absPitch - hard) * 3.5;
    // Small stretch penalty between weak adjacent fingers 3-4 / 4-5
    if ((pF === 3 && cF === 4) || (pF === 4 && cF === 3) || (pF === 4 && cF === 5) || (pF === 5 && cF === 4)) {
      if (absPitch >= 3) c += 1.4;
    }
    return c * speedFactor;
  }

  // Thumb-under crossing (e.g., RH ascending 3->1 or 4->1; LH descending 3->1 or 4->1)
  if (dirPitch > 0 && cF === 1 && pF >= 2 && pF <= 4) {
    let c = pF === 3 ? 1.8 : pF === 4 ? 2.1 : 2.6;
    if (absPitch > 3) c += (absPitch - 3) * 1.8;
    // Black-to-white thumb-under is extra smooth; white-to-black thumb-under is awkward!
    if (isBlackKey(cMidi)) c += 4.5;
    else if (isBlackKey(pMidi)) c -= 0.6;
    return Math.max(0.6, c) * speedFactor;
  }

  // Finger-over-thumb crossing (e.g., RH descending 1->3 or 1->4; LH ascending 1->3 or 1->4)
  if (dirPitch < 0 && pF === 1 && cF >= 2 && cF <= 4) {
    let c = cF === 3 ? 1.8 : cF === 4 ? 2.1 : 2.6;
    if (absPitch > 3) c += (absPitch - 3) * 1.8;
    if (isBlackKey(pMidi)) c += 4.0;
    else if (isBlackKey(cMidi)) c -= 0.5;
    return Math.max(0.6, c) * speedFactor;
  }

  // Hand relocation (large jump > 7 semitones): picking up the hand is fine, just mild distance cost
  if (absPitch >= 8) {
    return (3.2 + (absPitch - 8) * 0.35) * speedFactor;
  }

  // Awkward non-thumb crossing (e.g., crossing 4 over 5 or 2 over 3)
  return (8.5 + absPitch * 1.2) * speedFactor;
}

function solveHand(notes: NoteEvent[], isRight: boolean, littleHands: boolean): Map<string, Finger> {
  const result = new Map<string, Finger>();
  if (notes.length === 0) return result;

  // Group into chord moments sorted low -> high by pitch
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  const moments: NoteEvent[][] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].time - sorted[i].time <= CHORD_WINDOW_SEC) j++;
    const grp = sorted.slice(i, j).sort((a, b) => a.midi - b.midi);
    moments.push(grp);
    i = j;
  }

  const M = moments.length;
  const pitchesList = moments.map((m) => m.map((n) => n.midi));
  const timesList = moments.map((m) => m[0].time);
  const gripsList = pitchesList.map((ps) => candidateGrips(ps, isRight, littleHands));

  // Precompute each moment's local 3-second pitch neighborhood [localLo, localHi]
  const localRanges: Array<[number, number]> = new Array(M);
  for (let i = 0; i < M; i++) {
    const t = timesList[i];
    let lo = pitchesList[i][0];
    let hi = pitchesList[i][pitchesList[i].length - 1];
    for (let j = i - 1; j >= 0 && t - timesList[j] <= LOCAL_RANGE_WINDOW_SEC; j--) {
      const ps = pitchesList[j];
      if (ps[0] < lo) lo = ps[0];
      if (ps[ps.length - 1] > hi) hi = ps[ps.length - 1];
    }
    for (let j = i + 1; j < M && timesList[j] - t <= LOCAL_RANGE_WINDOW_SEC; j++) {
      const ps = pitchesList[j];
      if (ps[0] < lo) lo = ps[0];
      if (ps[ps.length - 1] > hi) hi = ps[ps.length - 1];
    }
    localRanges[i] = [lo, hi];
  }

  // Viterbi DP tables
  let prevCosts = gripsList[0].map((g) =>
    staticCost(pitchesList[0], g, isRight, littleHands, localRanges[0][0], localRanges[0][1])
  );
  const back: Int32Array[] = new Array(M);

  for (let i = 1; i < M; i++) {
    const prevEnd = Math.max(...moments[i - 1].map((n) => n.time + n.duration));
    const curStart = moments[i][0].time;
    const gapSec = Math.max(0, curStart - prevEnd);
    const curGrips = gripsList[i];
    const prevGrips = gripsList[i - 1];
    const curCosts = new Array<number>(curGrips.length);
    const bp = new Int32Array(curGrips.length);
    const [locLo, locHi] = localRanges[i];

    for (let c = 0; c < curGrips.length; c++) {
      const sCost = staticCost(pitchesList[i], curGrips[c], isRight, littleHands, locLo, locHi);
      let bestCost = Infinity;
      let bestP = 0;
      for (let p = 0; p < prevGrips.length; p++) {
        const total =
          prevCosts[p] +
          transitionCost(
            pitchesList[i - 1],
            prevGrips[p],
            pitchesList[i],
            curGrips[c],
            gapSec,
            isRight,
            littleHands
          );
        if (total < bestCost) {
          bestCost = total;
          bestP = p;
        }
      }
      curCosts[c] = bestCost + sCost;
      bp[c] = bestP;
    }

    back[i] = bp;
    prevCosts = curCosts;
  }

  // Backtrack optimal path
  let bestIdx = 0;
  for (let c = 1; c < prevCosts.length; c++) {
    if (prevCosts[c] < prevCosts[bestIdx]) bestIdx = c;
  }
  const chosenIdx = new Int32Array(M);
  chosenIdx[M - 1] = bestIdx;
  for (let i = M - 1; i >= 1; i--) {
    chosenIdx[i - 1] = back[i][chosenIdx[i]];
  }

  for (let i = 0; i < M; i++) {
    const grip = gripsList[i][chosenIdx[i]];
    for (let k = 0; k < moments[i].length; k++) {
      result.set(moments[i][k].id, grip[k]);
    }
  }
  return result;
}

/**
 * Assigns ergonomic 1..5 finger numbers to every playable note in `notes` (separately per hand).
 * Notes that already have an explicit `finger` (such as Practice warmups) keep their textbook value.
 */
export function assignFingerings(
  notes: NoteEvent[],
  leftLittleHands = false,
  rightLittleHands?: boolean
): NoteEvent[] {
  if (notes.length === 0) return notes;
  // If notes already carry explicit textbook fingerings (Practice warmups), leave them untouched
  if (notes.some((n) => n.finger !== undefined)) return notes;

  const rh = notes.filter((n) => !n.backingOnly && n.hand === 'right');
  const lh = notes.filter((n) => !n.backingOnly && n.hand === 'left');
  const rhMap = solveHand(rh, true, rightLittleHands ?? leftLittleHands);
  const lhMap = solveHand(lh, false, leftLittleHands);

  return notes.map((n) => {
    const f = n.hand === 'right' ? rhMap.get(n.id) : lhMap.get(n.id);
    return f ? { ...n, finger: f } : n;
  });
}
