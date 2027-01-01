import type { InstrumentId, SongData } from '../types';

export interface ThemePackMeta {
  name: string;
  icon: string;
  color: string;
  defaultArtist?: string;
  instrument?: InstrumentId;
  keywords: string[];
}

export const THEME_PACKS: ThemePackMeta[] = [
  {
    name: 'Kids Songs 1',
    icon: '🐑',
    color: '#34d399',
    defaultArtist: 'Traditional',
    keywords: ['mary had a little lamb', 'london bridge', 'frere jacques', 'frère jacques', 'hot cross buns', 'row row row'],
  },
  {
    name: 'Kids Songs 2',
    icon: '🌟',
    color: '#22d3ee',
    defaultArtist: 'Traditional',
    keywords: ['itsy bitsy', 'twinkle twinkle', 'old macdonald', 'baa baa black sheep', 'ode to joy'],
  },
  {
    name: 'Christmas',
    icon: '🎄',
    color: '#ef4444',
    defaultArtist: 'Holiday Classic',
    keywords: ['silent night', 'jingle bells', 'deck the halls', 'merry christmas', 'joy to the world', 'carol of the bells'],
  },
  {
    name: 'Glass Apiary',
    icon: '🐝',
    color: '#ca8a04',
    defaultArtist: 'Glass Apiary',
    keywords: ['glass apiary', 'finis mundi', 'ant queen', 'from above', 'oriole', 'heavy burden', 'toad', 'own the road', 'hornet'],
  },
  {
    name: 'Zelda: Ocarina Songs',
    icon: '🎶',
    color: '#10b981',
    defaultArtist: 'Koji Kondo (Ocarina of Time)',
    keywords: ['minuet of forest', 'song of time', 'song of storms', "zelda's lullaby", 'zeldas lullaby', "epona's song", 'eponas song', 'ocarina'],
  },
  {
    name: 'Zelda: Across Hyrule',
    icon: '🛡️',
    color: '#059669',
    defaultArtist: 'Koji Kondo (The Legend of Zelda)',
    keywords: ['kakariko', 'lost woods', 'saria', 'gerudo valley', 'great fairy', 'fairy fountain', 'ganondorf', 'hyrule', 'zelda'],
  },
  {
    name: 'Stardew Valley',
    icon: '🌾',
    color: '#84cc16',
    defaultArtist: 'ConcernedApe (Stardew Valley)',
    keywords: ['pelican town', 'wind can be still', 'stardew', 'big world outside', 'stardrop saloon', 'stardew overture'],
  },
  {
    name: 'Super Mario',
    icon: '🍄',
    color: '#f97316',
    defaultArtist: 'Koji Kondo (Super Mario)',
    keywords: ['mario', 'smb', 'smw', 'delfino plaza', 'bob-omb', 'bob omb', 'dire dire docks', 'secret course', 'super mario'],
  },
  {
    name: 'Chrono Trigger',
    icon: '⏳',
    color: '#6366f1',
    defaultArtist: 'Yasunori Mitsuda (Chrono Trigger)',
    keywords: ['wind scene', '600 ad', 'corridors of time', 'to far away times', "frog's theme", 'frogs theme', 'chrono trigger'],
  },
  {
    name: 'Final Fantasy VII',
    icon: '⚔️',
    color: '#0ea5e9',
    defaultArtist: 'Nobuo Uematsu (Final Fantasy VII)',
    keywords: ['aerith', 'aeris', 'tifa', 'one-winged angel', 'one winged angel', 'those who fight', 'fighting', 'ff7', 'ffvii', 'final fantasy'],
  },
  {
    name: 'Nightwish',
    icon: '🦉',
    color: '#8b5cf6',
    defaultArtist: 'Nightwish',
    keywords: ['nightwish', 'amaranth', 'storytime', 'nemo', 'phantom of the opera', 'elan', 'élan'],
  },
  {
    name: 'ABBA',
    icon: '🪩',
    color: '#eab308',
    defaultArtist: 'ABBA',
    keywords: ['abba', 'dancing queen', 'mamma mia', 'waterloo', 'take a chance on me', 'sos'],
  },
  {
    name: 'Taylor Swift',
    icon: '✨',
    color: '#ec4899',
    defaultArtist: 'Taylor Swift',
    keywords: ['taylor swift', 'shake it off', 'you belong with me', 'blank space', 'anti-hero', 'anti hero', 'cruel summer'],
  },
  {
    name: 'KPop Demon Hunters',
    icon: '🔥',
    color: '#f43f5e',
    defaultArtist: 'HUNTR/X · KPop Demon Hunters',
    keywords: ['kpop demon', 'demon hunters', 'huntr', 'saja boys', 'golden', 'soda pop', 'your idol', "how it's done", 'how its done', 'what it sounds like', 'free'],
  },
  {
    name: 'Frozen',
    icon: '❄️',
    color: '#38bdf8',
    defaultArtist: 'Disney — Frozen',
    keywords: ['frozen', 'build a snowman', 'love is an open door', 'let it go', 'first time in forever', 'frozen heart', 'into the unknown', 'in summer', 'fixer upper'],
  },
  {
    name: 'Disney 90s',
    icon: '🏰',
    color: '#a855f7',
    defaultArtist: 'Disney Classics',
    keywords: ['be our guest', 'prince ali', 'zero to hero', 'wait to be king', 'under the sea', 'aladdin', 'hercules', 'lion king', 'mermaid', 'beauty and the beast'],
  },
  {
    name: 'Modern Disney',
    icon: '🌺',
    color: '#14b8a6',
    defaultArtist: 'Disney',
    keywords: ['how far i', 'moana', 'try everything', 'zootopia', 'talk about bruno', 'surface pressure', 'encanto', 'got a dream', 'tangled'],
  },
  {
    name: 'Pixar',
    icon: '🎈',
    color: '#f59e0b',
    defaultArtist: 'Pixar',
    keywords: ['friend in me', 'toy story', 'le festin', 'ratatouille', 'married life', 'up theme', "if i didn't have you", 'if i didnt have you', 'monsters inc', 'un poco loco', 'coco', 'pixar'],
  },
  {
    name: 'Nightmare Before Christmas',
    icon: '🎃',
    color: '#fb923c',
    defaultArtist: 'Danny Elfman',
    keywords: ['sally', "jack's lament", 'jacks lament', "what's this", 'whats this', 'sandy claws', 'this is halloween', 'nightmare before'],
  },
  {
    name: 'Classical Classics',
    icon: '🎼',
    color: '#94a3b8',
    defaultArtist: 'Classical',
    keywords: ['canon in d', 'minuet in g', 'fur elise', 'für elise', 'moonlight sonata', 'beethoven', 'mozart', 'bach', 'chopin'],
  },
];

export const ALL_PACK_NAMES = [...THEME_PACKS.map((p) => p.name), 'Custom Songs'];

// ---- Pack settings files (pack.txt in a pack folder) ----

/** What a pack.txt can set. The pack's name always comes from its folder. */
export interface PackSettings {
  icon?: string;
  color?: string;
  artist?: string;
  instrument?: InstrumentId;
}

const VALID_INSTRUMENT_IDS = new Set<InstrumentId>([
  'piano', 'epiano', 'musicbox', 'harpsichord', 'organ', 'strings', 'chiptune',
  'trumpet', 'tuba', 'accordion', 'banjo', 'xylophone', 'kalimba', 'steeldrums', 'ocarina',
  'choir', 'humming', 'scat', 'dog', 'bird', 'laughing', 'bottle', 'orchhit',
]);

const INSTRUMENT_ALIASES: Record<string, InstrumentId> = {
  'grand piano': 'piano',
  'electric piano': 'epiano',
  'e-piano': 'epiano',
  'music box': 'musicbox',
  'pipe organ': 'organ',
  '8-bit': 'chiptune',
  '8bit': 'chiptune',
  synth: 'chiptune',
  'steel drums': 'steeldrums',
  flute: 'ocarina',
  'jazz scat': 'scat',
  woof: 'dog',
  'orchestra hit': 'orchhit',
};

function parseInstrumentValue(raw: string): InstrumentId | undefined {
  const norm = raw.trim().toLowerCase();
  if (VALID_INSTRUMENT_IDS.has(norm as InstrumentId)) return norm as InstrumentId;
  return INSTRUMENT_ALIASES[norm];
}

/** Settings read from pack.txt files, by lower-case pack name. Set by the app at start-up and after imports. */
let packSettings: Record<string, PackSettings> = {};
export function setPackSettings(map: Record<string, PackSettings>) {
  packSettings = map;
}
export const packSettingsKey = (packName: string) => packName.trim().toLowerCase();

/** Colours for packs with no pack.txt colour, picked from the name so each pack looks different. */
const AUTO_PACK_COLORS = [
  '#e60028', '#00b4d8', '#10b981', '#f59e0b', '#a855f7', '#ec4899',
  '#3b82f6', '#f97316', '#84cc16', '#14b8a6', '#f43f5e', '#6366f1',
];
function autoPackColor(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AUTO_PACK_COLORS[h % AUTO_PACK_COLORS.length];
}

/** Icon, colour and artist for a pack: pack.txt settings, then the built-in pack, then defaults. */
export function getPackMeta(packName: string): ThemePackMeta {
  const name = packName || 'Custom Songs';
  const builtIn = THEME_PACKS.find((p) => p.name.toLowerCase() === name.toLowerCase());
  const base: ThemePackMeta =
    builtIn ??
    (name === 'Custom Songs'
      ? { name, icon: '🎹', color: '#64748b', keywords: [] }
      : { name, icon: '🎵', color: autoPackColor(name), keywords: [] });
  const custom = packSettings[packSettingsKey(name)];
  if (!custom) return base;
  return {
    ...base,
    icon: custom.icon || base.icon,
    color: custom.color || base.color,
    defaultArtist: custom.artist || base.defaultArtist,
    instrument: custom.instrument ?? base.instrument,
  };
}

/**
 * The artist to show for a song. Songs whose artist is only a placeholder ("Imported MIDI", or a
 * built-in pack's default) show their pack's artist instead, so a pack.txt "artist:" line fills them in.
 */
export function displayArtist(song: Pick<SongData, 'artist' | 'pack'>): string {
  const builtInDefault = THEME_PACKS.find(
    (p) => p.name.toLowerCase() === (song.pack || '').toLowerCase()
  )?.defaultArtist;
  const isPlaceholder =
    !song.artist || song.artist === 'Imported MIDI' || song.artist === builtInDefault;
  if (!isPlaceholder) return song.artist;
  return getPackMeta(song.pack || 'Custom Songs').defaultArtist || song.artist || 'Imported MIDI';
}

/**
 * Reads a pack.txt. One setting per line, e.g.
 *   icon: 🧊
 *   color: #38bdf8
 *   artist: Freezepop
 * Unknown lines and bad values are skipped, so a typo only loses that one line.
 */
export function parsePackTxt(text: string): PackSettings {
  const out: PackSettings = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Za-z]+)\s*[:=]\s*(.*?)\s*$/);
    if (!m || !m[2]) continue;
    const key = m[1].toLowerCase();
    const value = m[2];
    if (key === 'icon' || key === 'emoji') {
      out.icon = value.split(/\s+/)[0].slice(0, 16);
    } else if (key === 'color' || key === 'colour') {
      const hex = value.replace(/^#?/, '#');
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) out.color = hex;
      else if (/^[a-z]+$/i.test(value) && (typeof CSS === 'undefined' || CSS.supports('color', value)))
        out.color = value.toLowerCase();
    } else if (key === 'artist') {
      out.artist = value.slice(0, 80);
    } else if (key === 'instrument' || key === 'sound') {
      const parsed = parseInstrumentValue(value);
      if (parsed) out.instrument = parsed;
    }
  }
  return out;
}

/**
 * Works out a song's pack and suggested artist.
 *
 * From a folder (e.g. `Converted Songs/Freezepop/Super Sprode.mid`): the folder name is the
 * player's explicit choice. It joins an existing pack only when it names that pack, exactly or as
 * whole words ("Zelda - Across Hyrule" = "Zelda: Across Hyrule", "Christmas Songs" = Christmas).
 * Otherwise the folder name becomes a new pack. Song keywords are NOT used for folders: they used
 * to send "Freezepop" to KPop Demon Hunters (its keyword "free") and "Zelda - Breath of the Wild"
 * to Zelda: Across Hyrule (its keyword "zelda").
 *
 * Without a folder: the title/filename is matched against each pack's song keywords.
 */
export function detectSongPack(
  titleOrFilename: string,
  folderHint?: string
): { pack: string; suggestedArtist?: string; fromFolder?: boolean } {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/[^\w\s'éè]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  // 1. Folder name
  if (folderHint && folderHint.trim()) {
    const fNorm = norm(folderHint);
    let best: ThemePackMeta | null = null;
    for (const p of THEME_PACKS) {
      const pNorm = norm(p.name);
      if (fNorm === pNorm) return { pack: p.name, suggestedArtist: p.defaultArtist, fromFolder: true };
      const asWords = new RegExp(`(^| )${pNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`);
      if (asWords.test(fNorm) && (!best || pNorm.length > norm(best.name).length)) best = p;
    }
    if (best) return { pack: best.name, suggestedArtist: best.defaultArtist, fromFolder: true };
    return { pack: folderHint.trim(), fromFolder: true };
  }

  // 2. Match filename/title against wishlist keywords (prefer longer/more specific keywords first)
  const tNorm = norm(titleOrFilename);
  let bestMatch: { pack: ThemePackMeta; len: number } | null = null;
  for (const p of THEME_PACKS) {
    for (const kw of p.keywords) {
      const kwNorm = norm(kw);
      // Avoid accidental substring match for very short words like "sos" or "free"
      const isShort = kwNorm.length <= 4;
      const matched = isShort
        ? new RegExp(`\\b${kwNorm}\\b`).test(tNorm)
        : tNorm.includes(kwNorm);
      if (matched && (!bestMatch || kwNorm.length > bestMatch.len)) {
        bestMatch = { pack: p, len: kwNorm.length };
      }
    }
  }

  if (bestMatch) {
    return { pack: bestMatch.pack.name, suggestedArtist: bestMatch.pack.defaultArtist };
  }

  return { pack: 'Custom Songs' };
}
