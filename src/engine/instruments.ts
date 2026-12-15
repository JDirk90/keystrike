import type { InstrumentId, SongData } from '../types';

export type InstrumentGroup = 'keys' | 'band' | 'voices' | 'silly';

export const INSTRUMENT_GROUPS: { id: InstrumentGroup; label: string }[] = [
  { id: 'keys', label: 'Pianos & Keys' },
  { id: 'band', label: 'Band & Orchestra' },
  { id: 'voices', label: 'Voices' },
  { id: 'silly', label: 'Silly' },
];

export interface InstrumentDef {
  id: InstrumentId;
  label: string;
  icon: string;
  group: InstrumentGroup;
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
    group: 'keys',
    roland: { msb: 0, lsb: 68, pc: 0 }, // Concert Piano
  },
  epiano: {
    id: 'epiano',
    label: 'Electric Piano',
    icon: '✨',
    group: 'keys',
    roland: { msb: 0, lsb: 68, pc: 4 }, // E.Piano 1 (Rhodes)
  },
  musicbox: {
    id: 'musicbox',
    label: 'Music Box',
    icon: '🎐',
    group: 'keys',
    roland: { msb: 121, lsb: 0, pc: 10 }, // GM2 Music Box
  },
  harpsichord: {
    id: 'harpsichord',
    label: 'Harpsichord',
    icon: '🎻',
    group: 'keys',
    roland: { msb: 0, lsb: 67, pc: 6 }, // Harpsichord
  },
  organ: {
    id: 'organ',
    label: 'Pipe Organ',
    icon: '⛪',
    group: 'keys',
    roland: { msb: 0, lsb: 67, pc: 19 }, // Church / Pipe Organ
  },
  strings: {
    id: 'strings',
    label: 'Strings',
    icon: '🎼',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 48 }, // String Ensemble 1
  },
  chiptune: {
    id: 'chiptune',
    label: '8-Bit / Synth',
    icon: '👾',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 80 }, // GM2 Square Lead
  },

  // ---- Band & Orchestra (GM2 set: MSB 121; manual charts print PC one higher) ----
  trumpet: {
    id: 'trumpet',
    label: 'Trumpet',
    icon: '🎺',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 56 }, // GM2 Trumpet
  },
  tuba: {
    id: 'tuba',
    label: 'Tuba',
    icon: '📯',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 58 }, // GM2 Tuba
  },
  accordion: {
    id: 'accordion',
    label: 'Accordion',
    icon: '🪗',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 21 }, // GM2 Accordion 1
  },
  banjo: {
    id: 'banjo',
    label: 'Banjo',
    icon: '🪕',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 105 }, // GM2 Banjo
  },
  xylophone: {
    id: 'xylophone',
    label: 'Xylophone',
    icon: '🥁',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 13 }, // GM2 Xylophone
  },
  kalimba: {
    id: 'kalimba',
    label: 'Kalimba',
    icon: '🎵',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 108 }, // GM2 Kalimba
  },
  steeldrums: {
    id: 'steeldrums',
    label: 'Steel Drums',
    icon: '🏝️',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 114 }, // GM2 Steel Drums
  },
  ocarina: {
    id: 'ocarina',
    label: 'Ocarina',
    icon: '🌬️',
    group: 'band',
    roland: { msb: 121, lsb: 0, pc: 79 }, // GM2 Ocarina
  },

  // ---- Voices ----
  choir: {
    id: 'choir',
    label: 'Choir "Aah"',
    icon: '👼',
    group: 'voices',
    roland: { msb: 121, lsb: 0, pc: 52 }, // GM2 Choir 1 (Choir Aahs)
  },
  humming: {
    id: 'humming',
    label: 'Humming "Mmm"',
    icon: '😌',
    group: 'voices',
    roland: { msb: 121, lsb: 1, pc: 53 }, // GM2 Humming
  },
  scat: {
    id: 'scat',
    label: 'Jazz Scat "La La"',
    icon: '🎤',
    group: 'voices',
    roland: { msb: 0, lsb: 65, pc: 54 }, // Roland piano tone "Jazz Scat"
  },

  // ---- Silly (GM2 sound effects are pitched, so they follow the keys) ----
  dog: {
    id: 'dog',
    label: 'Woof Woof',
    icon: '🐶',
    group: 'silly',
    roland: { msb: 121, lsb: 1, pc: 123 }, // GM2 Dog
  },
  bird: {
    id: 'bird',
    label: 'Tweety Birds',
    icon: '🐦',
    group: 'silly',
    roland: { msb: 121, lsb: 0, pc: 123 }, // GM2 Bird 1
  },
  laughing: {
    id: 'laughing',
    label: 'Ha-Ha Laughs',
    icon: '😂',
    group: 'silly',
    roland: { msb: 121, lsb: 1, pc: 126 }, // GM2 Laughing
  },
  bottle: {
    id: 'bottle',
    label: 'Bottle Blow',
    icon: '🍾',
    group: 'silly',
    roland: { msb: 121, lsb: 0, pc: 76 }, // GM2 Bottle Blow
  },
  orchhit: {
    id: 'orchhit',
    label: 'Orchestra Hit',
    icon: '💥',
    group: 'silly',
    roland: { msb: 121, lsb: 0, pc: 55 }, // GM2 Orchestra Hit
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

/** What a song will actually sound like for a player: their Sound-menu pick, else the song's own sound. */
export function resolvePlayerInstrument(
  song: Pick<SongData, 'id' | 'title' | 'pack' | 'preferredInstrument'>,
  overrides: Record<string, InstrumentId>,
  playerChoice: InstrumentId | undefined
): InstrumentId {
  if (playerChoice && INSTRUMENTS[playerChoice]) return playerChoice;
  return resolveSongInstrument(song, overrides);
}

export function resolveSongInstrument(
  song: Pick<SongData, 'id' | 'title' | 'pack' | 'preferredInstrument'>,
  overrides: Record<string, InstrumentId>
): InstrumentId {
  return overrides[song.id] ?? song.preferredInstrument ?? suggestAutoInstrument(song);
}
