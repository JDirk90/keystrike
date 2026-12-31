import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderSync,
  GraduationCap,
  Headphones,
  Play,
  Plus,
  Search,
  Settings2,
  Star,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  DuetConfig,
  GameMode,
  HandMode,
  HighScoreEntry,
  InstrumentId,
  PlayDifficulty,
  PlayerProfile,
  SongData,
} from '../types';
import { formatDuration } from '../engine/musicUtils';
import { loadFoldedSections, saveFoldedSections } from '../storage/db';
import { getSongSections, type PracticeSection } from '../engine/sections';
import { applyHandReach } from '../engine/handReach';
import {
  analyzeSongIntensity,
  buildDifficultyNotes,
  PLAY_DIFFICULTY_INFO,
  TIER_NAMES,
} from '../engine/difficultyEngine';
import {
  INSTRUMENT_GROUPS,
  INSTRUMENT_LIST,
  INSTRUMENTS,
  suggestAutoInstrument,
} from '../engine/instruments';
import { ALL_PACK_NAMES, displayArtist, getPackMeta } from '../engine/wishlistPacks';

interface LibraryViewProps {
  songs: SongData[];
  scores: HighScoreEntry[];
  profiles: PlayerProfile[];
  activeProfileId: string;
  isAdmin: boolean;
  groupBy: 'favorites' | 'tier' | 'pack';
  selectedId: string | null;
  onSelectSong: (id: string | null) => void;
  favoriteIds: string[];
  onToggleFavorite: (songId: string) => void;
  playDifficulty: PlayDifficulty;
  handMode?: HandMode;
  onChangeHandMode?: (hm: HandMode) => void;
  duet?: DuetConfig | null;
  onChangeDuetDifficulty?: (side: 'left' | 'right', diff: PlayDifficulty) => void;
  instrumentOverrides: Record<string, InstrumentId>;
  onChangeSongInstrument: (songId: string, instrument: InstrumentId | 'auto') => void;
  toast: { ok: boolean; text: string } | null;
  onDismissToast: () => void;
  onChangePlayDifficulty: (diff: PlayDifficulty) => void;
  /** section: practise just that section (loops, never scored) */
  onPlaySong: (song: SongData, mode: GameMode, section?: PracticeSection | null) => void;
  onOpenPractice: () => void;
  onDropFiles: (files: FileList) => void;
  onTriggerImport: () => void;
  onSyncPc?: () => void;
  syncingPc?: boolean;
  onUpdateSong: (song: SongData) => void;
  onDeleteSong: (id: string) => void;
  onClearImportedSongs: () => void;
}

const DIFFICULTIES: PlayDifficulty[] = ['easy', 'medium', 'hard', 'expert'];

/** Hands a pack colour to the stylesheet, which keeps it visible in both themes (see "pack-tint" in index.css). */
const packColorVar = (color: string) => ({ '--pack-color': color }) as React.CSSProperties;

/** A–Z the way people expect: ignores case and a leading "The", "A" or "An"; numbers in order. */
const sortKey = (text: string) => text.trim().replace(/^(the|a|an)\s+/i, '');
const compareAZ = (a: string, b: string) =>
  sortKey(a).localeCompare(sortKey(b), undefined, { sensitivity: 'base', numeric: true });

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
  favoriteIds,
  onToggleFavorite,
  playDifficulty,
  handMode = 'both',
  onChangeHandMode,
  duet,
  onChangeDuetDifficulty,
  instrumentOverrides,
  onChangeSongInstrument,
  toast,
  onDismissToast,
  onChangePlayDifficulty,
  onPlaySong,
  onOpenPractice,
  onDropFiles,
  onTriggerImport,
  onSyncPc,
  syncingPc,
  onUpdateSong,
  onDeleteSong,
  onClearImportedSongs,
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
        displayArtist(s).toLowerCase().includes(q) ||
        (s.pack || '').toLowerCase().includes(q)
      );
    });
  }, [songs, searchQuery]);

  // Clear selection only if the currently selected song disappeared from the filtered list
  useEffect(() => {
    if (selectedId !== null && !filteredSongs.some((s) => s.id === selectedId)) {
      onSelectSong(null);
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
    () => (selectedId ? filteredSongs.find((s) => s.id === selectedId) ?? null : null),
    [filteredSongs, selectedId]
  );

  // Up to 3 most recently played songs for the active player (for the "Jump Back In" panel)
  const recentSongs = useMemo(() => {
    const songById = new Map(songs.map((s) => [s.id, s]));
    const mine = scores
      .filter((sc) => sc.profileId === activeProfileId)
      .sort((a, b) => b.date - a.date);
    const seen = new Set<string>();
    const out: SongData[] = [];
    for (const sc of mine) {
      if (seen.has(sc.songId)) continue;
      const found = songById.get(sc.songId);
      if (found) {
        seen.add(sc.songId);
        out.push(found);
        if (out.length >= 3) break;
      }
    }
    return out;
  }, [scores, songs, activeProfileId]);

  // Active player's personal best per song (segregated: Solo scores in Solo, Duet pair scores in Duet)
  const myBestBySong = useMemo(() => {
    const map = new Map<string, HighScoreEntry>();
    for (const sc of scores) {
      if (duet) {
        if (!sc.isDuet) continue;
        const samePair =
          (sc.profileId === duet.leftProfileId && sc.duetRightProfileId === duet.rightProfileId) ||
          (sc.profileId === duet.rightProfileId && sc.duetRightProfileId === duet.leftProfileId);
        if (!samePair) continue;
      } else {
        if (sc.isDuet) continue;
        if (sc.profileId !== activeProfileId) continue;
      }
      if (!map.has(sc.songId)) map.set(sc.songId, sc);
    }
    return map;
  }, [scores, activeProfileId, duet]);

  // Group 1: By Intensity Tier (1..10). Inside a tier, easiest to hardest by the song's hidden
  // difficulty score (the same score the tiers are cut from), then A–Z for ties. The pack still
  // shows as each song's emoji.
  const tierGroups = useMemo(() => {
    const scoreOf = new Map<string, number>();
    for (const s of filteredSongs) {
      scoreOf.set(s.id, s.intensityMetrics?.rawScore ?? analyzeSongIntensity(s.notes, s.duration).rawScore);
    }
    const byTier = new Map<number, SongData[]>();
    for (const s of filteredSongs) {
      const t = getTier(s);
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t)!.push(s);
    }
    return Array.from(byTier.keys())
      .sort((a, b) => a - b)
      .map((tier) => {
        const songs = byTier
          .get(tier)!
          .sort(
            (a, b) =>
              (scoreOf.get(a.id) ?? 0) - (scoreOf.get(b.id) ?? 0) || compareAZ(a.title, b.title)
          );
        return { tier, count: songs.length, songs };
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

    // Packs A–Z, with the Custom Songs catch-all last; inside a pack: easiest tier first, then A–Z
    const isCustom = (name: string) => name === 'Custom Songs';
    return Array.from(byPack.entries())
      .sort(([a], [b]) => Number(isCustom(a)) - Number(isCustom(b)) || compareAZ(a, b))
      .map(([packName, list]) => ({
        packName,
        songs: list.sort((a, b) => getTier(a) - getTier(b) || compareAZ(a.title, b.title)),
      }));
  }, [filteredSongs]);

  // Pack list for the song settings: built-in packs plus every pack already in the library
  // (e.g. a "Freezepop" folder pack), A–Z with Custom Songs last
  const packChoices = useMemo(() => {
    const names = new Set([...ALL_PACK_NAMES, ...songs.map((s) => s.pack || 'Custom Songs')]);
    const isCustom = (n: string) => n === 'Custom Songs';
    return [...names].sort((a, b) => Number(isCustom(a)) - Number(isCustom(b)) || compareAZ(a, b));
  }, [songs]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const [favSort, setFavSort] = useState<'az' | 'pack' | 'tier'>(() => {
    try {
      const saved = localStorage.getItem('keystrike-fav-sort-v1');
      if (saved === 'az' || saved === 'pack' || saved === 'tier') return saved;
    } catch {
      // ignore storage errors
    }
    return 'az';
  });

  const handleChangeFavSort = (next: 'az' | 'pack' | 'tier') => {
    setFavSort(next);
    try {
      localStorage.setItem('keystrike-fav-sort-v1', next);
    } catch {
      // ignore storage errors
    }
  };

  const favoriteSongs = useMemo(
    () =>
      filteredSongs
        .filter((s) => favoriteSet.has(s.id))
        .sort((a, b) => compareAZ(a.title, b.title)),
    [filteredSongs, favoriteSet]
  );

  const favoriteTierGroups = useMemo(() => {
    const scoreOf = new Map<string, number>();
    for (const s of favoriteSongs) {
      scoreOf.set(s.id, s.intensityMetrics?.rawScore ?? analyzeSongIntensity(s.notes, s.duration).rawScore);
    }
    const byTier = new Map<number, SongData[]>();
    for (const s of favoriteSongs) {
      const t = getTier(s);
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t)!.push(s);
    }
    return Array.from(byTier.keys())
      .sort((a, b) => a - b)
      .map((tier) => {
        const list = byTier
          .get(tier)!
          .sort(
            (a, b) =>
              (scoreOf.get(a.id) ?? 0) - (scoreOf.get(b.id) ?? 0) || compareAZ(a.title, b.title)
          );
        return { tier, count: list.length, songs: list };
      });
  }, [favoriteSongs]);

  const favoritePackGroups = useMemo(() => {
    const byPack = new Map<string, SongData[]>();
    for (const s of favoriteSongs) {
      const pack = s.pack || 'Custom Songs';
      if (!byPack.has(pack)) byPack.set(pack, []);
      byPack.get(pack)!.push(s);
    }
    const isCustom = (name: string) => name === 'Custom Songs';
    return Array.from(byPack.entries())
      .sort(([a], [b]) => Number(isCustom(a)) - Number(isCustom(b)) || compareAZ(a, b))
      .map(([packName, list]) => ({
        packName,
        songs: list.sort((a, b) => getTier(a) - getTier(b) || compareAZ(a.title, b.title)),
      }));
  }, [favoriteSongs]);

  // ---- Folding sections (tap a tier/pack header; Fold all / Unfold all buttons) ----
  const [folded, setFolded] = useState<Set<string>>(() => loadFoldedSections());
  const searching = searchQuery.trim().length > 0;
  const sectionKeys = useMemo(
    () =>
      groupBy === 'tier'
        ? tierGroups.map((g) => `tier:${g.tier}`)
        : groupBy === 'pack'
          ? packGroups.map((g) => `pack:${g.packName}`)
          : favSort === 'tier'
            ? favoriteTierGroups.map((g) => `fav-tier:${g.tier}`)
            : favSort === 'pack'
              ? favoritePackGroups.map((g) => `fav-pack:${g.packName}`)
              : [],
    [groupBy, tierGroups, packGroups, favSort, favoriteTierGroups, favoritePackGroups]
  );
  const updateFolded = (change: (next: Set<string>) => void) => {
    const next = new Set(folded);
    change(next);
    setFolded(next);
    saveFoldedSections(next);
  };
  // While searching, every section stays open so no match is hidden
  const isFolded = (key: string) => !searching && folded.has(key);
  const toggleFold = (key: string) =>
    updateFolded((next) => (next.has(key) ? next.delete(key) : next.add(key)));
  const foldAll = () => updateFolded((next) => sectionKeys.forEach((k) => next.add(k)));
  const unfoldAll = () => updateFolded((next) => sectionKeys.forEach((k) => next.delete(k)));
  const allFolded = sectionKeys.length > 0 && sectionKeys.every((k) => folded.has(k));
  const noneFolded = sectionKeys.every((k) => !folded.has(k));

  const renderRibbonProps = (key: string) => ({
    role: 'button' as const,
    tabIndex: 0,
    'aria-expanded': !isFolded(key),
    onClick: () => !searching && toggleFold(key),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!searching && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        toggleFold(key);
      }
    },
  });

  const renderSongRow = (song: SongData, showTierChip: boolean, showPackAccent = false) => {
    const isSelected = selectedSong?.id === song.id;
    const best = myBestBySong.get(song.id);
    const tier = getTier(song);
    const packMeta = showPackAccent ? getPackMeta(song.pack || 'Custom Songs') : null;

    return (
      <button
        key={song.id}
        ref={isSelected ? selectedRowRef : undefined}
        className={`song-row ${isSelected ? 'selected' : packMeta ? 'pack-accent' : ''}`}
        style={!isSelected && packMeta ? packColorVar(packMeta.color) : undefined}
        onClick={() => {
          onSelectSong(song.id);
          setShowOptions(false);
        }}
        onDoubleClick={() => onPlaySong(song, 'arcade')}
      >
        <div className="song-row-main">
          <span className="song-row-title">{song.title}</span>
          <span className="song-row-artist">
            {packMeta ? `${packMeta.icon} ${displayArtist(song)}` : displayArtist(song)}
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

  // Practice sections for the selected song; the choice resets when another song is picked
  const selectedSections = useMemo(
    () => (selectedSong ? getSongSections(selectedSong) : []),
    [selectedSong]
  );
  const [sectionIdx, setSectionIdx] = useState<number | null>(null);
  useEffect(() => setSectionIdx(null), [selectedSong?.id]);
  const chosenSection: PracticeSection | null =
    sectionIdx !== null && selectedSections[sectionIdx]
      ? { ...selectedSections[sectionIdx], index: sectionIdx }
      : null;

  // "N notes": the notes this player will actually play: the chosen difficulty's chart, with the
  // hand reach rules (✋ Little Hands trims some wide chords), inside the chosen section if any
  const sectionStart = chosenSection?.start;
  const sectionEnd = chosenSection?.end;
  const playableNoteCount = useMemo(() => {
    if (!selectedSong) return 0;
    const littleHands = Boolean(profileMap.get(activeProfileId)?.littleHands);
    const chart = applyHandReach(
      buildDifficultyNotes(selectedSong.notes, playDifficulty, selectedSong.intensityTier ?? 5),
      littleHands
    );
    return chart.filter(
      (n) =>
        !n.backingOnly &&
        (duet || handMode === 'both' || n.hand === handMode) &&
        (sectionStart === undefined ||
          (n.time >= sectionStart - 0.01 && n.time < (sectionEnd ?? Infinity) - 0.001))
    ).length;
  }, [selectedSong, playDifficulty, handMode, duet, profileMap, activeProfileId, sectionStart, sectionEnd]);
  const selectedScores = useMemo(
    () =>
      selectedSong
        ? scores
            .filter((sc) => sc.songId === selectedSong.id && Boolean(sc.isDuet) === Boolean(duet))
            .slice(0, 4)
        : [],
    [scores, selectedSong, duet]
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
            {groupBy === 'favorites' ? favoriteSongs.length : filteredSongs.length}
          </span>

          <div className="admin-mini-tools">
            <button
              className="icon-btn small"
              title="Fold all"
              aria-label="Fold all sections"
              onClick={foldAll}
              disabled={searching || allFolded}
            >
              <ChevronsDownUp size={15} />
            </button>
            <button
              className="icon-btn small"
              title="Unfold all"
              aria-label="Unfold all sections"
              onClick={unfoldAll}
              disabled={searching || noneFolded}
            >
              <ChevronsUpDown size={15} />
            </button>
          </div>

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

        {groupBy === 'favorites' && favoriteIds.length > 0 && (
          <div className="fav-sort-bar">
            <span className="fav-sort-label">Sort</span>
            <div className="segmented-control fav-sort-seg">
              {(
                [
                  { id: 'az', label: 'A–Z' },
                  { id: 'pack', label: 'Pack' },
                  { id: 'tier', label: 'Tier' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={favSort === opt.id ? 'active' : ''}
                  onClick={() => handleChangeFavSort(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={`setlist-scroll ${dragging ? 'drag-active' : ''}`}>
          {groupBy === 'favorites' ? (
            favoriteSongs.length === 0 ? (
              <div className="empty-state fav-empty-state">
                <Star size={26} />
                <span>
                  {searching ? 'No favorites match' : 'No favorites yet — tap ★ on any song'}
                </span>
              </div>
            ) : favSort === 'az' ? (
              <div className="pack-group">
                {favoriteSongs.map((s) => renderSongRow(s, true, true))}
              </div>
            ) : favSort === 'tier' ? (
              favoriteTierGroups.map(({ tier, count, songs: allTierSongs }) => {
                const beaten = allTierSongs.filter((s) => myBestBySong.has(s.id)).length;
                const cleared = beaten > 0 && beaten === count;
                const foldKey = `fav-tier:${tier}`;
                const shut = isFolded(foldKey);
                return (
                  <section key={tier} className={`tier-block ${shut ? 'folded' : ''}`}>
                    <div className="tier-ribbon foldable" {...renderRibbonProps(foldKey)}>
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
                      {!searching && <ChevronDown size={18} className="fold-chevron" />}
                    </div>
                    {!shut && (
                      <div className="pack-group">
                        {allTierSongs.map((s) => renderSongRow(s, false, true))}
                      </div>
                    )}
                  </section>
                );
              })
            ) : (
              favoritePackGroups.map(({ packName, songs: packSongs }) => {
                const meta = getPackMeta(packName);
                const beaten = packSongs.filter((s) => myBestBySong.has(s.id)).length;
                const cleared = beaten > 0 && beaten === packSongs.length;
                const foldKey = `fav-pack:${packName}`;
                const shut = isFolded(foldKey);
                return (
                  <section key={packName} className={`tier-block ${shut ? 'folded' : ''}`}>
                    <div className="tier-ribbon foldable" {...renderRibbonProps(foldKey)}>
                      <span className="pack-stripe pack-tint-bg" style={{ ...packColorVar(meta.color), width: 22, height: 6 }} />
                      <h2 className="tier-title">
                        {meta.icon} {meta.name}
                      </h2>
                      <span className={`tier-count ${cleared ? 'cleared' : ''}`}>
                        {cleared && <Star size={12} fill="currentColor" />}
                        {beaten > 0 ? `${beaten} / ${packSongs.length}` : packSongs.length}
                      </span>
                      {!searching && <ChevronDown size={18} className="fold-chevron" />}
                    </div>
                    {!shut && (
                      <div className="pack-group">
                        {packSongs.map((s) => renderSongRow(s, true))}
                      </div>
                    )}
                  </section>
                );
              })
            )
          ) : filteredSongs.length === 0 ? (
            <div className="empty-state">No tracks match</div>
          ) : groupBy === 'tier' ? (
            tierGroups.map(({ tier, count, songs: allTierSongs }) => {
              const beaten = allTierSongs.filter((s) => myBestBySong.has(s.id)).length;
              const cleared = beaten > 0 && beaten === count;
              const foldKey = `tier:${tier}`;
              const shut = isFolded(foldKey);
              return (
                <section key={tier} className={`tier-block ${shut ? 'folded' : ''}`}>
                  <div className="tier-ribbon foldable" {...renderRibbonProps(foldKey)}>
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
                    {!searching && <ChevronDown size={18} className="fold-chevron" />}
                  </div>

                  {!shut && (
                    <div className="pack-group">
                      {allTierSongs.map((s) => renderSongRow(s, false, true))}
                    </div>
                  )}
                </section>
              );
            })
          ) : (
            packGroups.map(({ packName, songs: packSongs }) => {
              const meta = getPackMeta(packName);
              const beaten = packSongs.filter((s) => myBestBySong.has(s.id)).length;
              const cleared = beaten > 0 && beaten === packSongs.length;
              const foldKey = `pack:${packName}`;
              const shut = isFolded(foldKey);
              return (
                <section key={packName} className={`tier-block ${shut ? 'folded' : ''}`}>
                  <div className="tier-ribbon foldable" {...renderRibbonProps(foldKey)}>
                    <span className="pack-stripe pack-tint-bg" style={{ ...packColorVar(meta.color), width: 22, height: 6 }} />
                    <h2 className="tier-title">
                      {meta.icon} {meta.name}
                    </h2>
                    <span className={`tier-count ${cleared ? 'cleared' : ''}`}>
                      {cleared && <Star size={12} fill="currentColor" />}
                      {beaten > 0 ? `${beaten} / ${packSongs.length}` : packSongs.length}
                    </span>
                    {!searching && <ChevronDown size={18} className="fold-chevron" />}
                  </div>
                  {!shut && (
                    <div className="pack-group">
                      {packSongs.map((s) => renderSongRow(s, true))}
                    </div>
                  )}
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
                className="spotlight-slash-bg pack-tint-bg"
                style={packColorVar(selectedPackMeta.color)}
              />
              <div className="spotlight-watermark">{selectedPackMeta.icon}</div>

              <div className="spotlight-hero-top">
                <div className="spotlight-hero-pack">
                  <div className="spotlight-pack-tag">
                    <span>
                      {selectedPackMeta.icon} {selectedPackMeta.name}
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      className={`icon-btn small hero-settings-btn ${showOptions ? 'active' : ''}`}
                      onClick={() => setShowOptions((v) => !v)}
                      title="Track Settings"
                      aria-label="Track settings"
                      aria-expanded={showOptions}
                    >
                      <Settings2 size={15} />
                    </button>
                  )}
                </div>
                <div className="spotlight-hero-right">
                  <span className="spotlight-meta-pill">
                    {formatDuration(selectedSong.duration)} · {selectedSong.bpm} BPM
                  </span>
                  <button
                    type="button"
                    className={`hero-fav-btn ${favoriteSet.has(selectedSong.id) ? 'active' : ''}`}
                    onClick={() => onToggleFavorite(selectedSong.id)}
                    title={favoriteSet.has(selectedSong.id) ? 'Remove from Favorites' : 'Add to Favorites'}
                    aria-label={favoriteSet.has(selectedSong.id) ? 'Remove from Favorites' : 'Add to Favorites'}
                    aria-pressed={favoriteSet.has(selectedSong.id)}
                  >
                    <Star size={20} fill={favoriteSet.has(selectedSong.id) ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>

              <h2 className="spotlight-title">{selectedSong.title}</h2>
              <p className="spotlight-artist">{displayArtist(selectedSong)}</p>

              {/* 10-BAR INTENSITY METER */}
              <div className="intensity-meter-block hero-meter">
                <div className="meter-header">
                  <span className="meter-tier-label">
                    Tier {selectedTier} · {TIER_NAMES[selectedTier]}
                  </span>
                  <span className="meter-stats">
                    {playableNoteCount.toLocaleString()} notes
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
              {/* TRACK SETTINGS (profile 1): opened by the gear next to the pack name */}
              {isAdmin && showOptions && (
                <div className="spotlight-options">
                  {(() => {
                    const autoDef =
                      INSTRUMENTS[selectedSong.preferredInstrument ?? suggestAutoInstrument(selectedSong)];
                    return (
                      <div className="pack-editor-row">
                        <label>Song Sound</label>
                        <select
                          className="pack-select"
                          value={instrumentOverrides[selectedSong.id] ?? 'auto'}
                          onChange={(e) =>
                            onChangeSongInstrument(
                              selectedSong.id,
                              e.target.value as InstrumentId | 'auto'
                            )
                          }
                        >
                          <option value="auto">
                            Auto ({autoDef.icon} {autoDef.label})
                          </option>
                          {INSTRUMENT_GROUPS.map((grp) => (
                            <optgroup key={grp.id} label={grp.label}>
                              {INSTRUMENT_LIST.filter((inst) => inst.group === grp.id).map(
                                (inst) => (
                                  <option key={inst.id} value={inst.id}>
                                    {inst.icon} {inst.label}
                                  </option>
                                )
                              )}
                            </optgroup>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  {selectedSong.source === 'imported' && (
                    <div className="pack-editor-row">
                      <label>Pack</label>
                      <select
                        className="pack-select"
                        value={selectedSong.pack || 'Custom Songs'}
                        onChange={(e) =>
                          onUpdateSong({
                            ...selectedSong,
                            pack: e.target.value,
                            packSource: 'manual',
                          })
                        }
                      >
                        {packChoices.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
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

              {/* DIFFICULTY CARDS (Solo or Mix-and-Match Duet) */}
              {duet && onChangeDuetDifficulty ? (
                (() => {
                  const leftP = profileMap.get(duet.leftProfileId);
                  const rightP = profileMap.get(duet.rightProfileId);
                  return (
                    <div className="duet-diff-stack">
                      <div className="duet-diff-row red">
                        <div className="duet-diff-who">
                          <span className="duet-dot red" />
                          <span>{leftP?.avatar ?? '🎹'}</span>
                          <strong>{leftP?.name ?? 'Red'}</strong>
                          {leftP?.littleHands && <span title="Little Hands">✋</span>}
                        </div>
                        <div className="duet-diff-pills">
                          {DIFFICULTIES.map((d) => (
                            <button
                              key={d}
                              className={`duet-diff-btn d-${d} ${duet.leftDifficulty === d ? 'active' : ''}`}
                              onClick={() => onChangeDuetDifficulty('left', d)}
                            >
                              {PLAY_DIFFICULTY_INFO[d].label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="duet-diff-row blue">
                        <div className="duet-diff-who">
                          <span className="duet-dot blue" />
                          <span>{rightP?.avatar ?? '🎹'}</span>
                          <strong>{rightP?.name ?? 'Blue'}</strong>
                          {rightP?.littleHands && <span title="Little Hands">✋</span>}
                        </div>
                        <div className="duet-diff-pills">
                          {DIFFICULTIES.map((d) => (
                            <button
                              key={d}
                              className={`duet-diff-btn d-${d} ${duet.rightDifficulty === d ? 'active' : ''}`}
                              onClick={() => onChangeDuetDifficulty('right', d)}
                            >
                              {PLAY_DIFFICULTY_INFO[d].label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="diff-selector">
                  {DIFFICULTIES.map((d) => {
                    const subMap: Record<PlayDifficulty, string> = {
                      easy: '1 Hand · Melody',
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
              )}

              {/* REMEMBERED HAND PICKER (Solo Mode, Medium/Hard/Expert) */}
              {!duet && onChangeHandMode && playDifficulty !== 'easy' && (
                <div className="spotlight-hand-row">
                  <span className="spotlight-hand-label">Hands</span>
                  <div className="segmented-control hand-ctrl spotlight-hand-ctrl">
                    <button
                      className={handMode === 'left' ? 'active left' : ''}
                      onClick={() => onChangeHandMode('left')}
                    >
                      L Hand
                    </button>
                    <button
                      className={handMode === 'both' ? 'active' : ''}
                      onClick={() => onChangeHandMode('both')}
                    >
                      Both
                    </button>
                    <button
                      className={handMode === 'right' ? 'active right' : ''}
                      onClick={() => onChangeHandMode('right')}
                    >
                      R Hand
                    </button>
                  </div>
                </div>
              )}

              {/* PLAY / WAIT / LISTEN */}
              <div className="launch-row">
                <button
                  className="btn-play-hero"
                  onClick={() => onPlaySong(selectedSong, 'arcade', chosenSection)}
                >
                  <span>
                    <Play size={22} fill="currentColor" /> PLAY
                  </span>
                </button>
                <button
                  className="btn-wait-hero"
                  onClick={() => onPlaySong(selectedSong, 'wait', chosenSection)}
                >
                  <span>
                    <GraduationCap size={20} /> WAIT
                  </span>
                </button>
                <button
                  className="btn-listen-hero"
                  onClick={() => onPlaySong(selectedSong, 'listen', chosenSection)}
                  title="Listen / Auto-Play Demo"
                >
                  <span>
                    <Headphones size={20} /> LISTEN
                  </span>
                </button>
                {/* SECTIONS: pick one, then Play, Wait or Listen practises just that part (tap again for the whole song) */}
                {selectedSections.length > 1 && (
                  <div className="section-strip" role="group" aria-label="Practice section">
                    <span className="section-strip-label">Practice Section:</span>
                    {selectedSections.map((sec, i) => (
                      <button
                        key={i}
                        className={`section-block ${sectionIdx === i ? 'active' : ''}`}
                        style={{ flexGrow: sec.end - sec.start }}
                        aria-pressed={sectionIdx === i}
                        aria-label={`Section ${i + 1}`}
                        onClick={() => setSectionIdx((cur) => (cur === i ? null : i))}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2-COLUMN BOTTOM DECK: TOP SCORES + PERSONAL BEST */}
              <div className="spotlight-bottom-deck">
                {/* LEFT: LEADERBOARD (segregated: Duet Top Scores in Duet Mode, Solo Top Scores in Solo) */}
                <div className="spotlight-lb">
                  <div className="spotlight-section-head">
                    <span>{duet ? 'Duet Top Scores' : 'Top Scores'}</span>
                  </div>

                  {selectedScores.length === 0 ? (
                    <div className="lb-empty-card">
                      {duet ? 'No duet scores yet' : 'No scores yet'}
                    </div>
                  ) : (
                    selectedScores.map((sc, i) => {
                      const p = profileMap.get(sc.profileId);
                      const p2 = sc.duetRightProfileId ? profileMap.get(sc.duetRightProfileId) : undefined;
                      return (
                        <div key={sc.id} className="lb-row">
                          <span className="lb-rank">#{i + 1}</span>
                          <span className="lb-name">
                            {sc.isDuet ? (
                              <>
                                {p?.avatar ?? '🎹'} {p?.name ?? 'Red'} &amp; {p2?.avatar ?? '🎹'} {p2?.name ?? 'Blue'}
                              </>
                            ) : (
                              <>
                                {p?.avatar ?? '🎹'} {p?.name ?? 'Player'}
                                {sc.littleHands && <span title="Little Hands"> ✋</span>}
                                {sc.playDifficulty && (
                                  <em className={`mini-diff-tag d-${sc.playDifficulty}`}>
                                    {PLAY_DIFFICULTY_INFO[sc.playDifficulty].short}
                                  </em>
                                )}
                              </>
                            )}
                          </span>
                          <span className="lb-acc">{sc.accuracy}%</span>
                          <span className="lb-score">{sc.score.toLocaleString()}</span>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* RIGHT: YOUR BEST (or DUET BEST) */}
                <div className="spotlight-side-col">
                  {(() => {
                    const myBest = myBestBySong.get(selectedSong.id);
                    const activeProf = profileMap.get(activeProfileId);
                    const leftP = duet ? profileMap.get(duet.leftProfileId) : undefined;
                    const rightP = duet ? profileMap.get(duet.rightProfileId) : undefined;
                    return (
                      <div className="spotlight-card personal-best-card">
                        <div className="spotlight-section-head">
                          <span>
                            {duet
                              ? `${leftP?.avatar ?? '🎹'}${rightP?.avatar ?? '🎹'} Duet Best`
                              : activeProf
                                ? `${activeProf.avatar} Your Best`
                                : 'Your Best'}
                          </span>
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
          <div className="jump-back-panel">
            {(() => {
              const activeProf = profileMap.get(activeProfileId);
              return (
                <div className="jump-back-header">
                  {activeProf && (
                    <span className="jump-back-avatar" style={{ background: activeProf.color }}>
                      {activeProf.avatar}
                    </span>
                  )}
                  <div>
                    <h2 className="jump-back-title">
                      {activeProf ? `Hi, ${activeProf.name}` : 'Ready to Play'}
                    </h2>
                    <p className="jump-back-sub">Pick a song on the left</p>
                  </div>
                </div>
              );
            })()}

            {recentSongs.length > 0 && (
              <div className="jump-back-section">
                <span className="spotlight-section-head">Jump Back In</span>
                <div className="jump-back-list">
                  {recentSongs.map((song) => {
                    const packMeta = getPackMeta(song.pack || 'Custom Songs');
                    const best = myBestBySong.get(song.id);
                    return (
                      <button
                        key={song.id}
                        className="jump-back-card"
                        style={packColorVar(packMeta.color)}
                        onClick={() => onSelectSong(song.id)}
                      >
                        <span className="jump-back-icon">{packMeta.icon}</span>
                        <div className="jump-back-meta">
                          <strong>{song.title}</strong>
                          <span>{displayArtist(song)}</span>
                        </div>
                        {best && (
                          <span className="row-stars">
                            {Array.from({ length: best.stars }).map((_, i) => (
                              <Star key={i} size={13} fill="currentColor" />
                            ))}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button className="btn-secondary jump-back-practice" onClick={onOpenPractice}>
              <Target size={16} /> Practice Warmups
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
