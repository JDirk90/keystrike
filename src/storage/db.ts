import type {
  AppSettings,
  HighScoreEntry,
  InstrumentId,
  NotePaletteId,
  PlayerProfile,
  SongData,
  SparkStyle,
} from '../types';
import { analyzeSongIntensity } from '../engine/difficultyEngine';
import {
  AUTO_HANDS_VERSION,
  cleanSongBoundaries,
  handsLookMachineSplit,
} from '../engine/songParser';
import { assignHandsAuto } from '../engine/handSplitter';
import { detectSongPack, type PackSettings } from '../engine/wishlistPacks';

const DB_NAME = 'keystrike-piano-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'keystrike-settings-v1';
const ACTIVE_PROFILE_KEY = 'keystrike-active-profile-v1';
const INSTRUMENT_OVERRIDES_KEY = 'keystrike-song-instruments-v1';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'neon',
  synthForPlayer: false, // "Tablet Plays My Notes": off, so the piano's own speakers play your notes
  backingHandAudio: true,
  metronome: false,
  showNoteLabels: true,
  showFingers: true,
  noteDisplay: 'finger',
  keyboardRange: 'auto',
  noteColorMode: 'auto',
  rolandMidiChannel: 4,
  bleLatencyMs: 20,
  usbLatencyMs: 0,
  lookaheadSeconds: 2.5, // seconds of music on screen; was 3.0 before v16 (see change log)
  tabletVolume: 1,
  countIn: true,
};

export const PROFILE_AVATARS = [
  // Music & Energy
  '🎹', '🎸', '🎤', '🎧', '🥁', '🎻', '🎵', '🔥', '⚡', '👑', '⭐', '💎',
  // Animals & Fantasy
  '🦊', '🐱', '🐶', '🐼', '🦁', '🐸', '🦄', '🐉', '🦖', '🦋', '🦉', '🐧',
  // Heroes & Worlds
  '🚀', '🤖', '👾', '🧙', '🥷', '🦸', '❄️', '🌸', '🌈', '🎃', '🍄', '⚔️',
];

export const PROFILE_COLORS = [
  '#e60028', '#00b4d8', '#10b981', '#f59e0b', '#a855f7', '#ec4899',
  '#3b82f6', '#f97316', '#84cc16', '#14b8a6', '#f43f5e', '#6366f1',
];

export const PROFILE_BADGES = [
  '', 'Star', 'Rookie', 'Hero', 'Ninja', 'Wizard', 'Champ', 'Shredder', 'Legend', 'Boss',
];

export interface NotePaletteDef {
  id: NotePaletteId;
  label: string;
  rightFill: string;
  rightTop: string;
  rightBlack: string;
  leftFill: string;
  leftTop: string;
  leftBlack: string;
}

export const NOTE_PALETTES: Record<NotePaletteId, NotePaletteDef> = {
  phantom: {
    id: 'phantom',
    label: 'Classic',
    rightFill: '#00b4d8',
    rightTop: '#00e5ff',
    rightBlack: '#0077b6',
    leftFill: '#e60028',
    leftTop: '#ff4d6d',
    leftBlack: '#a3001c',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    rightFill: '#10b981',
    rightTop: '#34d399',
    rightBlack: '#047857',
    leftFill: '#2563eb',
    leftTop: '#60a5fa',
    leftBlack: '#1d4ed8',
  },
  frost: {
    id: 'frost',
    label: 'Frost',
    rightFill: '#38bdf8',
    rightTop: '#bae6fd',
    rightBlack: '#0284c7',
    leftFill: '#818cf8',
    leftTop: '#c7d2fe',
    leftBlack: '#4f46e5',
  },
  hyrule: {
    id: 'hyrule',
    label: 'Forest',
    rightFill: '#10b981',
    rightTop: '#6ee7b7',
    rightBlack: '#047857',
    leftFill: '#f59e0b',
    leftTop: '#fde68a',
    leftBlack: '#b45309',
  },
  aurora: {
    id: 'aurora',
    label: 'Aurora',
    rightFill: '#10b981',
    rightTop: '#6ee7b7',
    rightBlack: '#047857',
    leftFill: '#f43f5e',
    leftTop: '#fda4af',
    leftBlack: '#be123c',
  },
  neonpop: {
    id: 'neonpop',
    label: 'Neon Pop',
    rightFill: '#ec4899',
    rightTop: '#f9a8d4',
    rightBlack: '#be185d',
    leftFill: '#84cc16',
    leftTop: '#d9f99d',
    leftBlack: '#4d7c0f',
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    rightFill: '#f97316',
    rightTop: '#fed7aa',
    rightBlack: '#c2410c',
    leftFill: '#e11d48',
    leftTop: '#fda4af',
    leftBlack: '#9f1239',
  },
  galaxy: {
    id: 'galaxy',
    label: 'Galaxy',
    rightFill: '#a855f7',
    rightTop: '#e9d5ff',
    rightBlack: '#7e22ce',
    leftFill: '#06b6d4',
    leftTop: '#a5f3fc',
    leftBlack: '#0e7490',
  },
};

export const SPARK_STYLE_OPTIONS: Array<{ id: SparkStyle; label: string; icon: string }> = [
  { id: 'sparks', label: 'Sparks', icon: '✨' },
  { id: 'stars', label: 'Stars', icon: '⭐' },
  { id: 'hearts', label: 'Hearts', icon: '💖' },
  { id: 'confetti', label: 'Confetti', icon: '🎉' },
  { id: 'fire', label: 'Fire', icon: '🔥' },
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('songs')) {
        db.createObjectStore('songs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('profiles')) {
        db.createObjectStore('profiles', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('scores')) {
        const store = db.createObjectStore('scores', { keyPath: 'id' });
        store.createIndex('songId', 'songId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putItem<T>(storeName: string, item: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteItem(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function isJunkTitle(title: string): boolean {
  const lower = (title || '').trim().toLowerCase();
  return (
    !lower ||
    lower.includes('musical nexus') ||
    lower === 'untitled' ||
    lower === 'imported midi' ||
    lower.includes('\ufffd')
  );
}

// ---- SONGS ----
export async function loadImportedSongs(): Promise<SongData[]> {
  const songs = await getAll<SongData>('songs');
  const valid: SongData[] = [];
  for (const s of songs) {
    if (isJunkTitle(s.title)) {
      await deleteItem('songs', s.id).catch(() => undefined);
      continue;
    }
    let notes = s.notes;
    let singleTrack = s.singleTrack;
    let autoHandsVersion = s.autoHandsVersion;

    // Automatic hands (v16): songs whose hands were a guess get the moving split, once.
    // A guess = no hands in the file (singleTrack), hands made by the old Middle C rule
    // (e.g. audio-converter songs), or an overlapping 4-hand duet. The result is saved with
    // autoHandsVersion so this never runs again for that song; only left/right labels change.
    if (s.autoHandsVersion !== AUTO_HANDS_VERSION) {
      const rh = notes.filter((n) => n.hand === 'right');
      const lh = notes.filter((n) => n.hand === 'left');
      let duet = false;
      if (rh.length > 10 && lh.length > 10) {
        const rMin = Math.min(...rh.map((n) => n.midi));
        const rMax = Math.max(...rh.map((n) => n.midi));
        const lMin = Math.min(...lh.map((n) => n.midi));
        const lMax = Math.max(...lh.map((n) => n.midi));
        const overlap = Math.min(rMax, lMax) - Math.max(rMin, lMin);
        duet = rMax - rMin >= 32 && lMax - lMin >= 32 && overlap >= 22;
      }
      if (singleTrack || duet || handsLookMachineSplit(notes, s.splitPoint ?? 60)) {
        notes = assignHandsAuto(notes);
        singleTrack = true;
        autoHandsVersion = AUTO_HANDS_VERSION;
        await saveImportedSong({
          ...s,
          notes,
          singleTrack,
          autoHandsVersion: AUTO_HANDS_VERSION,
        }).catch(() => undefined);
      }
    }

    // Auto-strip stray sync-click intro/outro markers & dead leading silence (e.g. This Is Halloween)
    const cleaned = cleanSongBoundaries(notes);
    notes = cleaned.notes;
    const duration = cleaned.duration || s.duration;
    const pedal =
      s.pedal && cleaned.shift > 0
        ? s.pedal
            .map(([a, b]) => [Math.max(0, a - cleaned.shift), Math.max(0, b - cleaned.shift)] as [number, number])
            .filter(([a, b]) => b > a)
        : s.pedal;

    // Always recompute intensity with latest calibrated curve
    const metrics = analyzeSongIntensity(notes, duration);
    const detected = detectSongPack(s.title);
    // Auto-repair Nightmare Before Christmas tracks that were previously misfiled into Christmas
    const pack =
      s.pack === 'Christmas' && detected.pack === 'Nightmare Before Christmas'
        ? 'Nightmare Before Christmas'
        : s.pack || detected.pack;
    valid.push({
      ...s,
      notes,
      duration,
      singleTrack,
      autoHandsVersion,
      pedal,
      pack,
      intensityTier: metrics.tier,
      intensityMetrics: metrics,
    });
  }
  return valid.sort((a, b) => b.addedAt - a.addedAt);
}

export async function clearAllImportedSongs(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('songs', 'readwrite');
    tx.objectStore('songs').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveImportedSong(song: SongData): Promise<void> {
  await putItem('songs', song);
}

export async function deleteImportedSong(id: string): Promise<void> {
  await deleteItem('songs', id);
}

// ---- PROFILES ----
export async function loadProfiles(): Promise<PlayerProfile[]> {
  let profiles = await getAll<PlayerProfile>('profiles');
  if (profiles.length === 0) {
    const starter: PlayerProfile = {
      id: 'profile-default',
      name: 'Player 1',
      avatar: '🎹',
      color: '#38bdf8',
      createdAt: Date.now(),
    };
    await putItem('profiles', starter);
    profiles = [starter];
  }
  return profiles.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveProfile(profile: PlayerProfile): Promise<void> {
  await putItem('profiles', profile);
}

export async function deleteProfile(id: string): Promise<void> {
  await deleteItem('profiles', id);
}

export function loadActiveProfileId(): string | null {
  return localStorage.getItem(ACTIVE_PROFILE_KEY);
}

export function saveActiveProfileId(id: string) {
  localStorage.setItem(ACTIVE_PROFILE_KEY, id);
}

// ---- HIGH SCORES ----
export async function loadAllScores(): Promise<HighScoreEntry[]> {
  const all = await getAll<HighScoreEntry>('scores');
  return all.sort((a, b) => b.score - a.score || b.accuracy - a.accuracy);
}

export async function saveHighScore(entry: HighScoreEntry): Promise<void> {
  await putItem('scores', entry);
}

// ---- SETTINGS ----
const PACK_SETTINGS_KEY = 'keystrike-pack-settings-v1';

/** Settings from pack.txt files (icon, colour, artist), by lower-case pack name. */
export function loadPackSettings(): Record<string, PackSettings> {
  try {
    const raw = localStorage.getItem(PACK_SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PackSettings>) : {};
  } catch {
    return {};
  }
}

export function savePackSettings(map: Record<string, PackSettings>) {
  try {
    localStorage.setItem(PACK_SETTINGS_KEY, JSON.stringify(map));
  } catch {
    // storage unavailable: settings still apply for this session
  }
}

const FOLDED_SECTIONS_KEY = 'keystrike-folded-sections-v1';

/** Song-list sections that are folded shut, e.g. "tier:3" or "pack:ABBA". */
export function loadFoldedSections(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDED_SECTIONS_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveFoldedSections(keys: Set<string>) {
  try {
    localStorage.setItem(FOLDED_SECTIONS_KEY, JSON.stringify([...keys]));
  } catch {
    // storage full or unavailable: folding still works for this session
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    // lookaheadSeconds has no on-screen control: it's a design value, so always use the built-in one
    // (an old saved 3.0 would otherwise hide changes to it)
    return {
      ...DEFAULT_SETTINGS,
      ...JSON.parse(raw),
      lookaheadSeconds: DEFAULT_SETTINGS.lookaheadSeconds,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// ---- PER-SONG INSTRUMENT OVERRIDES ----
export function loadInstrumentOverrides(): Record<string, InstrumentId> {
  try {
    const raw = localStorage.getItem(INSTRUMENT_OVERRIDES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, InstrumentId>) : {};
  } catch {
    return {};
  }
}

export function saveInstrumentOverrides(map: Record<string, InstrumentId>) {
  localStorage.setItem(INSTRUMENT_OVERRIDES_KEY, JSON.stringify(map));
}
