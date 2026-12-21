import type { IntensityMetrics, NoteEvent, PlayDifficulty } from '../types';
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

  // Hand jump velocity
  const computeHandJumps = (hand: 'left' | 'right') => {
    const hNotes = sorted.filter((n) => n.hand === hand);
    if (hNotes.length < 2) return 0;
    let jumpSum = 0;
    let fastJumps = 0;
    for (let k = 1; k < hNotes.length; k++) {
      const dt = Math.max(0.06, hNotes[k].time - hNotes[k - 1].time);
      const dist = Math.abs(hNotes[k].midi - hNotes[k - 1].midi);
      jumpSum += dist;
      if (dist >= 7 && dt <= 0.35) fastJumps++;
    }
    return jumpSum / (hNotes.length - 1) + (fastJumps / hNotes.length) * 8;
  };
  const jumpFactor = (computeHandJumps('right') + computeHandJumps('left')) / 2;

  const blackCount = sorted.reduce((acc, n) => acc + (isBlackKey(n.midi) ? 1 : 0), 0);
  const blackKeyRatio = blackCount / sorted.length;

  const leftCount = sorted.filter((n) => n.hand === 'left').length;
  const usesBothHands = leftCount >= Math.max(3, sorted.length * 0.1);

  // Subtle stamina / focus factor: short < 45s tracks ease slightly (-4),
  // normal 1:30-2:30 tracks are neutral (0), 3:30+ marathons get a gentle +3..+5 bump
  const staminaAdjust =
    duration < 45
      ? -4
      : duration < 75
        ? -2
        : duration <= 165
          ? 0
          : Math.min(5, Math.round(((duration - 165) / 60) * 2.2));

  // Smooth non-clipping curve across the full 1..20+ NPS spectrum
  const densityScore = Math.min(36, Math.pow(avgNotesPerSec, 0.85) * 3.1);
  const peakScore = Math.min(24, Math.pow(peakNotesPerSec, 0.8) * 1.65);
  const chordScore = Math.min(18, Math.max(0, avgChordSize - 1) * 7.8);
  const jumpScore = Math.min(11, Math.max(0, jumpFactor - 2.0) * 1.15);
  const blackScore = Math.min(6, blackKeyRatio * 14);
  const handBonus = usesBothHands ? 2 + Math.min(3, twoHandRatio * 5) : 0;

  const rawScore = Math.max(
    1,
    Math.min(
      100,
      Math.round(
        densityScore + peakScore + chordScore + jumpScore + blackScore + handBonus + staminaAdjust
      )
    )
  );

  // Exact browser-calibrated 10-tier thresholds (~9-11 tracks per tier)
  let tier = 1;
  if (rawScore >= 70) tier = 10;
  else if (rawScore >= 64) tier = 9;
  else if (rawScore >= 59) tier = 8;
  else if (rawScore >= 50) tier = 7;
  else if (rawScore >= 46) tier = 6;
  else if (rawScore >= 42) tier = 5;
  else if (rawScore >= 38) tier = 4;
  else if (rawScore >= 31) tier = 3;
  else if (rawScore >= 15) tier = 2;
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

/**
 * Generates a playable note chart for Easy / Medium / Hard / Expert from ANY song's notes.
 * Enforces realistic human hand spans (no >1-octave impossible 4-hand duet stretches!)
 * while keeping omitted duet/harmony notes as `backingOnly: true` for rich backing audio.
 *
 * When `tier` (1..10) is supplied, Easy and Medium scale to the song's difficulty:
 *   - Low tiers (1-2): keep the real melody/notes intact (don't gut Frere Jacques!)
 *   - High tiers (8-10): thin out fast runs further so Easy/Medium stay genuinely playable.
 */
export function buildDifficultyNotes(
  notes: NoteEvent[],
  difficulty: PlayDifficulty,
  tier = 5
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
    const easyGap = tier <= 2 ? 0 : tier <= 4 ? 0.24 : tier <= 7 ? 0.38 : 0.5;
    pickMelodyLine(rhGroups, easyGap);
  } else if (difficulty === 'medium') {
    if (tier <= 2) {
      // Low-tier songs keep their full playable arrangement on Medium
      for (const grp of rhGroups) {
        for (const n of pickReachableChord(grp, true, 12, 3)) keptIds.add(n.id);
      }
      for (const grp of lhGroups) {
        for (const n of pickReachableChord(grp, false, 12, 3)) keptIds.add(n.id);
      }
    } else {
      const rhGap = tier <= 4 ? 0.16 : tier <= 7 ? 0.24 : 0.32;
      const lhGap = tier <= 4 ? 0.5 : tier <= 7 ? 0.72 : 0.9;
      pickMelodyLine(rhGroups, rhGap);
      let lastBassTime = -1;
      for (const grp of lhGroups) {
        const root = grp[0];
        if (lastBassTime >= 0 && root.time - lastBassTime < lhGap) continue;
        keptIds.add(root.id);
        lastBassTime = root.time;
      }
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
  tier = 5
): NoteEvent[] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Right hand: reuse the exact solo difficulty chart for right-hand notes
  const rightChart = buildDifficultyNotes(sorted, rightDifficulty, tier);
  const keptIds = new Set<string>();
  for (const n of rightChart) {
    if (n.hand === 'right' && !n.backingOnly) keptIds.add(n.id);
  }

  // Left hand: gentle bass line on Easy, otherwise reuse buildDifficultyNotes for left-hand notes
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
    const easyBassGap = tier <= 2 ? 0.5 : tier <= 4 ? 0.78 : tier <= 7 ? 0.98 : 1.15;
    let lastBassTime = -1;
    for (const grp of lhGroups) {
      const root = grp[0];
      if (lastBassTime >= 0 && root.time - lastBassTime < easyBassGap) continue;
      keptIds.add(root.id);
      lastBassTime = root.time;
    }
  } else {
    const leftChart = buildDifficultyNotes(sorted, leftDifficulty, tier);
    for (const n of leftChart) {
      if (n.hand === 'left' && !n.backingOnly) keptIds.add(n.id);
    }
  }

  return sorted.map((n) => ({
    ...n,
    backingOnly: !keptIds.has(n.id),
  }));
}
