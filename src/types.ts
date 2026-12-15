export type Hand = 'left' | 'right';
export type HandMode = 'both' | 'right' | 'left';
export type GameMode = 'arcade' | 'wait' | 'listen' | 'freeplay';
export type ThemeMode = 'neon' | 'studio';
export type PlayDifficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type Difficulty = 'Beginner' | 'Easy' | 'Intermediate' | 'Challenge' | 'Custom';
export type HitJudgment = 'perfect' | 'great' | 'good' | 'miss';
export type KeyboardRangeMode = 'auto' | '88';
export type NoteColorMode = 'auto' | 'hands' | 'rainbow';
export type InstrumentId =
  | 'piano'
  | 'epiano'
  | 'musicbox'
  | 'harpsichord'
  | 'organ'
  | 'strings'
  | 'chiptune';

export interface NoteEvent {
  id: string;
  midi: number; // 21 (A0) .. 108 (C8)
  time: number; // seconds from song start
  duration: number; // seconds
  velocity: number; // 0..1
  hand: Hand;
  name: string; // e.g. "C4"
  /** True when simplified out by Easy/Medium/Hard (can still play softly in backing audio) */
  backingOnly?: boolean;
}

export interface IntensityMetrics {
  tier: number; // 1..10
  tierLabel: string;
  rawScore: number; // 0..100
  avgNotesPerSec: number;
  peakNotesPerSec: number;
  avgChordSize: number;
  blackKeyRatio: number;
}

export interface SongData {
  id: string;
  title: string;
  artist: string;
  pack: string; // e.g. "Kids Songs 1", "Frozen", "Zelda: Across Hyrule"
  difficulty: Difficulty;
  intensityTier?: number; // 1..10 auto-computed from actual notes
  intensityMetrics?: IntensityMetrics;
  bpm: number;
  duration: number; // seconds
  notes: NoteEvent[];
  source: 'builtin' | 'imported';
  format: 'builtin' | 'midi' | 'musicxml';
  preferredInstrument?: InstrumentId; // undefined = Auto
  singleTrack?: boolean;
  splitPoint?: number; // default 60 (C4)
  addedAt: number;
}

export type NotePaletteId = 'phantom' | 'frost' | 'hyrule' | 'neonpop' | 'sunset' | 'galaxy';
export type SparkStyle = 'sparks' | 'stars' | 'hearts' | 'confetti' | 'fire';

export interface PlayerProfile {
  id: string;
  name: string;
  avatar: string;
  color: string;
  notePalette?: NotePaletteId;
  sparkStyle?: SparkStyle;
  preferredDifficulty?: PlayDifficulty;
  badge?: string;
  createdAt: number;
}

export interface HighScoreEntry {
  id: string;
  songId: string;
  profileId: string;
  score: number;
  accuracy: number; // 0..100
  maxCombo: number;
  stars: number; // 1..5
  perfect: number;
  great: number;
  good: number;
  miss: number;
  mode: GameMode;
  handMode: HandMode;
  playDifficulty?: PlayDifficulty;
  tempo: number; // e.g. 1.0
  date: number;
}

export interface MidiDeviceSummary {
  id: string;
  name: string;
  transport: 'usb' | 'bluetooth';
  connected: boolean;
}

export interface GameStats {
  score: number;
  combo: number;
  maxCombo: number;
  multiplier: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
  totalTargetNotes: number;
  hitNotes: number;
  accuracy: number;
  stars: number;
  lastJudgment: HitJudgment | null;
  lastJudgmentTime: number;
}

export interface AppSettings {
  theme: ThemeMode;
  synthForPlayer: boolean; // false = let Roland piano speakers play your notes
  backingHandAudio: boolean; // play muted hand / demo notes via Web Audio or USB MIDI
  playBackingOnPiano?: boolean; // true = send Listen & Backing notes to connected USB piano speakers
  metronome: boolean;
  showNoteLabels: boolean;
  keyboardRange: KeyboardRangeMode;
  noteColorMode?: NoteColorMode;
  autoSwitchRolandTone?: boolean;
  rolandMidiChannel?: number; // 4 = Roland FP-30X/NUVOLA-GX live part, 1 = standard GM
  bleLatencyMs?: number; // 0..80 ms compensation applied to Bluetooth MIDI hits
  lookaheadSeconds: number; // 2.0 .. 4.5
}
