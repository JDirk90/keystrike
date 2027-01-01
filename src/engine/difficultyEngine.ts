import type { IntensityMetrics, NoteEvent, PlayDifficulty, SongData } from '../types';
import { isBlackKey } from './musicUtils';

export const TIER_NAMES: Record<number, string> = {
  1: 'Warmup',
  2: 'Chill',
  3: 'Steady',
  4: 'Upbeat',
  5: 'Breakout',
  6: 'Showtime',
  7: 'Overdrive',
  8: 'Relentless',
  9: 'All-Out',
  10: 'Apex',
};

export interface TimingWindows {
  perfectMs: number;
  greatMs: number;
  goodMs: number;
  missMs: number;
  penalizeWrongKey: boolean;
}

export const PLAY_DIFFICULTY_INFO: Record<
  PlayDifficulty,
  {
    label: string;
    short: string;
    desc: string;
    scoreBonus: number;
    windows: TimingWindows;
  }
> = {
  easy: {
    label: 'Easy',
    short: 'Easy',
    desc: 'Single-note melody, wide timing',
    scoreBonus: 1.0,
    windows: {
      perfectMs: 95,
      greatMs: 175,
      goodMs: 250,
      missMs: 275,
      penalizeWrongKey: false,
    },
  },
  medium: {
    label: 'Medium',
    short: 'Med',
    desc: 'Melody + simple bass',
    scoreBonus: 1.15,
    windows: {
      perfectMs: 70,
      greatMs: 135,
      goodMs: 195,
      missMs: 220,
      penalizeWrongKey: true,
    },
  },
  hard: {
    label: 'Hard',
    short: 'Hard',
    desc: 'Two-hand chords',
    scoreBonus: 1.3,
    windows: {
      perfectMs: 55,
      greatMs: 110,
      goodMs: 165,
      missMs: 185,
      penalizeWrongKey: true,
    },
  },
  expert: {
    label: 'Expert',
    short: 'Expert',
    desc: 'Full original chart, tight timing',
    scoreBonus: 1.5,
    windows: {
      perfectMs: 45,
      greatMs: 95,
      goodMs: 145,
      missMs: 165,
      penalizeWrongKey: true,
    },
  },
};

/**
 * Calibrated 1..10 Intensity analyzer using real piano arrangement metrics:
 * smooth logarithmic scaling on average & peak 4s notes/sec (so fast 15-20 NPS
 * boss tracks cleanly separate from 6-9 NPS pop arrangements!), chord thickness,
 * hand leap velocity, accidental density, and two-hand coordination.
 */
export function analyzeSongIntensity(notes: NoteEvent[], duration: number): IntensityMetrics {
  if (notes.length === 0 || duration <= 0) {
    return {
      tier: 1,
      tierLabel: TIER_NAMES[1],
      rawScore: 0,
      avgNotesPerSec: 0,
      peakNotesPerSec: 0,
      avgChordSize: 1,
      blackKeyRatio: 0,
    };
  }

  // Analyze the actual playable 2-hand Expert chart (after 1-octave duet clamping)
  const playable = buildDifficultyNotes(notes, 'expert').filter((n) => !n.backingOnly);
  const sorted = [...(playable.length > 0 ? playable : notes)].sort(
    (a, b) => a.time - b.time || a.midi - b.midi
  );
  const activeSpan = Math.max(2, sorted[sorted.length - 1].time - sorted[0].time + 1);
  const avgNotesPerSec = sorted.length / activeSpan;

  // Peak density over any sliding 4-second window
  const windowSec = 4.0;
  let peakCount = 0;
  let leftIdx = 0;
  for (let r = 0; r < sorted.length; r++) {
    while (sorted[r].time - sorted[leftIdx].time > windowSec) {
      leftIdx++;
    }
    const count = r - leftIdx + 1;
    if (count > peakCount) peakCount = count;
  }
  const peakNotesPerSec = peakCount / windowSec;

  // Chord thickness (average simultaneous notes within 45ms) & hand independence
  let chordGroups = 0;
  let totalPolyphony = 0;
  let twoHandGroups = 0;
  let i = 0;
  while (i < sorted.length) {
    let j = i + 1;
    let hasL = sorted[i].hand === 'left';
    let hasR = sorted[i].hand === 'right';
    while (j < sorted.length && sorted[j].time - sorted[i].time <= 0.045) {
      if (sorted[j].hand === 'left') hasL = true;
      else hasR = true;
      j++;
    }
    chordGroups++;
    totalPolyphony += j - i;
    if (hasL && hasR) twoHandGroups++;
    i = j;
  }
  const avgChordSize = totalPolyphony / Math.max(1, chordGroups);
  const twoHandRatio = twoHandGroups / Math.max(1, chordGroups);

  // Keyboard width & unique keys used across the song
  const uniqueKeys = new Set(sorted.map((n) => n.midi)).size;

  // Per-hand travel: average jump distance, fast leaps, keyboard span, and hand-position shifts
  // (how often a hand has to pick up and relocate outside a comfortable 5-finger zone)
  const computeHandTravel = (hand: 'left' | 'right') => {
    const hNotes = sorted.filter((n) => n.hand === hand);
    if (hNotes.length < 2) return { jump: 0, shiftsPerSec: 0, span: 0 };
    let anchorLo = hNotes[0].midi;
    let anchorHi = hNotes[0].midi;
    let shifts = 0;
    let jumpSum = 0;
    let fastJumps = 0;
    let minM = hNotes[0].midi;
    let maxM = hNotes[0].midi;
    for (let k = 1; k < hNotes.length; k++) {
      const m = hNotes[k].midi;
      if (m < minM) minM = m;
      if (m > maxM) maxM = m;
      const dt = Math.max(0.06, hNotes[k].time - hNotes[k - 1].time);
      const dist = Math.abs(m - hNotes[k - 1].midi);
      jumpSum += dist;
      if (dist >= 7 && dt <= 0.4) fastJumps++;
      const nextLo = Math.min(anchorLo, m);
      const nextHi = Math.max(anchorHi, m);
      if (nextHi - nextLo > 8) {
        shifts++;
        anchorLo = m;
        anchorHi = m;
      } else {
        anchorLo = nextLo;
        anchorHi = nextHi;
      }
    }
    return {
      jump: jumpSum / (hNotes.length - 1) + (fastJumps / hNotes.length) * 9,
      shiftsPerSec: shifts / activeSpan,
      span: maxM - minM,
    };
  };
  const rTravel = computeHandTravel('right');
  const lTravel = computeHandTravel('left');

  let blackCount = 0;
  let bwSwitches = 0;
  for (let k = 0; k < sorted.length; k++) {
    if (isBlackKey(sorted[k].midi)) blackCount++;
    if (k > 0 && isBlackKey(sorted[k].midi) !== isBlackKey(sorted[k - 1].midi)) bwSwitches++;
  }
  const blackKeyRatio = blackCount / sorted.length;
  const bwSwitchRate = bwSwitches / sorted.length;

  const leftCount = sorted.filter((n) => n.hand === 'left').length;
  const usesBothHands = leftCount >= Math.max(3, sorted.length * 0.1);
  const handSpanAvg = usesBothHands ? (rTravel.span + lTravel.span) / 2 : rTravel.span;
  const shiftRate = usesBothHands ? (rTravel.shiftsPerSec + lTravel.shiftsPerSec) / 2 : rTravel.shiftsPerSec;
  const jumpFactor = usesBothHands ? (rTravel.jump + lTravel.jump) / 2 : rTravel.jump;

  // Subtle stamina / focus factor: short < 45s tracks ease slightly (-3),
  // normal 1:30-2:30 tracks are neutral (0), 3:30+ marathons get a gentle +2..+4 bump
  const staminaAdjust =
    duration < 45
      ? -3
      : duration < 75
        ? -1
        : duration <= 165
          ? 0
          : Math.min(4, Math.round(((duration - 165) / 60) * 1.8));

  // Balanced piano-feel curve (v25): speed (~36 pts), keyboard width & unique keys (~18 pts),
  // hand jumps & position shifts (~18 pts), black-key hunting (~14 pts), chords & 2-hand (~18 pts)
  const densityScore = Math.min(22, Math.pow(avgNotesPerSec, 0.85) * 2.1);
  const peakScore = Math.min(14, Math.pow(peakNotesPerSec, 0.8) * 1.05);
  const widthScore = Math.min(
    18,
    Math.max(0, uniqueKeys - 6) * 0.42 + Math.max(0, handSpanAvg - 8) * 0.25
  );
  const shiftScore = Math.min(
    18,
    Math.max(0, jumpFactor - 1.8) * 1.2 + Math.min(8, shiftRate * 8.5)
  );
  const blackScore = Math.min(14, blackKeyRatio * 24 + bwSwitchRate * 7);
  const chordScore = Math.min(12, Math.max(0, avgChordSize - 1) * 5.8);
  const handBonus = usesBothHands ? 2 + Math.min(4, twoHandRatio * 5.5) : 0;

  const rawScore = Math.max(
    1,
    Math.min(
      100,
      Math.round(
        densityScore +
          peakScore +
          widthScore +
          shiftScore +
          blackScore +
          chordScore +
          handBonus +
          staminaAdjust
      )
    )
  );

  // Calibrated 10-tier thresholds across the 155-song library (v25)
  let tier = 1;
  if (rawScore >= 90) tier = 10;
  else if (rawScore >= 86) tier = 9;
  else if (rawScore >= 78) tier = 8;
  else if (rawScore >= 75) tier = 7;
  else if (rawScore >= 72) tier = 6;
  else if (rawScore >= 68) tier = 5;
  else if (rawScore >= 61) tier = 4;
  else if (rawScore >= 55) tier = 3;
  else if (rawScore >= 20) tier = 2;
  else tier = 1;

  return {
    tier,
    tierLabel: TIER_NAMES[tier],
    rawScore,
    avgNotesPerSec: Math.round(avgNotesPerSec * 10) / 10,
    peakNotesPerSec: Math.round(peakNotesPerSec * 10) / 10,
    avgChordSize: Math.round(avgChordSize * 10) / 10,
    blackKeyRatio: Math.round(blackKeyRatio * 100),
  };
}

/**
 * Enforces physical human hand-span limits (never > 12 semitones / 1 octave in one hand).
 * For Right Hand, anchors on the highest melody note and keeps harmony notes within `maxSpan`.
 * For Left Hand, anchors on the lowest bass root and keeps chord notes within `maxSpan`.
 */
function pickReachableChord(
  grp: NoteEvent[],
  isRight: boolean,
  maxSpan: number,
  maxNotes: number
): NoteEvent[] {
  if (grp.length <= 1) return grp;
  if (isRight) {
    // Anchor on highest melody note; take nearest harmony notes underneath within maxSpan
    const top = grp[grp.length - 1];
    const inReach = grp.filter((n) => top.midi - n.midi <= maxSpan);
    if (inReach.length <= maxNotes) return inReach;
    // Keep top melody + lowest reachable harmony (plus inner notes if maxNotes > 2)
    const picked: NoteEvent[] = [top];
    if (maxNotes >= 2) picked.push(inReach[0]);
    for (let k = inReach.length - 2; k >= 1 && picked.length < maxNotes; k--) {
      picked.push(inReach[k]);
    }
    return picked;
  } else {
    // Anchor on lowest bass root; take harmony notes above within maxSpan
    const root = grp[0];
    const inReach = grp.filter((n) => n.midi - root.midi <= maxSpan);
    if (inReach.length <= maxNotes) return inReach;
    const picked: NoteEvent[] = [root];
    if (maxNotes >= 2) picked.push(inReach[inReach.length - 1]);
    for (let k = 1; k < inReach.length - 1 && picked.length < maxNotes; k++) {
      picked.push(inReach[k]);
    }
    return picked;
  }
}

interface MeasureGridHint {
  bpm: number;
  phase: number;
  beatsPerMeasure: number;
}

interface AdaptivePickOpts {
  calmNps: number;
  targetNps: number;
  minGapBase: number;
  minGapStepwise: number;
  minPerBar: number;
  isLeft: boolean;
}

/**
 * Measure-aware adaptive note selector (measures for musical rhythm + seconds for finger speed):
 *  - Calm measures (low local notes/sec, like Toad's slow crawl or quiet intros) keep ALL
 *    melody notes intact instead of chopping every second note.
 *  - Busy measures (rapid boss flurries) thin ONLY that busy measure down to a comfortable
 *    finger pace, prioritizing Beat 1 downbeats, strong beats, smooth stepwise crawls, and
 *    bass root changes so you always play the recognizable heart of the bar.
 */
function pickMeasureAdaptive(
  groups: NoteEvent[][],
  beatGrid: MeasureGridHint | null | undefined,
  opts: AdaptivePickOpts,
  keptIds: Set<string>
): void {
  if (groups.length === 0) return;

  const bpm = beatGrid?.bpm && beatGrid.bpm > 20 && beatGrid.bpm < 300 ? beatGrid.bpm : 120;
  const beatSec = 60 / bpm;
  const bpmBar = Math.max(2, Math.min(6, Math.round(beatGrid?.beatsPerMeasure ?? 4)));
  const measureSec = Math.max(1.2, Math.min(3.5, beatSec * bpmBar));
  const phase = beatGrid?.phase ?? 0;

  // Bucket moments into musical measures
  const byMeasure = new Map<number, number[]>();
  for (let i = 0; i < groups.length; i++) {
    const t = groups[i][0].time;
    const mIdx = Math.floor((t - phase + 0.04) / measureSec);
    let arr = byMeasure.get(mIdx);
    if (!arr) {
      arr = [];
      byMeasure.set(mIdx, arr);
    }
    arr.push(i);
  }

  const repNote = (idx: number): NoteEvent => {
    const g = groups[idx];
    return opts.isLeft ? g[0] : g[g.length - 1];
  };

  let lastKeptTime = -10;
  let lastKeptMidi = -1;

  const sortedMeasures = Array.from(byMeasure.keys()).sort((a, b) => a - b);
  for (const mIdx of sortedMeasures) {
    const idxs = byMeasure.get(mIdx)!;
    const localNps = idxs.length / measureSec;
    const mStart = phase + mIdx * measureSec;

    const scored = idxs.map((idx, posInBar) => {
      const n = repNote(idx);
      const rel = n.time - mStart;
      const beatPos = rel / beatSec;
      const distDownbeat = Math.min(Math.abs(rel), Math.abs(rel - measureSec));
      const distBeat = Math.abs(rel - Math.round(beatPos) * beatSec);
      const distHalf = Math.abs(rel - (Math.round(beatPos * 2) / 2) * beatSec);

      let score = 0;
      if (distDownbeat <= 0.065) score += 4.5; // Beat 1 downbeat
      else if (distBeat <= 0.065) score += 2.6; // Strong beats (2, 3, 4)
      else if (distHalf <= 0.06) score += 1.1; // Half-beats (8th notes)

      // Protect smooth stepwise crawls / melodic walks over repeated filler or wild leaps
      if (posInBar > 0) {
        const prev = repNote(idxs[posInBar - 1]);
        const semi = Math.abs(n.midi - prev.midi);
        if (semi >= 1 && semi <= 4) score += 1.8;
        else if (semi >= 5 && semi <= 7) score += 0.7;
        else if (semi === 0 && !opts.isLeft) score -= 0.4;
      } else {
        score += 1.0;
      }

      // Highlight bass harmony changes in the Left Hand
      if (opts.isLeft && posInBar > 0) {
        const prev = repNote(idxs[posInBar - 1]);
        if (n.midi % 12 !== prev.midi % 12) score += 2.0;
      }

      if (n.duration >= 0.32) score += 0.9;
      score += n.velocity * 1.2;

      return { idx, n, score };
    });

    if (localNps <= opts.calmNps) {
      // Calm measure: preserve every musical note that stays physically comfortable
      for (const item of scored) {
        const gap = item.n.time - lastKeptTime;
        const semi = lastKeptMidi >= 0 ? Math.abs(item.n.midi - lastKeptMidi) : 99;
        const neededGap = semi >= 1 && semi <= 4 ? opts.minGapStepwise : opts.minGapBase;
        if (gap >= neededGap) {
          keptIds.add(item.n.id);
          lastKeptTime = item.n.time;
          lastKeptMidi = item.n.midi;
        }
      }
    } else {
      // Busy measure: pick top musically important notes up to the bar's speed budget
      const budget = Math.max(opts.minPerBar, Math.round(measureSec * opts.targetNps));
      const byScore = [...scored].sort((a, b) => b.score - a.score || a.n.time - b.n.time);
      const chosen: typeof scored = [];
      for (const cand of byScore) {
        if (chosen.length >= budget) break;
        if (cand.n.time - lastKeptTime < opts.minGapStepwise) continue;
        const tooClose = chosen.some((c) => {
          const dt = Math.abs(c.n.time - cand.n.time);
          const semi = Math.abs(c.n.midi - cand.n.midi);
          const need = semi >= 1 && semi <= 4 ? opts.minGapStepwise : opts.minGapBase;
          return dt < need;
        });
        if (tooClose) continue;
        chosen.push(cand);
      }
      chosen.sort((a, b) => a.n.time - b.n.time);
      for (const c of chosen) {
        keptIds.add(c.n.id);
        lastKeptTime = c.n.time;
        lastKeptMidi = c.n.midi;
      }
    }
  }
}

/**
 * Generates a playable note chart for Easy / Medium / Hard / Expert from ANY song's notes.
 * Enforces realistic human hand spans (no >1-octave impossible 4-hand duet stretches!)
 * while keeping omitted duet/harmony notes as `backingOnly: true` for rich backing audio.
 *
 * Easy and Medium use measure-aware adaptive thinning:
 *   - Low tiers (1-2): keep the real melody/notes intact (don't gut Frere Jacques!)
 *   - Calm measures in ANY song stay faithful (slow crawls & iconic intros aren't chopped!)
 *   - Busy measures thin smoothly onto Beat 1 and strong beats for comfortable finger speed.
 */
export function buildDifficultyNotes(
  notes: NoteEvent[],
  difficulty: PlayDifficulty,
  tier = 5,
  beatGrid?: MeasureGridHint | null
): NoteEvent[] {
  if (notes.length === 0) return [];

  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  const keptIds = new Set<string>();

  const groupHand = (hand: 'left' | 'right'): NoteEvent[][] => {
    const hNotes = sorted.filter((n) => n.hand === hand);
    const groups: NoteEvent[][] = [];
    let i = 0;
    while (i < hNotes.length) {
      const grp = [hNotes[i]];
      let j = i + 1;
      while (j < hNotes.length && hNotes[j].time - hNotes[i].time <= 0.045) {
        grp.push(hNotes[j]);
        j++;
      }
      grp.sort((a, b) => a.midi - b.midi);
      groups.push(grp);
      i = j;
    }
    return groups;
  };

  // Pick the highest/strongest melody note in each time window so arpeggio sparkles don't steal slots
  const pickMelodyLine = (groups: NoteEvent[][], minGap: number) => {
    if (minGap <= 0) {
      for (const grp of groups) {
        keptIds.add(grp[grp.length - 1].id);
      }
      return;
    }
    const lookahead = Math.min(0.14, minGap * 0.45);
    let i = 0;
    while (i < groups.length) {
      const startT = groups[i][0].time;
      let best = groups[i][groups[i].length - 1];
      let j = i + 1;
      while (j < groups.length && groups[j][0].time - startT <= lookahead) {
        const cand = groups[j][groups[j].length - 1];
        if (cand.midi + cand.velocity * 10 > best.midi + best.velocity * 10 + 2) {
          best = cand;
        }
        j++;
      }
      keptIds.add(best.id);
      while (i < groups.length && groups[i][0].time < best.time + minGap) {
        i++;
      }
    }
  };

  const rhGroups = groupHand('right');
  const lhGroups = groupHand('left');

  if (difficulty === 'easy') {
    if (tier <= 2) {
      pickMelodyLine(rhGroups, 0);
    } else {
      pickMeasureAdaptive(
        rhGroups,
        beatGrid,
        {
          calmNps: 3.1,
          targetNps: 2.3,
          minGapBase: 0.34,
          minGapStepwise: 0.28,
          minPerBar: 2,
          isLeft: false,
        },
        keptIds
      );
    }
  } else if (difficulty === 'medium') {
    if (tier <= 1) {
      // Tier 1 beginner songs keep their full simple arrangement on Medium
      for (const grp of rhGroups) {
        for (const n of pickReachableChord(grp, true, 12, 3)) keptIds.add(n.id);
      }
      for (const grp of lhGroups) {
        for (const n of pickReachableChord(grp, false, 12, 3)) keptIds.add(n.id);
      }
    } else {
      pickMeasureAdaptive(
        rhGroups,
        beatGrid,
        {
          calmNps: 4.5,
          targetNps: 3.6,
          minGapBase: 0.21,
          minGapStepwise: 0.16,
          minPerBar: 3,
          isLeft: false,
        },
        keptIds
      );
      pickMeasureAdaptive(
        lhGroups,
        beatGrid,
        {
          calmNps: 1.6,
          targetNps: 1.35,
          minGapBase: 0.45,
          minGapStepwise: 0.45,
          minPerBar: 1,
          isLeft: true,
        },
        keptIds
      );
    }
  } else if (difficulty === 'hard') {
    const processHard = (groups: NoteEvent[][], isRight: boolean) => {
      let lastT = -1;
      for (const grp of groups) {
        const t = grp[0].time;
        if (lastT >= 0 && t - lastT < 0.095) continue;
        lastT = t;
        for (const n of pickReachableChord(grp, isRight, 10, 2)) {
          keptIds.add(n.id);
        }
      }
    };
    processHard(rhGroups, true);
    processHard(lhGroups, false);
  } else {
    // Expert: keeps full arrangement while clamping impossible >1-octave 4-hand duet chords
    for (const grp of rhGroups) {
      for (const n of pickReachableChord(grp, true, 12, 4)) keptIds.add(n.id);
    }
    for (const grp of lhGroups) {
      for (const n of pickReachableChord(grp, false, 12, 4)) keptIds.add(n.id);
    }
  }

  if (keptIds.size === 0) {
    pickMelodyLine(lhGroups, 0.36);
  }

  return sorted.map((n) => ({
    ...n,
    backingOnly: !keptIds.has(n.id),
  }));
}

/**
 * Generates a mix-and-match Duet chart where the Red (Left) player and Blue (Right)
 * player can each choose their own difficulty independently.
 * Unlike solo Easy (which drops the left hand), Duet Left Easy gives the Red player
 * a gentle single-note bass line so beginners/kids on Red still have fun notes to play.
 */
export function buildDuetNotes(
  notes: NoteEvent[],
  leftDifficulty: PlayDifficulty,
  rightDifficulty: PlayDifficulty,
  tier = 5,
  beatGrid?: MeasureGridHint | null
): NoteEvent[] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Right hand: reuse the exact solo difficulty chart for right-hand notes
  const rightChart = buildDifficultyNotes(sorted, rightDifficulty, tier, beatGrid);
  const keptIds = new Set<string>();
  for (const n of rightChart) {
    if (n.hand === 'right' && !n.backingOnly) keptIds.add(n.id);
  }

  // Left hand: gentle downbeat bass line on Easy, otherwise reuse buildDifficultyNotes for left-hand notes
  if (leftDifficulty === 'easy') {
    const lhNotes = sorted.filter((n) => n.hand === 'left');
    const lhGroups: NoteEvent[][] = [];
    let i = 0;
    while (i < lhNotes.length) {
      const grp = [lhNotes[i]];
      let j = i + 1;
      while (j < lhNotes.length && lhNotes[j].time - lhNotes[i].time <= 0.045) {
        grp.push(lhNotes[j]);
        j++;
      }
      grp.sort((a, b) => a.midi - b.midi);
      lhGroups.push(grp);
      i = j;
    }
    pickMeasureAdaptive(
      lhGroups,
      beatGrid,
      {
        calmNps: 1.0,
        targetNps: 0.85,
        minGapBase: 0.65,
        minGapStepwise: 0.65,
        minPerBar: 1,
        isLeft: true,
      },
      keptIds
    );
  } else {
    const leftChart = buildDifficultyNotes(sorted, leftDifficulty, tier, beatGrid);
    for (const n of leftChart) {
      if (n.hand === 'left' && !n.backingOnly) keptIds.add(n.id);
    }
  }

  return sorted.map((n) => ({
    ...n,
    backingOnly: !keptIds.has(n.id),
  }));
}

// Per-difficulty T1..T10 score cutoffs calibrated across 178 real songs so each difficulty
// produces a meaningful, honest 1..10 ranking based on the notes you actually play at that level.
const DIFFICULTY_TIER_CUTS: Record<PlayDifficulty, number[]> = {
  easy: [14, 25, 29, 32, 34, 37, 40, 43, 46],
  medium: [24, 37, 42, 46, 48, 50, 52, 55, 58],
  hard: [39, 53, 59, 62, 66, 69, 72, 75, 82],
  expert: [34, 53, 61, 67, 72, 75, 78, 84, 90],
};

function scoreToDifficultyTier(rawScore: number, difficulty: PlayDifficulty): number {
  const cuts = DIFFICULTY_TIER_CUTS[difficulty];
  for (let i = 0; i < cuts.length; i++) {
    if (rawScore < cuts[i]) return i + 1;
  }
  return 10;
}

const songDifficultyTierCache = new WeakMap<
  SongData,
  Partial<Record<PlayDifficulty, { tier: number; rawScore: number }>>
>();

/**
 * Computes (and caches per SongData instance) a song's honest Tier (1..10) and raw difficulty
 * score for the chosen PlayDifficulty (Easy, Medium, Hard, or Expert).
 *
 * On Easy and Medium, black keys and wide hand shifts dominate once fast bursts are thinned,
 * so white-key speed songs (like Can-Can or Mario) drop to approachable tiers while black-key
 * leap songs (like Moonlight Sonata or Clair de Lune) rise honestly.
 */
export function getSongDifficultyTier(
  song: SongData,
  difficulty: PlayDifficulty
): { tier: number; rawScore: number } {
  let entry = songDifficultyTierCache.get(song);
  if (!entry) {
    entry = {};
    songDifficultyTierCache.set(song, entry);
  }
  const hit = entry[difficulty];
  if (hit) return hit;

  const expMetrics = song.intensityMetrics ?? analyzeSongIntensity(song.notes, song.duration);
  if (difficulty === 'expert') {
    const res = { tier: expMetrics.tier, rawScore: expMetrics.rawScore };
    entry.expert = res;
    return res;
  }

  const grid: MeasureGridHint = {
    bpm: song.bpm > 20 && song.bpm < 300 ? song.bpm : 120,
    phase: 0,
    beatsPerMeasure: Math.max(2, Math.min(6, Math.round(song.beatsPerMeasure ?? 4))),
  };
  const playable = buildDifficultyNotes(song.notes, difficulty, expMetrics.tier, grid).filter(
    (n) => !n.backingOnly
  );
  const metrics = analyzeSongIntensity(playable, song.duration);
  const res = {
    tier: scoreToDifficultyTier(metrics.rawScore, difficulty),
    rawScore: metrics.rawScore,
  };
  entry[difficulty] = res;
  return res;
}
