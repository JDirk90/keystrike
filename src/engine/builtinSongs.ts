import type { Difficulty, Hand, NoteEvent, SongData } from '../types';
import { midiToName, nameToMidi } from './musicUtils';
import { analyzeSongIntensity } from './difficultyEngine';

type RawNote = [
  pitch: string | string[],
  beat: number,
  durationBeats: number,
  hand: Hand,
  velocity?: number,
];

function buildSong(config: {
  id: string;
  title: string;
  artist: string;
  pack: string;
  difficulty: Difficulty;
  bpm: number;
  raw: RawNote[];
}): SongData {
  const beatSec = 60 / config.bpm;
  const notes: NoteEvent[] = [];
  let idx = 0;

  for (const [pitchOrChord, beat, durBeats, hand, vel = 0.78] of config.raw) {
    const pitches = Array.isArray(pitchOrChord) ? pitchOrChord : [pitchOrChord];
    for (const p of pitches) {
      const midi = nameToMidi(p);
      notes.push({
        id: `${config.id}-${idx++}`,
        midi,
        time: beat * beatSec,
        duration: Math.max(0.1, durBeats * beatSec * 0.9),
        velocity: vel,
        hand,
        name: midiToName(midi),
      });
    }
  }

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const duration = notes.reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
  const metrics = analyzeSongIntensity(notes, duration);

  return {
    id: config.id,
    title: config.title,
    artist: config.artist,
    pack: config.pack,
    difficulty: config.difficulty,
    intensityTier: metrics.tier,
    intensityMetrics: metrics,
    bpm: config.bpm,
    duration,
    notes,
    source: 'builtin',
    format: 'builtin',
    addedAt: 0,
  };
}

// =========================================================================
// KIDS SONGS 1 (5/5 Public Domain — Gentle Tier 1-2 Starters)
// =========================================================================

const hotCrossBunsRaw: RawNote[] = [
  // E D C - | E D C - | C C C C | D D D D | E D C - (twice)
  ['E4', 0, 1, 'right'], ['C3', 0, 4, 'left', 0.6],
  ['D4', 1, 1, 'right'],
  ['C4', 2, 2, 'right'],
  ['E4', 4, 1, 'right'], ['C3', 4, 4, 'left', 0.6],
  ['D4', 5, 1, 'right'],
  ['C4', 6, 2, 'right'],
  ['C4', 8, 0.5, 'right'], ['C4', 8.5, 0.5, 'right'], ['C4', 9, 0.5, 'right'], ['C4', 9.5, 0.5, 'right'],
  ['C3', 8, 2, 'left', 0.6],
  ['D4', 10, 0.5, 'right'], ['D4', 10.5, 0.5, 'right'], ['D4', 11, 0.5, 'right'], ['D4', 11.5, 0.5, 'right'],
  ['G3', 10, 2, 'left', 0.6],
  ['E4', 12, 1, 'right'], ['C3', 12, 4, 'left', 0.65],
  ['D4', 13, 1, 'right'],
  ['C4', 14, 2, 'right'],
];

const maryLambRaw: RawNote[] = [
  ['E4', 0, 1, 'right'], ['C3', 0, 4, 'left', 0.62],
  ['D4', 1, 1, 'right'],
  ['C4', 2, 1, 'right'],
  ['D4', 3, 1, 'right'],
  ['E4', 4, 1, 'right'], ['C3', 4, 4, 'left', 0.62],
  ['E4', 5, 1, 'right'],
  ['E4', 6, 2, 'right'],
  ['D4', 8, 1, 'right'], ['G3', 8, 4, 'left', 0.62],
  ['D4', 9, 1, 'right'],
  ['D4', 10, 2, 'right'],
  ['E4', 12, 1, 'right'], ['C3', 12, 4, 'left', 0.62],
  ['G4', 13, 1, 'right'],
  ['G4', 14, 2, 'right'],
  ['E4', 16, 1, 'right'], ['C3', 16, 4, 'left', 0.62],
  ['D4', 17, 1, 'right'],
  ['C4', 18, 1, 'right'],
  ['D4', 19, 1, 'right'],
  ['E4', 20, 1, 'right'], ['C3', 20, 4, 'left', 0.62],
  ['E4', 21, 1, 'right'],
  ['E4', 22, 1, 'right'],
  ['E4', 23, 1, 'right'],
  ['D4', 24, 1, 'right'], ['G3', 24, 4, 'left', 0.62],
  ['D4', 25, 1, 'right'],
  ['E4', 26, 1, 'right'],
  ['D4', 27, 1, 'right'],
  ['C4', 28, 3.5, 'right'], ['C3', 28, 3.5, 'left', 0.68],
];

const londonBridgeRaw: RawNote[] = [
  ['G4', 0, 1.5, 'right'], ['C3', 0, 4, 'left', 0.62],
  ['A4', 1.5, 0.5, 'right'],
  ['G4', 2, 1, 'right'],
  ['F4', 3, 1, 'right'],
  ['E4', 4, 1, 'right'], ['C3', 4, 4, 'left', 0.62],
  ['F4', 5, 1, 'right'],
  ['G4', 6, 2, 'right'],
  ['D4', 8, 1, 'right'], ['G3', 8, 4, 'left', 0.62],
  ['E4', 9, 1, 'right'],
  ['F4', 10, 2, 'right'],
  ['E4', 12, 1, 'right'], ['C3', 12, 4, 'left', 0.62],
  ['F4', 13, 1, 'right'],
  ['G4', 14, 2, 'right'],
  ['G4', 16, 1.5, 'right'], ['C3', 16, 4, 'left', 0.62],
  ['A4', 17.5, 0.5, 'right'],
  ['G4', 18, 1, 'right'],
  ['F4', 19, 1, 'right'],
  ['E4', 20, 1, 'right'], ['C3', 20, 4, 'left', 0.62],
  ['F4', 21, 1, 'right'],
  ['G4', 22, 2, 'right'],
  ['D4', 24, 2, 'right'], ['G3', 24, 4, 'left', 0.62],
  ['G4', 26, 2, 'right'],
  ['E4', 28, 1, 'right'], ['C3', 28, 3.5, 'left', 0.68],
  ['C4', 29, 2.5, 'right'],
];

const frereJacquesRaw: RawNote[] = [
  // C D E C (x2)
  ['C4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.62],
  ['D4', 1, 1, 'right'],
  ['E4', 2, 1, 'right'], ['G3', 2, 2, 'left', 0.62],
  ['C4', 3, 1, 'right'],
  ['C4', 4, 1, 'right'], ['C3', 4, 2, 'left', 0.62],
  ['D4', 5, 1, 'right'],
  ['E4', 6, 1, 'right'], ['G3', 6, 2, 'left', 0.62],
  ['C4', 7, 1, 'right'],
  // E F G - (x2)
  ['E4', 8, 1, 'right'], ['C3', 8, 2, 'left', 0.62],
  ['F4', 9, 1, 'right'],
  ['G4', 10, 2, 'right'], ['G3', 10, 2, 'left', 0.62],
  ['E4', 12, 1, 'right'], ['C3', 12, 2, 'left', 0.62],
  ['F4', 13, 1, 'right'],
  ['G4', 14, 2, 'right'], ['G3', 14, 2, 'left', 0.62],
  // G A G F E C (x2)
  ['G4', 16, 0.5, 'right'], ['A4', 16.5, 0.5, 'right'], ['C3', 16, 2, 'left', 0.62],
  ['G4', 17, 0.5, 'right'], ['F4', 17.5, 0.5, 'right'],
  ['E4', 18, 1, 'right'], ['G3', 18, 2, 'left', 0.62],
  ['C4', 19, 1, 'right'],
  ['G4', 20, 0.5, 'right'], ['A4', 20.5, 0.5, 'right'], ['C3', 20, 2, 'left', 0.62],
  ['G4', 21, 0.5, 'right'], ['F4', 21.5, 0.5, 'right'],
  ['E4', 22, 1, 'right'], ['G3', 22, 2, 'left', 0.62],
  ['C4', 23, 1, 'right'],
  // C G3 C - (x2)
  ['C4', 24, 1, 'right'], ['C3', 24, 2, 'left', 0.62],
  ['G3', 25, 1, 'right'],
  ['C4', 26, 2, 'right'], ['G2', 26, 2, 'left', 0.62],
  ['C4', 28, 1, 'right'], ['C3', 28, 2, 'left', 0.62],
  ['G3', 29, 1, 'right'],
  ['C4', 30, 2.5, 'right'], [['C3', 'G3'], 30, 2.5, 'left', 0.68],
];

const rowBoatRaw: RawNote[] = [
  // 6/8 feel mapped cleanly to 3-beat groups
  ['C4', 0, 1.5, 'right'], ['C3', 0, 3, 'left', 0.62],
  ['C4', 1.5, 1.5, 'right'],
  ['C4', 3, 1, 'right'], ['C3', 3, 3, 'left', 0.62],
  ['D4', 4, 0.5, 'right'],
  ['E4', 4.5, 1.5, 'right'],
  ['E4', 6, 1, 'right'], ['C3', 6, 3, 'left', 0.62],
  ['D4', 7, 0.5, 'right'],
  ['E4', 7.5, 1, 'right'],
  ['F4', 8.5, 0.5, 'right'],
  ['G4', 9, 3, 'right'], ['G3', 9, 3, 'left', 0.62],
  // Merrily merrily...
  ['C5', 12, 0.5, 'right'], ['C5', 12.5, 0.5, 'right'], ['C5', 13, 0.5, 'right'], ['C3', 12, 3, 'left', 0.62],
  ['G4', 13.5, 0.5, 'right'], ['G4', 14, 0.5, 'right'], ['G4', 14.5, 0.5, 'right'],
  ['E4', 15, 0.5, 'right'], ['E4', 15.5, 0.5, 'right'], ['E4', 16, 0.5, 'right'], ['C3', 15, 3, 'left', 0.62],
  ['C4', 16.5, 0.5, 'right'], ['C4', 17, 0.5, 'right'], ['C4', 17.5, 0.5, 'right'],
  ['G4', 18, 1, 'right'], ['G3', 18, 3, 'left', 0.62],
  ['F4', 19, 0.5, 'right'],
  ['E4', 19.5, 1, 'right'],
  ['D4', 20.5, 0.5, 'right'],
  ['C4', 21, 3, 'right'], [['C3', 'G3'], 21, 3, 'left', 0.68],
];

// =========================================================================
// KIDS SONGS 2 (5/5 Public Domain)
// =========================================================================

const itsyBitsyRaw: RawNote[] = [
  ['G3', 0, 0.5, 'right'],
  ['C4', 0.5, 1, 'right'], ['C3', 0.5, 2.5, 'left', 0.62],
  ['C4', 1.5, 0.5, 'right'],
  ['C4', 2, 1, 'right'],
  ['D4', 3, 0.5, 'right'], ['G3', 3, 2, 'left', 0.62],
  ['E4', 3.5, 1.5, 'right'],
  ['E4', 5, 1, 'right'], ['C3', 5, 2.5, 'left', 0.62],
  ['D4', 6, 0.5, 'right'],
  ['C4', 6.5, 1, 'right'],
  ['D4', 7.5, 0.5, 'right'], ['G3', 7.5, 2, 'left', 0.62],
  ['E4', 8, 1, 'right'],
  ['C4', 9, 2, 'right'], ['C3', 9, 2, 'left', 0.62],
  // Down came the rain
  ['E4', 11.5, 1, 'right'], ['C3', 11.5, 2.5, 'left', 0.62],
  ['E4', 12.5, 0.5, 'right'],
  ['F4', 13, 1, 'right'],
  ['G4', 14, 1.5, 'right'], ['G3', 14, 2, 'left', 0.62],
  ['G4', 15.5, 1, 'right'],
  ['F4', 16.5, 0.5, 'right'], ['F3', 16.5, 2, 'left', 0.62],
  ['E4', 17, 1, 'right'],
  ['F4', 18, 0.5, 'right'], ['G3', 18, 2, 'left', 0.62],
  ['G4', 18.5, 1, 'right'],
  ['E4', 19.5, 2, 'right'], ['C3', 19.5, 2, 'left', 0.62],
  // Out came the sun
  ['C4', 22, 1, 'right'], ['C3', 22, 2.5, 'left', 0.62],
  ['C4', 23, 0.5, 'right'],
  ['D4', 23.5, 1, 'right'],
  ['E4', 24.5, 1.5, 'right'], ['C3', 24.5, 2.5, 'left', 0.62],
  ['E4', 26, 1, 'right'],
  ['D4', 27, 0.5, 'right'], ['G3', 27, 2, 'left', 0.62],
  ['C4', 27.5, 1, 'right'],
  ['D4', 28.5, 0.5, 'right'],
  ['E4', 29, 1, 'right'],
  ['C4', 30, 2.5, 'right'], [['C3', 'G3'], 30, 2.5, 'left', 0.68],
];

const twinkleRaw: RawNote[] = [
  ['C4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.65],
  ['C4', 1, 1, 'right'],
  ['G4', 2, 1, 'right'], ['E3', 2, 2, 'left', 0.65],
  ['G4', 3, 1, 'right'],
  ['A4', 4, 1, 'right'], ['F3', 4, 2, 'left', 0.65],
  ['A4', 5, 1, 'right'],
  ['G4', 6, 2, 'right'], ['C3', 6, 2, 'left', 0.65],
  ['F4', 8, 1, 'right'], ['D3', 8, 2, 'left', 0.65],
  ['F4', 9, 1, 'right'],
  ['E4', 10, 1, 'right'], ['C3', 10, 2, 'left', 0.65],
  ['E4', 11, 1, 'right'],
  ['D4', 12, 1, 'right'], ['G3', 12, 2, 'left', 0.65],
  ['D4', 13, 1, 'right'],
  ['C4', 14, 2, 'right'], ['C3', 14, 2, 'left', 0.65],
  ['G4', 16, 1, 'right'], ['E3', 16, 2, 'left', 0.65],
  ['G4', 17, 1, 'right'],
  ['F4', 18, 1, 'right'], ['D3', 18, 2, 'left', 0.65],
  ['F4', 19, 1, 'right'],
  ['E4', 20, 1, 'right'], ['C3', 20, 2, 'left', 0.65],
  ['E4', 21, 1, 'right'],
  ['D4', 22, 2, 'right'], ['G3', 22, 2, 'left', 0.65],
  ['C4', 24, 1, 'right'], ['C3', 24, 2, 'left', 0.65],
  ['C4', 25, 1, 'right'],
  ['G4', 26, 1, 'right'], ['E3', 26, 2, 'left', 0.65],
  ['G4', 27, 1, 'right'],
  ['A4', 28, 1, 'right'], ['F3', 28, 2, 'left', 0.65],
  ['A4', 29, 1, 'right'],
  ['G4', 30, 2, 'right'], ['C3', 30, 2, 'left', 0.65],
  ['F4', 32, 1, 'right'], ['D3', 32, 2, 'left', 0.65],
  ['F4', 33, 1, 'right'],
  ['E4', 34, 1, 'right'], ['C3', 34, 2, 'left', 0.65],
  ['E4', 35, 1, 'right'],
  ['D4', 36, 1, 'right'], ['G3', 36, 2, 'left', 0.65],
  ['D4', 37, 1, 'right'],
  ['C4', 38, 2.5, 'right'], [['C3', 'G3'], 38, 2.5, 'left', 0.7],
];

const oldMacdonaldRaw: RawNote[] = [
  ['G4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.62],
  ['G4', 1, 1, 'right'],
  ['G4', 2, 1, 'right'], ['G3', 2, 2, 'left', 0.62],
  ['D4', 3, 1, 'right'],
  ['E4', 4, 1, 'right'], ['C3', 4, 2, 'left', 0.62],
  ['E4', 5, 1, 'right'],
  ['D4', 6, 2, 'right'], ['G3', 6, 2, 'left', 0.62],
  ['B4', 8, 1, 'right'], ['G3', 8, 2, 'left', 0.62],
  ['B4', 9, 1, 'right'],
  ['A4', 10, 1, 'right'], ['D3', 10, 2, 'left', 0.62],
  ['A4', 11, 1, 'right'],
  ['G4', 12, 3, 'right'], ['G3', 12, 3, 'left', 0.65],
  ['D4', 15, 1, 'right'],
  // And on that farm...
  ['G4', 16, 1, 'right'], ['G3', 16, 2, 'left', 0.62],
  ['G4', 17, 1, 'right'],
  ['G4', 18, 1, 'right'], ['D3', 18, 2, 'left', 0.62],
  ['D4', 19, 1, 'right'],
  ['E4', 20, 1, 'right'], ['C3', 20, 2, 'left', 0.62],
  ['E4', 21, 1, 'right'],
  ['D4', 22, 2, 'right'], ['G3', 22, 2, 'left', 0.62],
  ['B4', 24, 1, 'right'], ['G3', 24, 2, 'left', 0.62],
  ['B4', 25, 1, 'right'],
  ['A4', 26, 1, 'right'], ['D3', 26, 2, 'left', 0.62],
  ['A4', 27, 1, 'right'],
  ['G4', 28, 3, 'right'], [['G3', 'D4'], 28, 3, 'left', 0.68],
];

const baaBaaRaw: RawNote[] = [
  ['C4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.62],
  ['C4', 1, 1, 'right'],
  ['G4', 2, 1, 'right'], ['C3', 2, 2, 'left', 0.62],
  ['G4', 3, 1, 'right'],
  ['A4', 4, 0.5, 'right'], ['B4', 4.5, 0.5, 'right'], ['C5', 5, 0.5, 'right'], ['A4', 5.5, 0.5, 'right'],
  ['F3', 4, 2, 'left', 0.62],
  ['G4', 6, 2, 'right'], ['C3', 6, 2, 'left', 0.62],
  ['F4', 8, 1, 'right'], ['F3', 8, 2, 'left', 0.62],
  ['F4', 9, 1, 'right'],
  ['E4', 10, 1, 'right'], ['C3', 10, 2, 'left', 0.62],
  ['E4', 11, 1, 'right'],
  ['D4', 12, 1, 'right'], ['G3', 12, 2, 'left', 0.62],
  ['D4', 13, 1, 'right'],
  ['C4', 14, 2, 'right'], ['C3', 14, 2, 'left', 0.62],
  ['G4', 16, 1, 'right'], ['C3', 16, 2, 'left', 0.62],
  ['G4', 17, 0.5, 'right'], ['G4', 17.5, 0.5, 'right'],
  ['F4', 18, 1, 'right'], ['F3', 18, 2, 'left', 0.62],
  ['F4', 19, 1, 'right'],
  ['E4', 20, 1, 'right'], ['C3', 20, 2, 'left', 0.62],
  ['E4', 21, 0.5, 'right'], ['E4', 21.5, 0.5, 'right'],
  ['D4', 22, 2, 'right'], ['G3', 22, 2, 'left', 0.62],
  ['C4', 24, 1, 'right'], ['C3', 24, 2, 'left', 0.62],
  ['C4', 25, 1, 'right'],
  ['G4', 26, 1, 'right'], ['E3', 26, 2, 'left', 0.62],
  ['G4', 27, 1, 'right'],
  ['A4', 28, 1, 'right'], ['F3', 28, 2, 'left', 0.62],
  ['A4', 29, 1, 'right'],
  ['G4', 30, 2, 'right'], ['C3', 30, 2, 'left', 0.62],
  ['F4', 32, 1, 'right'], ['D3', 32, 2, 'left', 0.62],
  ['F4', 33, 1, 'right'],
  ['E4', 34, 1, 'right'], ['C3', 34, 2, 'left', 0.62],
  ['E4', 35, 1, 'right'],
  ['D4', 36, 1, 'right'], ['G3', 36, 2, 'left', 0.62],
  ['D4', 37, 1, 'right'],
  ['C4', 38, 2.5, 'right'], [['C3', 'G3'], 38, 2.5, 'left', 0.68],
];

const odeToJoyRaw: RawNote[] = [
  ['E4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.65],
  ['E4', 1, 1, 'right'],
  ['F4', 2, 1, 'right'], ['G3', 2, 2, 'left', 0.65],
  ['G4', 3, 1, 'right'],
  ['G4', 4, 1, 'right'], ['C3', 4, 2, 'left', 0.65],
  ['F4', 5, 1, 'right'],
  ['E4', 6, 1, 'right'], ['G3', 6, 2, 'left', 0.65],
  ['D4', 7, 1, 'right'],
  ['C4', 8, 1, 'right'], ['C3', 8, 2, 'left', 0.65],
  ['C4', 9, 1, 'right'],
  ['D4', 10, 1, 'right'], ['G3', 10, 2, 'left', 0.65],
  ['E4', 11, 1, 'right'],
  ['E4', 12, 1.5, 'right'], ['C3', 12, 2, 'left', 0.65],
  ['D4', 13.5, 0.5, 'right'],
  ['D4', 14, 2, 'right'], ['G3', 14, 2, 'left', 0.65],
  ['E4', 16, 1, 'right'], ['C3', 16, 2, 'left', 0.65],
  ['E4', 17, 1, 'right'],
  ['F4', 18, 1, 'right'], ['G3', 18, 2, 'left', 0.65],
  ['G4', 19, 1, 'right'],
  ['G4', 20, 1, 'right'], ['C3', 20, 2, 'left', 0.65],
  ['F4', 21, 1, 'right'],
  ['E4', 22, 1, 'right'], ['G3', 22, 2, 'left', 0.65],
  ['D4', 23, 1, 'right'],
  ['C4', 24, 1, 'right'], ['C3', 24, 2, 'left', 0.65],
  ['C4', 25, 1, 'right'],
  ['D4', 26, 1, 'right'], ['G3', 26, 2, 'left', 0.65],
  ['E4', 27, 1, 'right'],
  ['D4', 28, 1.5, 'right'], ['G3', 28, 2, 'left', 0.65],
  ['C4', 29.5, 0.5, 'right'],
  ['C4', 30, 2, 'right'], [['C3', 'G3'], 30, 2, 'left', 0.7],
  ['D4', 32, 1, 'right'], ['G3', 32, 2, 'left', 0.65],
  ['D4', 33, 1, 'right'],
  ['E4', 34, 1, 'right'], ['C3', 34, 2, 'left', 0.65],
  ['C4', 35, 1, 'right'],
  ['D4', 36, 1, 'right'], ['G3', 36, 2, 'left', 0.65],
  ['E4', 37, 0.5, 'right'], ['F4', 37.5, 0.5, 'right'],
  ['E4', 38, 1, 'right'], ['C3', 38, 2, 'left', 0.65],
  ['C4', 39, 1, 'right'],
  ['D4', 40, 1, 'right'], ['G3', 40, 2, 'left', 0.65],
  ['E4', 41, 0.5, 'right'], ['F4', 41.5, 0.5, 'right'],
  ['E4', 42, 1, 'right'], ['C3', 42, 2, 'left', 0.65],
  ['D4', 43, 1, 'right'],
  ['C4', 44, 1, 'right'], ['A3', 44, 2, 'left', 0.65],
  ['D4', 45, 1, 'right'],
  ['G3', 46, 2, 'right'], ['G2', 46, 2, 'left', 0.65],
  ['E4', 48, 1, 'right'], ['C3', 48, 2, 'left', 0.65],
  ['E4', 49, 1, 'right'],
  ['F4', 50, 1, 'right'], ['G3', 50, 2, 'left', 0.65],
  ['G4', 51, 1, 'right'],
  ['G4', 52, 1, 'right'], ['C3', 52, 2, 'left', 0.65],
  ['F4', 53, 1, 'right'],
  ['E4', 54, 1, 'right'], ['G3', 54, 2, 'left', 0.65],
  ['D4', 55, 1, 'right'],
  ['C4', 56, 1, 'right'], ['C3', 56, 2, 'left', 0.65],
  ['C4', 57, 1, 'right'],
  ['D4', 58, 1, 'right'], ['G3', 58, 2, 'left', 0.65],
  ['E4', 59, 1, 'right'],
  ['D4', 60, 1.5, 'right'], ['G3', 60, 2, 'left', 0.65],
  ['C4', 61.5, 0.5, 'right'],
  [['C4', 'E4'], 62, 2.5, 'right'], [['C3', 'G3'], 62, 2.5, 'left', 0.72],
];

// =========================================================================
// CHRISTMAS (5/5 Public Domain — Warm Holiday Piano Arrangements)
// =========================================================================

const silentNightRaw: RawNote[] = [
  // 3/4 waltz feel in C Major
  ['G4', 0, 1.5, 'right'], ['C3', 0, 1, 'left', 0.6], ['G3', 1, 1, 'left', 0.55], ['C4', 2, 1, 'left', 0.55],
  ['A4', 1.5, 0.5, 'right'],
  ['G4', 2, 1, 'right'],
  ['E4', 3, 3, 'right'], ['C3', 3, 1, 'left', 0.6], ['G3', 4, 1, 'left', 0.55], ['C4', 5, 1, 'left', 0.55],
  ['G4', 6, 1.5, 'right'], ['C3', 6, 1, 'left', 0.6], ['G3', 7, 1, 'left', 0.55], ['C4', 8, 1, 'left', 0.55],
  ['A4', 7.5, 0.5, 'right'],
  ['G4', 8, 1, 'right'],
  ['E4', 9, 3, 'right'], ['C3', 9, 1, 'left', 0.6], ['G3', 10, 1, 'left', 0.55], ['C4', 11, 1, 'left', 0.55],
  // All is calm, all is bright
  ['D5', 12, 2, 'right'], ['G2', 12, 1, 'left', 0.6], ['D3', 13, 1, 'left', 0.55], ['G3', 14, 1, 'left', 0.55],
  ['D5', 14, 1, 'right'],
  ['B4', 15, 3, 'right'], ['G2', 15, 1, 'left', 0.6], ['D3', 16, 1, 'left', 0.55], ['G3', 17, 1, 'left', 0.55],
  ['C5', 18, 2, 'right'], ['C3', 18, 1, 'left', 0.6], ['G3', 19, 1, 'left', 0.55], ['C4', 20, 1, 'left', 0.55],
  ['C5', 20, 1, 'right'],
  ['G4', 21, 3, 'right'], ['C3', 21, 1, 'left', 0.6], ['G3', 22, 1, 'left', 0.55], ['C4', 23, 1, 'left', 0.55],
  // Round yon virgin
  ['A4', 24, 2, 'right'], ['F2', 24, 1, 'left', 0.6], ['C3', 25, 1, 'left', 0.55], ['F3', 26, 1, 'left', 0.55],
  ['A4', 26, 1, 'right'],
  ['C5', 27, 1.5, 'right'], ['F2', 27, 1, 'left', 0.6], ['C3', 28, 1, 'left', 0.55], ['A3', 29, 1, 'left', 0.55],
  ['B4', 28.5, 0.5, 'right'],
  ['A4', 29, 1, 'right'],
  ['G4', 30, 1.5, 'right'], ['C3', 30, 1, 'left', 0.6], ['G3', 31, 1, 'left', 0.55], ['C4', 32, 1, 'left', 0.55],
  ['A4', 31.5, 0.5, 'right'],
  ['G4', 32, 1, 'right'],
  ['E4', 33, 3, 'right'], ['C3', 33, 1, 'left', 0.6], ['G3', 34, 1, 'left', 0.55], ['C4', 35, 1, 'left', 0.55],
  // Sleep in heavenly peace
  ['D5', 36, 2, 'right'], ['G2', 36, 1, 'left', 0.62], ['D3', 37, 1, 'left', 0.55], ['G3', 38, 1, 'left', 0.55],
  ['D5', 38, 1, 'right'],
  ['F5', 39, 1.5, 'right'], ['G2', 39, 1, 'left', 0.62], ['D3', 40, 1, 'left', 0.55], ['B3', 41, 1, 'left', 0.55],
  ['D5', 40.5, 0.5, 'right'],
  ['B4', 41, 1, 'right'],
  ['C5', 42, 3, 'right'], ['C3', 42, 1.5, 'left', 0.65], ['G3', 43.5, 1.5, 'left', 0.6],
  ['E5', 45, 3, 'right'], ['C3', 45, 3, 'left', 0.65],
  ['C5', 48, 1, 'right'], ['G2', 48, 3, 'left', 0.62],
  ['G4', 49, 1, 'right'],
  ['E4', 50, 1, 'right'],
  ['G4', 51, 1.5, 'right'], ['G2', 51, 3, 'left', 0.62],
  ['F4', 52.5, 0.5, 'right'],
  ['D4', 53, 1, 'right'],
  [['C4', 'E4'], 54, 4, 'right'], [['C3', 'G3'], 54, 4, 'left', 0.7],
];

const jingleBellsRaw: RawNote[] = [
  ['E4', 0, 1, 'right'], ['C3', 0, 2, 'left', 0.65],
  ['E4', 1, 1, 'right'],
  ['E4', 2, 2, 'right'], ['G3', 2, 2, 'left', 0.62],
  ['E4', 4, 1, 'right'], ['C3', 4, 2, 'left', 0.65],
  ['E4', 5, 1, 'right'],
  ['E4', 6, 2, 'right'], ['G3', 6, 2, 'left', 0.62],
  ['E4', 8, 1, 'right'], ['C3', 8, 2, 'left', 0.65],
  ['G4', 9, 1, 'right'],
  ['C4', 10, 1.5, 'right'], ['G3', 10, 2, 'left', 0.62],
  ['D4', 11.5, 0.5, 'right'],
  ['E4', 12, 3.5, 'right'], [['C3', 'G3'], 12, 3.5, 'left', 0.68],
  // Oh what fun
  ['F4', 16, 1, 'right'], ['F3', 16, 2, 'left', 0.65],
  ['F4', 17, 1, 'right'],
  ['F4', 18, 1.5, 'right'], ['A3', 18, 2, 'left', 0.62],
  ['F4', 19.5, 0.5, 'right'],
  ['F4', 20, 1, 'right'], ['C3', 20, 2, 'left', 0.65],
  ['E4', 21, 1, 'right'],
  ['E4', 22, 1, 'right'], ['G3', 22, 2, 'left', 0.62],
  ['E4', 23, 0.5, 'right'], ['E4', 23.5, 0.5, 'right'],
  ['E4', 24, 1, 'right'], ['D3', 24, 2, 'left', 0.65],
  ['D4', 25, 1, 'right'],
  ['D4', 26, 1, 'right'], ['A3', 26, 2, 'left', 0.62],
  ['E4', 27, 1, 'right'],
  ['D4', 28, 2, 'right'], ['G3', 28, 2, 'left', 0.65],
  ['G4', 30, 2, 'right'], ['G2', 30, 2, 'left', 0.65],
  // Repeat chorus to finish
  ['E4', 32, 1, 'right'], ['C3', 32, 2, 'left', 0.65],
  ['E4', 33, 1, 'right'],
  ['E4', 34, 2, 'right'], ['G3', 34, 2, 'left', 0.62],
  ['E4', 36, 1, 'right'], ['C3', 36, 2, 'left', 0.65],
  ['E4', 37, 1, 'right'],
  ['E4', 38, 2, 'right'], ['G3', 38, 2, 'left', 0.62],
  ['E4', 40, 1, 'right'], ['C3', 40, 2, 'left', 0.65],
  ['G4', 41, 1, 'right'],
  ['C4', 42, 1.5, 'right'], ['G3', 42, 2, 'left', 0.62],
  ['D4', 43.5, 0.5, 'right'],
  ['E4', 44, 3.5, 'right'], [['C3', 'G3'], 44, 3.5, 'left', 0.68],
  ['F4', 48, 1, 'right'], ['F3', 48, 2, 'left', 0.65],
  ['F4', 49, 1, 'right'],
  ['F4', 50, 1.5, 'right'], ['A3', 50, 2, 'left', 0.62],
  ['F4', 51.5, 0.5, 'right'],
  ['F4', 52, 1, 'right'], ['C3', 52, 2, 'left', 0.65],
  ['E4', 53, 1, 'right'],
  ['E4', 54, 1, 'right'], ['G3', 54, 2, 'left', 0.62],
  ['E4', 55, 0.5, 'right'], ['E4', 55.5, 0.5, 'right'],
  ['G4', 56, 1, 'right'], ['G3', 56, 2, 'left', 0.65],
  ['G4', 57, 1, 'right'],
  ['F4', 58, 1, 'right'], ['G2', 58, 2, 'left', 0.65],
  ['D4', 59, 1, 'right'],
  [['C4', 'E4'], 60, 3.5, 'right'], [['C3', 'G3'], 60, 3.5, 'left', 0.72],
];

const deckTheHallsRaw: RawNote[] = [
  ['G4', 0, 1.5, 'right'], ['C3', 0, 2, 'left', 0.65],
  ['F4', 1.5, 0.5, 'right'],
  ['E4', 2, 1, 'right'], ['G3', 2, 2, 'left', 0.62],
  ['D4', 3, 1, 'right'],
  ['C4', 4, 1, 'right'], ['C3', 4, 2, 'left', 0.65],
  ['D4', 5, 1, 'right'],
  ['E4', 6, 1, 'right'], ['G3', 6, 2, 'left', 0.62],
  ['C4', 7, 1, 'right'],
  ['D4', 8, 0.5, 'right'], ['E4', 8.5, 0.5, 'right'], ['F4', 9, 0.5, 'right'], ['D4', 9.5, 0.5, 'right'],
  ['G3', 8, 2, 'left', 0.65],
  ['E4', 10, 1.5, 'right'], ['C3', 10, 2, 'left', 0.65],
  ['D4', 11.5, 0.5, 'right'],
  ['C4', 12, 1, 'right'], ['G3', 12, 2, 'left', 0.62],
  ['B3', 13, 1, 'right'],
  ['C4', 14, 2, 'right'], ['C3', 14, 2, 'left', 0.65],
  // Bridge: Don we now
  ['D4', 16, 1.5, 'right'], ['G3', 16, 2, 'left', 0.65],
  ['E4', 17.5, 0.5, 'right'],
  ['F4', 18, 1, 'right'], ['D3', 18, 2, 'left', 0.62],
  ['D4', 19, 1, 'right'],
  ['E4', 20, 1.5, 'right'], ['C3', 20, 2, 'left', 0.65],
  ['F4', 21.5, 0.5, 'right'],
  ['G4', 22, 1, 'right'], ['G3', 22, 2, 'left', 0.62],
  ['D4', 23, 1, 'right'],
  ['E4', 24, 0.5, 'right'], ['F#4', 24.5, 0.5, 'right'], ['G4', 25, 1, 'right'], ['D3', 24, 2, 'left', 0.65],
  ['A4', 26, 0.5, 'right'], ['B4', 26.5, 0.5, 'right'], ['C5', 27, 1, 'right'], ['D3', 26, 2, 'left', 0.65],
  ['B4', 28, 1, 'right'], ['G3', 28, 2, 'left', 0.65],
  ['A4', 29, 1, 'right'],
  ['G4', 30, 2, 'right'], ['G2', 30, 2, 'left', 0.65],
  // Final verse
  ['G4', 32, 1.5, 'right'], ['C3', 32, 2, 'left', 0.65],
  ['F4', 33.5, 0.5, 'right'],
  ['E4', 34, 1, 'right'], ['G3', 34, 2, 'left', 0.62],
  ['D4', 35, 1, 'right'],
  ['C4', 36, 1, 'right'], ['C3', 36, 2, 'left', 0.65],
  ['D4', 37, 1, 'right'],
  ['E4', 38, 1, 'right'], ['G3', 38, 2, 'left', 0.62],
  ['C4', 39, 1, 'right'],
  ['A4', 40, 0.5, 'right'], ['A4', 40.5, 0.5, 'right'], ['A4', 41, 0.5, 'right'], ['A4', 41.5, 0.5, 'right'],
  ['F3', 40, 2, 'left', 0.65],
  ['G4', 42, 1.5, 'right'], ['C3', 42, 2, 'left', 0.65],
  ['F4', 43.5, 0.5, 'right'],
  ['E4', 44, 1, 'right'], ['G3', 44, 2, 'left', 0.65],
  ['D4', 45, 1, 'right'],
  [['C4', 'E4'], 46, 2.5, 'right'], [['C3', 'G3'], 46, 2.5, 'left', 0.72],
];

const merryChristmasRaw: RawNote[] = [
  // 3/4 time in C Major
  ['G3', 0, 1, 'right'],
  ['C4', 1, 1, 'right'], ['C3', 1, 3, 'left', 0.65],
  ['C4', 2, 0.5, 'right'], ['D4', 2.5, 0.5, 'right'], ['C4', 3, 0.5, 'right'], ['B3', 3.5, 0.5, 'right'],
  ['A3', 4, 1, 'right'], ['F3', 4, 3, 'left', 0.65],
  ['A3', 5, 1, 'right'],
  ['A3', 6, 1, 'right'],
  ['D4', 7, 1, 'right'], ['D3', 7, 3, 'left', 0.65],
  ['D4', 8, 0.5, 'right'], ['E4', 8.5, 0.5, 'right'], ['D4', 9, 0.5, 'right'], ['C4', 9.5, 0.5, 'right'],
  ['B3', 10, 1, 'right'], ['G2', 10, 3, 'left', 0.65],
  ['G3', 11, 1, 'right'],
  ['G3', 12, 1, 'right'],
  ['E4', 13, 1, 'right'], ['E3', 13, 3, 'left', 0.65],
  ['E4', 14, 0.5, 'right'], ['F4', 14.5, 0.5, 'right'], ['E4', 15, 0.5, 'right'], ['D4', 15.5, 0.5, 'right'],
  ['C4', 16, 1, 'right'], ['A2', 16, 2, 'left', 0.65],
  ['A3', 17, 1, 'right'],
  ['G3', 18, 0.5, 'right'], ['G3', 18.5, 0.5, 'right'],
  ['A3', 19, 1, 'right'], ['F3', 19, 1, 'left', 0.65],
  ['D4', 20, 1, 'right'], ['G3', 20, 1, 'left', 0.65],
  ['B3', 21, 1, 'right'], ['G2', 21, 1, 'left', 0.65],
  ['C4', 22, 2, 'right'], ['C3', 22, 2, 'left', 0.68],
  // Good tidings we bring
  ['G3', 24, 1, 'right'],
  ['C4', 25, 1, 'right'], ['C3', 25, 3, 'left', 0.65],
  ['C4', 26, 1, 'right'],
  ['C4', 27, 1, 'right'],
  ['B3', 28, 2, 'right'], ['G2', 28, 3, 'left', 0.65],
  ['B3', 30, 1, 'right'],
  ['C4', 31, 1, 'right'], ['A2', 31, 3, 'left', 0.65],
  ['B3', 32, 1, 'right'],
  ['A3', 33, 1, 'right'],
  ['G3', 34, 2, 'right'], ['G2', 34, 3, 'left', 0.65],
  ['D4', 36, 1, 'right'],
  ['E4', 37, 1, 'right'], ['C3', 37, 3, 'left', 0.65],
  ['D4', 38, 1, 'right'],
  ['C4', 39, 1, 'right'],
  ['G4', 40, 1, 'right'], ['G3', 40, 3, 'left', 0.65],
  ['G3', 41, 1, 'right'],
  ['G3', 42, 0.5, 'right'], ['G3', 42.5, 0.5, 'right'],
  ['A3', 43, 1, 'right'], ['F3', 43, 1, 'left', 0.65],
  ['D4', 44, 1, 'right'], ['G3', 44, 1, 'left', 0.65],
  ['B3', 45, 1, 'right'], ['G2', 45, 1, 'left', 0.65],
  [['C4', 'E4'], 46, 3, 'right'], [['C3', 'G3'], 46, 3, 'left', 0.72],
];

const joyToTheWorldRaw: RawNote[] = [
  // C5 B4 A4 G4 | F4 E4 D4 C4
  ['C5', 0, 1, 'right'], [['C3', 'G3'], 0, 2, 'left', 0.68],
  ['B4', 1, 0.75, 'right'],
  ['A4', 1.75, 0.25, 'right'],
  ['G4', 2, 1.5, 'right'], ['C3', 2, 2, 'left', 0.65],
  ['F4', 3.5, 0.5, 'right'],
  ['E4', 4, 1, 'right'], ['F3', 4, 1, 'left', 0.65],
  ['D4', 5, 1, 'right'], ['G3', 5, 1, 'left', 0.65],
  ['C4', 6, 1.5, 'right'], ['C3', 6, 2, 'left', 0.68],
  ['G4', 7.5, 0.5, 'right'],
  ['A4', 8, 1.5, 'right'], ['F3', 8, 2, 'left', 0.65],
  ['A4', 9.5, 0.5, 'right'],
  ['B4', 10, 1.5, 'right'], ['G3', 10, 2, 'left', 0.65],
  ['B4', 11.5, 0.5, 'right'],
  ['C5', 12, 2.5, 'right'], [['C3', 'G3'], 12, 2.5, 'left', 0.7],
  // Let every heart prepare him room
  ['C5', 15, 0.5, 'right'], ['C5', 15.5, 0.5, 'right'],
  ['B4', 16, 0.5, 'right'], ['A4', 16.5, 0.5, 'right'], ['C3', 16, 2, 'left', 0.65],
  ['G4', 17, 0.75, 'right'], ['F4', 17.75, 0.25, 'right'],
  ['E4', 18, 0.5, 'right'], ['C5', 18.5, 0.5, 'right'], ['C3', 18, 2, 'left', 0.65],
  ['C5', 19, 0.5, 'right'], ['B4', 19.5, 0.5, 'right'],
  ['A4', 20, 0.5, 'right'], ['G4', 20.5, 0.5, 'right'], ['F3', 20, 2, 'left', 0.65],
  ['G4', 21, 0.75, 'right'], ['F4', 21.75, 0.25, 'right'],
  ['E4', 22, 1, 'right'], ['C3', 22, 2, 'left', 0.65],
  ['E4', 23, 0.5, 'right'], ['E4', 23.5, 0.5, 'right'],
  ['E4', 24, 0.5, 'right'], ['E4', 24.5, 0.5, 'right'], ['C3', 24, 2, 'left', 0.65],
  ['E4', 25, 0.5, 'right'], ['F4', 25.5, 0.5, 'right'],
  ['G4', 26, 1.5, 'right'], ['G3', 26, 2, 'left', 0.65],
  ['F4', 27.5, 0.25, 'right'], ['E4', 27.75, 0.25, 'right'],
  ['D4', 28, 0.5, 'right'], ['D4', 28.5, 0.5, 'right'], ['G2', 28, 2, 'left', 0.65],
  ['D4', 29, 0.5, 'right'], ['E4', 29.5, 0.5, 'right'],
  ['F4', 30, 1.5, 'right'], ['G3', 30, 2, 'left', 0.65],
  ['E4', 31.5, 0.25, 'right'], ['D4', 31.75, 0.25, 'right'],
  ['C4', 32, 0.5, 'right'], ['C5', 32.5, 1, 'right'], ['C3', 32, 2, 'left', 0.68],
  ['A4', 33.5, 0.5, 'right'],
  ['G4', 34, 0.75, 'right'], ['F4', 34.75, 0.25, 'right'], ['F3', 34, 1, 'left', 0.65],
  ['E4', 35, 0.5, 'right'], ['F4', 35.5, 0.5, 'right'], ['G3', 35, 1, 'left', 0.65],
  ['E4', 36, 1, 'right'], ['G2', 36, 1, 'left', 0.65],
  ['D4', 37, 1, 'right'], ['G2', 37, 1, 'left', 0.65],
  [['C4', 'E4', 'C5'], 38, 3, 'right'], [['C3', 'G3'], 38, 3, 'left', 0.75],
];

// =========================================================================
// CLASSICAL CLASSICS (Bonus Starter Pack — Tiers 4-8)
// =========================================================================

const canonRaw: RawNote[] = (() => {
  const out: RawNote[] = [];
  const bassSeq: Array<[string, string]> = [
    ['D3', 'A3'], ['A2', 'E3'], ['B2', 'F#3'], ['F#2', 'C#3'],
    ['G2', 'D3'], ['D2', 'A2'], ['G2', 'D3'], ['A2', 'E3'],
  ];
  const rh1 = ['F#5', 'E5', 'D5', 'C#5', 'B4', 'A4', 'B4', 'C#5'];
  bassSeq.forEach(([b1, b2], i) => {
    const t = i * 2;
    out.push([b1, t, 1, 'left', 0.65], [b2, t + 1, 1, 'left', 0.58]);
    out.push([rh1[i], t, 2, 'right', 0.78]);
  });
  const rh2: Array<[string, number, number]> = [
    ['D5', 0, 1], ['F#5', 1, 1], ['A5', 2, 1], ['G5', 3, 1],
    ['F#5', 4, 1], ['D5', 5, 1], ['F#5', 6, 1], ['E5', 7, 1],
    ['D5', 8, 1], ['B4', 9, 1], ['D5', 10, 1], ['A4', 11, 1],
    ['G4', 12, 1], ['B4', 13, 1], ['A4', 14, 1], ['G4', 15, 1],
  ];
  bassSeq.forEach(([b1, b2], i) => {
    const t = 16 + i * 2;
    out.push([b1, t, 1, 'left', 0.65], [b2, t + 1, 1, 'left', 0.58]);
  });
  rh2.forEach(([p, off, dur]) => out.push([p, 16 + off, dur, 'right', 0.8]));
  const rh3: Array<[string, number, number]> = [
    ['F#5', 0, 0.5], ['E5', 0.5, 0.5], ['F#5', 1, 0.5], ['D5', 1.5, 0.5],
    ['E5', 2, 0.5], ['C#5', 2.5, 0.5], ['A4', 3, 0.5], ['E5', 3.5, 0.5],
    ['D5', 4, 0.5], ['C#5', 4.5, 0.5], ['D5', 5, 0.5], ['B4', 5.5, 0.5],
    ['C#5', 6, 0.5], ['A4', 6.5, 0.5], ['F#4', 7, 0.5], ['A4', 7.5, 0.5],
    ['B4', 8, 0.5], ['G4', 8.5, 0.5], ['B4', 9, 0.5], ['D5', 9.5, 0.5],
    ['A4', 10, 0.5], ['F#4', 10.5, 0.5], ['A4', 11, 0.5], ['D5', 11.5, 0.5],
    ['B4', 12, 0.5], ['G4', 12.5, 0.5], ['D5', 13, 0.5], ['B4', 13.5, 0.5],
    ['C#5', 14, 0.5], ['A4', 14.5, 0.5], ['E5', 15, 0.5], ['C#5', 15.5, 0.5],
  ];
  bassSeq.forEach(([b1, b2], i) => {
    const t = 32 + i * 2;
    out.push([b1, t, 1, 'left', 0.68], [b2, t + 1, 1, 'left', 0.6]);
  });
  rh3.forEach(([p, off, dur]) => out.push([p, 32 + off, dur, 'right', 0.82]));
  out.push([['D5', 'F#5'], 48, 3, 'right', 0.85], [['D3', 'A3'], 48, 3, 'left', 0.72]);
  return out;
})();

const minuetRaw: RawNote[] = [
  ['D5', 0, 1, 'right'], [['G3', 'B3'], 0, 2, 'left', 0.65],
  ['G4', 1, 0.5, 'right'], ['A4', 1.5, 0.5, 'right'],
  ['B4', 2, 0.5, 'right'], ['C5', 2.5, 0.5, 'right'], ['A3', 2, 1, 'left', 0.65],
  ['D5', 3, 1, 'right'], ['B3', 3, 3, 'left', 0.65],
  ['G4', 4, 1, 'right'], ['G4', 5, 1, 'right'],
  ['E5', 6, 1, 'right'], ['C4', 6, 3, 'left', 0.65],
  ['C5', 7, 0.5, 'right'], ['D5', 7.5, 0.5, 'right'],
  ['E5', 8, 0.5, 'right'], ['F#5', 8.5, 0.5, 'right'],
  ['G5', 9, 1, 'right'], ['B3', 9, 3, 'left', 0.65],
  ['G4', 10, 1, 'right'], ['G4', 11, 1, 'right'],
  ['C5', 12, 1, 'right'], ['A3', 12, 3, 'left', 0.65],
  ['D5', 13, 0.5, 'right'], ['C5', 13.5, 0.5, 'right'],
  ['B4', 14, 0.5, 'right'], ['A4', 14.5, 0.5, 'right'],
  ['B4', 15, 1, 'right'], ['G3', 15, 3, 'left', 0.65],
  ['C5', 16, 0.5, 'right'], ['B4', 16.5, 0.5, 'right'],
  ['A4', 17, 0.5, 'right'], ['G4', 17.5, 0.5, 'right'],
  ['F#4', 18, 1, 'right'], ['D3', 18, 2, 'left', 0.65],
  ['G4', 19, 0.5, 'right'], ['A4', 19.5, 0.5, 'right'],
  ['B4', 20, 0.5, 'right'], ['G4', 20.5, 0.5, 'right'], ['F#3', 20, 1, 'left', 0.65],
  ['A4', 21, 3, 'right'], ['D3', 21, 1, 'left', 0.65], ['F#3', 22, 1, 'left', 0.62], ['A3', 23, 1, 'left', 0.62],
  ['D5', 24, 1, 'right'], ['B3', 24, 2, 'left', 0.65],
  ['G4', 25, 0.5, 'right'], ['A4', 25.5, 0.5, 'right'],
  ['B4', 26, 0.5, 'right'], ['C5', 26.5, 0.5, 'right'], ['A3', 26, 1, 'left', 0.65],
  ['D5', 27, 1, 'right'], ['B3', 27, 3, 'left', 0.65],
  ['G4', 28, 1, 'right'], ['G4', 29, 1, 'right'],
  ['E5', 30, 1, 'right'], ['C4', 30, 3, 'left', 0.65],
  ['C5', 31, 0.5, 'right'], ['D5', 31.5, 0.5, 'right'],
  ['E5', 32, 0.5, 'right'], ['F#5', 32.5, 0.5, 'right'],
  ['G5', 33, 1, 'right'], ['B3', 33, 3, 'left', 0.65],
  ['G4', 34, 1, 'right'], ['G4', 35, 1, 'right'],
  ['C5', 36, 1, 'right'], ['A3', 36, 3, 'left', 0.65],
  ['D5', 37, 0.5, 'right'], ['C5', 37.5, 0.5, 'right'],
  ['B4', 38, 0.5, 'right'], ['A4', 38.5, 0.5, 'right'],
  ['B4', 39, 1, 'right'], ['G3', 39, 3, 'left', 0.65],
  ['C5', 40, 0.5, 'right'], ['B4', 40.5, 0.5, 'right'],
  ['A4', 41, 0.5, 'right'], ['G4', 41.5, 0.5, 'right'],
  ['A4', 42, 1, 'right'], ['D3', 42, 1, 'left', 0.65],
  ['B4', 43, 0.5, 'right'], ['A4', 43.5, 0.5, 'right'], ['F#3', 43, 1, 'left', 0.65],
  ['G4', 44, 0.5, 'right'], ['F#4', 44.5, 0.5, 'right'], ['D3', 44, 1, 'left', 0.65],
  ['G4', 45, 3, 'right'], [['G2', 'G3'], 45, 3, 'left', 0.72],
];

const furEliseRaw: RawNote[] = (() => {
  const out: RawNote[] = [];
  const addMainMotif = (start: number) => {
    out.push(
      ['E5', start + 0, 0.5, 'right'], ['D#5', start + 0.5, 0.5, 'right'],
      ['E5', start + 1, 0.5, 'right'], ['D#5', start + 1.5, 0.5, 'right'],
      ['E5', start + 2, 0.5, 'right'], ['B4', start + 2.5, 0.5, 'right'],
      ['D5', start + 3, 0.5, 'right'], ['C5', start + 3.5, 0.5, 'right'],
      ['A4', start + 4, 1.5, 'right'], ['A2', start + 4, 0.5, 'left', 0.65],
      ['E3', start + 4.5, 0.5, 'left', 0.65], ['A3', start + 5, 0.5, 'left', 0.65],
      ['C4', start + 5.5, 0.5, 'right'], ['E4', start + 6, 0.5, 'right'],
      ['A4', start + 6.5, 0.5, 'right'], ['B4', start + 7, 1.5, 'right'],
      ['E2', start + 7, 0.5, 'left', 0.65], ['E3', start + 7.5, 0.5, 'left', 0.65],
      ['G#3', start + 8, 0.5, 'left', 0.65], ['E4', start + 8.5, 0.5, 'right'],
      ['G#4', start + 9, 0.5, 'right'], ['B4', start + 9.5, 0.5, 'right'],
      ['C5', start + 10, 1.5, 'right'], ['A2', start + 10, 0.5, 'left', 0.65],
      ['E3', start + 10.5, 0.5, 'left', 0.65], ['A3', start + 11, 0.5, 'left', 0.65],
      ['E4', start + 11.5, 0.5, 'right'], ['E5', start + 12, 0.5, 'right'],
      ['D#5', start + 12.5, 0.5, 'right'], ['E5', start + 13, 0.5, 'right'],
      ['D#5', start + 13.5, 0.5, 'right'], ['E5', start + 14, 0.5, 'right'],
      ['B4', start + 14.5, 0.5, 'right'], ['D5', start + 15, 0.5, 'right'],
      ['C5', start + 15.5, 0.5, 'right'], ['A4', start + 16, 1.5, 'right'],
      ['A2', start + 16, 0.5, 'left', 0.65], ['E3', start + 16.5, 0.5, 'left', 0.65],
      ['A3', start + 17, 0.5, 'left', 0.65], ['C4', start + 17.5, 0.5, 'right'],
      ['E4', start + 18, 0.5, 'right'], ['A4', start + 18.5, 0.5, 'right'],
      ['B4', start + 19, 1.5, 'right'], ['E2', start + 19, 0.5, 'left', 0.65],
      ['E3', start + 19.5, 0.5, 'left', 0.65], ['G#3', start + 20, 0.5, 'left', 0.65],
      ['E4', start + 20.5, 0.5, 'right'], ['C5', start + 21, 0.5, 'right'],
      ['B4', start + 21.5, 0.5, 'right'], ['A4', start + 22, 2, 'right'],
      ['A2', start + 22, 0.5, 'left', 0.68], ['E3', start + 22.5, 0.5, 'left', 0.68],
      ['A3', start + 23, 1, 'left', 0.68]
    );
  };
  addMainMotif(0);
  const bStart = 24;
  out.push(
    ['B4', bStart + 0, 0.5, 'right'], ['C5', bStart + 0.5, 0.5, 'right'],
    ['D5', bStart + 1, 0.5, 'right'], ['E5', bStart + 1.5, 1.5, 'right'],
    ['C3', bStart + 1.5, 0.5, 'left', 0.65], ['G3', bStart + 2, 0.5, 'left', 0.65],
    ['C4', bStart + 2.5, 0.5, 'left', 0.65], ['G4', bStart + 3, 0.5, 'right'],
    ['F5', bStart + 3.5, 0.5, 'right'], ['E5', bStart + 4, 0.5, 'right'],
    ['D5', bStart + 4.5, 1.5, 'right'], ['G2', bStart + 4.5, 0.5, 'left', 0.65],
    ['G3', bStart + 5, 0.5, 'left', 0.65], ['B3', bStart + 5.5, 0.5, 'left', 0.65],
    ['F4', bStart + 6, 0.5, 'right'], ['E5', bStart + 6.5, 0.5, 'right'],
    ['D5', bStart + 7, 0.5, 'right'], ['C5', bStart + 7.5, 1.5, 'right'],
    ['A2', bStart + 7.5, 0.5, 'left', 0.65], ['E3', bStart + 8, 0.5, 'left', 0.65],
    ['A3', bStart + 8.5, 0.5, 'left', 0.65], ['E4', bStart + 9, 0.5, 'right'],
    ['D5', bStart + 9.5, 0.5, 'right'], ['C5', bStart + 10, 0.5, 'right'],
    ['B4', bStart + 10.5, 1.5, 'right'], ['E2', bStart + 10.5, 0.5, 'left', 0.65],
    ['E3', bStart + 11, 0.5, 'left', 0.65], ['G#3', bStart + 11.5, 0.5, 'left', 0.65]
  );
  addMainMotif(36);
  return out;
})();

const moonlightRaw: RawNote[] = (() => {
  const out: RawNote[] = [];
  const bars: Array<{ bass: string[]; tri: [string, string, string]; melody?: Array<[string, number, number]> }> = [
    { bass: ['C#2', 'C#3'], tri: ['G#3', 'C#4', 'E4'] },
    { bass: ['B1', 'B2'], tri: ['G#3', 'C#4', 'E4'] },
    { bass: ['A1', 'A2'], tri: ['A3', 'C#4', 'E4'] },
    { bass: ['F#1', 'F#2'], tri: ['A3', 'D4', 'F#4'] },
    { bass: ['G#1', 'G#2'], tri: ['G#3', 'C#4', 'E4'], melody: [['G#4', 3, 0.67], ['G#4', 3.67, 0.33]] },
    { bass: ['C#2', 'C#3'], tri: ['G#3', 'C#4', 'E4'], melody: [['G#4', 0, 3], ['G#4', 3, 0.67], ['G#4', 3.67, 0.33]] },
    { bass: ['C#2', 'C#3'], tri: ['G#3', 'D#4', 'F#4'], melody: [['A4', 0, 2], ['A4', 2, 2]] },
    { bass: ['C#2', 'C#3'], tri: ['G#3', 'C#4', 'E4'], melody: [['G#4', 0, 2], ['F#4', 2, 2]] },
    { bass: ['G#1', 'G#2'], tri: ['G#3', 'B3', 'D#4'], melody: [['E4', 0, 4]] },
  ];
  bars.forEach((bar, barIdx) => {
    const t0 = barIdx * 4;
    out.push([bar.bass, t0, 3.85, 'left', 0.62]);
    for (let beat = 0; beat < 4; beat++) {
      for (let sub = 0; sub < 3; sub++) {
        out.push([bar.tri[sub], t0 + beat + sub / 3, 0.33, 'right', 0.64]);
      }
    }
    if (bar.melody) {
      for (const [mp, off, dur] of bar.melody) out.push([mp, t0 + off, dur, 'right', 0.85]);
    }
  });
  out.push([['C#2', 'C#3'], 36, 3.5, 'left', 0.65], [['G#3', 'C#4', 'E4'], 36, 3.5, 'right', 0.72]);
  return out;
})();

export const BUILTIN_SONGS: SongData[] = [
  // Kids Songs 1
  buildSong({ id: 'builtin-hot-cross-buns', title: 'Hot Cross Buns', artist: 'Traditional', pack: 'Kids Songs 1', difficulty: 'Beginner', bpm: 92, raw: hotCrossBunsRaw }),
  buildSong({ id: 'builtin-mary-lamb', title: 'Mary Had a Little Lamb', artist: 'Traditional', pack: 'Kids Songs 1', difficulty: 'Beginner', bpm: 100, raw: maryLambRaw }),
  buildSong({ id: 'builtin-london-bridge', title: 'London Bridge Is Falling Down', artist: 'Traditional', pack: 'Kids Songs 1', difficulty: 'Beginner', bpm: 104, raw: londonBridgeRaw }),
  buildSong({ id: 'builtin-frere-jacques', title: 'Frère Jacques', artist: 'Traditional', pack: 'Kids Songs 1', difficulty: 'Beginner', bpm: 106, raw: frereJacquesRaw }),
  buildSong({ id: 'builtin-row-boat', title: 'Row Row Row Your Boat', artist: 'Traditional', pack: 'Kids Songs 1', difficulty: 'Beginner', bpm: 100, raw: rowBoatRaw }),

  // Kids Songs 2
  buildSong({ id: 'builtin-itsy-bitsy', title: 'Itsy Bitsy Spider', artist: 'Traditional', pack: 'Kids Songs 2', difficulty: 'Beginner', bpm: 104, raw: itsyBitsyRaw }),
  buildSong({ id: 'builtin-twinkle', title: 'Twinkle Twinkle Little Star', artist: 'Traditional', pack: 'Kids Songs 2', difficulty: 'Beginner', bpm: 100, raw: twinkleRaw }),
  buildSong({ id: 'builtin-old-macdonald', title: 'Old MacDonald Had a Farm', artist: 'Traditional', pack: 'Kids Songs 2', difficulty: 'Beginner', bpm: 108, raw: oldMacdonaldRaw }),
  buildSong({ id: 'builtin-baa-baa', title: 'Baa Baa Black Sheep', artist: 'Traditional', pack: 'Kids Songs 2', difficulty: 'Beginner', bpm: 102, raw: baaBaaRaw }),
  buildSong({ id: 'builtin-ode-to-joy', title: 'Ode to Joy', artist: 'Ludwig van Beethoven', pack: 'Kids Songs 2', difficulty: 'Easy', bpm: 112, raw: odeToJoyRaw }),

  // Christmas
  buildSong({ id: 'builtin-silent-night', title: 'Silent Night', artist: 'Franz Xaver Gruber', pack: 'Christmas', difficulty: 'Easy', bpm: 84, raw: silentNightRaw }),
  buildSong({ id: 'builtin-jingle-bells', title: 'Jingle Bells', artist: 'James Lord Pierpont', pack: 'Christmas', difficulty: 'Easy', bpm: 122, raw: jingleBellsRaw }),
  buildSong({ id: 'builtin-deck-the-halls', title: 'Deck the Halls', artist: 'Traditional Welsh', pack: 'Christmas', difficulty: 'Easy', bpm: 118, raw: deckTheHallsRaw }),
  buildSong({ id: 'builtin-merry-christmas', title: 'We Wish You a Merry Christmas', artist: 'Traditional English', pack: 'Christmas', difficulty: 'Easy', bpm: 126, raw: merryChristmasRaw }),
  buildSong({ id: 'builtin-joy-to-the-world', title: 'Joy to the World', artist: 'Lowell Mason / Handel', pack: 'Christmas', difficulty: 'Intermediate', bpm: 108, raw: joyToTheWorldRaw }),

  // Classical Classics (Bonus)
  buildSong({ id: 'builtin-canon-d', title: 'Canon in D (Theme)', artist: 'Johann Pachelbel', pack: 'Classical Classics', difficulty: 'Easy', bpm: 86, raw: canonRaw }),
  buildSong({ id: 'builtin-minuet-g', title: 'Minuet in G Major', artist: 'Christian Petzold / J.S. Bach', pack: 'Classical Classics', difficulty: 'Intermediate', bpm: 118, raw: minuetRaw }),
  buildSong({ id: 'builtin-fur-elise', title: 'Für Elise (Main Theme)', artist: 'Ludwig van Beethoven', pack: 'Classical Classics', difficulty: 'Intermediate', bpm: 124, raw: furEliseRaw }),
  buildSong({ id: 'builtin-moonlight', title: 'Moonlight Sonata (Opening)', artist: 'Ludwig van Beethoven', pack: 'Classical Classics', difficulty: 'Challenge', bpm: 56, raw: moonlightRaw }),
];
