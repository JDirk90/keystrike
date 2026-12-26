import type { KeyboardSize, NoteEvent } from '../types';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const FULL_PIANO_MIN = 21; // A0
export const FULL_PIANO_MAX = 108; // C8

export const KEYBOARD_SIZE_RANGES: Record<KeyboardSize, { min: number; max: number; label: string; sub: string }> = {
  88: { min: 21, max: 108, label: '88 Keys', sub: 'Full Piano' },
  76: { min: 28, max: 103, label: '76 Keys', sub: 'E1 – G7' },
  61: { min: 36, max: 96, label: '61 Keys', sub: '5 Octaves' },
  49: { min: 36, max: 84, label: '49 Keys', sub: '4 Octaves' },
};

/**
 * Octave-folds any notes outside a smaller keyboard's physical range inward so every
 * song stays 100% playable and lights up real physical keys on 61/76/49-key keyboards.
 */
export function fitNotesToKeyboardSize(notes: NoteEvent[], size: KeyboardSize = 88): NoteEvent[] {
  if (size === 88 || notes.length === 0) return notes;
  const { min, max } = KEYBOARD_SIZE_RANGES[size] ?? KEYBOARD_SIZE_RANGES[88];
  const shifted = notes.map((n) => {
    if (n.midi >= min && n.midi <= max) return n;
    let m = n.midi;
    while (m < min) m += 12;
    while (m > max) m -= 12;
    return { ...n, midi: m, name: midiToName(m) };
  });
  // Deduplicate simultaneous unisons created by octave folding (keep playable note over backing)
  const out: NoteEvent[] = [];
  for (const n of shifted) {
    const clash = out.find(
      (prev) => prev.midi === n.midi && Math.abs(prev.time - n.time) < 0.035 && prev.hand === n.hand
    );
    if (clash) {
      if (clash.backingOnly && !n.backingOnly) clash.backingOnly = false;
      continue;
    }
    out.push(n);
  }
  return out;
}

export function isBlackKey(midi: number): boolean {
  return BLACK_SEMITONES.has(((midi % 12) + 12) % 12);
}

export function midiToName(midi: number): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[pitchClass]}${octave}`;
}

export function midiToShortName(midi: number): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  return NOTE_NAMES[pitchClass];
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function nameToMidi(name: string): number {
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
  if (!match) return 60;
  const letter = match[1].toUpperCase();
  const accidental = match[2];
  const octave = parseInt(match[3], 10);
  const baseMap: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let semitone = baseMap[letter] ?? 0;
  if (accidental === '#') semitone += 1;
  if (accidental === 'b') semitone -= 1;
  return (octave + 1) * 12 + semitone;
}

export interface KeyRect {
  midi: number;
  isBlack: boolean;
  x: number;
  width: number;
  centerX: number;
}

/**
 * Computes the visible MIDI range [minMidi, maxMidi] tightly fitted to the
 * notes the player is actually playing (zero extra padding, minimum 1 octave
 * so super-easy 5-note songs stay cleanly proportioned).
 */
export function computeKeyboardRange(
  notes: NoteEvent[],
  mode: 'auto' | '88',
  keyboardSize: KeyboardSize = 88
): { minMidi: number; maxMidi: number } {
  const bounds = KEYBOARD_SIZE_RANGES[keyboardSize] ?? KEYBOARD_SIZE_RANGES[88];
  if (mode === '88' || notes.length === 0) {
    return { minMidi: bounds.min, maxMidi: bounds.max };
  }

  let lo = 127;
  let hi = 0;
  for (const n of notes) {
    if (n.midi < lo) lo = n.midi;
    if (n.midi > hi) hi = n.midi;
  }
  lo = Math.max(bounds.min, Math.min(bounds.max, lo));
  hi = Math.max(bounds.min, Math.min(bounds.max, hi));

  // Ensure both boundaries are white keys so no edge black key is clipped
  if (isBlackKey(lo) && lo > bounds.min) lo -= 1;
  if (isBlackKey(hi) && hi < bounds.max) hi += 1;

  // Keep super-easy tiny songs at least 2 octaves wide (C-to-C when it fits) so orientation stays clear
  if (hi - lo < 24) {
    const cBelow = Math.floor(lo / 12) * 12;
    const cAbove = cBelow + 24;
    if (cBelow >= bounds.min && cAbove <= bounds.max && lo >= cBelow && hi <= cAbove) {
      lo = cBelow;
      hi = cAbove;
    } else {
      while (hi - lo < 24) {
        if (lo > bounds.min) lo -= 1;
        if (hi - lo < 24 && hi < bounds.max) hi += 1;
        if (lo <= bounds.min && hi >= bounds.max) break;
      }
      if (isBlackKey(lo) && lo > bounds.min) lo -= 1;
      if (isBlackKey(hi) && hi < bounds.max) hi += 1;
    }
  }

  return { minMidi: lo, maxMidi: hi };
}

/**
 * Builds proportional piano key geometry across a canvas of `totalWidth` pixels.
 */
export function buildKeyLayout(minMidi: number, maxMidi: number, totalWidth: number): KeyRect[] {
  const whiteKeys: number[] = [];
  for (let m = minMidi; m <= maxMidi; m++) {
    if (!isBlackKey(m)) whiteKeys.push(m);
  }

  const whiteWidth = totalWidth / Math.max(1, whiteKeys.length);
  const blackWidth = whiteWidth * 0.62;

  const whiteIndexByMidi = new Map<number, number>();
  whiteKeys.forEach((m, idx) => whiteIndexByMidi.set(m, idx));

  const rects: KeyRect[] = [];
  for (let m = minMidi; m <= maxMidi; m++) {
    if (!isBlackKey(m)) {
      const idx = whiteIndexByMidi.get(m)!;
      const x = idx * whiteWidth;
      rects.push({
        midi: m,
        isBlack: false,
        x,
        width: whiteWidth,
        centerX: x + whiteWidth / 2,
      });
    } else {
      // Position black key slightly offset for realistic piano spacing
      const prevWhiteIdx = whiteIndexByMidi.get(m - 1);
      if (prevWhiteIdx === undefined) continue;
      const pc = ((m % 12) + 12) % 12;
      let offsetFactor = 0; // slight left/right realism nudge
      if (pc === 1 || pc === 6) offsetFactor = -0.06;
      else if (pc === 3 || pc === 10) offsetFactor = 0.06;

      const boundaryX = (prevWhiteIdx + 1) * whiteWidth;
      const x = boundaryX - blackWidth / 2 + offsetFactor * whiteWidth;
      rects.push({
        midi: m,
        isBlack: true,
        x,
        width: blackWidth,
        centerX: x + blackWidth / 2,
      });
    }
  }

  return rects;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Collapse duplicate words in USB/BLE MIDI device names (e.g. "Roland Roland" -> "Roland"). */
export function cleanMidiDeviceName(raw: string): string {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (out.length === 0 || out[out.length - 1].toLowerCase() !== w.toLowerCase()) {
      out.push(w);
    }
  }
  return out.join(' ') || 'Piano';
}

/**
 * Automatic in-game loudness leveling: measures a song's 75th-percentile note
 * velocity and returns a single multiplier so loud 94% tracks and quiet 9–35%
 * tracks play at the same comfortable medium volume while keeping each song's
 * own soft-vs-loud musical expression.
 */
export function computeSongVolumeGain(notes: NoteEvent[]): number {
  if (notes.length === 0) return 1;
  const vels: number[] = [];
  for (const n of notes) {
    if (n.velocity > 0.01) vels.push(n.velocity);
  }
  if (vels.length === 0) return 1;
  vels.sort((a, b) => a - b);
  const p75 = vels[Math.min(vels.length - 1, Math.floor(vels.length * 0.75))];
  const target = 0.62;
  return Math.max(0.52, Math.min(6.0, target / Math.max(0.08, p75)));
}

/** Applies song-level volume leveling with a gentle ceiling so loud spikes never blast. */
export function levelNoteVelocity(rawVelocity: number, songGain: number, roleScale = 1): number {
  return Math.min(0.84, Math.max(0.14, rawVelocity * songGain * roleScale));
}
