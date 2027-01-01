import React, { useEffect, useRef } from 'react';
import type {
  AppSettings,
  GameMode,
  GameStats,
  HandMode,
  HitJudgment,
  NoteEvent,
  PlayDifficulty,
  SongData,
  SparkStyle,
} from '../types';
import {
  buildKeyLayout,
  computeKeyboardRange,
  computeSongVolumeGain,
  fitNotesToKeyboardSize,
  levelNoteVelocity,
  midiToName,
  midiToShortName,
  type KeyRect,
} from '../engine/musicUtils';
import {
  buildDifficultyNotes,
  buildDuetNotes,
  PLAY_DIFFICULTY_INFO,
} from '../engine/difficultyEngine';
import { applyHandReach, REACH_LIMITS } from '../engine/handReach';
import {
  PEDAL_SETTINGS,
  cleanPedal,
  pedalDownAt,
  pedalRoles,
} from '../engine/pedal';
import { midiInput } from '../engine/midiInput';
import { audioSynth } from '../engine/audioSynth';
import { computeBeatGrid } from '../engine/beatGrid';
import { assignFingerings } from '../engine/fingering';
import { NOTE_PALETTES } from '../storage/db';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  style: SparkStyle;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  sub?: string; // smaller second line, e.g. EARLY / LATE under GOOD
  color: string;
  life: number;
  maxLife: number;
}

// Hand zones: how far ahead (song seconds) to look for where each hand plays next
const HAND_ZONE_LOOKAHEAD = 1.2;

// Short / Long on held notes: how far from the note's end counts as clearly off (song seconds)
const shortTolerance = (duration: number) => Math.max(0.15, duration * 0.25);
const longTolerance = (duration: number) => Math.max(0.3, duration * 0.25);

interface FreePlayRibbon {
  midi: number;
  startPerf: number;
  endPerf: number | null;
  color: string;
}

interface PianoHighwayProps {
  song: SongData | null;
  mode: GameMode;
  handMode: HandMode;
  playDifficulty: PlayDifficulty;
  sparkStyle: SparkStyle;
  tempo: number;
  isPlaying: boolean;
  seekTrigger: { time: number; seq: number } | null;
  restartSeq: number;
  /** ✋ Little Hands player: no chords or holds wider than a 5th (engine/handReach.ts) */
  littleHands?: boolean;
  /** Optional separate Little Hands flag for the Right (Blue) player in Duet mode */
  rightLittleHands?: boolean;
  /** When in Duet mode, separate difficulties for Red (left) and Blue (right) players */
  duetDifficulties?: { left: PlayDifficulty; right: PlayDifficulty } | null;
  /** Practising one section: only its notes show and count, and it loops with breathing room. */
  practiceRange?: { start: number; end: number } | null;
  settings: AppSettings;
  onTimeUpdate: (time: number, duration: number, waiting: boolean) => void;
  onStatsUpdate: (stats: GameStats) => void;
  /** results: each judged note's time, judgment, and Wait-mode pause seconds */
  onSongComplete: (stats: GameStats, results: { time: number; judgment: string; waitSec?: number }[]) => void;
  onMidiActivity?: (info: { noteName: string; velocity: number; sustain: boolean }) => void;
  /** Tap anywhere on the falling-notes highway above the piano to pause / resume */
  onTogglePlay?: () => void;
}

interface NoteState {
  status: 'pending' | 'hit' | 'missed';
  judgment?: HitJudgment;
  backingPlayed?: boolean;
}

const LEAD_IN_SECONDS = 2.0;
// Section practice: run-up before the section's first note, and breathing room after its last
const PRACTICE_LEAD_SECONDS = 2.0;
const PRACTICE_TAIL_SECONDS = 1.5;

/** Is this note part of the section being practised (always true when not practising)? */
const inPracticeRange = (n: NoteEvent, range: { start: number; end: number } | null | undefined) =>
  !range || (n.time >= range.start - 0.01 && n.time < range.end - 0.001);

function computeStars(accuracy: number): number {
  if (accuracy >= 95) return 5;
  if (accuracy >= 88) return 4;
  if (accuracy >= 75) return 3;
  if (accuracy >= 58) return 2;
  return 1;
}

// Chroma-Notes / Boomwhacker pitch-class rainbow colors (C=Red .. B=Purple)
// Black keys use noticeably darker, deeper tones so sharps/flats stand out immediately
const RAINBOW_PITCH_COLORS: Array<{ fill: string; top: string; darkText?: boolean }> = [
  { fill: '#ef4444', top: '#fca5a5' }, // 0  C  - Red
  { fill: '#7f1d1d', top: '#b91c1c' }, // 1  C# - Dark Crimson
  { fill: '#f97316', top: '#fdba74' }, // 2  D  - Orange
  { fill: '#7c2d12', top: '#c2410c' }, // 3  D# - Dark Rust
  { fill: '#eab308', top: '#fef08a', darkText: true }, // 4  E  - Yellow
  { fill: '#22c55e', top: '#86efac' }, // 5  F  - Green
  { fill: '#14532d', top: '#15803d' }, // 6  F# - Deep Forest
  { fill: '#06b6d4', top: '#67e8f9' }, // 7  G  - Cyan/Teal
  { fill: '#164e63', top: '#0e7490' }, // 8  G# - Deep Teal
  { fill: '#3b82f6', top: '#93c5fd' }, // 9  A  - Blue
  { fill: '#312e81', top: '#4338ca' }, // 10 A# - Deep Indigo
  { fill: '#a855f7', top: '#d8b4fe' }, // 11 B  - Purple
];

function getRainbowPitch(midi: number) {
  return RAINBOW_PITCH_COLORS[((midi % 12) + 12) % 12];
}

/** Colour notes by which note they are (true) or by which hand plays them (false). */
export function shouldUseRainbow(
  colorMode: AppSettings['noteColorMode'],
  _playDifficulty: PlayDifficulty,
  _gameMode: GameMode
): boolean {
  // Hand colors (Blue = Right, Red = Left) on every level by default; Rainbow stays available as an option
  return colorMode === 'rainbow';
}

function getThemeColors(theme: AppSettings['theme'], paletteId?: AppSettings['notePalette']) {
  const pal = NOTE_PALETTES[paletteId ?? 'phantom'] ?? NOTE_PALETTES.phantom;
  const isEmerald = paletteId === 'emerald';
  if (theme === 'studio') {
    return {
      bgTop: '#f4f1ea',
      bgBottom: '#e5dfd2',
      blackLane: 'rgba(14, 14, 20, 0.12)',
      octaveLine: 'rgba(14, 14, 20, 0.42)',
      groupLine: 'rgba(14, 14, 20, 0.16)',
      whiteLaneLine: 'rgba(14, 14, 20, 0.06)',
      beatLine: 'rgba(14, 14, 20, 0.08)',
      strikeLine: pal.rightFill,
      strikeGlow: 'rgba(16, 185, 129, 0.35)',
      rightFill: pal.rightFill,
      rightTop: pal.rightTop,
      rightBlackFill: pal.rightBlack,
      rightBlackTop: pal.rightFill,
      leftFill: pal.leftFill,
      leftTop: pal.leftTop,
      leftBlackFill: pal.leftBlack,
      leftBlackTop: pal.leftFill,
      mutedFill: 'rgba(90, 90, 110, 0.3)',
      whiteKey: '#ffffff',
      whiteKeyBorder: '#0e0e14',
      blackKey: '#121218',
      keyText: '#5a5a6e',
      middleC: '#d90429',
      waitGlow: '#ffd000',
      perfect: '#059669',
      great: '#0077ff',
      good: '#d97706',
      miss: '#d90429',
    };
  }
  const strikeAccent = isEmerald ? '#10b981' : paletteId && paletteId !== 'phantom' ? pal.rightFill : '#e60028';
  return {
    bgTop: isEmerald ? '#0a0f12' : '#161624',
    bgBottom: isEmerald ? '#0f171b' : '#1c1c2c',
    blackLane: isEmerald ? 'rgba(0, 0, 0, 0.56)' : 'rgba(0, 0, 0, 0.52)',
    octaveLine: 'rgba(255, 255, 255, 0.42)',
    groupLine: 'rgba(255, 255, 255, 0.13)',
    whiteLaneLine: 'rgba(255, 255, 255, 0.045)',
    beatLine: 'rgba(255, 255, 255, 0.06)',
    strikeLine: strikeAccent,
    strikeGlow: isEmerald ? 'rgba(16, 185, 129, 0.48)' : 'rgba(230, 0, 40, 0.38)',
    rightFill: pal.rightFill,
    rightTop: pal.rightTop,
    rightBlackFill: pal.rightBlack,
    rightBlackTop: pal.rightFill,
    leftFill: pal.leftFill,
    leftTop: pal.leftTop,
    leftBlackFill: pal.leftBlack,
    leftBlackTop: pal.leftFill,
    mutedFill: 'rgba(148, 148, 168, 0.22)',
    whiteKey: '#f8f8fc',
    whiteKeyBorder: '#2a2a38',
    blackKey: '#0c0c12',
    keyText: '#6e6e82',
    middleC: isEmerald ? '#10b981' : '#e60028',
    waitGlow: '#ffd000',
    perfect: '#00e676',
    great: '#00e5ff',
    good: '#ffd000',
    miss: '#ff1744',
  };
}

function drawStarShape(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const outer = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    const inner = outer + Math.PI / 5;
    if (i === 0) ctx.moveTo(Math.cos(outer) * r, Math.sin(outer) * r);
    else ctx.lineTo(Math.cos(outer) * r, Math.sin(outer) * r);
    ctx.lineTo(Math.cos(inner) * r * 0.45, Math.sin(inner) * r * 0.45);
  }
  ctx.closePath();
  ctx.fill();
}

function drawHeartShape(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.65);
  ctx.bezierCurveTo(-r * 1.1, 0, -r * 0.9, -r * 0.9, 0, -r * 0.3);
  ctx.bezierCurveTo(r * 0.9, -r * 0.9, r * 1.1, 0, 0, r * 0.65);
  ctx.closePath();
  ctx.fill();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Flat top (flush with strike rail), softly rounded bottom corners for realistic piano keys. */
function drawBottomRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.closePath();
}

export const PianoHighway: React.FC<PianoHighwayProps> = React.memo(({
  song,
  mode,
  handMode,
  playDifficulty,
  sparkStyle,
  tempo,
  isPlaying,
  seekTrigger,
  restartSeq,
  practiceRange,
  littleHands = false,
  rightLittleHands,
  duetDifficulties = null,
  settings,
  onTimeUpdate,
  onStatsUpdate,
  onSongComplete,
  onMidiActivity,
  onTogglePlay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Pedal (engine/pedal.ts): the song's real part (fullPedal) drives the bar release rule and
  // Listen's auto-pedal; per level it is split between the player (levelPedal, drawn) and
  // auto-pedal (autoPedalSpans). Easy/Medium: all auto. Hard: long presses are the player's.
  // Expert: all the player's.
  const fullPedal = React.useMemo(() => cleanPedal(song?.pedal, song?.notes), [song]);
  const pedalSplit = React.useMemo(() => pedalRoles(fullPedal, playDifficulty), [fullPedal, playDifficulty]);
  const levelPedal = pedalSplit.player;
  const autoPedalSpans = pedalSplit.auto;

  // Real time signature & verified beat grid (automatically finds steady tempo on placeholder-120
  // songs and powers both beat lines and measure-aware adaptive difficulty).
  const beatGrid = React.useMemo(() => (song ? computeBeatGrid(song) : null), [song]);

  // The notes this run uses: solo difficulty or mix-and-match Duet, then hand reach rules
  // (per-player Little Hands in Duet mode). Saved songs never change.
  const keyboardSize = settings.keyboardSize ?? 88;
  const activeNotes = React.useMemo(
    () =>
      song
        ? assignFingerings(
            fitNotesToKeyboardSize(
              applyHandReach(
                duetDifficulties
                  ? buildDuetNotes(
                      song.notes,
                      duetDifficulties.left,
                      duetDifficulties.right,
                      song.intensityTier ?? 5,
                      beatGrid
                    )
                  : buildDifficultyNotes(song.notes, playDifficulty, song.intensityTier ?? 5, beatGrid),
                littleHands,
                fullPedal,
                rightLittleHands
              ),
              keyboardSize
            ),
            littleHands,
            rightLittleHands
          )
        : [],
    [
      song,
      beatGrid,
      playDifficulty,
      duetDifficulties?.left,
      duetDifficulties?.right,
      littleHands,
      rightLittleHands,
      fullPedal,
      keyboardSize,
    ]
  );

  // Automatic loudness leveling so blasting 94% tracks and quiet 9-35% tracks play at the same level
  const songGain = React.useMemo(() => (song ? computeSongVolumeGain(song.notes) : 1), [song]);

  // Mutable simulation refs for zero-jank 60/120fps loop
  const propsRef = useRef({
    song,
    activeNotes,
    beatGrid,
    songGain,
    mode,
    handMode,
    playDifficulty,
    sparkStyle,
    tempo,
    isPlaying,
    practiceRange,
    littleHands,
    levelPedal,
    fullPedal,
    autoPedalSpans,
    settings,
    onTimeUpdate,
    onStatsUpdate,
    onSongComplete,
    onMidiActivity,
    onTogglePlay,
  });
  propsRef.current = {
    song,
    activeNotes,
    beatGrid,
    songGain,
    mode,
    handMode,
    playDifficulty,
    sparkStyle,
    tempo,
    isPlaying,
    practiceRange,
    littleHands,
    levelPedal,
    fullPedal,
    autoPedalSpans,
    settings,
    onTimeUpdate,
    onStatsUpdate,
    onSongComplete,
    onMidiActivity,
    onTogglePlay,
  };

  const currentTimeRef = useRef<number>(-LEAD_IN_SECONDS);
  const noteStatesRef = useRef<Map<string, NoteState>>(new Map());
  const activeKeysRef = useRef<Map<number, { velocity: number; pressedAt: number; hand?: 'left' | 'right' }>>(new Map());
  const waitHitIdsRef = useRef<Set<string>>(new Set());
  const waitingMidisRef = useRef<Set<number>>(new Set());
  const noteWaitSecRef = useRef<Map<string, number>>(new Map());
  const isWaitingRef = useRef<boolean>(false);
  const completedRef = useRef<boolean>(false);
  // Reactive backing (Guitar Hero-style): stays on while hitting notes, mutes after a miss until next hit
  const backingActiveRef = useRef<boolean>(true);
  const sustainRef = useRef<boolean>(false);
  const lastBeatIndexRef = useRef<number>(-999);
  const lastCountRef = useRef<number>(0); // which 3-2-1 count-in click last played
  // Auto-pedal (Easy / Medium / Listen): whether the game is currently holding the pedal down
  const autoPedalRef = useRef(false);
  const setAutoPedal = (down: boolean) => {
    if (autoPedalRef.current === down) return;
    autoPedalRef.current = down;
    audioSynth.setAutoSustain(down);
    midiInput.sendSustain(down, propsRef.current.settings.rolandMidiChannel ?? 4);
  };
  // Soft glow over where each hand plays next (slides ahead of hand moves)
  const handZonesRef = useRef({
    left: { x0: 0, x1: 0, alpha: 0 },
    right: { x0: 0, x1: 0, alpha: 0 },
  });
  const keyLayoutRef = useRef<KeyRect[]>([]);
  const keyMapRef = useRef<Map<number, KeyRect>>(new Map());
  const layoutCacheRef = useRef<{
    notesRef: NoteEvent[] | null;
    mode: GameMode | null;
    handMode: HandMode | null;
    rangeSetting: AppSettings['keyboardRange'] | null;
    keyboardSize: number;
    cssW: number;
    layout: KeyRect[];
    keyMap: Map<number, KeyRect>;
  }>({
    notesRef: null,
    mode: null,
    handMode: null,
    rangeSetting: null,
    keyboardSize: 88,
    cssW: 0,
    layout: [],
    keyMap: new Map(),
  });
  const scanIdxRef = useRef<number>(0);
  const keyboardTopYRef = useRef<number>(0);
  const pointerNotesRef = useRef<Map<number, number>>(new Map());

  const particlesRef = useRef<Particle[]>([]);
  const floatsRef = useRef<FloatingText[]>([]);
  const ribbonsRef = useRef<FreePlayRibbon[]>([]);
  const activeHoldsRef = useRef<
    Map<string, { midi: number; endTime: number; nextTickTime: number; duration: number }>
  >(new Map());
  // Held notes whose end has passed while the key is still down (watching for "LONG")
  const overdueHoldsRef = useRef<Map<string, { midi: number; endTime: number; duration: number }>>(
    new Map()
  );
  const demoLitKeysRef = useRef<Map<number, { endTime: number; hand: 'left' | 'right' }>>(new Map());

  const statsRef = useRef<GameStats>({
    score: 0,
    combo: 0,
    maxCombo: 0,
    multiplier: 1,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
    totalTargetNotes: 0,
    hitNotes: 0,
    accuracy: 100,
    stars: 5,
    lastJudgment: null,
    lastJudgmentTime: 0,
  });

  const isTargetNote = (note: NoteEvent, hm: HandMode): boolean => {
    if (note.backingOnly) return false;
    if (hm === 'both') return true;
    return note.hand === hm;
  };

  const resetSongState = (startTime = -LEAD_IN_SECONDS) => {
    const curSong = propsRef.current.song;
    const notes = propsRef.current.activeNotes;
    const hm = propsRef.current.handMode;
    currentTimeRef.current = startTime;
    completedRef.current = false;
    backingActiveRef.current = true;
    isWaitingRef.current = false;
    waitingMidisRef.current.clear();
    waitHitIdsRef.current.clear();
    noteWaitSecRef.current.clear();
    activeHoldsRef.current.clear();
    demoLitKeysRef.current.clear();
    lastBeatIndexRef.current = -999;
    scanIdxRef.current = 0;
    particlesRef.current = [];
    floatsRef.current = [];

    const map = new Map<string, NoteState>();
    let targetCount = 0;
    if (curSong) {
      const range = propsRef.current.practiceRange;
      for (const n of notes) {
        const alreadyPassed = n.time < startTime - 0.05 || !inPracticeRange(n, range);
        map.set(n.id, {
          status: alreadyPassed ? 'hit' : 'pending',
          backingPlayed: alreadyPassed,
        });
        if (!alreadyPassed && isTargetNote(n, hm)) {
          targetCount++;
        }
      }
    }
    noteStatesRef.current = map;

    statsRef.current = {
      score: 0,
      combo: 0,
      maxCombo: 0,
      multiplier: 1,
      perfect: 0,
      great: 0,
      good: 0,
      miss: 0,
      totalTargetNotes: targetCount,
      hitNotes: 0,
      accuracy: 100,
      stars: 5,
      lastJudgment: null,
      lastJudgmentTime: 0,
      early: 0,
      late: 0,
      timingSumMs: 0,
      timedHits: 0,
      short: 0,
      long: 0,
      leftStats: { hits: 0, misses: 0, combo: 0, maxCombo: 0, accuracy: 100, score: 0 },
      rightStats: { hits: 0, misses: 0, combo: 0, maxCombo: 0, accuracy: 100, score: 0 },
    };
    overdueHoldsRef.current.clear();
    propsRef.current.onStatsUpdate({ ...statsRef.current });
    propsRef.current.onTimeUpdate(
      Math.max(0, startTime),
      curSong?.duration ?? 0,
      false
    );
  };

  // Reset when song, handMode, playDifficulty, practice section, or restart button changes
  // (toggling Wait <-> Play mid-song stays right where you are without resetting to 0:00)
  useEffect(() => {
    setAutoPedal(false);
    audioSynth.stopAll();
    midiInput.stopAllOutputNotes();
    resetSongState(
      practiceRange ? practiceRange.start - PRACTICE_LEAD_SECONDS : -LEAD_IN_SECONDS
    );
  }, [
    song?.id,
    handMode,
    playDifficulty,
    duetDifficulties?.left,
    duetDifficulties?.right,
    restartSeq,
    practiceRange?.start,
    practiceRange?.end,
  ]);

  // Silence any ringing backing/demo notes when paused or unmounted
  useEffect(() => {
    if (!isPlaying) {
      setAutoPedal(false);
      audioSynth.stopAll();
      midiInput.stopAllOutputNotes();
    }
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      setAutoPedal(false);
      if (sustainRef.current) {
        sustainRef.current = false;
        audioSynth.setSustain(false);
        midiInput.sendSustain(false, propsRef.current.settings.rolandMidiChannel ?? 4);
      }
      audioSynth.stopAll();
      midiInput.stopAllOutputNotes();
    };
  }, []);

  // Handle manual seek bar scrubbing
  useEffect(() => {
    if (!seekTrigger) return;
    setAutoPedal(false);
    audioSynth.stopAll();
    midiInput.stopAllOutputNotes();
    const curSong = propsRef.current.song;
    const notes = propsRef.current.activeNotes;
    currentTimeRef.current = seekTrigger.time;
    completedRef.current = false;
    backingActiveRef.current = true;
    isWaitingRef.current = false;
    waitingMidisRef.current.clear();
    waitHitIdsRef.current.clear();
    noteWaitSecRef.current.clear();
    activeHoldsRef.current.clear();
    demoLitKeysRef.current.clear();
    lastBeatIndexRef.current = -999;
    scanIdxRef.current = 0;

    if (curSong) {
      for (const n of notes) {
        const st = noteStatesRef.current.get(n.id);
        if (!st) continue;
        if (n.time >= seekTrigger.time - 0.08 && inPracticeRange(n, propsRef.current.practiceRange)) {
          st.status = 'pending';
          st.backingPlayed = false;
        } else {
          st.status = 'hit';
          st.backingPlayed = true;
        }
      }
    }
  }, [seekTrigger?.seq]);

  // Spawn visual sparks + floating judgment text
  const spawnHitEffects = (midi: number, color: string, label?: string, sub?: string) => {
    const keyRect = keyMapRef.current.get(midi);
    if (!keyRect) return;
    const x = keyRect.centerX;
    const y = keyboardTopYRef.current - 6;
    const style = propsRef.current.sparkStyle;
    const confettiPalette = ['#ff1744', '#00e5ff', '#ffd000', '#00e676', '#a855f7', '#ff6d00'];
    const firePalette = ['#fff176', '#ffca28', '#ff7043', '#e60028'];

    const count = style === 'confetti' ? 14 : style === 'fire' ? 15 : 11;
    if (particlesRef.current.length > 100) {
      particlesRef.current.splice(0, particlesRef.current.length - 100);
    }
    for (let i = 0; i < count; i++) {
      const angle =
        style === 'fire'
          ? -Math.PI * (0.35 + Math.random() * 0.3)
          : -Math.PI * (0.12 + Math.random() * 0.76);
      const speed =
        style === 'fire' ? 75 + Math.random() * 140 : 90 + Math.random() * 210;
      const pColor =
        style === 'confetti'
          ? confettiPalette[i % confettiPalette.length]
          : style === 'fire'
            ? firePalette[i % firePalette.length]
            : style === 'hearts'
              ? i % 2 === 0
                ? '#ff4d6d'
                : color
              : color;

      particlesRef.current.push({
        x: x + (Math.random() - 0.5) * 10,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.28,
        size: style === 'stars' || style === 'hearts' ? 4.5 + Math.random() * 4 : 3 + Math.random() * 3.5,
        color: pColor,
        style,
      });
    }

    if (label) {
      floatsRef.current.push({
        x,
        y: y - 16,
        text: label,
        sub,
        color,
        life: 0,
        maxLife: sub ? 0.85 : 0.72,
      });
    }
  };

  /** A small word floating up from a key (SHORT / LONG). */
  const floatWord = (midi: number, text: string, color: string) => {
    const keyRect = keyMapRef.current.get(midi);
    if (!keyRect) return;
    floatsRef.current.push({ x: keyRect.centerX, y: keyboardTopYRef.current - 22, text, color, life: 0, maxLife: 0.75 });
  };

  const applyJudgment = (
    judgment: HitJudgment,
    midi?: number,
    sub?: string,
    noteHand?: 'left' | 'right'
  ) => {
    const st = statsRef.current;
    const colors = getThemeColors(propsRef.current.settings.theme, propsRef.current.settings.notePalette);

    // Track per-hand stats (powers side-by-side Red vs. Blue tracking in Duet mode)
    if (noteHand) {
      const hs = noteHand === 'left'
        ? (st.leftStats ?? (st.leftStats = { hits: 0, misses: 0, combo: 0, maxCombo: 0, accuracy: 100, score: 0 }))
        : (st.rightStats ?? (st.rightStats = { hits: 0, misses: 0, combo: 0, maxCombo: 0, accuracy: 100, score: 0 }));
      if (judgment === 'miss') {
        hs.misses += 1;
        hs.combo = 0;
      } else {
        hs.hits += 1;
        hs.combo += 1;
        if (hs.combo > hs.maxCombo) hs.maxCombo = hs.combo;
        const mult = hs.combo >= 50 ? 4 : hs.combo >= 25 ? 3 : hs.combo >= 10 ? 2 : 1;
        const pts = judgment === 'perfect' ? 300 : judgment === 'great' ? 200 : 100;
        hs.score += Math.round(pts * mult);
      }
      const hTotal = hs.hits + hs.misses;
      if (hTotal > 0) hs.accuracy = Math.round((hs.hits / hTotal) * 100);
    }

    if (judgment === 'miss') {
      st.miss += 1;
      st.combo = 0;
      st.multiplier = 1;
      backingActiveRef.current = false;
    } else {
      backingActiveRef.current = true;
      st.hitNotes += 1;
      st.combo += 1;
      if (st.combo > st.maxCombo) st.maxCombo = st.combo;
      st.multiplier = st.combo >= 50 ? 4 : st.combo >= 25 ? 3 : st.combo >= 10 ? 2 : 1;

      const diffBonus = PLAY_DIFFICULTY_INFO[propsRef.current.playDifficulty].scoreBonus;
      if (judgment === 'perfect') {
        st.perfect += 1;
        st.score += Math.round(300 * st.multiplier * diffBonus);
      } else if (judgment === 'great') {
        st.great += 1;
        st.score += Math.round(200 * st.multiplier * diffBonus);
      } else {
        st.good += 1;
        st.score += Math.round(100 * st.multiplier * diffBonus);
      }
    }

    const judged = st.perfect + st.great + st.good + st.miss;
    if (judged > 0) {
      const weighted = st.perfect * 1.0 + st.great * 0.8 + st.good * 0.55;
      st.accuracy = Math.round((weighted / judged) * 100);
      st.stars = computeStars(st.accuracy);
    }
    st.lastJudgment = judgment;
    st.lastJudgmentTime = performance.now();

    if (midi !== undefined) {
      const labelMap: Record<HitJudgment, string> = {
        perfect: 'PERFECT',
        great: 'GREAT',
        good: 'GOOD',
        miss: 'MISS',
      };
      const colorMap: Record<HitJudgment, string> = {
        perfect: colors.perfect,
        great: colors.great,
        good: colors.good,
        miss: colors.miss,
      };
      if (judgment === 'miss') {
        const keyRect = keyMapRef.current.get(midi);
        if (keyRect) {
          floatsRef.current.push({
            x: keyRect.centerX,
            y: keyboardTopYRef.current - 22,
            text: 'MISS',
            color: colors.miss,
            life: 0,
            maxLife: 0.65,
          });
        }
      } else {
        spawnHitEffects(midi, colorMap[judgment], labelMap[judgment], sub);
      }
    }

    propsRef.current.onStatsUpdate({ ...st });
  };

  // Subscribe to live MIDI + Keyboard + Touch input
  useEffect(() => {
    const unsub = midiInput.subscribe((ev) => {
      const {
        song: curSong,
        activeNotes: notes,
        mode: curMode,
        handMode: hm,
        tempo: curTempo,
        settings: curSettings,
      } = propsRef.current;

      if (ev.type === 'sustain') {
        const down = Boolean(ev.sustain);
        if (sustainRef.current !== down) {
          sustainRef.current = down;
          audioSynth.setSustain(down);
          // Forward your physical foot pedal to the piano's playback channel too so pressing
          // the pedal adds sustain naturally in Listen mode and with Fill-In Notes.
          midiInput.sendSustain(down, curSettings.rolandMidiChannel ?? 4);
        }
        propsRef.current.onMidiActivity?.({
          noteName: down ? 'Sustain ON' : 'Sustain OFF',
          velocity: 0,
          sustain: down,
        });
        return;
      }

      if (ev.midi === undefined) return;
      const midi = ev.midi;
      const vel = ev.velocity ?? 0.78;
      const colors = getThemeColors(curSettings.theme, curSettings.notePalette);
      const useRainbow = shouldUseRainbow(
        curSettings.noteColorMode,
        propsRef.current.playDifficulty,
        curMode
      );

      if (ev.type === 'noteon') {
        activeKeysRef.current.set(midi, { velocity: vel, pressedAt: ev.timestamp });
        // Pressing the key again ends any "still holding" watch on it (repeated notes aren't LONG)
        for (const [id, o] of overdueHoldsRef.current) if (o.midi === midi) overdueHoldsRef.current.delete(id);
        propsRef.current.onMidiActivity?.({
          noteName: midiToName(midi),
          velocity: Math.round(vel * 127),
          sustain: sustainRef.current,
        });

        // Sound output: play Web Audio if synthForPlayer is enabled OR if input is virtual touch/keyboard
        if (curSettings.synthForPlayer || ev.source === 'keyboard' || ev.source === 'touch') {
          audioSynth.noteOn(midi, vel, 'player');
        }

        if (curMode === 'freeplay') {
          const useRb = shouldUseRainbow(curSettings.noteColorMode, propsRef.current.playDifficulty, curMode);
          const ribbonColor = useRb
            ? getRainbowPitch(midi).fill
            : midi >= 60
              ? colors.rightTop
              : colors.leftTop;
          ribbonsRef.current.push({
            midi,
            startPerf: performance.now(),
            endPerf: null,
            color: ribbonColor,
          });
          spawnHitEffects(midi, ribbonColor);
          return;
        }

        if (!curSong || curMode === 'listen') return;
        const nowSongTime = currentTimeRef.current;

        // WAIT MODE hit check: match against waiting chord notes (or slightly upcoming note)
        if (curMode === 'wait') {
          let matchedNote: NoteEvent | null = null;
          let bestDelta = Infinity;
          for (const n of notes) {
            if (!isTargetNote(n, hm)) continue;
            const st = noteStatesRef.current.get(n.id);
            if (!st || st.status !== 'pending') continue;
            if (n.midi !== midi) continue;
            const delta = Math.abs(n.time - nowSongTime);
            // Generous window in wait mode so fast learners can play slightly ahead seamlessly
            if (delta <= 0.24 && delta < bestDelta) {
              bestDelta = delta;
              matchedNote = n;
            }
          }
          if (matchedNote) {
            const st = noteStatesRef.current.get(matchedNote.id)!;
            st.status = 'hit';
            st.judgment = 'perfect';
            waitHitIdsRef.current.add(matchedNote.id);
            const activeEntry = activeKeysRef.current.get(midi);
            if (activeEntry) activeEntry.hand = matchedNote.hand;
            applyJudgment('perfect', midi, undefined, matchedNote.hand);
          } else {
            // Subtle key feedback even if wrong key
            spawnHitEffects(midi, 'rgba(148, 163, 184, 0.7)');
          }
          return;
        }

        // ARCADE MODE hit check: difficulty-scaled timing windows (+ connection latency offset:
        // Bluetooth default 20 ms, USB default 0 ms; both adjustable on the MIDI screen)
        const offsetMs =
          ev.source === 'bluetooth'
            ? curSettings.bleLatencyMs ?? 20
            : ev.source === 'usb'
              ? curSettings.usbLatencyMs ?? 0
              : 0;
        const bleOffsetSec = (offsetMs / 1000) * curTempo;
        const judgedSongTime = nowSongTime - bleOffsetSec;
        const diffInfo = PLAY_DIFFICULTY_INFO[propsRef.current.playDifficulty];
        const win = diffInfo.windows;
        const maxWindowSongSec = (win.goodMs / 1000) * curTempo;
        let bestNote: NoteEvent | null = null;
        let bestRealDelta = Infinity;

        for (const n of notes) {
          if (n.midi !== midi || !isTargetNote(n, hm)) continue;
          const st = noteStatesRef.current.get(n.id);
          if (!st || st.status !== 'pending') continue;
          const songDelta = Math.abs(n.time - judgedSongTime);
          if (songDelta <= maxWindowSongSec) {
            const realDeltaMs = (songDelta / Math.max(0.2, curTempo)) * 1000;
            if (realDeltaMs < bestRealDelta) {
              bestRealDelta = realDeltaMs;
              bestNote = n;
            }
          }
        }

        if (bestNote) {
          const st = noteStatesRef.current.get(bestNote.id)!;
          let judgment: HitJudgment = 'good';
          if (bestRealDelta <= win.perfectMs) judgment = 'perfect';
          else if (bestRealDelta <= win.greatMs) judgment = 'great';
          st.status = 'hit';
          st.judgment = judgment;
          const activeEntry = activeKeysRef.current.get(midi);
          if (activeEntry) activeEntry.hand = bestNote.hand;

          // Early / Late: signed real-time offset (negative = early). Only named when not Perfect.
          const signedMs = ((judgedSongTime - bestNote.time) / Math.max(0.2, curTempo)) * 1000;
          const ts = statsRef.current;
          ts.timingSumMs = (ts.timingSumMs ?? 0) + signedMs;
          ts.timedHits = (ts.timedHits ?? 0) + 1;
          let timingWord: string | undefined;
          if (judgment !== 'perfect') {
            if (signedMs < 0) {
              ts.early = (ts.early ?? 0) + 1;
              timingWord = 'EARLY';
            } else {
              ts.late = (ts.late ?? 0) + 1;
              timingWord = 'LATE';
            }
          }
          applyJudgment(judgment, midi, timingWord, bestNote.hand);

          // Register long notes (>= 0.55s) for Guitar Hero-style sustain/hold bonus ticks
          if (bestNote.duration >= 0.55) {
            activeHoldsRef.current.set(bestNote.id, {
              midi: bestNote.midi,
              endTime: bestNote.time + bestNote.duration,
              nextTickTime: Math.max(nowSongTime, bestNote.time) + 0.18,
              duration: bestNote.duration,
            });
          }
        } else if (
          win.penalizeWrongKey &&
          propsRef.current.isPlaying &&
          nowSongTime >= -0.25 &&
          nowSongTime <= curSong.duration
        ) {
          // Wrong-key press on Med/Hard/Expert breaks combo (prevents mashing exploit)
          const st = statsRef.current;
          if (st.combo > 0) {
            st.combo = 0;
            st.multiplier = 1;
            propsRef.current.onStatsUpdate({ ...st });
          }
          const keyRect = keyMapRef.current.get(midi);
          if (keyRect) {
            floatsRef.current.push({
              x: keyRect.centerX,
              y: keyboardTopYRef.current - 20,
              text: '✕',
              color: colors.miss,
              life: 0,
              maxLife: 0.45,
            });
          }
        }
      } else if (ev.type === 'noteoff') {
        activeKeysRef.current.delete(midi);
        if (curSettings.synthForPlayer || ev.source === 'keyboard' || ev.source === 'touch') {
          audioSynth.noteOff(midi, 'player');
        }
        // Close any open freeplay ribbon
        if (curMode === 'freeplay') {
          for (let i = ribbonsRef.current.length - 1; i >= 0; i--) {
            const r = ribbonsRef.current[i];
            if (r.midi === midi && r.endPerf === null) {
              r.endPerf = performance.now();
              break;
            }
          }
        }
      }
    });

    return unsub;
  }, []);

  // Main 60/120fps Canvas Render & Timing Loop
  useEffect(() => {
    let rafId = 0;
    let lastFrame = performance.now();
    let lastUiSync = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.15, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;

      const {
        song: curSong,
        activeNotes: notes,
        mode: curMode,
        handMode: hm,
        tempo: curTempo,
        isPlaying: playing,
        settings: curSettings,
      } = propsRef.current;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Sync canvas pixel size with container & devicePixelRatio (capped at 1.5 for silky 60fps on 2560x1600 tablets)
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      if (cssW === 0 || cssH === 0) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const targetW = Math.floor(cssW * dpr);
      const targetH = Math.floor(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      ctx.save();
      ctx.scale(dpr, dpr);

      const colors = getThemeColors(curSettings.theme, curSettings.notePalette);
      const useRainbow = shouldUseRainbow(
        curSettings.noteColorMode,
        propsRef.current.playDifficulty,
        curMode
      );

      // Compute layout proportions (piano occupies bottom 25%, clamped cleanly for tablets)
      const pianoH = Math.max(96, Math.min(168, cssH * 0.25));
      const strikeY = cssH - pianoH;
      keyboardTopYRef.current = strikeY;

      // Reuse cached keyboard layout unless song notes, mode, handMode, range/size setting, or width changed
      const curKbSize = curSettings.keyboardSize ?? 88;
      const cache = layoutCacheRef.current;
      if (
        cache.notesRef !== notes ||
        cache.mode !== curMode ||
        cache.handMode !== hm ||
        cache.rangeSetting !== curSettings.keyboardRange ||
        cache.keyboardSize !== curKbSize ||
        cache.cssW !== cssW
      ) {
        const targetOnly = notes.filter((n) => isTargetNote(n, hm));
        const visibleNotes = targetOnly.length > 0 ? targetOnly : notes.filter((n) => !n.backingOnly);
        const range = computeKeyboardRange(
          curMode === 'freeplay' ? [] : visibleNotes,
          curMode === 'freeplay' ? '88' : curSettings.keyboardRange,
          curKbSize
        );
        const built = buildKeyLayout(range.minMidi, range.maxMidi, cssW);
        const map = new Map<number, KeyRect>();
        for (const k of built) map.set(k.midi, k);
        cache.notesRef = notes;
        cache.mode = curMode;
        cache.handMode = hm;
        cache.rangeSetting = curSettings.keyboardRange;
        cache.keyboardSize = curKbSize;
        cache.cssW = cssW;
        cache.layout = built;
        cache.keyMap = map;
      }
      const layout = cache.layout;
      const keyMap = cache.keyMap;
      keyLayoutRef.current = layout;
      keyMapRef.current = keyMap;

      // ---- 1. UPDATE SONG CLOCK & GAMEPLAY ----
      waitingMidisRef.current.clear();
      isWaitingRef.current = false;

      if (curSong && curMode !== 'freeplay' && playing && !completedRef.current) {
        let canAdvance = true;

        if (curMode === 'wait') {
          // Find earliest pending target note
          let earliest: NoteEvent | null = null;
          for (const n of notes) {
            if (!isTargetNote(n, hm)) continue;
            const st = noteStatesRef.current.get(n.id);
            if (st && st.status === 'pending') {
              earliest = n;
              break;
            }
          }

          if (earliest && currentTimeRef.current >= earliest.time) {
            // Pause right on earliest note's strike time and collect full chord cluster
            currentTimeRef.current = earliest.time;
            canAdvance = false;
            isWaitingRef.current = true;
            noteWaitSecRef.current.set(
              earliest.id,
              (noteWaitSecRef.current.get(earliest.id) ?? 0) + dt
            );
            for (const n of notes) {
              if (!isTargetNote(n, hm)) continue;
              const st = noteStatesRef.current.get(n.id);
              if (!st || st.status !== 'pending') continue;
              if (n.time - earliest.time <= 0.065) {
                waitingMidisRef.current.add(n.midi);
              } else {
                break;
              }
            }
          }
        }

        if (canAdvance) {
          const prevTime = currentTimeRef.current;
          currentTimeRef.current += dt * curTempo;

          // Count-in: a click on each 3 · 2 · 1 of the run-up, before the song and before each
          // practice-section pass (the first note lands on "go")
          {
            const runUpTarget = propsRef.current.practiceRange?.start ?? 0;
            const remaining = runUpTarget - currentTimeRef.current;
            if (remaining > 0 && remaining <= LEAD_IN_SECONDS + 0.01) {
              const count = Math.ceil(remaining / (LEAD_IN_SECONDS / 3));
              if (count !== lastCountRef.current) {
                lastCountRef.current = count;
                if (curSettings.countIn !== false && curMode !== 'listen') {
                  audioSynth.playMetronomeClick(count === 3);
                }
              }
            } else {
              lastCountRef.current = 0;
            }
          }

          // Auto-pedal: the game presses the pedal for its share of the real pedal part (all of it on
          // Easy / Medium and in Listen, the short presses on Hard, none on Expert)
          {
            const spans =
              curMode === 'listen' ? propsRef.current.fullPedal : propsRef.current.autoPedalSpans;
            setAutoPedal(PEDAL_SETTINGS.autoPedal && pedalDownAt(spans, currentTimeRef.current));
          }

          // Metronome click (aligned to the verified beat grid & real time signature)
          const curGrid = propsRef.current.beatGrid;
          if (curSettings.metronome && curGrid && curGrid.showLines && curGrid.bpm > 0 && currentTimeRef.current >= -1.5) {
            const beatSec = 60 / curGrid.bpm;
            const beatIdx = Math.floor((currentTimeRef.current - curGrid.phase) / beatSec);
            if (beatIdx !== lastBeatIndexRef.current) {
              lastBeatIndexRef.current = beatIdx;
              const bpmBar = curGrid.beatsPerMeasure;
              audioSynth.playMetronomeClick(((beatIdx % bpmBar) + bpmBar) % bpmBar === 0);
            }
          }

          // Advance moving scan window past long-finished notes (O(visible) instead of O(all notes))
          let scanIdx = scanIdxRef.current;
          const pruneBefore = currentTimeRef.current - 3.5;
          while (scanIdx < notes.length && notes[scanIdx].time + notes[scanIdx].duration < pruneBefore) {
            scanIdx++;
          }
          scanIdxRef.current = scanIdx;

          // LISTEN / DEMO MODE: auto-play every note in the song (through Roland speakers via USB if connected, else tablet synth)
          const usePianoSpeakers =
            midiInput.hasUsbMidiOutput(); // game notes always go to the piano when it can receive them
          const rolandCh = curSettings.rolandMidiChannel ?? 4;

          if (curMode === 'listen') {
            const gain = propsRef.current.songGain;
            for (let i = scanIdx; i < notes.length; i++) {
              const n = notes[i];
              if (n.time > currentTimeRef.current + 0.02) break;
              if (!isTargetNote(n, hm)) continue;
              const st = noteStatesRef.current.get(n.id);
              if (!st || st.backingPlayed) continue;
              if (n.time >= prevTime - 0.16 && n.time <= currentTimeRef.current) {
                st.backingPlayed = true;
                st.status = 'hit';
                const durSec = Math.max(0.09, (n.soundDuration ?? n.duration) / curTempo); // full ringing length
                if (usePianoSpeakers) {
                  midiInput.playOutputNote(n.midi, levelNoteVelocity(n.velocity, gain, 0.94), durSec, rolandCh);
                } else {
                  audioSynth.noteOn(n.midi, levelNoteVelocity(n.velocity, gain, 0.92), 'backing', durSec);
                }
                const prevDemo = demoLitKeysRef.current.get(n.midi);
                demoLitKeysRef.current.set(n.midi, {
                  endTime: Math.max(prevDemo?.endTime ?? 0, n.time + n.duration),
                  hand: n.hand,
                });
              }
            }
          }

          // Backing automatic playback (in Listen, ALWAYS play the full song at natural balance so
          // trimmed wide chords and simplified notes sound natural; while playing, respect Fill In Extra Notes)
          if (curMode === 'listen' || curSettings.backingHandAudio) {
            const gain = propsRef.current.songGain;
            const backingPianoVel = curMode === 'listen' ? 0.9 : 0.66;
            const backingTabletVel = curMode === 'listen' ? 0.86 : 0.58;
            for (let i = scanIdx; i < notes.length; i++) {
              const n = notes[i];
              if (n.time > currentTimeRef.current + 0.02) break;
              if (isTargetNote(n, hm)) continue;
              const st = noteStatesRef.current.get(n.id);
              if (!st || st.backingPlayed) continue;
              if (n.time >= prevTime - 0.16 && n.time <= currentTimeRef.current) {
                st.backingPlayed = true;
                // In Play mode, extra fill-in notes drop out after a miss and return on the next hit
                if (curMode !== 'listen' && !backingActiveRef.current) continue;
                const durSec = Math.max(0.09, (n.soundDuration ?? n.duration) / curTempo); // full ringing length
                if (usePianoSpeakers) {
                  midiInput.playOutputNote(n.midi, levelNoteVelocity(n.velocity, gain, backingPianoVel), durSec, rolandCh);
                } else {
                  audioSynth.noteOn(n.midi, levelNoteVelocity(n.velocity, gain, backingTabletVel), 'backing', durSec);
                }
              }
            }
          }

          // Arcade mode miss detection (difficulty-scaled) & hold-note sustain ticks
          if (curMode === 'arcade') {
            const diffInfo = PLAY_DIFFICULTY_INFO[propsRef.current.playDifficulty];
            const missThreshold = (diffInfo.windows.missMs / 1000) * curTempo;
            const missCutoff = currentTimeRef.current - missThreshold;
            for (let i = scanIdx; i < notes.length; i++) {
              const n = notes[i];
              if (n.time > missCutoff) break;
              if (!isTargetNote(n, hm)) continue;
              const st = noteStatesRef.current.get(n.id);
              if (!st || st.status !== 'pending') continue;
              st.status = 'missed';
              st.judgment = 'miss';
              applyJudgment('miss', n.midi, undefined, n.hand);
            }

            // Award hold bonus points while holding key (or Roland sustain pedal) on long notes
            let holdScored = false;
            for (const [id, hold] of activeHoldsRef.current.entries()) {
              const keyDown = activeKeysRef.current.has(hold.midi);
              const held = keyDown || sustainRef.current;
              // SHORT: let go clearly before the end (not judged while the sustain pedal is down)
              if (!held && currentTimeRef.current < hold.endTime - shortTolerance(hold.duration)) {
                activeHoldsRef.current.delete(id);
                statsRef.current.short = (statsRef.current.short ?? 0) + 1;
                floatWord(hold.midi, 'SHORT', colors.good);
                propsRef.current.onStatsUpdate({ ...statsRef.current });
                continue;
              }
              if (!held || currentTimeRef.current >= hold.endTime) {
                activeHoldsRef.current.delete(id);
                // Still pressing the key (no pedal) as the note ends: watch for LONG
                if (keyDown && !sustainRef.current && currentTimeRef.current >= hold.endTime) {
                  overdueHoldsRef.current.set(id, { midi: hold.midi, endTime: hold.endTime, duration: hold.duration });
                }
                continue;
              }
              if (currentTimeRef.current >= hold.nextTickTime) {
                hold.nextTickTime += 0.18;
                const st = statsRef.current;
                st.score += Math.round(25 * st.multiplier * diffInfo.scoreBonus);
                holdScored = true;
                const keyRect = keyMapRef.current.get(hold.midi);
                if (keyRect) {
                  particlesRef.current.push({
                    x: keyRect.centerX + (Math.random() - 0.5) * 10,
                    y: keyboardTopYRef.current - 6,
                    vx: (Math.random() - 0.5) * 45,
                    vy: -(50 + Math.random() * 65),
                    rot: Math.random() * Math.PI * 2,
                    vrot: 4,
                    life: 0,
                    maxLife: 0.35,
                    size: 3.5,
                    color: '#ffd000',
                    style: propsRef.current.sparkStyle,
                  });
                }
              }
            }
            // LONG: still holding the key (no pedal) well after a held note ended
            for (const [id, o] of overdueHoldsRef.current) {
              if (!activeKeysRef.current.has(o.midi) || sustainRef.current) {
                overdueHoldsRef.current.delete(id);
              } else if (currentTimeRef.current >= o.endTime + longTolerance(o.duration)) {
                overdueHoldsRef.current.delete(id);
                statsRef.current.long = (statsRef.current.long ?? 0) + 1;
                floatWord(o.midi, 'LONG', colors.good);
                propsRef.current.onStatsUpdate({ ...statsRef.current });
              }
            }

            if (holdScored) {
              propsRef.current.onStatsUpdate({ ...statsRef.current });
            }
          }

          // Section practice loop: back to the run-up once the breathing room after the section has passed
          const pr = propsRef.current.practiceRange;
          if (pr && currentTimeRef.current >= pr.end + PRACTICE_TAIL_SECONDS) {
            currentTimeRef.current = pr.start - PRACTICE_LEAD_SECONDS;
            lastBeatIndexRef.current = -999;
            scanIdxRef.current = 0;
            activeHoldsRef.current.clear();
            for (const n of notes) {
              if (!inPracticeRange(n, pr)) continue;
              const st = noteStatesRef.current.get(n.id);
              if (st) {
                st.status = 'pending';
                st.backingPlayed = false;
              }
            }
          }

          // Song completion check (section practice never completes: it loops, and never scores)
          if (!pr && currentTimeRef.current >= curSong.duration + 1.1) {
            completedRef.current = true;
            const results: { time: number; judgment: string; waitSec?: number }[] = [];
            for (const n of notes) {
              if (!isTargetNote(n, hm)) continue;
              const st = noteStatesRef.current.get(n.id);
              const waitSec = noteWaitSecRef.current.get(n.id) ?? 0;
              if (st?.judgment) results.push({ time: n.time, judgment: st.judgment, waitSec });
              else if (st?.status === 'missed') results.push({ time: n.time, judgment: 'miss', waitSec });
              else if (curMode === 'wait') results.push({ time: n.time, judgment: 'perfect', waitSec });
            }
            propsRef.current.onSongComplete({ ...statsRef.current }, results);
          }
        }
      }

      // Sync progress bar to React at ~8fps (smooth slider, minimal React overhead)
      if (now - lastUiSync > 120) {
        lastUiSync = now;
        propsRef.current.onTimeUpdate(
          Math.max(0, currentTimeRef.current),
          curSong?.duration ?? 0,
          isWaitingRef.current
        );
      }

      // ---- 2. DRAW HIGHWAY BACKGROUND & LANES ----
      const bgGrad = ctx.createLinearGradient(0, 0, 0, strikeY);
      bgGrad.addColorStop(0, colors.bgTop);
      bgGrad.addColorStop(1, colors.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, strikeY);

      // Vertical key lanes from top to bottom so the 2-and-3 black key pattern and C/F landmarks
      // are instantly readable even when notes first appear at the top of the screen.
      for (const k of layout) {
        if (k.isBlack) {
          ctx.fillStyle = colors.blackLane;
          ctx.fillRect(k.x, 0, k.width, strikeY);
        } else {
          const pc = ((k.midi % 12) + 12) % 12;
          if (pc === 0) {
            const isMiddleC = k.midi === 60;
            ctx.strokeStyle = isMiddleC ? colors.middleC : colors.octaveLine;
            ctx.lineWidth = isMiddleC ? 2.5 : 1.6;
          } else if (pc === 5) {
            // F boundary (separates the 2-black-key and 3-black-key groups)
            ctx.strokeStyle = colors.groupLine;
            ctx.lineWidth = 1;
          } else {
            ctx.strokeStyle = colors.whiteLaneLine;
            ctx.lineWidth = 0.75;
          }
          ctx.beginPath();
          ctx.moveTo(k.x, 0);
          ctx.lineTo(k.x, strikeY);
          ctx.stroke();

          if (pc === 0) {
            const isMiddleC = k.midi === 60;
            ctx.save();
            ctx.font = isMiddleC ? '700 10px system-ui, sans-serif' : '600 9.5px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillStyle = isMiddleC
              ? curSettings.theme === 'studio'
                ? 'rgba(217, 4, 41, 0.9)'
                : 'rgba(255, 92, 117, 0.96)'
              : curSettings.theme === 'studio'
                ? 'rgba(14, 14, 20, 0.52)'
                : 'rgba(255, 255, 255, 0.54)';
            ctx.fillText(midiToName(k.midi), k.x + 4, 6);
            ctx.restore();
          }
        }
      }

      // Scrolling horizontal beat / measure lines (only when a real steady beat fits the song)
      const lookahead = curSettings.lookaheadSeconds;
      const pxPerSec = strikeY / lookahead;
      const curGrid = propsRef.current.beatGrid;
      if (curSong && curMode !== 'freeplay' && curGrid && curGrid.showLines && curGrid.bpm > 0) {
        const beatSec = 60 / curGrid.bpm;
        const bpmBar = curGrid.beatsPerMeasure;
        const tStart = currentTimeRef.current;
        const tEnd = tStart + lookahead;
        const firstBeat = Math.max(0, Math.floor((tStart - curGrid.phase) / beatSec));
        const lastBeat = Math.ceil((tEnd - curGrid.phase) / beatSec);

        for (let b = firstBeat; b <= lastBeat; b++) {
          const bt = curGrid.phase + b * beatSec;
          const y = strikeY - (bt - tStart) * pxPerSec;
          if (y < 0 || y > strikeY) continue;
          const isMeasure = ((b % bpmBar) + bpmBar) % bpmBar === 0;
          ctx.strokeStyle = isMeasure ? colors.octaveLine : colors.beatLine;
          ctx.lineWidth = isMeasure ? 1.25 : 0.75;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(cssW, y);
          ctx.stroke();
        }
      }

      // ---- 3. DRAW FALLING NOTE BARS (OR FREE PLAY RIBBONS) ----
      if (curMode === 'freeplay') {
        const ribbonSpeed = 190; // px per second upward
        const nowPerf = performance.now();
        ribbonsRef.current = ribbonsRef.current.filter((r) => {
          const endP = r.endPerf ?? nowPerf;
          const bottomY = strikeY - ((nowPerf - endP) / 1000) * ribbonSpeed;
          return bottomY > -20;
        });

        for (const r of ribbonsRef.current) {
          const keyRect = keyMap.get(r.midi);
          if (!keyRect) continue;
          const endP = r.endPerf ?? nowPerf;
          const topY = strikeY - ((nowPerf - r.startPerf) / 1000) * ribbonSpeed;
          const bottomY = strikeY - ((nowPerf - endP) / 1000) * ribbonSpeed;
          const barH = Math.max(10, bottomY - topY);
          const pad = keyRect.isBlack ? 1 : 2.5;
          const barW = Math.max(6, keyRect.width - pad * 2);

          ctx.save();
          ctx.shadowColor = r.color;
          ctx.shadowBlur = curSettings.theme === 'neon' ? 14 : 4;
          ctx.fillStyle = r.color;
          drawRoundedRect(ctx, keyRect.x + pad, topY, barW, barH, 6);
          ctx.fill();
          ctx.restore();
        }
      } else if (curSong) {
        const tNow = currentTimeRef.current;
        const tVisibleEnd = tNow + lookahead + 0.5;
        const renderStart = scanIdxRef.current;

        // Clip ONCE for all falling note bars (instead of 50-110 clips per frame!)
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, cssW, strikeY);
        ctx.clip();

        // PEDAL (the player's share: long presses on Hard, everything on Expert):
        // One simple rule (v21): solid yellow line at the start (bottom edge) of every yellow band =
        // PRESS; yellow tint = HOLD; dark gap = LIFT. Quick taps naturally show a brief dark lift
        // gap (0.1 s from cleanPedal realLifts) followed immediately by the bright yellow press line.
        {
          const spans = propsRef.current.levelPedal;
          if (PEDAL_SETTINGS.showPedal && spans.length) {
            const light = curSettings.theme === 'studio';
            ctx.save();
            ctx.fillStyle = light ? '#b45309' : '#fbbf24';
            for (const [a, b] of spans) {
              if (b < tNow - 0.5 || a > tVisibleEnd) continue;
              const yPress = strikeY - (a - tNow) * pxPerSec;
              const yLift = strikeY - (b - tNow) * pxPerSec;
              ctx.globalAlpha = light ? 0.2 : 0.16; // yellow tint: hold pedal down
              ctx.fillRect(0, yLift, cssW, yPress - yLift);
              ctx.globalAlpha = 0.9; // solid yellow line: press pedal down
              ctx.fillRect(0, yPress - 1.5, cssW, 3);
            }
            ctx.restore();
          }
        }

        // Render white-key bars first, then black-key bars on top so chords stay crisp
        for (const passBlack of [false, true]) {
          const strokeColor = passBlack ? 'rgba(0, 0, 0, 0.78)' : 'rgba(255, 255, 255, 0.36)';
          const strokeWidth = passBlack ? 1.5 : 1;

          for (let i = renderStart; i < notes.length; i++) {
            const n = notes[i];
            if (n.time > tVisibleEnd) break; // notes are sorted by time
            if (n.time + n.duration < tNow - 0.35) continue;
            if (n.backingOnly) continue; // Keep simplified Easy/Med/Hard highways ultra clean!
            if (!inPracticeRange(n, propsRef.current.practiceRange)) continue;
            const keyRect = keyMap.get(n.midi);
            if (!keyRect || keyRect.isBlack !== passBlack) continue;

            const st = noteStatesRef.current.get(n.id);
            const target = isTargetNote(n, hm);
            if (!target) continue; // Don't draw ghostly other-hand notes (they still play softly as backing audio)

            const bottomY = strikeY - (n.time - tNow) * pxPerSec;
            // Shortest notes are drawn at least 22px tall (was 16) so they read as bars, not dots
            const barH = Math.max(22, n.duration * pxPerSec - 3);
            const topY = bottomY - barH;
            if (bottomY < 0 || topY > strikeY) continue;

            const pad = passBlack ? 1 : 2.5;
            const x = keyRect.x + pad;
            const w = Math.max(7, keyRect.width - pad * 2);

            let fill = n.hand === 'right'
              ? (passBlack ? colors.rightBlackFill : colors.rightFill)
              : (passBlack ? colors.leftBlackFill : colors.leftFill);
            let highlight = n.hand === 'right'
              ? (passBlack ? colors.rightBlackTop : colors.rightTop)
              : (passBlack ? colors.leftBlackTop : colors.leftTop);
            let useDarkLabel = false;

            if (useRainbow && target) {
              const rb = getRainbowPitch(n.midi);
              fill = rb.fill;
              highlight = rb.top;
              useDarkLabel = Boolean(rb.darkText);
            }

            if (!target) {
              fill = colors.mutedFill;
              highlight = colors.mutedFill;
            }

            ctx.globalAlpha =
              st?.status === 'missed'
                ? 0.28
                : st?.status === 'hit'
                  ? 0.45
                  : !target
                    ? 0.55
                    : 1;

            // Fast solid fill + crisp bright top cap (zero per-note shadowBlur / gradient allocations)
            const rad = Math.min(6, w / 2.2);
            ctx.fillStyle = fill;
            drawRoundedRect(ctx, x, topY, w, barH, rad);
            ctx.fill();

            // Crisp Persona-style bright cap strip on leading edge
            if (target && barH >= 10) {
              ctx.fillStyle = highlight;
              ctx.fillRect(x + 1, topY + 1, Math.max(2, w - 2), Math.min(5, barH * 0.28));
            }

            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = strokeWidth;
            ctx.stroke();

            // What rides on falling notes: Finger (1..5, default), Letter (C/D/E), or Off
            // Both Finger and Letter render cleanly directly on the note bar with uniform bold type
            const noteDisplay = curSettings.noteDisplay ?? 'finger';
            const labelText =
              noteDisplay === 'letter'
                ? midiToShortName(n.midi)
                : noteDisplay === 'finger' && n.finger
                  ? String(n.finger)
                  : '';
            if (target && labelText && w >= 14 && barH >= 18) {
              const labelY = Math.min(bottomY - 5, strikeY - 5);
              if (labelY - topY >= 14) {
                const isTwoChar = labelText.length > 1;
                const fontSize = isTwoChar
                  ? Math.max(11, Math.min(15, Math.floor(w * 0.54)))
                  : Math.max(13, Math.min(17, Math.floor(w * 0.62)));
                ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                if (!useDarkLabel) {
                  ctx.lineJoin = 'round';
                  ctx.lineWidth = 2.6;
                  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
                  ctx.strokeText(labelText, x + w / 2, labelY);
                }
                ctx.fillStyle = useDarkLabel ? '#0e0e14' : '#ffffff';
                ctx.fillText(labelText, x + w / 2, labelY);
              }
            }
          }
        }
        ctx.restore();
      }

      // ---- 4. STRIKE LINE RAIL & SOFT UPWARD AURA ----
      const auraGrad = ctx.createLinearGradient(0, strikeY - 26, 0, strikeY);
      auraGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      auraGrad.addColorStop(
        1,
        isWaitingRef.current ? 'rgba(255, 208, 0, 0.34)' : colors.strikeGlow
      );
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, strikeY - 26, cssW, 26);

      ctx.fillStyle = isWaitingRef.current ? colors.waitGlow : colors.strikeLine;
      ctx.fillRect(0, strikeY - 3, cssW, 3);

      // ---- 5. UPDATE & DRAW PARTICLES + FLOATING JUDGMENTS ----
      particlesRef.current = particlesRef.current.filter((p) => {
        p.life += dt;
        if (p.life >= p.maxLife) return false;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        p.vy += (p.style === 'fire' ? -90 : p.style === 'hearts' ? 80 : 400) * dt;
        const alpha = 1 - p.life / p.maxLife;
        const r = p.size * (0.45 + 0.55 * alpha);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.style === 'stars') {
          drawStarShape(ctx, r * 1.25);
        } else if (p.style === 'hearts') {
          ctx.rotate(-p.rot * 0.8);
          drawHeartShape(ctx, r * 1.15);
        } else if (p.style === 'confetti') {
          ctx.fillRect(-r, -r * 0.55, r * 2, r * 1.1);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        return true;
      });

      floatsRef.current = floatsRef.current.filter((f) => {
        f.life += dt;
        if (f.life >= f.maxLife) return false;
        f.y -= 34 * dt;
        const alpha = 1 - Math.pow(f.life / f.maxLife, 1.8);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '800 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        if (f.sub) {
          ctx.font = '700 10px system-ui, sans-serif';
          ctx.globalAlpha = alpha * 0.85;
          ctx.fillText(f.sub, f.x, f.y + 13);
        }
        ctx.restore();
        return true;
      });

      // ---- 6. DRAW VIRTUAL PIANO KEYBOARD ----
      // Expire finished demo-lit keys
      if (curMode === 'listen') {
        for (const [m, info] of demoLitKeysRef.current.entries()) {
          if (currentTimeRef.current >= info.endTime) demoLitKeysRef.current.delete(m);
        }
      }

      const defaultSplit = curSong?.splitPoint ?? 60;
      const getLitHand = (midi: number): 'left' | 'right' | null => {
        const playerKey = activeKeysRef.current.get(midi);
        if (playerKey) return playerKey.hand ?? (midi >= defaultSplit ? 'right' : 'left');
        if (curMode === 'listen') {
          const demoKey = demoLitKeysRef.current.get(midi);
          if (demoKey) return demoKey.hand;
        }
        return null;
      };

      // Dark keybed background so rounded white-key bottoms sit crisply
      ctx.fillStyle = '#0c0d14';
      ctx.fillRect(0, strikeY, cssW, pianoH);

      // White keys (flat top under rail, softly rounded bottom corners + realistic ivory depth)
      const whiteKeyGrad = ctx.createLinearGradient(0, strikeY, 0, strikeY + pianoH);
      whiteKeyGrad.addColorStop(0, '#dfe5ee');
      whiteKeyGrad.addColorStop(0.08, '#ffffff');
      whiteKeyGrad.addColorStop(0.92, '#f4f6fa');
      whiteKeyGrad.addColorStop(1, '#d6dce6');
      const waitPulseWhite = `rgba(251, 191, 36, ${0.35 + (0.55 + 0.45 * Math.sin(now * 0.01)) * 0.45})`;

      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      for (const k of layout) {
        if (k.isBlack) continue;
        const litHand = getLitHand(k.midi);
        const active = litHand !== null;
        const waiting = waitingMidisRef.current.has(k.midi);
        const rb = getRainbowPitch(k.midi);

        if (active) {
          ctx.fillStyle = useRainbow
            ? rb.fill
            : litHand === 'right'
              ? colors.rightTop
              : colors.leftTop;
        } else if (waiting) {
          ctx.fillStyle = waitPulseWhite;
        } else {
          ctx.fillStyle = whiteKeyGrad;
        }

        const kw = Math.max(2, k.width - 1.2);
        const kh = pianoH - (active ? 0.5 : 2.5);
        const kr = Math.min(6, Math.max(3, kw * 0.16));
        drawBottomRoundedRect(ctx, k.x + 0.6, strikeY, kw, kh, kr);
        ctx.fill();
        ctx.stroke();

        // Subtle 3D bottom lip highlight on unpressed white keys
        if (!active && !useRainbow) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
          ctx.fillRect(k.x + 1.5, strikeY + kh - 4, kw - 2, 2);
        }

        // Matching Chroma-Notes rainbow guide strip at the bottom of each white key
        if (useRainbow && !active) {
          ctx.fillStyle = rb.fill;
          ctx.fillRect(k.x + 2, strikeY + kh - 8, Math.max(2, kw - 3), 6);
        }

        // Mark Middle C (C4) and octave Cs cleanly
        const labelBottomOffset = useRainbow ? 12 : 8;
        if (k.midi === 60) {
          ctx.fillStyle = active ? '#ffffff' : useRainbow ? rb.fill : colors.middleC;
          ctx.beginPath();
          ctx.arc(k.centerX, strikeY + kh - (labelBottomOffset + 19), 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (((k.midi % 12) + 12) % 12 === 0 && k.width >= 14) {
          ctx.fillStyle = active
            ? '#ffffff'
            : k.midi === 60
              ? useRainbow
                ? rb.fill
                : colors.middleC
              : '#181824';
          ctx.font = k.midi === 60 ? '800 11.5px system-ui, sans-serif' : '700 11px system-ui, sans-serif';
          ctx.fillText(midiToName(k.midi), k.centerX, strikeY + kh - labelBottomOffset);
        } else if ((curSettings.noteDisplay ?? 'finger') === 'letter' && k.width >= 24) {
          ctx.fillStyle = active ? (useRainbow && rb.darkText ? '#0e0e14' : '#ffffff') : colors.keyText;
          ctx.font = '600 9.5px system-ui, sans-serif';
          ctx.fillText(midiToShortName(k.midi), k.centerX, strikeY + kh - (labelBottomOffset + 1));
        }
      }

      // Black keys: crisp 3D bevel (cast shadow + dark casing + raised slate top face + angled front lip)
      const blackH = pianoH * 0.62;
      const blackShellGrad = ctx.createLinearGradient(0, strikeY, 0, strikeY + blackH);
      blackShellGrad.addColorStop(0, '#090b10');
      blackShellGrad.addColorStop(0.75, '#0d111a');
      blackShellGrad.addColorStop(1, '#262d3d');
      const blackFaceGrad = ctx.createLinearGradient(0, strikeY, 0, strikeY + blackH - 10);
      blackFaceGrad.addColorStop(0, '#3a4254');
      blackFaceGrad.addColorStop(0.18, '#1f2430');
      blackFaceGrad.addColorStop(1, '#12151e');
      const waitPulseBlack = `rgba(251, 191, 36, ${0.55 + (0.6 + 0.4 * Math.sin(now * 0.01)) * 0.45})`;

      for (const k of layout) {
        if (!k.isBlack) continue;
        const litHand = getLitHand(k.midi);
        const active = litHand !== null;
        const waiting = waitingMidisRef.current.has(k.midi);
        const rb = getRainbowPitch(k.midi);
        const br = Math.min(4.5, Math.max(2.5, k.width * 0.2));

        // Soft cast shadow onto neighboring white keys
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        drawBottomRoundedRect(ctx, k.x + 2, strikeY + 1, k.width + 1, blackH + 3, br);
        ctx.fill();

        // Outer ebony casing
        ctx.fillStyle = active
          ? useRainbow
            ? rb.fill
            : litHand === 'right'
              ? colors.rightBlackFill
              : colors.leftBlackFill
          : waiting
            ? waitPulseBlack
            : blackShellGrad;
        drawBottomRoundedRect(ctx, k.x, strikeY, k.width, blackH, br);
        ctx.fill();

        // Raised 3D top face (leaves angled sloped front lip at bottom)
        const insetX = Math.max(1.5, k.width * 0.12);
        const lipH = active ? Math.max(3, blackH * 0.06) : Math.max(7, blackH * 0.13);
        const faceW = Math.max(3, k.width - insetX * 2);
        const faceH = Math.max(6, blackH - lipH);
        ctx.fillStyle = active
          ? useRainbow
            ? rb.top
            : litHand === 'right'
              ? colors.rightTop
              : colors.leftTop
          : waiting
            ? waitPulseBlack
            : blackFaceGrad;
        drawBottomRoundedRect(ctx, k.x + insetX, strikeY, faceW, faceH, Math.max(2, br - 1.5));
        ctx.fill();

        // Crisp specular bevel edge along the bottom of the raised top face
        ctx.fillStyle = active ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(k.x + insetX + 1, strikeY + faceH - 1.5, Math.max(1, faceW - 2), 1.2);

        if (useRainbow && !active) {
          ctx.fillStyle = rb.fill;
          ctx.fillRect(k.x + insetX, strikeY + faceH - 5, faceW, 4);
        }

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.lineWidth = 0.9;
        drawBottomRoundedRect(ctx, k.x, strikeY, k.width, blackH, br);
        ctx.stroke();
      }

      // ---- HAND ZONES: a tint + top bar in each hand's colour over WHERE THE HAND IS: its next note
      // or chord (or one it is still holding), plus the notes after it that stay within one hand's
      // reach (an octave; a 5th for Little Hands, as in handReach.ts). The first note out of reach is
      // a jump: it's left out, and the zone slides there when the jump comes. So the zone is never
      // wider than a hand. (v17 summed every key over the next 1.2 s, which drew a hand travelling
      // across 2+ octaves as one huge stretch.) Colour only, no text.
      if (curSong && curMode !== 'freeplay') {
        const tNow = currentTimeRef.current;
        const horizon = tNow + HAND_ZONE_LOOKAHEAD;
        const range = propsRef.current.practiceRange;
        const reach =
          (propsRef.current.littleHands ? REACH_LIMITS.littleHands : REACH_LIMITS.everyone) ?? 12;
        const span: Record<'left' | 'right', [number, number] | null> = { left: null, right: null };
        const done: Record<'left' | 'right', boolean> = { left: false, right: false };
        for (let i = scanIdxRef.current; i < notes.length; i++) {
          const n = notes[i];
          if (n.time > horizon || (done.left && done.right)) break;
          if (done[n.hand]) continue;
          if (n.time + n.duration < tNow) continue;
          if (n.backingOnly || !isTargetNote(n, hm) || !inPracticeRange(n, range)) continue;
          const cur = span[n.hand];
          if (!cur) {
            span[n.hand] = [n.midi, n.midi];
          } else if (Math.max(cur[1], n.midi) - Math.min(cur[0], n.midi) <= reach) {
            span[n.hand] = [Math.min(cur[0], n.midi), Math.max(cur[1], n.midi)];
          } else {
            done[n.hand] = true; // out of reach: that's a jump, shown when it comes
          }
        }
        const want: Record<'left' | 'right', [number, number] | null> = { left: null, right: null };
        for (const hand of ['left', 'right'] as const) {
          const sp = span[hand];
          if (!sp) continue;
          const lo = keyMap.get(sp[0]);
          const hi = keyMap.get(sp[1]);
          if (lo && hi) want[hand] = [lo.x, hi.x + hi.width];
        }
        const ease = Math.min(1, dt * 6);
        for (const hand of ['left', 'right'] as const) {
          const zone = handZonesRef.current[hand];
          const target = want[hand];
          if (target) {
            if (zone.alpha < 0.02) {
              zone.x0 = target[0];
              zone.x1 = target[1];
            } else {
              zone.x0 += (target[0] - zone.x0) * ease;
              zone.x1 += (target[1] - zone.x1) * ease;
            }
            zone.alpha += (1 - zone.alpha) * ease;
          } else {
            zone.alpha -= zone.alpha * ease;
          }
          if (zone.alpha < 0.02) continue;
          ctx.save();
          ctx.fillStyle = hand === 'right' ? colors.rightFill : colors.leftFill;
          ctx.globalAlpha = zone.alpha * 0.2; // tint over the keys (was 0.1; Jaden: "more colour")
          ctx.fillRect(zone.x0, strikeY, zone.x1 - zone.x0, pianoH);
          ctx.globalAlpha = zone.alpha * 0.95; // solid bar just inside the keyboard's top edge
          ctx.fillRect(zone.x0, strikeY + 2, zone.x1 - zone.x0, 4);
          ctx.restore();
        }
      }

      // Subtle 3-2-1 lead-in countdown before beat 1 arrives
      if (
        curSong &&
        playing &&
        curMode !== 'freeplay' &&
        curMode !== 'listen' &&
        (propsRef.current.practiceRange?.start ?? 0) - currentTimeRef.current > 0 &&
        (propsRef.current.practiceRange?.start ?? 0) - currentTimeRef.current < LEAD_IN_SECONDS
      ) {
        // 3 · 2 · 1 before the song starts, and before each pass of a practice section
        const remaining = (propsRef.current.practiceRange?.start ?? 0) - currentTimeRef.current; // 2.0 .. 0
        const stepDur = LEAD_IN_SECONDS / 3;
        const num = Math.min(3, Math.max(1, Math.ceil(remaining / stepDur)));
        const stepFrac = (remaining % stepDur) / stepDur; // 1 -> 0 within each count
        const scale = 0.85 + 0.35 * stepFrac;
        const alpha = Math.min(1, stepFrac * 2.2);

        ctx.save();
        ctx.translate(cssW / 2, strikeY * 0.42);
        ctx.transform(1, 0, -0.18, 1, 0, 0); // Persona italic slant
        ctx.scale(scale, scale);
        ctx.globalAlpha = alpha * 0.92;
        ctx.font = 'italic 900 84px "Barlow Condensed", Impact, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Hard graphic offset shadow
        ctx.fillStyle = '#09090d';
        ctx.fillText(String(num), 6, 6);
        ctx.fillStyle = num === 1 ? '#e60028' : '#ffffff';
        ctx.fillText(String(num), 0, 0);
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Multi-touch / mouse interaction directly on the bottom piano keyboard
  const hitTestKey = (clientX: number, clientY: number): number | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const strikeY = keyboardTopYRef.current;
    if (y < strikeY) return null;

    const pianoH = rect.height - strikeY;
    const blackH = pianoH * 0.61;

    // Check black keys first since they sit on top of white keys
    if (y <= strikeY + blackH) {
      for (const k of keyLayoutRef.current) {
        if (k.isBlack && x >= k.x && x <= k.x + k.width) {
          return k.midi;
        }
      }
    }
    for (const k of keyLayoutRef.current) {
      if (!k.isBlack && x >= k.x && x <= k.x + k.width) {
        return k.midi;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    audioSynth.unlock();
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const y = e.clientY - rect.top;
      if (y < keyboardTopYRef.current && propsRef.current.mode !== 'freeplay') {
        e.preventDefault();
        propsRef.current.onTogglePlay?.();
        return;
      }
    }
    const midi = hitTestKey(e.clientX, e.clientY);
    if (midi === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerNotesRef.current.set(e.pointerId, midi);
    midiInput.triggerVirtualNoteOn(midi, 0.82);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerNotesRef.current.has(e.pointerId)) return;
    const prevMidi = pointerNotesRef.current.get(e.pointerId)!;
    const nextMidi = hitTestKey(e.clientX, e.clientY);
    if (nextMidi !== prevMidi) {
      midiInput.triggerVirtualNoteOff(prevMidi);
      if (nextMidi !== null) {
        pointerNotesRef.current.set(e.pointerId, nextMidi);
        midiInput.triggerVirtualNoteOn(nextMidi, 0.8);
      } else {
        pointerNotesRef.current.delete(e.pointerId);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const midi = pointerNotesRef.current.get(e.pointerId);
    if (midi !== undefined) {
      pointerNotesRef.current.delete(e.pointerId);
      midiInput.triggerVirtualNoteOff(midi);
    }
  };

  return (
    <div ref={containerRef} className="highway-container">
      <canvas
        ref={canvasRef}
        className="highway-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
    </div>
  );
});
