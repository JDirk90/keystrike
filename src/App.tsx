import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Flame,
  Layers,
  Moon,
  Pause,
  Piano,
  Play,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trophy,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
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
import { PLAY_DIFFICULTY_INFO } from './engine/difficultyEngine';
import { INSTRUMENTS, resolveSongInstrument } from './engine/instruments';
import { midiInput } from './engine/midiInput';
import { audioSynth } from './engine/audioSynth';
import { formatDuration, midiToName } from './engine/musicUtils';
import { parseImportedFiles, parseSongFile, resplitSongHands } from './engine/songParser';
import {
  clearAllImportedSongs,
  deleteImportedSong,
  deleteProfile,
  loadActiveProfileId,
  loadAllScores,
  loadImportedSongs,
  loadInstrumentOverrides,
  loadProfiles,
  loadSettings,
  saveActiveProfileId,
  saveHighScore,
  saveImportedSong,
  saveInstrumentOverrides,
  saveProfile,
  saveSettings,
} from './storage/db';
import { PianoHighway } from './components/PianoHighway';
import { LibraryView } from './components/LibraryView';
import { MidiModal } from './components/MidiModal';
import { ProfileModal } from './components/ProfileModal';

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
  const [profiles, setProfiles] = useState<PlayerProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [scores, setScores] = useState<HighScoreEntry[]>([]);
  const [instrumentOverrides, setInstrumentOverrides] = useState<Record<string, InstrumentId>>(
    () => loadInstrumentOverrides()
  );
  const [activeInstrument, setActiveInstrument] = useState<InstrumentId>('piano');

  // Navigation & library state
  const [view, setView] = useState<'library' | 'play'>('library');
  const [groupBy, setGroupBy] = useState<'tier' | 'pack'>('tier');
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
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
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
  } | null>(null);

  // Modals & drawers
  const [showMidiModal, setShowMidiModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPracticePanel, setShowPracticePanel] = useState(false);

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
    (async () => {
      const [loadedSongs, loadedProfiles, loadedScores] = await Promise.all([
        loadImportedSongs(),
        loadProfiles(),
        loadAllScores(),
      ]);
      setImportedSongs(loadedSongs);
      setProfiles(loadedProfiles);
      setScores(loadedScores);

      const savedProfileId = loadActiveProfileId();
      const valid = loadedProfiles.find((p) => p.id === savedProfileId) ?? loadedProfiles[0];
      setActiveProfileId(valid.id);
      if (valid.preferredDifficulty) {
        setPlayDifficulty(valid.preferredDifficulty);
      }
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
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, mode]);

  // Once you have imported your own song library, show only your songs (fallback to built-in starters if empty)
  const allSongs = useMemo(() => {
    if (importedSongs.length > 0) return importedSongs;
    return BUILTIN_SONGS;
  }, [importedSongs]);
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

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const { songs: parsedSongs, errors } = await parseImportedFiles(files);
      const existingTitles = new Set(importedSongs.map((s) => s.title.toLowerCase()));
      let added = 0;
      for (const s of parsedSongs) {
        if (existingTitles.has(s.title.toLowerCase())) continue;
        await handleImportSong(s);
        existingTitles.add(s.title.toLowerCase());
        added++;
      }

      if (added > 0) {
        setToast({
          ok: true,
          text:
            errors.length > 0
              ? `Added ${added} track${added > 1 ? 's' : ''} (${errors.length} skipped)`
              : `Added ${added} track${added > 1 ? 's' : ''}`,
        });
      } else if (errors.length > 0) {
        setToast({ ok: false, text: errors[0] });
      } else {
        setToast({ ok: true, text: 'All tracks already in library' });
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
      };
      if (!data.files?.length) {
        setToast({ ok: true, text: 'Converted Songs folder is empty' });
        return;
      }

      const existingKeys = new Set(importedSongs.map((s) => normalizeSongKey(s.title)));
      let added = 0;
      for (const entry of data.files) {
        const cleanName = entry.name
          .replace(/\.(mid|midi|musicxml|xml|mxl)$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        if (existingKeys.has(normalizeSongKey(cleanName))) continue;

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
        existingKeys.add(normalizeSongKey(parsed.title));
        added++;
      }

      setToast({
        ok: true,
        text: added > 0 ? `Synced ${added} new track${added > 1 ? 's' : ''}` : 'Already up to date',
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
      if (settings.autoSwitchRolandTone !== false) {
        midiInput
          .sendInstrumentChange(instrumentId, settings.rolandMidiChannel ?? 4)
          .catch(() => undefined);
      }
    },
    [settings.autoSwitchRolandTone, settings.rolandMidiChannel]
  );

  const handlePlaySong = (song: SongData, selectedMode: GameMode) => {
    audioSynth.unlock();
    const resolvedInst = resolveSongInstrument(song, instrumentOverrides);
    applyInstrument(resolvedInst);
    setSelectedSongId(song.id);
    setActiveSong(song);
    setMode(selectedMode);
    setHandMode('both');
    setTempo(1.0);
    setLoopA(null);
    setLoopB(null);
    setWasAssisted(false);
    setCompletionModal(null);
    setShowPracticePanel(false);
    setView('play');
    setIsPlaying(true);
    setRestartSeq((s) => s + 1);
  };

  const handleStartFreePlay = () => {
    audioSynth.unlock();
    applyInstrument('piano');
    setActiveSong(null);
    setMode('freeplay');
    setCompletionModal(null);
    setShowPracticePanel(false);
    setView('play');
    setIsPlaying(true);
  };

  const handleBackToLibrary = () => {
    audioSynth.stopAll();
    midiInput.stopAllOutputNotes();
    setIsPlaying(false);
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

  const handleClearImportedSongs = async () => {
    await clearAllImportedSongs();
    setImportedSongs([]);
    setToast({ ok: true, text: 'Cleared imported tracks — ready for a fresh Sync or Import' });
  };

  const handleUpdateSplitPoint = async (song: SongData, splitPoint: number) => {
    const updated = resplitSongHands(song, splitPoint);
    await handleUpdateSong(updated);
  };

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    saveActiveProfileId(id);
    const chosen = profiles.find((p) => p.id === id);
    if (chosen) {
      setPlayDifficulty(chosen.preferredDifficulty ?? 'medium');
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

  const handleSaveProfile = async (profile: PlayerProfile, isNew: boolean) => {
    await saveProfile(profile);
    if (isNew) {
      setProfiles((prev) => [...prev, profile]);
      handleSelectProfile(profile.id);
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
    async (finalStats: GameStats) => {
      setIsPlaying(false);
      if (!activeSong || !activeProfile || mode === 'listen') return;

      const ranked = mode === 'arcade' && !wasAssisted && tempo >= 0.99 && finalStats.hitNotes > 0;
      const prevBest = scores
        .filter((s) => s.songId === activeSong.id)
        .reduce((max, s) => Math.max(max, s.score), 0);
      const isNewRecord = ranked && finalStats.score > prevBest && finalStats.score > 0;

      if (ranked) {
        const entry: HighScoreEntry = {
          id: `score-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          songId: activeSong.id,
          profileId: activeProfile.id,
          score: finalStats.score,
          accuracy: finalStats.accuracy,
          maxCombo: finalStats.maxCombo,
          stars: finalStats.stars,
          perfect: finalStats.perfect,
          great: finalStats.great,
          good: finalStats.good,
          miss: finalStats.miss,
          mode,
          handMode,
          playDifficulty,
          tempo,
          date: Date.now(),
        };
        await saveHighScore(entry);
        setScores((prev) =>
          [...prev, entry].sort((a, b) => b.score - a.score || b.accuracy - a.accuracy)
        );
      }

      setCompletionModal({ stats: finalStats, isNewRecord, ranked });
    },
    [activeSong, activeProfile, scores, mode, handMode, playDifficulty, tempo, wasAssisted]
  );

  const handleLoopToggle = () => {
    setWasAssisted(true);
    if (loopA === null) {
      setLoopA(Math.max(0, currentTime));
      setLoopB(null);
    } else if (loopB === null) {
      if (currentTime > loopA + 1) setLoopB(currentTime);
      else setLoopA(null);
    } else {
      setLoopA(null);
      setLoopB(null);
    }
  };

  const isHardwareConnected = midiDevices.length > 0;
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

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

      {view === 'library' ? (
        <header className="top-nav">
          <div className="top-nav-left">
            <div className="brand-slash">
              <Piano size={20} />
              <h1 className="brand-wordmark">KeyStrike</h1>
            </div>

            <nav className="mode-tabs">
              <button
                className={`skew-tab ${groupBy === 'tier' ? 'active' : ''}`}
                onClick={() => setGroupBy('tier')}
              >
                <span>
                  <Zap size={14} fill="currentColor" /> Tiers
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
              <button className="skew-tab" onClick={handleStartFreePlay}>
                <span>
                  <Sparkles size={14} /> Jam
                </span>
              </button>
            </nav>
          </div>

          <div className="nav-actions">
            {activeProfile && (
              <button
                className="action-chip"
                onClick={() => setShowProfileModal(true)}
                title="Switch or Customize Player"
              >
                <span className="mini-avatar" style={{ background: activeProfile.color }}>
                  {activeProfile.avatar}
                </span>
                <span className="hide-sm">{activeProfile.name}</span>
              </button>
            )}

            <button
              className={`action-chip ${isHardwareConnected ? 'midi-live' : ''}`}
              onClick={() => setShowMidiModal(true)}
              title="MIDI Connection"
            >
              <span className={`status-dot ${isHardwareConnected ? 'on' : ''}`} />
              <span className="hide-sm">
                {isHardwareConnected ? midiDevices[0].name.slice(0, 14) : 'MIDI'}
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
          </div>
        </header>
      ) : (
        <header className="stage-hud">
          <div className="hud-left">
            <button className="icon-btn hud-btn" onClick={handleBackToLibrary} title="Setlist">
              <ArrowLeft size={22} />
            </button>
            <div className="hud-song-info">
              <strong>{mode === 'freeplay' ? 'FREE JAM' : activeSong?.title}</strong>
              <span className="hud-sub">
                {mode === 'freeplay'
                  ? isHardwareConnected
                    ? `${INSTRUMENTS[activeInstrument].icon} ${midiDevices[0].name}`
                    : `${INSTRUMENTS[activeInstrument].icon} ${INSTRUMENTS[activeInstrument].label} · Keys A–L`
                  : mode === 'listen'
                    ? `${INSTRUMENTS[activeInstrument].icon} ${INSTRUMENTS[activeInstrument].label} · ${Math.round(tempo * 100)}%`
                    : `${activeProfile?.avatar ?? ''} ${INSTRUMENTS[activeInstrument].icon} ${PLAY_DIFFICULTY_INFO[playDifficulty].label} · ${Math.round(tempo * 100)}%`}
              </span>
            </div>
          </div>

          <div className="hud-center">
            {mode !== 'freeplay' && mode !== 'listen' ? (
              <div className="score-cluster">
                <div className="score-box">
                  <span className="score-label">SCORE</span>
                  <strong>{stats.score.toLocaleString()}</strong>
                </div>
                <div className={`combo-box ${stats.combo >= 10 ? 'hot' : ''}`}>
                  <span className="score-label">COMBO</span>
                  <strong>
                    {stats.combo >= 10 && <Flame size={15} />}
                    {stats.combo}
                    {stats.multiplier > 1 && <em className="mult-tag">{stats.multiplier}x</em>}
                  </strong>
                </div>
                <div className="score-box">
                  <span className="score-label">ACC</span>
                  <strong>{stats.accuracy}%</strong>
                </div>
              </div>
            ) : mode === 'listen' ? (
              <div className="hud-mode-badge">
                <span>🎧 LISTEN · {PLAY_DIFFICULTY_INFO[playDifficulty].label}</span>
              </div>
            ) : null}
          </div>

          <div className="hud-right">
            {mode !== 'freeplay' && (
              <>
                <div className="segmented-control hand-ctrl hud-hand-ctrl">
                  <button
                    className={handMode === 'left' ? 'active left' : ''}
                    onClick={() => setHandMode('left')}
                  >
                    L
                  </button>
                  <button
                    className={handMode === 'both' ? 'active' : ''}
                    onClick={() => setHandMode('both')}
                  >
                    Both
                  </button>
                  <button
                    className={handMode === 'right' ? 'active right' : ''}
                    onClick={() => setHandMode('right')}
                  >
                    R
                  </button>
                </div>

                <button
                  className="icon-btn hud-btn primary"
                  onClick={() => {
                    audioSynth.unlock();
                    setIsPlaying((p) => !p);
                  }}
                >
                  {isPlaying ? <Pause size={22} /> : <Play size={22} fill="currentColor" />}
                </button>

                <button
                  className="icon-btn hud-btn"
                  onClick={() => {
                    setCompletionModal(null);
                    setWasAssisted(false);
                    setLoopA(null);
                    setLoopB(null);
                    setIsPlaying(true);
                    setRestartSeq((s) => s + 1);
                  }}
                  title="Restart"
                >
                  <RotateCcw size={22} />
                </button>

                <button
                  className={`icon-btn hud-btn ${showPracticePanel ? 'active' : ''}`}
                  onClick={() => setShowPracticePanel((v) => !v)}
                  title="Practice Controls"
                >
                  <SlidersHorizontal size={22} />
                </button>
              </>
            )}

            <button
              className={`icon-btn hud-btn ${isHardwareConnected ? 'midi-ok' : ''}`}
              onClick={() => setShowMidiModal(true)}
              title="MIDI"
            >
              <Piano size={22} />
            </button>
          </div>
        </header>
      )}

      {view === 'play' && mode !== 'freeplay' && activeSong && (
        <div className="progress-strip">
          <span className="time-label">{formatDuration(currentTime)}</span>
          <div className="progress-track-wrap">
            <input
              type="range"
              className="progress-slider"
              min={0}
              max={Math.max(1, duration)}
              step={0.1}
              value={Math.min(currentTime, duration)}
              onChange={(e) => {
                const t = parseFloat(e.target.value);
                setWasAssisted(true);
                setCurrentTime(t);
                setSeekTrigger((prev) => ({ time: t, seq: (prev?.seq ?? 0) + 1 }));
              }}
            />
            {loopA !== null && duration > 0 && (
              <div className="loop-pin" style={{ left: `${(loopA / duration) * 100}%` }} />
            )}
            {loopB !== null && duration > 0 && (
              <div className="loop-pin" style={{ left: `${(loopB / duration) * 100}%` }} />
            )}
          </div>
          <span className="time-label">
            {isWaiting ? 'WAIT' : formatDuration(duration)}
          </span>
        </div>
      )}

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
            playDifficulty={playDifficulty}
            instrumentOverrides={instrumentOverrides}
            onChangeSongInstrument={handleChangeSongInstrument}
            toast={toast}
            onDismissToast={() => setToast(null)}
            onChangePlayDifficulty={handleChangePlayDifficulty}
            onPlaySong={handlePlaySong}
            onDropFiles={handleFiles}
            onTriggerImport={() => fileInputRef.current?.click()}
            onSyncPc={import.meta.env.DEV ? handleSyncFromPc : undefined}
            syncingPc={syncingPc}
            onUpdateSong={handleUpdateSong}
            onDeleteSong={handleDeleteSong}
            onClearImportedSongs={handleClearImportedSongs}
            onUpdateSplitPoint={handleUpdateSplitPoint}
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
              loopA={loopA}
              loopB={loopB}
              settings={settings}
              onTimeUpdate={handleTimeUpdate}
              onStatsUpdate={setStats}
              onSongComplete={handleSongComplete}
              onMidiActivity={setLastMidiActivity}
            />

            {showPracticePanel && (
              <div className="practice-popover">
                <div className="popover-row">
                  <label>
                    Tempo · <strong>{Math.round(tempo * 100)}%</strong>
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1.25}
                    step={0.05}
                    value={tempo}
                    onChange={(e) => {
                      const next = parseFloat(e.target.value);
                      if (next < 0.99) setWasAssisted(true);
                      setTempo(next);
                    }}
                  />
                  <div className="quick-chips">
                    {[0.5, 0.75, 1.0, 1.15].map((v) => (
                      <button
                        key={v}
                        className={Math.abs(tempo - v) < 0.01 ? 'active' : ''}
                        onClick={() => {
                          if (v < 0.99) setWasAssisted(true);
                          setTempo(v);
                        }}
                      >
                        {Math.round(v * 100)}%
                      </button>
                    ))}
                  </div>
                </div>

                {isAdmin && activeSong?.singleTrack && (
                  <div className="popover-row">
                    <label>
                      Split · <strong>{midiToName(activeSong.splitPoint ?? 60)}</strong>
                    </label>
                    <input
                      type="range"
                      min={48}
                      max={72}
                      value={activeSong.splitPoint ?? 60}
                      onChange={(e) =>
                        handleUpdateSplitPoint(activeSong, parseInt(e.target.value, 10))
                      }
                    />
                  </div>
                )}

                <div className="popover-grid-btns">
                  <button
                    className={`pill-toggle ${loopA !== null ? 'active' : ''}`}
                    onClick={handleLoopToggle}
                  >
                    <Repeat size={14} />
                    {loopA === null ? 'Loop A' : loopB === null ? 'Loop B' : 'Clear A–B'}
                  </button>

                  <button
                    className={`pill-toggle ${settings.metronome ? 'active' : ''}`}
                    onClick={() => updateSettings({ metronome: !settings.metronome })}
                  >
                    Click: {settings.metronome ? 'ON' : 'OFF'}
                  </button>

                  <button
                    className={`pill-toggle ${settings.showNoteLabels ? 'active' : ''}`}
                    onClick={() => updateSettings({ showNoteLabels: !settings.showNoteLabels })}
                  >
                    Labels: {settings.showNoteLabels ? 'ON' : 'OFF'}
                  </button>

                  <button
                    className={`pill-toggle ${(settings.noteColorMode ?? 'auto') === 'rainbow' ? 'active' : ''}`}
                    onClick={() => {
                      const cur = settings.noteColorMode ?? 'auto';
                      const next = cur === 'auto' ? 'rainbow' : cur === 'rainbow' ? 'hands' : 'auto';
                      updateSettings({ noteColorMode: next });
                    }}
                  >
                    Colors:{' '}
                    {(settings.noteColorMode ?? 'auto') === 'auto'
                      ? 'Auto'
                      : settings.noteColorMode === 'rainbow'
                        ? 'Rainbow'
                        : 'Hands'}
                  </button>
                </div>
              </div>
            )}

            {completionModal && activeSong && (
              <div className="modal-backdrop">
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
                  <p className="results-player">
                    {activeProfile?.avatar} {activeProfile?.name} ·{' '}
                    {PLAY_DIFFICULTY_INFO[playDifficulty].label}
                    {!completionModal.ranked && ' · Practice (Unranked)'}
                  </p>

                  <div className="results-metrics">
                    <div className="metric-tile">
                      <span>SCORE</span>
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

                  {scores.filter((s) => s.songId === activeSong.id).length > 0 && (
                    <div className="spotlight-lb">
                      {scores
                        .filter((s) => s.songId === activeSong.id)
                        .slice(0, 3)
                        .map((sc, idx) => {
                          const p = profileMap.get(sc.profileId);
                          return (
                            <div key={sc.id} className="lb-row">
                              <span className="lb-rank">#{idx + 1}</span>
                              <span className="lb-name">
                                {p?.avatar ?? '🎹'} {p?.name ?? 'Player'}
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
                        setLoopA(null);
                        setLoopB(null);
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
              </div>
            )}
          </div>
        )}
      </main>

      {showMidiModal && (
        <MidiModal
          devices={midiDevices}
          lastActivity={lastMidiActivity}
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={() => setShowMidiModal(false)}
        />
      )}

      {showProfileModal && activeProfile && (
        <ProfileModal
          profiles={profiles}
          activeProfileId={activeProfile.id}
          isAdmin={isAdmin}
          onSelect={handleSelectProfile}
          onSaveProfile={handleSaveProfile}
          onDelete={handleDeleteProfile}
          onClose={() => setShowProfileModal(false)}
        />
      )}
    </div>
  );
}

export default App;
