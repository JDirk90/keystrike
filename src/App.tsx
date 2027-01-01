import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Music,
  Pause,
  Piano,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Star,
  Sun,
  Target,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  DuetConfig,
  GameMode,
  GameStats,
  HandMode,
  HighScoreEntry,
  InstrumentId,
  MidiDeviceSummary,
  PlayDifficulty,
  PlayerProfile,
  SongData,
} from './types';
import { BUILTIN_SONGS } from './engine/builtinSongs';
import { loadBundledBuiltinSongs } from './engine/builtinMidiLoader';
import { PLAY_DIFFICULTY_INFO } from './engine/difficultyEngine';
import { INSTRUMENTS, resolvePlayerInstrument } from './engine/instruments';
import { midiInput } from './engine/midiInput';
import { audioSynth } from './engine/audioSynth';
import { formatDuration } from './engine/musicUtils';
import { parseImportedFiles, parseSongFile } from './engine/songParser';
import {
  detectSongPack,
  getPackMeta,
  packSettingsKey,
  parsePackTxt,
  setPackSettings,
  type PackSettings,
} from './engine/wishlistPacks';
import {
  clearAllImportedSongs,
  deleteImportedSong,
  deleteProfile,
  loadActiveProfileId,
  loadAllScores,
  loadImportedSongs,
  loadInstrumentOverrides,
  loadPackSettings,
  loadProfiles,
  loadSettings,
  NOTE_PALETTES,
  saveActiveProfileId,
  saveHighScore,
  saveImportedSong,
  saveInstrumentOverrides,
  savePackSettings,
  saveProfile,
  saveSettings,
} from './storage/db';
import { PianoHighway, shouldUseRainbow } from './components/PianoHighway';
import { LibraryView } from './components/LibraryView';
import { MidiModal } from './components/MidiModal';
import { ProfileModal } from './components/ProfileModal';
import { SoundModal } from './components/SoundModal';
import { PracticeModal } from './components/PracticeModal';
import { DuetModal } from './components/DuetModal';
import { SheetMusicView } from './components/SheetMusicView';
import type { PracticeExercise } from './engine/practiceExercises';
import { ProgressBar } from './components/ProgressBar';
import {
  getSongSections,
  gradeSections,
  gradeWaitSections,
  type PracticeSection,
  type SectionResult,
} from './engine/sections';

const INITIAL_STATS: GameStats = {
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
  early: 0,
  late: 0,
  timingSumMs: 0,
  timedHits: 0,
  short: 0,
  long: 0,
};

function normalizeSongKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [importedSongs, setImportedSongs] = useState<SongData[]>([]);
  const [bundledSongs, setBundledSongs] = useState<SongData[]>([]);
  // pack.txt settings (icon, colour, artist); pushed into the pack look-up before first render
  const [, setPackSettingsState] = useState<Record<string, PackSettings>>(() => {
    const saved = loadPackSettings();
    setPackSettings(saved);
    return saved;
  });
  const [profiles, setProfiles] = useState<PlayerProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [scores, setScores] = useState<HighScoreEntry[]>([]);
  const [instrumentOverrides, setInstrumentOverrides] = useState<Record<string, InstrumentId>>(
    () => loadInstrumentOverrides()
  );
  const [activeInstrument, setActiveInstrument] = useState<InstrumentId>('piano');

  // Navigation & library state
  const [view, setView] = useState<'welcome' | 'library' | 'play'>('welcome');
  const [groupBy, setGroupBy] = useState<'favorites' | 'pack' | 'tier'>('pack');
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncingPc, setSyncingPc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active stage state
  const [activeSong, setActiveSong] = useState<SongData | null>(null);
  const [mode, setMode] = useState<GameMode>('arcade');
  const [handMode, setHandMode] = useState<HandMode>('both');
  const [playDifficulty, setPlayDifficulty] = useState<PlayDifficulty>('medium');
  const [tempo, setTempo] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [restartSeq, setRestartSeq] = useState<number>(0);
  const [seekTrigger, setSeekTrigger] = useState<{ time: number; seq: number } | null>(null);
  // Practising one section (loops with breathing room, never scored); null = whole song
  const [practice, setPractice] = useState<PracticeSection | null>(null);
  const [wasAssisted, setWasAssisted] = useState<boolean>(false);

  // Live telemetry
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [isWaiting, setIsWaiting] = useState<boolean>(false);
  const [stats, setStats] = useState<GameStats>(INITIAL_STATS);
  const [completionModal, setCompletionModal] = useState<{
    stats: GameStats;
    isNewRecord: boolean;
    ranked: boolean;
    sections: SectionResult[]; // how each section went (Play mode, songs with 2+ sections)
  } | null>(null);

  // Modals & drawers
  const [showMidiModal, setShowMidiModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileModalCreate, setProfileModalCreate] = useState(false);
  const [showSoundModal, setShowSoundModal] = useState(false);
  const [showPracticeModal, setShowPracticeModal] = useState(false);
  const [showDuetModal, setShowDuetModal] = useState(false);
  const [duet, setDuet] = useState<DuetConfig | null>(null);
  const [showPracticePanel, setShowPracticePanel] = useState(false);
  const pauseOpenedAtRef = useRef<number>(0);
  const openPauseMenu = useCallback(() => {
    audioSynth.unlock();
    pauseOpenedAtRef.current = performance.now();
    setIsPlaying(false);
    setShowPracticePanel(true);
  }, []);
  const [showSheetMusic, setShowSheetMusic] = useState(false);

  // Full-screen toggle for web browsers (hidden inside native Android APK or unsupported browsers)
  const canFullscreen =
    !Capacitor.isNativePlatform() &&
    typeof document !== 'undefined' &&
    Boolean(document.fullscreenEnabled);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    if (!canFullscreen) return;
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [canFullscreen]);
  const toggleFullscreen = useCallback(() => {
    if (!canFullscreen) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, [canFullscreen]);

  // MIDI devices & activity
  const [midiDevices, setMidiDevices] = useState<MidiDeviceSummary[]>([]);
  const [lastMidiActivity, setLastMidiActivity] = useState<{
    noteName: string;
    velocity: number;
    sustain: boolean;
  } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'neon' ? '#08080c' : '#f4f1ea');
    }
  }, [settings.theme]);

  useEffect(() => {
    audioSynth.setVolume(settings.tabletVolume ?? 1);
  }, [settings.tabletVolume]);

  useEffect(() => {
    (async () => {
      const [loadedSongs, loadedProfiles, loadedScores] = await Promise.all([
        loadImportedSongs(),
        loadProfiles(),
        loadAllScores(),
      ]);
      setImportedSongs(loadedSongs);
      setProfiles(loadedProfiles);
      setScores(loadedScores);
      if (loadedSongs.length === 0) {
        loadBundledBuiltinSongs().then(setBundledSongs).catch(() => undefined);
      }

      const savedProfileId = loadActiveProfileId();
      const valid = loadedProfiles.find((p) => p.id === savedProfileId) ?? loadedProfiles[0];
      setActiveProfileId(valid.id);
      if (valid.preferredDifficulty) {
        setPlayDifficulty(valid.preferredDifficulty);
      }
      setHandMode(valid.preferredHandMode ?? 'both');
      setGroupBy((valid.favoriteSongIds?.length ?? 0) > 0 ? 'favorites' : 'pack');
    })();

    midiInput.enableComputerKeyboard();
    const unsubDevices = midiInput.subscribeDevices(setMidiDevices);
    if (midiInput.isWebMidiSupported()) {
      midiInput.connectUsbMidi().catch(() => undefined);
    }

  return () => {
      unsubDevices();
      midiInput.disableComputerKeyboard();
    };
  }, []);

  // Keep Pixel Tablet screen & Bluetooth radio awake while playing OR while MIDI is connected
  useEffect(() => {
    const hasBle = midiDevices.some((d) => d.transport === 'bluetooth');
    if (view !== 'play' && !hasBle) return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && !cancelled) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore if unsupported or battery saver denies wake lock
      }
    };

    acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);

  return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      wakeLock?.release().catch(() => undefined);
    };
  }, [view, midiDevices]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'play' || mode === 'freeplay') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (showPracticePanel) {
          setShowPracticePanel(false);
          setIsPlaying(true);
        } else {
          setIsPlaying((p) => !p);
        }
      } else if (e.code === 'Escape' && showPracticePanel && !showMidiModal && !showSoundModal) {
        e.preventDefault();
        setShowPracticePanel(false);
        setIsPlaying(true);
      }
    };
    window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
  }, [view, mode, showPracticePanel, showMidiModal, showSoundModal]);

  // Once you have imported your own song library, show only your songs (fallback to built-in starters if empty)
  const allSongs = useMemo(() => {
    if (importedSongs.length > 0) return importedSongs;
    if (bundledSongs.length > 0) {
      // Replace the 4 short Classical fallback themes with the 19 full bundled Classical Classics + Carol + Glass Apiary
      const base = BUILTIN_SONGS.filter((s) => s.pack !== 'Classical Classics');
      return [...base, ...bundledSongs];
    }
    return BUILTIN_SONGS;
  }, [importedSongs, bundledSongs]);
  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId]
  );
  // Player 1 (the first profile, regardless of display name) owns library & player management controls
  const isAdmin = Boolean(activeProfile && profiles[0] && activeProfile.id === profiles[0].id);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleImportSong = async (song: SongData) => {
    await saveImportedSong(song);
    setImportedSongs((prev) => [song, ...prev]);
  };

  /**
   * A song you already have was imported again from a folder that names a different pack:
   * move it there (the folder is the explicit choice). Never overrides a pack picked by hand in
   * the song's settings. Clears an artist that was only the old pack's default (e.g. KPop's).
   * Returns the updated song, or null if nothing changed.
   */
  const refileFromFolder = async (
    existing: SongData,
    pack: string,
    suggestedArtist?: string
  ): Promise<SongData | null> => {
    if (existing.source !== 'imported') return null;
    const packChanged = existing.packSource !== 'manual' && (existing.pack || 'Custom Songs') !== pack;
    const oldDefault = getPackMeta(existing.pack || '').defaultArtist;
    const artistWasDefault =
      !existing.artist || existing.artist === 'Imported MIDI' || existing.artist === oldDefault;
    const incomingRealArtist =
      Boolean(suggestedArtist) &&
      suggestedArtist !== 'Imported MIDI' &&
      suggestedArtist !== getPackMeta(pack).defaultArtist;
    const artistChanged =
      incomingRealArtist && suggestedArtist !== existing.artist;

    if (!packChanged && !artistChanged) return null;

    const updated: SongData = {
      ...existing,
      pack: packChanged ? pack : existing.pack,
      packSource: packChanged ? 'folder' : existing.packSource,
      artist: incomingRealArtist
        ? suggestedArtist!
        : packChanged && artistWasDefault
          ? suggestedArtist || 'Imported MIDI'
          : existing.artist,
    };
    await saveImportedSong(updated);
    return updated;
  };

  const applyRefiled = (moved: SongData[]) => {
    if (moved.length === 0) return;
    const byId = new Map(moved.map((s) => [s.id, s]));
    setImportedSongs((prev) => prev.map((s) => byId.get(s.id) ?? s));
  };

  /** Save pack.txt settings found in an import (replaces that pack's previous settings). */
  const applyPackSettings = (found: Record<string, PackSettings>): number => {
    const names = Object.keys(found);
    if (names.length === 0) return 0;
    setPackSettingsState((prev) => {
      const next = { ...prev };
      for (const name of names) next[packSettingsKey(name)] = found[name];
      setPackSettings(next);
      savePackSettings(next);
      return next;
    });
    return names.length;
  };

  const importSummary = (added: number, moved: SongData[], packsUpdated: number, skipped: number) => {
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const parts = [
      added > 0 ? `Added ${plural(added, 'track')}` : '',
      moved.length > 0
        ? `moved ${moved.length} to ${[...new Set(moved.map((m) => m.pack))].join(', ')}`
        : '',
      packsUpdated > 0 ? `updated ${plural(packsUpdated, 'pack')}` : '',
      skipped > 0 ? `${skipped} skipped` : '',
    ].filter(Boolean);
    if (parts.length === 0) return 'All tracks already in library';
    const text = parts.join(' · ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const { songs: parsedSongs, errors, packs } = await parseImportedFiles(files);
      const packsUpdated = applyPackSettings(packs);
      const existingByKey = new Map(importedSongs.map((s) => [normalizeSongKey(s.title), s]));
      let added = 0;
      const moved: SongData[] = [];
      for (const s of parsedSongs) {
        const existing = existingByKey.get(normalizeSongKey(s.title));
        if (existing) {
          if (s.packSource === 'folder') {
            const updated = await refileFromFolder(existing, s.pack, s.artist);
            if (updated) moved.push(updated);
          }
          continue;
        }
        await handleImportSong(s);
        existingByKey.set(normalizeSongKey(s.title), s);
        added++;
      }
      applyRefiled(moved);

      if (added === 0 && moved.length === 0 && packsUpdated === 0 && errors.length > 0) {
        setToast({ ok: false, text: errors[0] });
      } else {
        setToast({ ok: true, text: importSummary(added, moved, packsUpdated, errors.length) });
      }
    } catch (err) {
      setToast({ ok: false, text: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSyncFromPc = async () => {
    setSyncingPc(true);
    try {
      const res = await fetch('/api/converted-songs');
      if (!res.ok) throw new Error('PC server offline');
      const data = (await res.json()) as {
        files: Array<{ name: string; relPath?: string; folder?: string }>;
        packFiles?: Array<{ folder: string; relPath: string }>;
      };

      // Pack folders' pack.txt files first, so new songs show the right icon straight away
      const foundPacks: Record<string, PackSettings> = {};
      for (const pf of data.packFiles ?? []) {
        const url = `/api/converted-songs/${pf.relPath.split('/').map(encodeURIComponent).join('/')}`;
        const r = await fetch(url);
        if (r.ok) foundPacks[detectSongPack('', pf.folder).pack] = parsePackTxt(await r.text());
      }
      const packsUpdated = applyPackSettings(foundPacks);

      if (!data.files?.length) {
        setToast({ ok: true, text: 'Converted Songs folder is empty' });
        return;
      }

      const existingByKey = new Map(importedSongs.map((s) => [normalizeSongKey(s.title), s]));
      let added = 0;
      const moved: SongData[] = [];
      for (const entry of data.files) {
        const cleanName = entry.name
          .replace(/\.(mid|midi|musicxml|xml|mxl)$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        const existing = existingByKey.get(normalizeSongKey(cleanName));
        if (existing) {
          // Already have it: just make sure it sits in the pack its folder names
          if (entry.folder) {
            const { pack, suggestedArtist } = detectSongPack('', entry.folder);
            const updated = await refileFromFolder(existing, pack, suggestedArtist);
            if (updated) moved.push(updated);
          }
          continue;
        }

        const targetPath = entry.relPath || entry.name;
        const encoded = targetPath
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const fileRes = await fetch(`/api/converted-songs/${encoded}`);
        if (!fileRes.ok) continue;
        const blob = await fileRes.blob();
        const file = new File([blob], entry.name);
        const parsed = await parseSongFile(file, entry.folder);
        await handleImportSong(parsed);
        existingByKey.set(normalizeSongKey(parsed.title), parsed);
        added++;
      }
      applyRefiled(moved);

      setToast({
        ok: true,
        text:
          added + moved.length + packsUpdated > 0
            ? importSummary(added, moved, packsUpdated, 0)
            : 'Already up to date',
      });
    } catch (err) {
      setToast({ ok: false, text: err instanceof Error ? err.message : 'Sync failed' });
    } finally {
      setSyncingPc(false);
    }
  };

  const handleChangeSongInstrument = (songId: string, instrument: InstrumentId | 'auto') => {
    setInstrumentOverrides((prev) => {
      const next = { ...prev };
      if (instrument === 'auto') delete next[songId];
      else next[songId] = instrument;
      saveInstrumentOverrides(next);
      return next;
    });
  };

  const applyInstrument = useCallback(
    (instrumentId: InstrumentId) => {
      setActiveInstrument(instrumentId);
      audioSynth.setVoice(instrumentId);
      // The game always sets the piano's sound (the Sound menu decides which)
      midiInput
        .sendInstrumentChange(instrumentId, settings.rolandMidiChannel ?? 4)
        .catch(() => undefined);
    },
    [settings.rolandMidiChannel]
  );

  const handlePlaySong = (
    song: SongData,
    selectedMode: GameMode,
    section: PracticeSection | null = null,
    initialTempo = 1.0
  ) => {
    audioSynth.unlock();
    setPractice(section);
    const resolvedInst = resolvePlayerInstrument(
      song,
      instrumentOverrides,
      activeProfile?.soundChoice
    );
    applyInstrument(resolvedInst);
    setSelectedSongId(song.id);
    setActiveSong(song);
    setMode(selectedMode);
    if (duet) setHandMode('both');
    setTempo(initialTempo);
    setWasAssisted(initialTempo < 0.99);
    setCompletionModal(null);
    setShowPracticePanel(false);
    setView('play');
    setIsPlaying(true);
    setSeekTrigger(null);
    setCurrentTime(section ? section.start : 0);
    setRestartSeq((s) => s + 1);
  };

  const stepTempo = (delta: number) => {
    const next = Math.round(Math.max(0.3, Math.min(1.2, tempo + delta)) * 10) / 10;
    if (next < 0.99) setWasAssisted(true);
    setTempo(next);
  };

  const handleStartPractice = (exercise: PracticeExercise, selectedMode: GameMode) => {
    setShowPracticeModal(false);
    setPlayDifficulty('expert');
    setHandMode('both');
    handlePlaySong(exercise.song, selectedMode, null);
  };

  const handleStartFreePlay = () => {
    audioSynth.unlock();
    setPractice(null);
    applyInstrument(activeProfile?.soundChoice ?? 'piano');
    setActiveSong(null);
    setMode('freeplay');
    setCompletionModal(null);
    setShowPracticePanel(false);
    setShowSheetMusic(false);
    setSeekTrigger(null);
    setCurrentTime(0);
    setView('play');
    setIsPlaying(true);
  };

  const handleBackToLibrary = () => {
    setPractice(null);
    audioSynth.stopAll();
    midiInput.stopAllOutputNotes();
    setIsPlaying(false);
    setSeekTrigger(null);
    setCurrentTime(0);
    setCompletionModal(null);
    setShowPracticePanel(false);
    setView('library');
  };

  const handleUpdateSong = async (updated: SongData) => {
    if (updated.source === 'imported') {
      await saveImportedSong(updated);
      setImportedSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    }
    if (activeSong?.id === updated.id) {
      setActiveSong(updated);
    }
  };

  const handleDeleteSong = async (id: string) => {
    await deleteImportedSong(id);
    setImportedSongs((prev) => prev.filter((s) => s.id !== id));
  };

  const handleDeletePack = async (packName: string) => {
    const toDelete = importedSongs.filter((s) => (s.pack || 'Custom Songs') === packName);
    if (toDelete.length === 0) return;
    await Promise.all(toDelete.map((s) => deleteImportedSong(s.id)));
    const ids = new Set(toDelete.map((s) => s.id));
    setImportedSongs((prev) => prev.filter((s) => !ids.has(s.id)));
    setToast({ ok: true, text: `Removed ${toDelete.length} song${toDelete.length === 1 ? '' : 's'} from ${packName}` });
  };

  const handleToggleHideSong = (songId: string) => {
    if (!activeProfile) return;
    const cur = activeProfile.hiddenSongIds ?? [];
    const exists = cur.includes(songId);
    const next = exists ? cur.filter((id) => id !== songId) : [...cur, songId];
    const updated: PlayerProfile = { ...activeProfile, hiddenSongIds: next };
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    saveProfile(updated).catch(() => undefined);
  };

  const handleToggleHidePack = (packName: string) => {
    if (!activeProfile) return;
    const cur = activeProfile.hiddenPacks ?? [];
    const exists = cur.includes(packName);
    const next = exists ? cur.filter((name) => name !== packName) : [...cur, packName];
    const updated: PlayerProfile = { ...activeProfile, hiddenPacks: next };
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    saveProfile(updated).catch(() => undefined);
  };

  const handleUnhideAll = () => {
    if (!activeProfile) return;
    const updated: PlayerProfile = { ...activeProfile, hiddenSongIds: [], hiddenPacks: [] };
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    saveProfile(updated).catch(() => undefined);
  };

  const handleClearImportedSongs = async () => {
    await clearAllImportedSongs();
    setImportedSongs([]);
    loadBundledBuiltinSongs().then(setBundledSongs).catch(() => undefined);
    setToast({ ok: true, text: 'Cleared imported tracks — ready for a fresh Sync or Import' });
  };

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    saveActiveProfileId(id);
    setSelectedSongId(null);
    const chosen = profiles.find((p) => p.id === id);
    if (chosen) {
      setPlayDifficulty(chosen.preferredDifficulty ?? 'medium');
      setHandMode(chosen.preferredHandMode ?? 'both');
      setGroupBy((chosen.favoriteSongIds?.length ?? 0) > 0 ? 'favorites' : 'pack');
    }
  };

  const handleToggleFavorite = (songId: string) => {
    if (!activeProfile) return;
    const current = activeProfile.favoriteSongIds ?? [];
    const exists = current.includes(songId);
    const nextFavs = exists ? current.filter((id) => id !== songId) : [...current, songId];
    const updated: PlayerProfile = { ...activeProfile, favoriteSongIds: nextFavs };
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    saveProfile(updated).catch(() => undefined);
  };

  const handleChangeHandMode = (hm: HandMode) => {
    setHandMode(hm);
    if (activeProfile && activeProfile.preferredHandMode !== hm) {
      const updated: PlayerProfile = { ...activeProfile, preferredHandMode: hm };
      setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      saveProfile(updated).catch(() => undefined);
    }
  };

  const handleChangePlayDifficulty = (diff: PlayDifficulty) => {
    setPlayDifficulty(diff);
    if (activeProfile && activeProfile.preferredDifficulty !== diff) {
      const updated: PlayerProfile = { ...activeProfile, preferredDifficulty: diff };
      setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      saveProfile(updated).catch(() => undefined);
    }
  };

  /** Sound-menu pick for the current player (undefined = each song's own sound). */
  const handleChangeSoundChoice = (choice: InstrumentId | undefined) => {
    if (!activeProfile) return;
    const updated: PlayerProfile = { ...activeProfile, soundChoice: choice };
    if (choice === undefined) delete updated.soundChoice;
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    saveProfile(updated).catch(() => undefined);
  };

  const handleSaveProfile = async (profile: PlayerProfile, isNew: boolean) => {
    await saveProfile(profile);
    if (isNew) {
      setProfiles((prev) => [...prev, profile]);
      handleSelectProfile(profile.id);
      if (view === 'welcome') setView('library');
    } else {
      setProfiles((prev) => prev.map((p) => (p.id === profile.id ? profile : p)));
    }
  };

  const handleDeleteProfile = async (id: string) => {
    await deleteProfile(id);
    setProfiles((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activeProfileId === id && next.length > 0) {
        handleSelectProfile(next[0].id);
      }
      return next;
    });
  };

  const handleTimeUpdate = useCallback((t: number, dur: number, waiting: boolean) => {
    setCurrentTime(t);
    setDuration(dur);
    setIsWaiting(waiting);
  }, []);

  const handleSongComplete = useCallback(
    async (
      finalStats: GameStats,
      results: { time: number; judgment: string; waitSec?: number }[] = []
    ) => {
      setIsPlaying(false);
      if (!activeSong || !activeProfile || mode === 'listen') return;

      const ranked =
        mode === 'arcade' &&
        activeSong.pack !== 'Practice' &&
        !wasAssisted &&
        tempo >= 0.99 &&
        (duet ? true : handMode === 'both' || playDifficulty === 'easy') &&
        finalStats.hitNotes > 0;
      const prevBest = scores
        .filter((s) => s.songId === activeSong.id && Boolean(s.isDuet) === Boolean(duet))
        .reduce((max, s) => Math.max(max, s.score), 0);
      const isNewRecord = ranked && finalStats.score > prevBest && finalStats.score > 0;

      if (ranked) {
        const entry: HighScoreEntry = {
          id: `score-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          songId: activeSong.id,
          profileId: duet ? duet.leftProfileId : activeProfile.id,
          score: finalStats.score,
          accuracy: finalStats.accuracy,
          maxCombo: finalStats.maxCombo,
          stars: finalStats.stars,
          perfect: finalStats.perfect,
          great: finalStats.great,
          good: finalStats.good,
          miss: finalStats.miss,
          mode,
          handMode: duet ? 'both' : handMode,
          playDifficulty: duet ? undefined : playDifficulty,
          tempo,
          littleHands: duet ? undefined : Boolean(activeProfile.littleHands) || undefined,
          isDuet: duet ? true : undefined,
          duetRightProfileId: duet ? duet.rightProfileId : undefined,
          duetLeftDifficulty: duet ? duet.leftDifficulty : undefined,
          duetRightDifficulty: duet ? duet.rightDifficulty : undefined,
          duetLeftScore: duet ? finalStats.leftStats?.score ?? 0 : undefined,
          duetRightScore: duet ? finalStats.rightStats?.score ?? 0 : undefined,
          date: Date.now(),
        };
        await saveHighScore(entry);
        setScores((prev) =>
          [...prev, entry].sort((a, b) => b.score - a.score || b.accuracy - a.accuracy)
        );
      }

      const songSections = getSongSections(activeSong);
      const sectionResults =
        songSections.length > 1
          ? mode === 'wait'
            ? gradeWaitSections(songSections, results)
            : mode === 'arcade'
              ? gradeSections(songSections, results)
              : []
          : [];
      setCompletionModal({ stats: finalStats, isNewRecord, ranked, sections: sectionResults });
    },
    [activeSong, activeProfile, scores, mode, handMode, playDifficulty, tempo, wasAssisted, duet]
  );

  // ---- Sections during play ----
  const activeSections = useMemo(
    () => (activeSong && mode !== 'freeplay' ? getSongSections(activeSong) : []),
    [activeSong, mode]
  );
  // A practice stretch dragged on the progress bar has index -1 (not one of the song's sections)
  const currentSectionIdx =
    practice && practice.index >= 0
      ? practice.index
      : activeSections.reduce((idx, sec, i) => (currentTime + 0.5 >= sec.start ? i : idx), 0);

  /**
   * ‹ ›: go straight into practising a section (gold on the progress bar, only its notes, auto-loop,
   * score back to 0, never a high score). From a whole-song run, ‹ practises the section you're in
   * if you're more than a few seconds into it (like "previous" on a music player), else the one
   * before. ⟲ Restart goes back to the whole song.
   */
  const sectionTarget = (delta: number): number | null => {
    if (activeSections.length < 2) return null;
    let target: number;
    if (practice && practice.index >= 0) {
      target = practice.index + delta;
    } else if (delta < 0) {
      const cur = activeSections[currentSectionIdx];
      target = cur && currentTime - cur.start > 3 ? currentSectionIdx : currentSectionIdx - 1;
    } else {
      target = currentSectionIdx + 1;
    }
    return target >= 0 && target < activeSections.length ? target : null;
  };
  /** Progress bar tap or handle drag: jump there in the whole song (leaves any practice loop). */
  const handleSeek = (t: number) => {
    setPractice(null);
    setWasAssisted(true); // jumping around makes a run unranked
    setCurrentTime(t);
    setSeekTrigger((prev) => ({ time: t, seq: (prev?.seq ?? 0) + 1 }));
  };

  /** Progress bar drag: loop that stretch like a practice section (run-up, countdown, no score). */
  const handleLoopStretch = (start: number, end: number) => {
    audioSynth.unlock();
    setPractice({ start, end, index: -1 });
    setIsPlaying(true);
  };

  const jumpSection = (delta: number) => {
    const target = sectionTarget(delta);
    if (target === null) return;
    audioSynth.unlock();
    setPractice({ ...activeSections[target], index: target });
    setIsPlaying(true);
  };

  const isHardwareConnected = midiDevices.length > 0;
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const duetLeftProfile = duet ? profileMap.get(duet.leftProfileId) : undefined;
  const duetRightProfile = duet ? profileMap.get(duet.rightProfileId) : undefined;

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mid,.midi,.musicxml,.xml,.mxl,.zip"
        multiple
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />

      {view === 'welcome' ? (
        <div className="welcome-screen">
          <div className="welcome-top-actions">
            <button
              className={`action-chip ${isHardwareConnected ? 'midi-live' : ''}`}
              onClick={() => setShowMidiModal(true)}
              title="MIDI Connection"
            >
              <span className={`status-dot ${isHardwareConnected ? 'on' : ''}`} />
              <span>{isHardwareConnected ? 'Connected' : 'MIDI'}</span>
            </button>
            <button
              className="icon-btn"
              onClick={() =>
                updateSettings({ theme: settings.theme === 'neon' ? 'studio' : 'neon' })
              }
              title={settings.theme === 'neon' ? 'Zine Light' : 'Phantom Dark'}
            >
              {settings.theme === 'neon' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {canFullscreen && (
              <button
                className={`icon-btn ${isFullscreen ? 'active' : ''}`}
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
          </div>

          <div className="welcome-center">
            <div className="brand-slash welcome-brand">
              <Piano size={28} />
              <h1 className="brand-wordmark">KeyStrike</h1>
            </div>
            <h2 className="welcome-heading">Who&apos;s Playing?</h2>

            <div className="welcome-profile-grid">
              {profiles.map((p) => (
                <button
                  key={p.id}
                  className="welcome-profile-card"
                  style={{ '--profile-color': p.color } as React.CSSProperties}
                  onClick={() => {
                    audioSynth.unlock();
                    handleSelectProfile(p.id);
                    setView('library');
                  }}
                >
                  <span className="welcome-avatar" style={{ background: p.color }}>
                    {p.avatar}
                  </span>
                  <strong className="welcome-name">
                    {p.name}
                    {p.littleHands ? ' ✋' : ''}
                  </strong>
                  <span className="welcome-meta">
                    {PLAY_DIFFICULTY_INFO[p.preferredDifficulty ?? 'medium'].label}
                  </span>
                </button>
              ))}

              <button
                className="welcome-profile-card welcome-add-card"
                onClick={() => {
                  setProfileModalCreate(true);
                  setShowProfileModal(true);
                }}
              >
                <span className="welcome-avatar welcome-add-avatar">
                  <Plus size={34} />
                </span>
                <strong className="welcome-name">New Player</strong>
              </button>
            </div>
          </div>
        </div>
      ) : view === 'library' ? (
        <header className="top-nav">
          <div className="top-nav-left">
            <div className="brand-slash">
              <Piano size={20} />
              <h1 className="brand-wordmark">KeyStrike</h1>
            </div>

            <nav className="mode-tabs">
              <button
                className={`skew-tab ${groupBy === 'favorites' ? 'active' : ''}`}
                onClick={() => setGroupBy('favorites')}
              >
                <span>
                  <Star size={14} fill={groupBy === 'favorites' ? 'currentColor' : 'none'} /> Favorites
                </span>
              </button>
              <button
                className={`skew-tab ${groupBy === 'pack' ? 'active' : ''}`}
                onClick={() => setGroupBy('pack')}
              >
                <span>
                  <Layers size={14} /> Packs
                </span>
              </button>
              <button
                className={`skew-tab ${groupBy === 'tier' ? 'active' : ''}`}
                onClick={() => setGroupBy('tier')}
              >
                <span>
                  <Zap size={14} fill="currentColor" /> Tiers
                </span>
              </button>
              <span className="nav-tabs-divider" aria-hidden="true" />
              <button
                className={`skew-tab ${duet ? 'active duet-active' : ''}`}
                onClick={() => setShowDuetModal(true)}
              >
                <span>
                  <Users size={14} /> Duet
                </span>
              </button>
              <button className="skew-tab" onClick={() => setShowPracticeModal(true)}>
                <span>
                  <Target size={14} /> Practice
                </span>
              </button>
              <button className="skew-tab" onClick={handleStartFreePlay}>
                <span>
                  <Sparkles size={14} /> Jam
                </span>
              </button>
            </nav>
          </div>

          <div className="nav-actions">
            {duet && duetLeftProfile && duetRightProfile ? (
              <button
                className="action-chip duet-chip"
                onClick={() => setShowDuetModal(true)}
                title="Duet Players (tap to swap or end)"
              >
                <span className="mini-avatar" style={{ background: duetLeftProfile.color }}>
                  {duetLeftProfile.avatar}
                </span>
                <span className="mini-avatar" style={{ background: duetRightProfile.color }}>
                  {duetRightProfile.avatar}
                </span>
                <span className="hide-sm">
                  {duetLeftProfile.name} &amp; {duetRightProfile.name}
                </span>
              </button>
            ) : activeProfile && (
              <button
                className="action-chip"
                onClick={() => {
                  setProfileModalCreate(false);
                  setShowProfileModal(true);
                }}
                title="Switch or Customize Player"
              >
                <span className="mini-avatar" style={{ background: activeProfile.color }}>
                  {activeProfile.avatar}
                </span>
                <span className="hide-sm">{activeProfile.name}</span>
              </button>
            )}

            <button
              className="action-chip sound-chip"
              onClick={() => setShowSoundModal(true)}
              title="Sound"
            >
              <Music size={18} />
              {activeProfile?.soundChoice && (
                <span className="sound-chip-icon">{INSTRUMENTS[activeProfile.soundChoice]?.icon}</span>
              )}
            </button>

            <button
              className={`action-chip ${isHardwareConnected ? 'midi-live' : ''}`}
              onClick={() => setShowMidiModal(true)}
              title="MIDI Connection"
            >
              <span className={`status-dot ${isHardwareConnected ? 'on' : ''}`} />
              <span className="hide-sm">
                {isHardwareConnected ? 'Connected' : 'MIDI'}
              </span>
            </button>

            <button
              className="icon-btn"
              onClick={() =>
                updateSettings({ theme: settings.theme === 'neon' ? 'studio' : 'neon' })
              }
              title={settings.theme === 'neon' ? 'Zine Light' : 'Phantom Dark'}
            >
              {settings.theme === 'neon' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {canFullscreen && (
              <button
                className={`icon-btn ${isFullscreen ? 'active' : ''}`}
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
          </div>
        </header>
      ) : (
        <header className="stage-hud">
          <div className="hud-left">
            <button className="icon-btn hud-btn hud-back-btn" onClick={handleBackToLibrary} title="Setlist" aria-label="Back to songs">
              <ArrowLeft size={26} />
            </button>
            <div className="hud-song-info">
              <strong
                className={
                  mode !== 'freeplay' && (activeSong?.title.length ?? 0) > 22
                    ? 'hud-title-long'
                    : undefined
                }
              >
                {mode === 'freeplay' ? 'FREE JAM' : activeSong?.title}
              </strong>
              <span className="hud-sub">
                {mode === 'freeplay'
                  ? isHardwareConnected
                    ? `${INSTRUMENTS[activeInstrument].icon} Piano`
                    : `${INSTRUMENTS[activeInstrument].icon} ${INSTRUMENTS[activeInstrument].label} · Keys A–L`
                  : mode === 'listen'
                    ? `🎧 Listen · ${duet ? `Duet` : PLAY_DIFFICULTY_INFO[playDifficulty].label}${showSheetMusic ? ' · Sheet' : ''}`
                    : duet && duetLeftProfile && duetRightProfile
                      ? `🔴 ${duetLeftProfile.name} (${PLAY_DIFFICULTY_INFO[duet.leftDifficulty].short}) · 🔵 ${duetRightProfile.name} (${PLAY_DIFFICULTY_INFO[duet.rightDifficulty].short})${mode === 'wait' ? ' · Wait' : ''}${showSheetMusic ? ' · Sheet' : ''}`
                      : `${activeProfile?.avatar ?? ''} ${PLAY_DIFFICULTY_INFO[playDifficulty].label}${mode === 'wait' ? ' · Wait' : ''}${handMode === 'left' ? ' · Left Hand' : handMode === 'right' ? ' · Right Hand' : ''}${showSheetMusic ? ' · Sheet' : ''}`}
              </span>
            </div>
          </div>

          <div className="hud-center">
            {mode !== 'freeplay' && (
              <div className="hud-controls-group">
                {/* Transport: restart, previous section, play/pause (inspect notes cleanly), next section */}
                <div className="hud-transport">
                  <button
                    className="icon-btn hud-btn"
                    onClick={() => {
                      // Restart = the whole song from the beginning (also leaves section practice)
                      setPractice(null);
                      setCompletionModal(null);
                      setShowPracticePanel(false);
                      setWasAssisted(tempo < 0.99);
                      setSeekTrigger(null);
                      setCurrentTime(0);
                      setIsPlaying(true);
                      setRestartSeq((s) => s + 1);
                    }}
                    title="Restart"
                  >
                    <RotateCcw size={22} />
                  </button>
                  <button
                    className="icon-btn hud-btn hud-rewind-btn"
                    onClick={() => handleSeek(Math.max(0, currentTime - 5))}
                    title="Rewind 5 seconds"
                    aria-label="Rewind 5 seconds"
                  >
                    -5s
                  </button>
                  {activeSections.length > 1 && (
                    <button
                      className="icon-btn hud-btn"
                      onClick={() => jumpSection(-1)}
                      disabled={sectionTarget(-1) === null}
                      aria-label="Previous section"
                    >
                      <ChevronLeft size={24} />
                    </button>
                  )}
                  <button
                    className="icon-btn hud-btn primary"
                    onClick={() => {
                      audioSynth.unlock();
                      if (showPracticePanel) {
                        setShowPracticePanel(false);
                        setIsPlaying(true);
                      } else {
                        setIsPlaying((p) => !p);
                      }
                    }}
                    title={isPlaying ? 'Pause (keeps notes visible)' : 'Play'}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause size={22} /> : <Play size={22} fill="currentColor" />}
                  </button>
                  {activeSections.length > 1 && (
                    <button
                      className="icon-btn hud-btn"
                      onClick={() => jumpSection(1)}
                      disabled={sectionTarget(1) === null}
                      aria-label="Next section"
                    >
                      <ChevronRight size={24} />
                    </button>
                  )}
                </div>

                <span className="hud-divider" aria-hidden="true" />

                {/* Inline 10% tempo stepper (tap percentage to reset to 100%) */}
                <div className="hud-tempo" role="group" aria-label="Tempo">
                  <button
                    className="icon-btn hud-btn hud-tempo-btn"
                    onClick={() => stepTempo(-0.1)}
                    disabled={tempo <= 0.31}
                    title="Slower (-10%)"
                    aria-label="Slower 10%"
                  >
                    <Minus size={18} />
                  </button>
                  <button
                    className={`hud-tempo-val ${Math.abs(tempo - 1) > 0.01 ? 'modified' : ''}`}
                    onClick={() => setTempo(1.0)}
                    title="Tap to reset to 100%"
                  >
                    {Math.round(tempo * 100)}%
                  </button>
                  <button
                    className="icon-btn hud-btn hud-tempo-btn"
                    onClick={() => stepTempo(0.1)}
                    disabled={tempo >= 1.19}
                    title="Faster (+10%)"
                    aria-label="Faster 10%"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="hud-right">
            {/* Compact score ONLY when the run counts (or live Red/Blue % in Duet Play) */}
            {duet && mode === 'arcade' && !practice && tempo >= 0.99 ? (
              <div className="hud-score-mini duet-hud-scores">
                <div className="score-mini-item duet-red">
                  <span className="score-label">{duetLeftProfile?.name?.slice(0, 6) ?? 'RED'}</span>
                  <strong>{stats.leftStats?.accuracy ?? 100}%</strong>
                </div>
                <div className="score-mini-item duet-blue">
                  <span className="score-label">{duetRightProfile?.name?.slice(0, 6) ?? 'BLUE'}</span>
                  <strong>{stats.rightStats?.accuracy ?? 100}%</strong>
                </div>
              </div>
            ) : (
              mode === 'arcade' &&
              !duet &&
              activeSong?.pack !== 'Practice' &&
              !practice &&
              !wasAssisted &&
              tempo >= 0.99 &&
              (handMode === 'both' || playDifficulty === 'easy') && (
                <div className="hud-score-mini">
                  <div className="score-mini-item">
                    <span className="score-label">SCORE</span>
                    <strong>{stats.score.toLocaleString()}</strong>
                  </div>
                  {stats.combo >= 3 && (
                    <div className={`score-mini-item ${stats.combo >= 10 ? 'hot' : ''}`}>
                      <span className="score-label">COMBO</span>
                      <strong>
                        {stats.combo >= 10 && <Flame size={13} />}
                        {stats.combo}
                      </strong>
                    </div>
                  )}
                </div>
              )
            )}

            {mode === 'freeplay' ? (
              <>
                <button
                  className="icon-btn hud-btn"
                  onClick={() => setShowSoundModal(true)}
                  title="Sound"
                >
                  <Music size={21} />
                </button>
                <button
                  className={`icon-btn hud-btn ${isHardwareConnected ? 'midi-ok' : ''}`}
                  onClick={() => setShowMidiModal(true)}
                  title="Piano Setup"
                >
                  <Piano size={22} />
                </button>
              </>
            ) : (
              <button
                className={`icon-btn hud-btn ${showPracticePanel ? 'active' : ''}`}
                onClick={() => {
                  if (showPracticePanel) {
                    setShowPracticePanel(false);
                    setIsPlaying(true);
                  } else {
                    openPauseMenu();
                  }
                }}
                title="Settings & Pause Menu"
                aria-label="Settings"
              >
                <Settings size={22} />
              </button>
            )}
          </div>
        </header>
      )}

      {view === 'play' && mode !== 'freeplay' && activeSong && (
        <div className="progress-strip">
          <span className="time-label">{formatDuration(currentTime)}</span>
          <ProgressBar
            currentTime={currentTime}
            duration={duration}
            sections={activeSections}
            practice={practice}
            onSeek={handleSeek}
            onLoop={handleLoopStretch}
          />
          <span className="time-label">
            {isWaiting ? 'WAIT' : formatDuration(duration)}
          </span>
        </div>
      )}

      {view !== 'welcome' && (
      <main className="main-area">
        {view === 'library' ? (
          <LibraryView
            songs={allSongs}
            scores={scores}
            profiles={profiles}
            activeProfileId={activeProfileId}
            isAdmin={isAdmin}
            groupBy={groupBy}
            selectedId={selectedSongId}
            onSelectSong={setSelectedSongId}
            favoriteIds={activeProfile?.favoriteSongIds ?? []}
            onToggleFavorite={handleToggleFavorite}
            hiddenSongIds={activeProfile?.hiddenSongIds ?? []}
            hiddenPacks={activeProfile?.hiddenPacks ?? []}
            onToggleHideSong={handleToggleHideSong}
            onToggleHidePack={handleToggleHidePack}
            onUnhideAll={handleUnhideAll}
            onDeletePack={handleDeletePack}
            playDifficulty={playDifficulty}
            handMode={handMode}
            onChangeHandMode={handleChangeHandMode}
            duet={duet}
            onChangeDuetDifficulty={(side, diff) =>
              setDuet((prev) =>
                prev
                  ? side === 'left'
                    ? { ...prev, leftDifficulty: diff }
                    : { ...prev, rightDifficulty: diff }
                  : null
              )
            }
            instrumentOverrides={instrumentOverrides}
            onChangeSongInstrument={handleChangeSongInstrument}
            toast={toast}
            onDismissToast={() => setToast(null)}
            onChangePlayDifficulty={handleChangePlayDifficulty}
            onPlaySong={handlePlaySong}
            onOpenPractice={() => setShowPracticeModal(true)}
            onDropFiles={handleFiles}
            onTriggerImport={() => fileInputRef.current?.click()}
            onSyncPc={import.meta.env.DEV ? handleSyncFromPc : undefined}
            syncingPc={syncingPc}
            onUpdateSong={handleUpdateSong}
            onDeleteSong={handleDeleteSong}
            onClearImportedSongs={handleClearImportedSongs}
          />
        ) : (
          <div className="stage-wrapper">
            <PianoHighway
              song={activeSong}
              mode={mode}
              handMode={handMode}
              playDifficulty={playDifficulty}
              sparkStyle={activeProfile?.sparkStyle ?? 'sparks'}
              tempo={tempo}
              isPlaying={isPlaying}
              seekTrigger={seekTrigger}
              restartSeq={restartSeq}
              practiceRange={practice}
              littleHands={
                duet
                  ? Boolean(duetLeftProfile?.littleHands)
                  : Boolean(activeProfile?.littleHands)
              }
              rightLittleHands={duet ? Boolean(duetRightProfile?.littleHands) : undefined}
              duetDifficulties={
                duet ? { left: duet.leftDifficulty, right: duet.rightDifficulty } : null
              }
              settings={settings}
              onTimeUpdate={handleTimeUpdate}
              onStatsUpdate={setStats}
              onSongComplete={handleSongComplete}
              onMidiActivity={setLastMidiActivity}
              onTogglePlay={openPauseMenu}
            />

            {showSheetMusic && activeSong && mode !== 'freeplay' && (
              <SheetMusicView
                song={activeSong}
                handMode={handMode}
                playDifficulty={playDifficulty}
                duetDifficulties={
                  duet ? { left: duet.leftDifficulty, right: duet.rightDifficulty } : null
                }
                littleHands={
                  duet
                    ? Boolean(duetLeftProfile?.littleHands)
                    : Boolean(activeProfile?.littleHands)
                }
                rightLittleHands={duet ? Boolean(duetRightProfile?.littleHands) : undefined}
                settings={settings}
                currentTime={currentTime}
                isWaiting={isWaiting}
                onSeek={handleSeek}
                onOpenPauseMenu={openPauseMenu}
              />
            )}

            {showPracticePanel && mode !== 'freeplay' && (
              <div
                className="pause-backdrop"
                onPointerDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (performance.now() - pauseOpenedAtRef.current < 300) return;
                  e.preventDefault();
                  audioSynth.unlock();
                  setShowPracticePanel(false);
                  setIsPlaying(true);
                }}
              >
                <div className="pause-modal" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                  <div className="pause-modal-head">
                    <div className="pause-modal-title">
                      <h2>{activeSong?.title ?? 'Paused'}</h2>
                      <span className="pause-modal-time">
                        {formatDuration(currentTime)} / {formatDuration(duration)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn pause-close-btn"
                      onClick={() => {
                        audioSynth.unlock();
                        setShowPracticePanel(false);
                        setIsPlaying(true);
                      }}
                      aria-label="Resume"
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div className="pause-modal-body">
                    {(() => {
                      const activePal = NOTE_PALETTES[settings.notePalette ?? 'phantom'] ?? NOTE_PALETTES.phantom;
                      return (
                        <>
                    {/* GROUP 1: PLAY SETUP */}
                    <div className="pause-section">
                      <div className="pause-grid-2">
                        <div className="pause-field">
                          <span className="pause-label">▶ Mode</span>
                          <div className="segmented-control pause-seg pause-seg-3">
                            {(
                              [
                                { id: 'wait', label: 'Wait' },
                                { id: 'arcade', label: 'Play' },
                                { id: 'listen', label: 'Listen' },
                              ] as const
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                className={mode === m.id ? 'active' : ''}
                                onClick={() => {
                                  if (m.id !== 'arcade' || mode !== 'arcade') setWasAssisted(true);
                                  setMode(m.id);
                                }}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="pause-field">
                          <span className="pause-label">🎼 View</span>
                          <div className="segmented-control pause-seg pause-seg-2">
                            <button
                              type="button"
                              className={!showSheetMusic ? 'active' : ''}
                              onClick={() => setShowSheetMusic(false)}
                            >
                              Falling Notes
                            </button>
                            <button
                              type="button"
                              className={showSheetMusic ? 'active' : ''}
                              onClick={() => setShowSheetMusic(true)}
                            >
                              <BookOpen size={14} /> Sheet
                            </button>
                          </div>
                        </div>
                      </div>

                      {!duet ? (
                        <div className="pause-grid-2">
                          <div className="pause-field">
                            <span className="pause-label">✋ Hands</span>
                            <div className="segmented-control hand-ctrl pause-seg pause-seg-3">
                              <button
                                type="button"
                                className={handMode === 'left' ? 'active left' : ''}
                                onClick={() => {
                                  if (playDifficulty !== 'easy') setWasAssisted(true);
                                  handleChangeHandMode('left');
                                }}
                              >
                                <span className="hand-mini-dot" style={{ background: activePal.leftFill }} />
                                Left
                              </button>
                              <button
                                type="button"
                                className={handMode === 'both' ? 'active' : ''}
                                onClick={() => handleChangeHandMode('both')}
                              >
                                Both
                              </button>
                              <button
                                type="button"
                                className={handMode === 'right' ? 'active right' : ''}
                                onClick={() => {
                                  if (playDifficulty !== 'easy') setWasAssisted(true);
                                  handleChangeHandMode('right');
                                }}
                              >
                                <span className="hand-mini-dot" style={{ background: activePal.rightFill }} />
                                Right
                              </button>
                            </div>
                          </div>

                          <div className="pause-field">
                            <span className="pause-label">⚡ Difficulty</span>
                            <div className="pause-diff-pills">
                              {(['easy', 'medium', 'hard', 'expert'] as const).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  className={`duet-diff-btn d-${d} ${playDifficulty === d ? 'active' : ''}`}
                                  onClick={() => handleChangePlayDifficulty(d)}
                                >
                                  {PLAY_DIFFICULTY_INFO[d].short}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="pause-duet-diffs">
                          <div className="pause-duet-row">
                            <span className="pause-duet-who">
                              <i className="duet-dot red" /> {duetLeftProfile?.name ?? 'Left'}
                            </span>
                            <div className="pause-diff-pills">
                              {(['easy', 'medium', 'hard', 'expert'] as const).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  className={`duet-diff-btn d-${d} ${duet.leftDifficulty === d ? 'active' : ''}`}
                                  onClick={() => setDuet((prev) => (prev ? { ...prev, leftDifficulty: d } : null))}
                                >
                                  {PLAY_DIFFICULTY_INFO[d].short}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="pause-duet-row">
                            <span className="pause-duet-who">
                              <i className="duet-dot blue" /> {duetRightProfile?.name ?? 'Right'}
                            </span>
                            <div className="pause-diff-pills">
                              {(['easy', 'medium', 'hard', 'expert'] as const).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  className={`duet-diff-btn d-${d} ${duet.rightDifficulty === d ? 'active' : ''}`}
                                  onClick={() => setDuet((prev) => (prev ? { ...prev, rightDifficulty: d } : null))}
                                >
                                  {PLAY_DIFFICULTY_INFO[d].short}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pause-divider" />

                    {/* GROUP 2: LOOK & SOUND */}
                    <div className="pause-section">
                      <div className="pause-grid-2">
                        <div className="pause-field">
                          <span className="pause-label">🎹 On Notes</span>
                          <div className="segmented-control pause-seg pause-seg-3">
                            {(
                              [
                                { id: 'finger', glyph: '1', label: 'Finger' },
                                { id: 'letter', glyph: 'C', label: 'Letter' },
                                { id: 'off', glyph: '', label: 'Off' },
                              ] as const
                            ).map((opt) => {
                              const cur = settings.noteDisplay ?? 'finger';
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={cur === opt.id ? 'active' : ''}
                                  onClick={() => updateSettings({ noteDisplay: opt.id })}
                                >
                                  <span
                                    className="mini-note-chip"
                                    style={{ background: activePal.rightFill }}
                                    aria-hidden="true"
                                  >
                                    {opt.glyph}
                                  </span>
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="pause-field">
                          <span className="pause-label">🎨 Note Colors</span>
                          {(() => {
                            const byNote = shouldUseRainbow(settings.noteColorMode, playDifficulty, mode);
                            return (
                              <div className="segmented-control pause-seg pause-seg-2">
                                <button
                                  type="button"
                                  className={!byNote ? 'active' : ''}
                                  onClick={() => updateSettings({ noteColorMode: 'hands' })}
                                >
                                  <span className="pal-swatches mini-swatches">
                                    <i style={{ background: activePal.leftFill }} />
                                    <i style={{ background: activePal.rightFill }} />
                                  </span>
                                  <span>By Hand</span>
                                </button>
                                <button
                                  type="button"
                                  className={byNote ? 'active' : ''}
                                  onClick={() => updateSettings({ noteColorMode: 'rainbow' })}
                                >
                                  <span className="rainbow-mini-bar" aria-hidden="true" />
                                  <span>By Note</span>
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {!shouldUseRainbow(settings.noteColorMode, playDifficulty, mode) && (
                        <div className="pause-field">
                          <span className="pause-label">Color Scheme</span>
                          <div className="pause-palette-grid">
                            {(['phantom', 'emerald', 'frost', 'sunset', 'galaxy', 'aurora'] as const).map((pid) => {
                              const pal = NOTE_PALETTES[pid];
                              const cur = settings.notePalette ?? 'phantom';
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  className={`popover-pal-btn ${cur === pid ? 'selected' : ''}`}
                                  onClick={() => updateSettings({ notePalette: pid })}
                                >
                                  <span className="pal-swatches">
                                    <i style={{ background: pal.leftFill }} />
                                    <i style={{ background: pal.rightFill }} />
                                  </span>
                                  <span>{pal.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="pause-toggles-row">
                        <button
                          type="button"
                          className={`pause-toggle-chip ${settings.metronome ? 'active' : ''}`}
                          onClick={() => updateSettings({ metronome: !settings.metronome })}
                        >
                          <span className="pause-toggle-dot" />
                          Click
                        </button>
                        <button
                          type="button"
                          className={`pause-toggle-chip ${settings.countIn !== false ? 'active' : ''}`}
                          onClick={() => updateSettings({ countIn: settings.countIn === false })}
                        >
                          <span className="pause-toggle-dot" />
                          Count-In
                        </button>
                        <button
                          type="button"
                          className={`pause-toggle-chip ${settings.backingHandAudio ? 'active' : ''}`}
                          onClick={() => updateSettings({ backingHandAudio: !settings.backingHandAudio })}
                        >
                          <span className="pause-toggle-dot" />
                          Fill-In Notes
                        </button>
                      </div>
                    </div>
                        </>
                      );
                    })()}
                  </div>

                  {/* FOOTER: SUBTLE SHORTCUTS + BIG RESUME */}
                  <div className="pause-modal-footer">
                    <div className="pause-footer-tools">
                      <button
                        type="button"
                        className="pause-tool-btn"
                        onClick={() => setShowMidiModal(true)}
                      >
                        <span className={`status-dot ${isHardwareConnected ? 'on' : ''}`} />
                        <Piano size={16} />
                        <span>Piano</span>
                      </button>
                      <button
                        type="button"
                        className="pause-tool-btn"
                        onClick={() => setShowSoundModal(true)}
                      >
                        <Music size={16} />
                        <span>Sound</span>
                      </button>
                      {canFullscreen && (
                        <button
                          type="button"
                          className="pause-tool-btn"
                          onClick={toggleFullscreen}
                          title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                        >
                          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn-primary pause-resume-btn"
                      onClick={() => {
                        audioSynth.unlock();
                        setShowPracticePanel(false);
                        setIsPlaying(true);
                      }}
                    >
                      <Play size={18} fill="currentColor" /> Resume
                    </button>
                  </div>
                </div>
              </div>
            )}

            {completionModal && activeSong && (
              <div className="modal-backdrop">
                {mode === 'wait' ? (
                  <div className="modal-card results-card wait-done-card">
                    <div className="wait-done-icon">
                      <CheckCircle2 size={42} />
                    </div>
                    <h2>{activeSong.title}</h2>
                    <p className="results-player">
                      {duet && duetLeftProfile && duetRightProfile
                        ? `Notes Learned Together · ${duetLeftProfile.avatar} ${duetLeftProfile.name} & ${duetRightProfile.avatar} ${duetRightProfile.name}`
                        : `Notes Learned · ${PLAY_DIFFICULTY_INFO[playDifficulty].label}`}
                    </p>

                    {completionModal.sections.length > 1 &&
                      (() => {
                        const secs = completionModal.sections;
                        const stickiest = secs
                          .filter((r) => r.notes >= 3)
                          .reduce<SectionResult | null>(
                            (w, r) => (!w || r.accuracy < w.accuracy ? r : w),
                            null
                          );
                        const practise = (r: SectionResult) => {
                          setCompletionModal(null);
                          handlePlaySong(activeSong, 'wait', { ...r.section, index: r.index });
                        };
                      return (
                          <div className="results-sections">
                            <div className="results-section-strip">
                              {secs.map((r) => (
                                <button
                                  key={r.index}
                                  className={`section-block grade-${r.grade}`}
                                  style={{ flexGrow: r.section.end - r.section.start }}
                                  onClick={() => practise(r)}
                                  aria-label={`Section ${r.index + 1}`}
                                  title={
                                    r.grade === 'good'
                                      ? `Section ${r.index + 1}: smooth`
                                      : `Section ${r.index + 1}: tap to loop`
                                  }
                                >
                                  {r.index + 1}
                                </button>
                              ))}
                            </div>
                            {stickiest && stickiest.grade !== 'good' && (
                              <button
                                className="btn-secondary results-retry"
                                onClick={() => practise(stickiest)}
                              >
                                <RotateCcw size={14} /> Loop section {stickiest.index + 1}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                    <div className="results-actions wait-done-actions">
                      <button
                        className="btn-primary"
                        onClick={() => {
                          setCompletionModal(null);
                          handlePlaySong(activeSong, 'arcade', null, 0.5);
                        }}
                      >
                        <Play size={15} fill="currentColor" /> Play at 50%
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => {
                          setCompletionModal(null);
                          setWasAssisted(false);
                          setSeekTrigger(null);
                          setCurrentTime(0);
                          setIsPlaying(true);
                          setRestartSeq((s) => s + 1);
                        }}
                      >
                        <RotateCcw size={15} /> Wait Again
                      </button>
                      <button className="btn-secondary" onClick={handleBackToLibrary}>
                        Songs
                      </button>
                    </div>
                  </div>
                ) : (
                <div className="modal-card results-card">
                  {completionModal.isNewRecord && (
                    <div className="record-ribbon">
                      <Trophy size={15} /> NEW RECORD!
                    </div>
                  )}
                  <div className="results-stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        size={32}
                        className={n <= completionModal.stats.stars ? 'star-lit' : 'star-dim'}
                        fill={n <= completionModal.stats.stars ? 'currentColor' : 'none'}
                      />
                    ))}
                  </div>
                  <h2>{activeSong.title}</h2>
                  {duet && duetLeftProfile && duetRightProfile ? (
                    <>
                      <p className="results-player">
                        Duet Team · {duetLeftProfile.name} &amp; {duetRightProfile.name}
                      </p>
                      <div className="duet-results-grid">
                        <div className="duet-res-card red">
                          <div className="duet-res-head">
                            <span className="mini-avatar" style={{ background: duetLeftProfile.color }}>
                              {duetLeftProfile.avatar}
                            </span>
                            <div>
                              <strong>{duetLeftProfile.name}</strong>
                              <small>Red · {PLAY_DIFFICULTY_INFO[duet.leftDifficulty].label}</small>
                            </div>
                          </div>
                          <div className="duet-res-nums">
                            <span>
                              <em>SCORE</em>
                              <strong>{(completionModal.stats.leftStats?.score ?? 0).toLocaleString()}</strong>
                            </span>
                            <span>
                              <em>ACC</em>
                              <strong>{completionModal.stats.leftStats?.accuracy ?? 100}%</strong>
                            </span>
                            <span>
                              <em>COMBO</em>
                              <strong>{completionModal.stats.leftStats?.maxCombo ?? 0}</strong>
                            </span>
                          </div>
                        </div>

                        <div className="duet-res-card blue">
                          <div className="duet-res-head">
                            <span className="mini-avatar" style={{ background: duetRightProfile.color }}>
                              {duetRightProfile.avatar}
                            </span>
                            <div>
                              <strong>{duetRightProfile.name}</strong>
                              <small>Blue · {PLAY_DIFFICULTY_INFO[duet.rightDifficulty].label}</small>
                            </div>
                          </div>
                          <div className="duet-res-nums">
                            <span>
                              <em>SCORE</em>
                              <strong>{(completionModal.stats.rightStats?.score ?? 0).toLocaleString()}</strong>
                            </span>
                            <span>
                              <em>ACC</em>
                              <strong>{completionModal.stats.rightStats?.accuracy ?? 100}%</strong>
                            </span>
                            <span>
                              <em>COMBO</em>
                              <strong>{completionModal.stats.rightStats?.maxCombo ?? 0}</strong>
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                  <p className="results-player">
                    {activeProfile?.avatar} {activeProfile?.name} ·{' '}
                    {activeProfile?.littleHands ? '✋ ' : ''}
                    {PLAY_DIFFICULTY_INFO[playDifficulty].label}
                    {!completionModal.ranked && ' · Practice (Unranked)'}
                  </p>
                  )}

                  <div className="results-metrics">
                    <div className="metric-tile">
                      <span>{duet ? 'TEAM TOTAL' : 'SCORE'}</span>
                      <strong>{completionModal.stats.score.toLocaleString()}</strong>
                    </div>
                    <div className="metric-tile">
                      <span>ACC</span>
                      <strong>{completionModal.stats.accuracy}%</strong>
                    </div>
                    <div className="metric-tile">
                      <span>MAX COMBO</span>
                      <strong>{completionModal.stats.maxCombo}</strong>
                    </div>
                  </div>

                  {mode === 'arcade' && (
                    <div className="judgment-breakdown">
                      <span className="jb perfect">PRF {completionModal.stats.perfect}</span>
                      <span className="jb great">GRT {completionModal.stats.great}</span>
                      <span className="jb good">GD {completionModal.stats.good}</span>
                      <span className="jb miss">MISS {completionModal.stats.miss}</span>
                    </div>
                  )}

                  {/* How each section went (tap one to practise it), and one gentle nudge at most */}
                  {completionModal.sections.length > 1 &&
                    (() => {
                      const secs = completionModal.sections;
                      const weakest = secs
                        .filter((r) => r.notes >= 3)
                        .reduce<SectionResult | null>((w, r) => (!w || r.accuracy < w.accuracy ? r : w), null);
                      const practise = (r: SectionResult) => {
                        setCompletionModal(null);
                        handlePlaySong(activeSong, mode, { ...r.section, index: r.index });
                      };
                    return (
                        <div className="results-sections">
                          <div className="results-section-strip">
                            {secs.map((r) => (
                              <button
                                key={r.index}
                                className={`section-block grade-${r.grade}`}
                                style={{ flexGrow: r.section.end - r.section.start }}
                                onClick={() => practise(r)}
                                aria-label={`Section ${r.index + 1}: ${r.accuracy}%`}
                                title={`${r.accuracy}%`}
                              >
                                {r.index + 1}
                              </button>
                            ))}
                          </div>
                          {weakest && weakest.grade !== 'good' && (
                            <button className="btn-secondary results-retry" onClick={() => practise(weakest)}>
                              <RotateCcw size={14} /> Try section {weakest.index + 1} again
                            </button>
                          )}
                        </div>
                      );
                    })()}

                  {/* Timing: average early/late as a dot on a line; Short/Long counts only if any */}
                  {mode === 'arcade' &&
                    (completionModal.stats.timedHits ?? 0) >= 5 &&
                    (() => {
                      const st = completionModal.stats;
                      const avgMs = (st.timingSumMs ?? 0) / Math.max(1, st.timedHits ?? 1);
                      const pos = Math.max(-1, Math.min(1, avgMs / 120)); // full scale = 120 ms either way
                    return (
                        <div className="timing-summary">
                          <div className="timing-meter" title={`${Math.round(avgMs)} ms`}>
                            <span>Early</span>
                            <div className="timing-line">
                              <i className="timing-center" />
                              <i className="timing-dot" style={{ left: `${50 + pos * 50}%` }} />
                            </div>
                            <span>Late</span>
                          </div>
                          {((st.short ?? 0) > 0 || (st.long ?? 0) > 0) && (
                            <div className="timing-holds">
                              {(st.short ?? 0) > 0 && <span>Short {st.short}</span>}
                              {(st.long ?? 0) > 0 && <span>Long {st.long}</span>}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                  {scores.filter((s) => s.songId === activeSong.id && Boolean(s.isDuet) === Boolean(duet)).length > 0 && (
                    <div className="spotlight-lb">
                      {scores
                        .filter((s) => s.songId === activeSong.id && Boolean(s.isDuet) === Boolean(duet))
                        .slice(0, 3)
                        .map((sc, idx) => {
                          const p = profileMap.get(sc.profileId);
                          const p2 = sc.duetRightProfileId ? profileMap.get(sc.duetRightProfileId) : undefined;
                          return (
                            <div key={sc.id} className="lb-row">
                              <span className="lb-rank">#{idx + 1}</span>
                              <span className="lb-name">
                                {sc.isDuet ? (
                                  <>
                                    {p?.avatar ?? '🎹'} {p?.name ?? 'Red'} &amp; {p2?.avatar ?? '🎹'} {p2?.name ?? 'Blue'}
                                  </>
                                ) : (
                                  <>
                                    {p?.avatar ?? '🎹'} {p?.name ?? 'Player'}
                                    {sc.littleHands ? ' ✋' : ''}
                                  </>
                                )}
                              </span>
                              <span className="lb-acc">{sc.accuracy}%</span>
                              <span className="lb-score">{sc.score.toLocaleString()}</span>
                            </div>
                          );
                        })}
                    </div>
                  )}

                  <div className="results-actions">
                    <button
                      className="btn-primary"
                      onClick={() => {
                        setCompletionModal(null);
                        setWasAssisted(false);
                        setSeekTrigger(null);
                        setCurrentTime(0);
                        setIsPlaying(true);
                        setRestartSeq((s) => s + 1);
                      }}
                    >
                      <RotateCcw size={15} /> Replay
                    </button>
                    <button className="btn-secondary" onClick={handleBackToLibrary}>
                      Setlist
                    </button>
                  </div>
                </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
      )}

      {showMidiModal && (
        <MidiModal
          devices={midiDevices}
          lastActivity={lastMidiActivity}
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={() => setShowMidiModal(false)}
        />
      )}

      {showSoundModal && activeProfile && (
        <SoundModal
          player={activeProfile}
          choice={activeProfile.soundChoice}
          onChoose={handleChangeSoundChoice}
          pianoConnected={isHardwareConnected}
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={() => setShowSoundModal(false)}
        />
      )}

      {showPracticeModal && (
        <PracticeModal
          onStart={handleStartPractice}
          onClose={() => setShowPracticeModal(false)}
        />
      )}

      {showDuetModal && activeProfile && (
        <DuetModal
          profiles={profiles}
          activeProfileId={activeProfile.id}
          duet={duet}
          onStartDuet={(cfg) => setDuet(cfg)}
          onSwapDuet={() =>
            setDuet((prev) =>
              prev
                ? {
                    leftProfileId: prev.rightProfileId,
                    rightProfileId: prev.leftProfileId,
                    leftDifficulty: prev.rightDifficulty,
                    rightDifficulty: prev.leftDifficulty,
                  }
                : null
            )
          }
          onEndDuet={() => setDuet(null)}
          onCreateProfile={() => {
            setProfileModalCreate(true);
            setShowProfileModal(true);
          }}
          onClose={() => setShowDuetModal(false)}
        />
      )}

      {showProfileModal && activeProfile && (
        <ProfileModal
          profiles={profiles}
          activeProfileId={activeProfile.id}
          isAdmin={isAdmin}
          startCreating={profileModalCreate}
          onSelect={handleSelectProfile}
          onSaveProfile={handleSaveProfile}
          onDelete={handleDeleteProfile}
          onClose={() => {
            setShowProfileModal(false);
            setProfileModalCreate(false);
          }}
        />
      )}
    </div>
  );
}

export default App;
