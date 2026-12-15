import type { InstrumentId, SongData } from '../types';

export interface InstrumentDef {
  id: InstrumentId;
  label: string;
  icon: string;
  /** Roland FP-30X / FRP-NUVOLA-GX MIDI Bank Select & 0-indexed Program Change */
  roland: {
    msb: number;
    lsb: number;
    pc: number; // 0..127 (MIDI wire byte; 1 less than 1..128 manual charts)
  };
}

export const INSTRUMENTS: Record<InstrumentId, InstrumentDef> = {
  piano: {
    id: 'piano',
    label: 'Grand Piano',
    icon: '🎹',
    roland: { msb: 0, lsb: 68, pc: 0 }, // Concert Piano
  },
  epiano: {
    id: 'epiano',
    label: 'Electric Piano',
    icon: '✨',
    roland: { msb: 0, lsb: 68, pc: 4 }, // E.Piano 1 (Rhodes)
  },
  musicbox: {
    id: 'musicbox',
    label: 'Music Box',
    icon: '🎐',
    roland: { msb: 121, lsb: 0, pc: 10 }, // GM2 Music Box
  },
  harpsichord: {
    id: 'harpsichord',
    label: 'Harpsichord',
    icon: '🎻',
    roland: { msb: 0, lsb: 67, pc: 6 }, // Harpsichord
  },
  organ: {
    id: 'organ',
    label: 'Pipe Organ',
    icon: '⛪',
    roland: { msb: 0, lsb: 67, pc: 19 }, // Church / Pipe Organ
  },
  strings: {
    id: 'strings',
    label: 'Strings',
    icon: '🎼',
    roland: { msb: 121, lsb: 0, pc: 48 }, // String Ensemble 1
  },
  chiptune: {
    id: 'chiptune',
    label: '8-Bit / Synth',
    icon: '👾',
    roland: { msb: 121, lsb: 0, pc: 80 }, // GM2 Square Lead
  },
};

export const INSTRUMENT_LIST: InstrumentDef[] = Object.values(INSTRUMENTS);

/**
 * Picks a fitting default instrument for any song when set to "Auto".
 * Keeps Grand Piano as the reliable default, while giving iconic thematic
 * picks (Organ for Phantom/Halloween, Music Box for Lullabies, 8-Bit for Mario, etc.).
 */
export function suggestAutoInstrument(song: Pick<SongData, 'title' | 'pack'>): InstrumentId {
  const title = (song.title || '').toLowerCase();
  const pack = (song.pack || '').toLowerCase();

  // Pipe Organ picks
  if (
    title.includes('phantom') ||
    title.includes('halloween') ||
    title.includes("jack's lament") ||
    title.includes('sandy claws') ||
    title.includes('ganondorf')
  ) {
    return 'organ';
  }

  // Music Box / Celesta picks
  if (
    title.includes('lullaby') ||
    title.includes('fairy fountain') ||
    title.includes('aerith') ||
    title.includes('silent night') ||
    title.includes('married life') ||
    title.includes("sally's song") ||
    title.includes('minuet of forest') ||
    title.includes('song of time')
  ) {
    return 'musicbox';
  }

  // Harpsichord picks
  if (title.includes('minuet in g') || title.includes('bach')) {
    return 'harpsichord';
  }

  // 8-Bit / Synth picks
  if (
    pack.includes('super mario') ||
    title.includes('chrono trigger') ||
    title.includes("frog's theme") ||
    title.includes('lost woods')
  ) {
    return 'chiptune';
  }

  // Strings picks
  if (
    title.includes('one-winged') ||
    title.includes('one winged') ||
    title.includes('corridors of time') ||
    title.includes('to far away times') ||
    title.includes('wind can be still')
  ) {
    return 'strings';
  }

  // Electric Piano picks
  if (
    pack === 'abba' ||
    pack === 'stardew valley' ||
    title.includes('friend in me') ||
    title.includes("didn't have you")
  ) {
    return 'epiano';
  }

  return 'piano';
}

export function resolveSongInstrument(
  song: Pick<SongData, 'id' | 'title' | 'pack' | 'preferredInstrument'>,
  overrides: Record<string, InstrumentId>
): InstrumentId {
  return overrides[song.id] ?? song.preferredInstrument ?? suggestAutoInstrument(song);
}
