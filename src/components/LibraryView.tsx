import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderSync,
  GraduationCap,
  Headphones,
  Play,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  GameMode,
  HighScoreEntry,
  InstrumentId,
  PlayDifficulty,
  PlayerProfile,
  SongData,
} from '../types';
import { formatDuration, midiToName } from '../engine/musicUtils';
import {
  analyzeSongIntensity,
  PLAY_DIFFICULTY_INFO,
  TIER_NAMES,
} from '../engine/difficultyEngine';
import {
  INSTRUMENT_LIST,
  INSTRUMENTS,
  suggestAutoInstrument,
} from '../engine/instruments';
import { ALL_PACK_NAMES, getPackMeta, THEME_PACKS } from '../engine/wishlistPacks';

interface LibraryViewProps {
  songs: SongData[];
  scores: HighScoreEntry[];
  profiles: PlayerProfile[];
  activeProfileId: string;
  isAdmin: boolean;
  groupBy: 'tier' | 'pack';
  selectedId: string | null;
  onSelectSong: (id: string | null) => void;
  playDifficulty: PlayDifficulty;
  instrumentOverrides: Record<string, InstrumentId>;
  onChangeSongInstrument: (songId: string, instrument: InstrumentId | 'auto') => void;
  toast: { ok: boolean; text: string } | null;
  onDismissToast: () => void;
  onChangePlayDifficulty: (diff: PlayDifficulty) => void;
  onPlaySong: (song: SongData, mode: GameMode) => void;
  onDropFiles: (files: FileList) => void;
  onTriggerImport: () => void;
  onSyncPc?: () => void;
  syncingPc?: boolean;
  onUpdateSong: (song: SongData) => void;
  onDeleteSong: (id: string) => void;
  onClearImportedSongs: () => void;
  onUpdateSplitPoint: (song: SongData, splitPoint: number) => void;
}

const DIFFICULTIES: PlayDifficulty[] = ['easy', 'medium', 'hard', 'expert'];

function getTierBand(tier: number): string {
  if (tier <= 2) return 't-low';
  if (tier <= 4) return 't-mid';
  if (tier <= 6) return 't-high';
  if (tier <= 8) return 't-veryhigh';
  return 't-boss';
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  songs,
  scores,
  profiles,
  activeProfileId,
  isAdmin,
  groupBy,
  selectedId,
  onSelectSong,
  playDifficulty,
  instrumentOverrides,
  onChangeSongInstrument,
  toast,
  onDismissToast,
  onChangePlayDifficulty,
  onPlaySong,
  onDropFiles,
  onTriggerImport,
  onSyncPc,
  syncingPc,
  onUpdateSong,
  onDeleteSong,
  onClearImportedSongs,
  onUpdateSplitPoint,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [dragging, setDragging] = useState(false);
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);
  const didInitialScrollRef = useRef(false);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const getTier = (s: SongData): number =>
    s.intensityTier ?? analyzeSongIntensity(s.notes, s.duration).tier;

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.pack || '').toLowerCase().includes(q)
      );
    });
  }, [songs, searchQuery]);

  // Keep a valid selected song at all times
  useEffect(() => {
    if (filteredSongs.length === 0) {
      if (selectedId !== null) onSelectSong(null);
      return;
    }
    if (!selectedId || !filteredSongs.some((s) => s.id === selectedId)) {
      onSelectSong(filteredSongs[0].id);
      setShowOptions(false);
    }
  }, [filteredSongs, selectedId, onSelectSong]);

  // Scroll right back to the selected song when returning to the Setlist from a song
  useEffect(() => {
    if (!didInitialScrollRef.current && selectedRowRef.current) {
      didInitialScrollRef.current = true;
      selectedRowRef.current.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [selectedId]);

  const selectedSong = useMemo(
    () => filteredSongs.find((s) => s.id === selectedId) ?? filteredSongs[0] ?? null,
    [filteredSongs, selectedId]
  );

  // Active player's personal best per song (drives Setlist stars & Tier/Pack completion counters)
  const myBestBySong = useMemo(() => {
    const map = new Map<string, HighScoreEntry>();
    for (const sc of scores) {
      if (sc.profileId !== activeProfileId) continue;
      if (!map.has(sc.songId)) map.set(sc.songId, sc);
    }
    return map;
  }, [scores, activeProfileId]);

  // Group 1: By Intensity Tier (1..10), grouped by Theme Pack within each Tier
  const tierGroups = useMemo(() => {
    const byTier = new Map<number, Map<string, SongData[]>>();
    for (const s of filteredSongs) {
      const t = getTier(s);
      const pack = s.pack || 'Custom Songs';
      if (!byTier.has(t)) byTier.set(t, new Map());
      const pm = byTier.get(t)!;
      if (!pm.has(pack)) pm.set(pack, []);
      pm.get(pack)!.push(s);
    }

    const packOrder = new Map(THEME_PACKS.map((p, idx) => [p.name, idx]));
    return Array.from(byTier.keys())
      .sort((a, b) => a - b)
      .map((tier) => {
        const pm = byTier.get(tier)!;
        const packs = Array.from(pm.entries())
          .sort(
            ([a], [b]) =>
              (packOrder.get(a) ?? 999) - (packOrder.get(b) ?? 999) || a.localeCompare(b)
          )
          .map(([packName, list]) => ({
            packName,
            songs: list.sort(
              (a, b) => (a.intensityMetrics?.rawScore ?? 0) - (b.intensityMetrics?.rawScore ?? 0)
            ),
          }));
        const count = packs.reduce((sum, p) => sum + p.songs.length, 0);
        return { tier, count, packs };
      });
  }, [filteredSongs]);

  // Group 2: By Theme Pack, sorted by Tier within each pack
  const packGroups = useMemo(() => {
    const byPack = new Map<string, SongData[]>();
    for (const s of filteredSongs) {
      const pack = s.pack || 'Custom Songs';
      if (!byPack.has(pack)) byPack.set(pack, []);
      byPack.get(pack)!.push(s);
    }

    const packOrder = new Map(THEME_PACKS.map((p, idx) => [p.name, idx]));
    return Array.from(byPack.entries())
      .sort(
        ([a], [b]) =>
          (packOrder.get(a) ?? 999) - (packOrder.get(b) ?? 999) || a.localeCompare(b)
      )
      .map(([packName, list]) => ({
        packName,
        songs: list.sort((a, b) => getTier(a) - getTier(b) || a.title.localeCompare(b.title)),
      }));
  }, [filteredSongs]);

  const renderSongRow = (song: SongData, showTierChip: boolean, showPackAccent = false) => {
    const isSelected = selectedSong?.id === song.id;
    const best = myBestBySong.get(song.id);
    const tier = getTier(song);
    const packMeta = showPackAccent ? getPackMeta(song.pack || 'Custom Songs') : null;

    return (
      <button
        key={song.id}
        ref={isSelected ? selectedRowRef : undefined}
        className={`song-row ${isSelected ? 'selected' : ''}`}
        style={
          !isSelected && packMeta
            ? { borderLeftColor: `${packMeta.color}88` }
            : undefined
        }
        onClick={() => {
          onSelectSong(song.id);
          setShowOptions(false);
        }}
        onDoubleClick={() => onPlaySong(song, 'arcade')}
      >
        <div className="song-row-main">
          <span className="song-row-title">{song.title}</span>
          <span className="song-row-artist">
            {packMeta ? `${packMeta.icon} ${song.artist}` : song.artist}
          </span>
        </div>

        <div className="song-row-right">
          {showTierChip && (
            <span className={`row-tier-chip ${getTierBand(tier)}`}>T{tier}</span>
          )}
          {best ? (
            <>
              <span className="row-stars">
                {Array.from({ length: best.stars }).map((_, i) => (
                  <Star key={i} size={11} fill="currentColor" />
                ))}
              </span>
              <span className="row-score">{best.score.toLocaleString()}</span>
            </>
          ) : (
            <span className="row-time">{formatDuration(song.duration)}</span>
          )}
        </div>
      </button>
    );
  };

  const selectedTier = selectedSong ? getTier(selectedSong) : 1;
  const selectedPackMeta = selectedSong ? getPackMeta(selectedSong.pack || 'Custom Songs') : null;
  const selectedScores = useMemo(
    () => (selectedSong ? scores.filter((sc) => sc.songId === selectedSong.id).slice(0, 4) : []),
    [scores, selectedSong]
  );

  return (
    <div
      className="setlist-layout"
      onDragOver={(e) => {
        if (!isAdmin) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!isAdmin) return;
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
      }}
    >
      {/* LEFT PANE: SETLIST */}
      <div className="setlist-pane">
        <div className="setlist-filter-bar">
          <div className="search-slash">
            <Search size={15} />
            <input
              type="text"
              placeholder="Filter tracks…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                className="icon-btn small"
                style={{ border: 'none', background: 'transparent' }}
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <span className="tier-count" style={{ marginLeft: 0 }}>
            {filteredSongs.length}
          </span>

          {isAdmin && (
            <div className="admin-mini-tools">
              <button
                className="icon-btn small"
                title="Import .mid / .musicxml / .zip"
                onClick={onTriggerImport}
              >
                <Plus size={15} />
              </button>
              {onSyncPc && (
                <button
                  className="icon-btn small"
                  title="Sync PC Converted Songs folder"
                  onClick={onSyncPc}
                  disabled={syncingPc}
                >
                  <FolderSync size={14} />
                </button>
              )}
              {songs.some((s) => s.source === 'imported') && (
                <button
                  className="icon-btn small danger"
                  title="Clear all tracks (keeps players & high scores)"
                  onClick={() => {
                    if (window.confirm('Clear all tracks? (Your players and high scores are kept.)')) {
                      onClearImportedSongs();
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          )}
        </div>

        {toast && (
          <div className={`toast-strip ${toast.ok ? 'ok' : 'warn'}`}>
            <span>{toast.text}</span>
            <button
              className="icon-btn small"
              style={{ border: 'none', background: 'transparent', color: 'inherit' }}
              onClick={onDismissToast}
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className={`setlist-scroll ${dragging ? 'drag-active' : ''}`}>
          {filteredSongs.length === 0 ? (
            <div className="empty-state">No tracks match</div>
          ) : groupBy === 'tier' ? (
            tierGroups.map(({ tier, count, packs }) => {
              const allTierSongs = packs.flatMap((p) => p.songs);
              const beaten = allTierSongs.filter((s) => myBestBySong.has(s.id)).length;
              const cleared = beaten > 0 && beaten === count;
              return (
                <section key={tier} className="tier-block">
                  <div className="tier-ribbon">
                    <span className={`tier-tag ${getTierBand(tier)}`}>
                      <span>
                        <Zap size={12} fill="currentColor" /> T{tier}
                      </span>
                    </span>
                    <h2 className="tier-title">{TIER_NAMES[tier]}</h2>
                    <span className={`tier-count ${cleared ? 'cleared' : ''}`}>
                      {cleared && <Star size={12} fill="currentColor" />}
                      {beaten > 0 ? `${beaten} / ${count}` : count}
                    </span>
                  </div>

                  <div className="pack-group">
                    {allTierSongs.map((s) => renderSongRow(s, false, true))}
                  </div>
                </section>
              );
            })
          ) : (
            packGroups.map(({ packName, songs: packSongs }) => {
              const meta = getPackMeta(packName);
              const beaten = packSongs.filter((s) => myBestBySong.has(s.id)).length;
              const cleared = beaten > 0 && beaten === packSongs.length;
              return (
                <section key={packName} className="tier-block">
                  <div className="tier-ribbon">
                    <span className="pack-stripe" style={{ background: meta.color, width: 22, height: 6 }} />
                    <h2 className="tier-title">
                      {meta.icon} {meta.name}
                    </h2>
                    <span className={`tier-count ${cleared ? 'cleared' : ''}`}>
                      {cleared && <Star size={12} fill="currentColor" />}
                      {beaten > 0 ? `${beaten} / ${packSongs.length}` : packSongs.length}
                    </span>
                  </div>
                  <div className="pack-group">
                    {packSongs.map((s) => renderSongRow(s, true))}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANE: SELECTED SONG STAGE SPOTLIGHT */}
      <aside className="spotlight-pane">
        {selectedSong && selectedPackMeta ? (
          <>
            <div className="spotlight-hero">
              <div
                className="spotlight-slash-bg"
                style={{ background: selectedPackMeta.color }}
              />
              <div className="spotlight-watermark">{selectedPackMeta.icon}</div>

              <div className="spotlight-hero-top">
                <div className="spotlight-pack-tag">
                  <span>
                    {selectedPackMeta.icon} {selectedPackMeta.name}
                  </span>
                </div>
                <span className="spotlight-meta-pill">
                  {formatDuration(selectedSong.duration)} · {selectedSong.bpm} BPM
                </span>
              </div>

              <h2 className="spotlight-title">{selectedSong.title}</h2>
              <p className="spotlight-artist">{selectedSong.artist}</p>

              {/* 10-BAR INTENSITY METER */}
              <div className="intensity-meter-block hero-meter">
                <div className="meter-header">
                  <span className="meter-tier-label">
                    Tier {selectedTier} · {TIER_NAMES[selectedTier]}
                  </span>
                  <span className="meter-stats">
                    {selectedSong.notes.length.toLocaleString()} notes
                  </span>
                </div>
                <div className="intensity-pips">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <div
                      key={n}
                      className={`pip p${n} ${n <= selectedTier ? 'lit' : ''}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="spotlight-body">
              {/* DIFFICULTY CARDS */}
              <div className="diff-selector">
                {DIFFICULTIES.map((d) => {
                  const subMap: Record<PlayDifficulty, string> = {
                    easy: '1 Hand · Rainbow',
                    medium: '2 Hands · Light',
                    hard: 'Full Chords',
                    expert: 'All Notes',
                  };
                  return (
                    <button
                      key={d}
                      className={`diff-btn d-${d} ${playDifficulty === d ? 'active' : ''}`}
                      onClick={() => onChangePlayDifficulty(d)}
                    >
                      <span className="diff-btn-inner">
                        <strong>{PLAY_DIFFICULTY_INFO[d].label}</strong>
                        <small>{subMap[d]}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* PLAY / WAIT / LISTEN */}
              <div className="launch-row">
                <button
                  className="btn-play-hero"
                  onClick={() => onPlaySong(selectedSong, 'arcade')}
                >
                  <span>
                    <Play size={22} fill="currentColor" /> PLAY
                  </span>
                </button>
                <button
                  className="btn-wait-hero"
                  onClick={() => onPlaySong(selectedSong, 'wait')}
                >
                  <span>
                    <GraduationCap size={20} /> WAIT
                  </span>
                </button>
                <button
                  className="btn-listen-hero"
                  onClick={() => onPlaySong(selectedSong, 'listen')}
                  title="Listen / Auto-Play Demo"
                >
                  <span>
                    <Headphones size={20} /> LISTEN
                  </span>
                </button>
              </div>

              {/* 2-COLUMN BOTTOM DECK: TOP SCORES + SOUND / PERSONAL BEST */}
              <div className="spotlight-bottom-deck">
                {/* LEFT: LEADERBOARD */}
                <div className="spotlight-lb">
                  <div className="spotlight-section-head">
                    <span>Top Scores</span>
                    {isAdmin && (selectedSong.source === 'imported' || selectedSong.singleTrack) && (
                      <button
                        className={`icon-btn small ${showOptions ? 'active' : ''}`}
                        onClick={() => setShowOptions((v) => !v)}
                        title="Track Settings"
                      >
                        <Settings2 size={14} />
                      </button>
                    )}
                  </div>

                  {isAdmin && showOptions && (
                    <div className="spotlight-options">
                      {selectedSong.source === 'imported' && (
                        <div className="pack-editor-row">
                          <label>Pack</label>
                          <select
                            className="pack-select"
                            value={
                              ALL_PACK_NAMES.includes(selectedSong.pack)
                                ? selectedSong.pack
                                : 'Custom Songs'
                            }
                            onChange={(e) =>
                              onUpdateSong({ ...selectedSong, pack: e.target.value })
                            }
                          >
                            {ALL_PACK_NAMES.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {selectedSong.singleTrack && (
                        <div className="split-control">
                          <span>
                            Hand Split: <strong>{midiToName(selectedSong.splitPoint ?? 60)}</strong>
                          </span>
                          <input
                            type="range"
                            min={48}
                            max={72}
                            value={selectedSong.splitPoint ?? 60}
                            onChange={(e) =>
                              onUpdateSplitPoint(selectedSong, parseInt(e.target.value, 10))
                            }
                          />
                        </div>
                      )}

                      {selectedSong.source === 'imported' && (
                        <button
                          className="btn-secondary"
                          style={{ height: 32, fontSize: '0.84rem' }}
                          onClick={() => onDeleteSong(selectedSong.id)}
                        >
                          <Trash2 size={14} /> Remove Track
                        </button>
                      )}
                    </div>
                  )}

                  {selectedScores.length === 0 ? (
                    <div className="lb-empty-card">No scores yet</div>
                  ) : (
                    selectedScores.map((sc, i) => {
                      const p = profileMap.get(sc.profileId);
                      return (
                        <div key={sc.id} className="lb-row">
                          <span className="lb-rank">#{i + 1}</span>
                          <span className="lb-name">
                            {p?.avatar ?? '🎹'} {p?.name ?? 'Player'}
                            {sc.playDifficulty && (
                              <em className={`mini-diff-tag d-${sc.playDifficulty}`}>
                                {PLAY_DIFFICULTY_INFO[sc.playDifficulty].short}
                              </em>
                            )}
                          </span>
                          <span className="lb-acc">{sc.accuracy}%</span>
                          <span className="lb-score">{sc.score.toLocaleString()}</span>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* RIGHT: SOUND + YOUR BEST */}
                <div className="spotlight-side-col">
                  {(() => {
                    const autoId = suggestAutoInstrument(selectedSong);
                    const overrideId = instrumentOverrides[selectedSong.id];
                    const activeDef = INSTRUMENTS[overrideId ?? autoId];
                    const autoDef = INSTRUMENTS[autoId];
                    return (
                      <div className="spotlight-card">
                        <div className="spotlight-section-head">
                          <span>Sound</span>
                          <span>{activeDef.icon}</span>
                        </div>
                        {isAdmin ? (
                          <select
                            className="inst-select inst-select-card"
                            value={overrideId ?? 'auto'}
                            onChange={(e) =>
                              onChangeSongInstrument(
                                selectedSong.id,
                                e.target.value as InstrumentId | 'auto'
                              )
                            }
                          >
                            <option value="auto">Auto ({autoDef.label})</option>
                            {INSTRUMENT_LIST.map((inst) => (
                              <option key={inst.id} value={inst.id}>
                                {inst.icon} {inst.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="inst-readonly">{activeDef.label}</span>
                        )}
                      </div>
                    );
                  })()}

                  {(() => {
                    const myBest = myBestBySong.get(selectedSong.id);
                    const activeProf = profileMap.get(activeProfileId);
                    return (
                      <div className="spotlight-card personal-best-card">
                        <div className="spotlight-section-head">
                          <span>{activeProf ? `${activeProf.avatar} Your Best` : 'Your Best'}</span>
                          {myBest && (
                            <span className="row-stars">
                              {Array.from({ length: myBest.stars }).map((_, i) => (
                                <Star key={i} size={13} fill="currentColor" />
                              ))}
                            </span>
                          )}
                        </div>
                        {myBest ? (
                          <div className="pb-stats-row">
                            <strong className="pb-score">{myBest.score.toLocaleString()}</strong>
                            <span className="pb-sub">
                              {myBest.accuracy}% · {myBest.maxCombo}x
                            </span>
                          </div>
                        ) : (
                          <span className="pb-empty">Unplayed</span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state">Select a track</div>
        )}
      </aside>
    </div>
  );
};
