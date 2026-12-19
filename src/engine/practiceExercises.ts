import type { Hand, NoteEvent, SongData } from '../types';
import { midiToName } from './musicUtils';

export interface PracticeExercise {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  song: SongData;
}

type RawPracticeNote = {
  midi: number;
  time: number;
  duration: number;
  hand: Hand;
  finger: 1 | 2 | 3 | 4 | 5;
  velocity?: number;
};

function makeNotes(prefix: string, events: RawPracticeNote[]): NoteEvent[] {
  return events.map((e, i) => ({
    id: `${prefix}_${i}`,
    midi: e.midi,
    time: e.time,
    duration: e.duration,
    velocity: e.velocity ?? 0.78,
    hand: e.hand,
    name: midiToName(e.midi),
    finger: e.finger,
  }));
}

function buildSong(
  id: string,
  title: string,
  bpm: number,
  notes: NoteEvent[]
): SongData {
  const duration =
    notes.length > 0
      ? Math.max(...notes.map((n) => n.time + n.duration)) + 0.8
      : 4;
  return {
    id,
    title,
    artist: 'Warmup',
    pack: 'Practice',
    difficulty: 'Beginner',
    intensityTier: 1,
    bpm,
    duration,
    notes,
    source: 'builtin',
    format: 'builtin',
    preferredInstrument: 'piano',
    addedAt: 0,
  };
}

function buildFiveFinger(): PracticeExercise {
  const step = 0.6;
  const seq: Array<[number, 1 | 2 | 3 | 4 | 5]> = [
    [60, 1],
    [62, 2],
    [64, 3],
    [65, 4],
    [67, 5],
    [65, 4],
    [64, 3],
    [62, 2],
    [60, 1],
  ];
  const notes = makeNotes(
    'five',
    seq.map(([midi, finger], i) => ({
      midi,
      time: i * step,
      duration: i === seq.length - 1 ? 1.1 : 0.48,
      hand: 'right' as const,
      finger,
    }))
  );
  return {
    id: 'warmup-five-finger',
    title: 'Middle C Position',
    subtitle: '5-finger warmup · C to G',
    icon: '✋',
    song: buildSong('warmup-five-finger', 'Middle C Position', 100, notes),
  };
}

function buildCMajorScale(): PracticeExercise {
  const step = 0.55;
  const rh: Array<[number, 1 | 2 | 3 | 4 | 5]> = [
    [60, 1], [62, 2], [64, 3], [65, 1], [67, 2], [69, 3], [71, 4], [72, 5],
    [71, 4], [69, 3], [67, 2], [65, 1], [64, 3], [62, 2], [60, 1],
  ];
  const lh: Array<[number, 1 | 2 | 3 | 4 | 5]> = [
    [48, 5], [50, 4], [52, 3], [53, 2], [55, 1], [57, 3], [59, 2], [60, 1],
    [59, 2], [57, 3], [55, 1], [53, 2], [52, 3], [50, 4], [48, 5],
  ];
  const raw: RawPracticeNote[] = [];
  rh.forEach(([midi, finger], i) => {
    raw.push({
      midi,
      time: i * step,
      duration: i === rh.length - 1 ? 1.1 : 0.44,
      hand: 'right',
      finger,
    });
  });
  lh.forEach(([midi, finger], i) => {
    raw.push({
      midi,
      time: i * step,
      duration: i === lh.length - 1 ? 1.1 : 0.44,
      hand: 'left',
      finger,
    });
  });
  const notes = makeNotes('cscale', raw);
  return {
    id: 'warmup-c-major-scale',
    title: 'C Major Scale',
    subtitle: 'Both hands · up & down',
    icon: '🎹',
    song: buildSong('warmup-c-major-scale', 'C Major Scale', 108, notes),
  };
}

function buildPopFourChords(): PracticeExercise {
  // C - G - Am - F with textbook voicings & fingerings
  const chords: Array<{ bass: number; treble: Array<[number, 1 | 2 | 3 | 4 | 5]> }> = [
    { bass: 48, treble: [[60, 1], [64, 3], [67, 5]] }, // C
    { bass: 43, treble: [[59, 1], [62, 2], [67, 5]] }, // G (1st inv)
    { bass: 45, treble: [[60, 1], [64, 2], [69, 5]] }, // Am (1st inv)
    { bass: 41, treble: [[60, 1], [65, 3], [69, 5]] }, // F (2nd inv)
  ];
  const raw: RawPracticeNote[] = [];
  let t = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of chords) {
      raw.push({ midi: c.bass, time: t, duration: 1.45, hand: 'left', finger: 5 });
      for (const [m, finger] of c.treble) {
        raw.push({ midi: m, time: t, duration: 1.45, hand: 'right', finger });
      }
      t += 1.65;
    }
  }
  const notes = makeNotes('pop4', raw);
  return {
    id: 'warmup-pop-chords',
    title: 'Pop 4 Chords',
    subtitle: 'C · G · Am · F',
    icon: '🎵',
    song: buildSong('warmup-pop-chords', 'Pop 4 Chords (C · G · Am · F)', 76, notes),
  };
}

function buildBrokenChords(): PracticeExercise {
  // Rolling C - G - Am - F arpeggios with textbook fingerings
  const chords: Array<{ bass: number; treble: Array<[number, 1 | 2 | 3 | 4 | 5]> }> = [
    { bass: 48, treble: [[60, 1], [64, 3], [67, 5], [64, 3]] }, // C
    { bass: 43, treble: [[59, 1], [62, 2], [67, 5], [62, 2]] }, // G
    { bass: 45, treble: [[60, 1], [64, 2], [69, 5], [64, 2]] }, // Am
    { bass: 41, treble: [[60, 1], [65, 3], [69, 5], [65, 3]] }, // F
  ];
  const step = 0.42;
  const raw: RawPracticeNote[] = [];
  let t = 0;
  for (const c of chords) {
    raw.push({ midi: c.bass, time: t, duration: step * 3.8, hand: 'left', finger: 5 });
    c.treble.forEach(([m, finger], i) => {
      raw.push({ midi: m, time: t + i * step, duration: 0.36, hand: 'right', finger });
    });
    t += step * 4.2;
  }
  // End cleanly on C chord
  raw.push({ midi: 48, time: t, duration: 1.3, hand: 'left', finger: 5 });
  ([[60, 1], [64, 3], [67, 5]] as Array<[number, 1 | 2 | 3 | 4 | 5]>).forEach(([m, finger]) =>
    raw.push({ midi: m, time: t, duration: 1.3, hand: 'right', finger })
  );

  const notes = makeNotes('broken', raw);
  return {
    id: 'warmup-broken-chords',
    title: 'Rolling Chords',
    subtitle: 'Left hold + right pattern',
    icon: '🌊',
    song: buildSong('warmup-broken-chords', 'Rolling Chords (C · G · Am · F)', 90, notes),
  };
}

function buildTwoHandIndependence(): PracticeExercise {
  // Steady slow 2-beat left-hand bass pulse (C3-G3 / F3-G3) while right hand plays a moving 5-finger tune
  const beat = 0.62;
  const raw: RawPracticeNote[] = [];

  // Left hand: steady half notes (every 2 beats) in C3..G3 five-finger position
  const lh: Array<[number, 1 | 2 | 3 | 4 | 5]> = [
    [48, 5], // beat 0: C3
    [55, 1], // beat 2: G3
    [48, 5], // beat 4: C3
    [55, 1], // beat 6: G3
    [53, 2], // beat 8: F3
    [55, 1], // beat 10: G3
    [52, 3], // beat 12: E3
    [48, 5], // beat 14: C3 (ending)
  ];
  lh.forEach(([midi, finger], i) => {
    raw.push({
      midi,
      time: i * 2 * beat,
      duration: i === lh.length - 1 ? beat * 2.0 : beat * 1.8,
      hand: 'left',
      finger,
    });
  });

  // Right hand: moving quarter-note melody (every beat) in C4..G4 five-finger position
  const rh: Array<[number, 1 | 2 | 3 | 4 | 5]> = [
    [60, 1], [62, 2], [64, 3], [65, 4],
    [67, 5], [65, 4], [64, 3], [62, 2],
    [65, 4], [64, 3], [67, 5], [65, 4],
    [64, 3], [62, 2], [60, 1],
  ];
  rh.forEach(([midi, finger], i) => {
    raw.push({
      midi,
      time: i * beat,
      duration: i === rh.length - 1 ? beat * 2.0 : beat * 0.82,
      hand: 'right',
      finger,
    });
  });

  const notes = makeNotes('indep', raw);
  return {
    id: 'warmup-two-hand',
    title: 'Two-Hand Independence',
    subtitle: 'Steady left pulse + moving right',
    icon: '⚖️',
    song: buildSong('warmup-two-hand', 'Two-Hand Independence', 96, notes),
  };
}

export const PRACTICE_EXERCISES: PracticeExercise[] = [
  buildFiveFinger(),
  buildTwoHandIndependence(),
  buildCMajorScale(),
  buildPopFourChords(),
  buildBrokenChords(),
];
