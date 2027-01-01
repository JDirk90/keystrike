export type Hand = 'left' | 'right';
export type HandMode = 'both' | 'right' | 'left';
export type GameMode = 'arcade' | 'wait' | 'listen' | 'freeplay';
export type ThemeMode = 'neon' | 'studio';
export type PlayDifficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type Difficulty = 'Beginner' | 'Easy' | 'Intermediate' | 'Challenge' | 'Custom';
export type HitJudgment = 'perfect' | 'great' | 'good' | 'miss';
export type KeyboardRangeMode = 'auto' | '88';
export type KeyboardSize = 88 | 76 | 61 | 49;
export type NoteDisplayMode = 'finger' | 'letter' | 'off';
export type NoteColorMode = 'auto' | 'hands' | 'rainbow';
export type InstrumentId =
  | 'piano'
  | 'epiano'
  | 'musicbox'
  | 'harpsichord'
  | 'organ'
  | 'strings'
  | 'chiptune'
  // Band & orchestra
  | 'trumpet'
  | 'tuba'
  | 'accordion'
  | 'banjo'
  | 'xylophone'
  | 'kalimba'
  | 'steeldrums'
  | 'ocarina'
  // Voices
  | 'choir'
  | 'humming'
  | 'scat'
  // Silly
  | 'dog'
  | 'bird'
  | 'laughing'
  | 'bottle'
  | 'orchhit';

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
  soundDuration?: number; // full ringing length when the bar was shortened (engine/handReach.ts); playback uses this
  /** Optional textbook piano finger number (1 = thumb .. 5 = pinky), used on Practice warmups only */
  finger?: 1 | 2 | 3 | 4 | 5;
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
  /** True when the file explicitly wrote a tempo event (false when missing / defaulted) */
  hasExplicitTempo?: boolean;
  /** Quarter-note beats per measure (4 for 4/4, 3 for 3/4 or 6/8, 2 for 2/4) */
  beatsPerMeasure?: number;
  duration: number; // seconds
  notes: NoteEvent[];
  source: 'builtin' | 'imported';
  format: 'builtin' | 'midi' | 'musicxml';
  preferredInstrument?: InstrumentId; // undefined = Auto
  packSource?: 'folder' | 'guess' | 'manual'; // where the pack came from; 'manual' (set in the song's settings) is never overridden by a re-import
  singleTrack?: boolean; // true = the file didn't really say which hand plays what, so the game decides
  splitPoint?: number; // old fixed hand-split line (no longer used; kept so older saved songs still load)
  autoHandsVersion?: number; // which version of the automatic hand splitter assigned this song's hands
  pedal?: [number, number][]; // sustain pedal down..up intervals in seconds, read from the file (MIDI CC 64)
  addedAt: number;
}

export type NotePaletteId = 'phantom' | 'emerald' | 'frost' | 'hyrule' | 'neonpop' | 'sunset' | 'galaxy' | 'aurora';
export type SparkStyle = 'sparks' | 'stars' | 'hearts' | 'confetti' | 'fire';

export interface PlayerProfile {
  id: string;
  name: string;
  avatar: string;
  color: string;
  notePalette?: NotePaletteId;
  sparkStyle?: SparkStyle;
  preferredDifficulty?: PlayDifficulty;
  preferredHandMode?: HandMode; // remembered L / Both / R preference until changed
  favoriteSongIds?: string[]; // per-player favorited song IDs
  hiddenSongIds?: string[]; // per-player hidden song IDs (built-in or imported)
  hiddenPacks?: string[]; // per-player hidden pack names
  soundChoice?: InstrumentId; // the player's pick in the Sound menu; undefined = each song's own sound
  littleHands?: boolean; // ✋ Little Hands: no chords or holds wider than a 5th (see engine/handReach.ts)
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
  littleHands?: boolean; // played with ✋ Little Hands on (shown next to the score)
  /** Segregated Duet scoreboard fields (when true, only appears on the Duet leaderboard) */
  isDuet?: boolean;
  duetRightProfileId?: string;
  duetLeftDifficulty?: PlayDifficulty;
  duetRightDifficulty?: PlayDifficulty;
  duetLeftScore?: number;
  duetRightScore?: number;
  date: number;
}

export interface MidiDeviceSummary {
  id: string;
  name: string;
  transport: 'usb' | 'bluetooth';
  connected: boolean;
}

export interface DuetHandStats {
  hits: number;
  misses: number;
  combo: number;
  maxCombo: number;
  accuracy: number;
  score: number;
}

export interface DuetConfig {
  leftProfileId: string;
  rightProfileId: string;
  leftDifficulty: PlayDifficulty;
  rightDifficulty: PlayDifficulty;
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
  // Timing feedback (for the end-of-song screen)
  early?: number; // hits that were Great/Good because they came too soon
  late?: number; // ...or too late
  timingSumMs?: number; // sum of signed timing offsets (negative = early), for the average
  timedHits?: number;
  short?: number; // held notes let go clearly before their end
  long?: number; // held notes held clearly past their end
  // Per-player breakdown during Duet mode (Red = left, Blue = right)
  leftStats?: DuetHandStats;
  rightStats?: DuetHandStats;
}

export interface AppSettings {
  theme: ThemeMode;
  synthForPlayer: boolean; // "Tablet Plays My Notes": true only for keyboards without speakers
  backingHandAudio: boolean; // play muted hand / demo notes via Web Audio or USB MIDI
  metronome: boolean;
  showNoteLabels: boolean;
  showFingers?: boolean; // legacy (superseded by noteDisplay)
  noteDisplay?: NoteDisplayMode; // what rides on falling notes: 'finger' (default), 'letter', or 'off'
  keyboardRange: KeyboardRangeMode;
  keyboardSize?: KeyboardSize; // physical keys on connected keyboard (default 88; smaller keyboards auto-fit)
  noteColorMode?: NoteColorMode;
  notePalette?: NotePaletteId; // hand-color scheme: phantom (red/cyan), emerald (teal/blue), frost, hyrule, sunset, galaxy
  rolandMidiChannel?: number; // 4 = Roland FP-30X/NUVOLA-GX live part, 1 = standard GM
  bleLatencyMs?: number; // 0..80 ms compensation applied to Bluetooth MIDI hits (default 20)
  usbLatencyMs?: number; // 0..80 ms compensation applied to USB MIDI hits (default 0)
  lookaheadSeconds: number; // seconds of music shown above the keyboard (design value, not player-set)
  countIn?: boolean; // clicks on the 3-2-1 before the song (and before each practice-section pass)
  tabletVolume?: number; // 0..1 loudness of sounds made by the tablet/PC (Roland keeps its own knob)
}
