export interface ThemePackMeta {
  name: string;
  icon: string;
  color: string;
  defaultArtist?: string;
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
    keywords: ['silent night', 'jingle bells', 'deck the halls', 'merry christmas', 'joy to the world'],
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

export function getPackMeta(packName: string): ThemePackMeta {
  return (
    THEME_PACKS.find((p) => p.name.toLowerCase() === packName.toLowerCase()) ?? {
      name: packName || 'Custom Songs',
      icon: '🎹',
      color: '#64748b',
      keywords: [],
    }
  );
}

/**
 * Auto-detects the matching Wishlist Theme Pack & suggested artist from a subfolder name
 * (e.g. `Converted Songs/Frozen/Let It Go.mid`) or from the song title/filename.
 */
export function detectSongPack(
  titleOrFilename: string,
  folderHint?: string
): { pack: string; suggestedArtist?: string } {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/[^\w\s'éè]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  // 1. Check subfolder name first (exact match before longest substring match so
  //    "Nightmare Before Christmas" never matches "Christmas"!)
  if (folderHint) {
    const fNorm = norm(folderHint);
    for (const p of THEME_PACKS) {
      if (fNorm === norm(p.name)) {
        return { pack: p.name, suggestedArtist: p.defaultArtist };
      }
    }
    let bestFolderMatch: { pack: ThemePackMeta; len: number } | null = null;
    for (const p of THEME_PACKS) {
      const pNorm = norm(p.name);
      if (fNorm.includes(pNorm) || pNorm.includes(fNorm)) {
        if (!bestFolderMatch || pNorm.length > bestFolderMatch.len) {
          bestFolderMatch = { pack: p, len: pNorm.length };
        }
      }
      for (const kw of p.keywords) {
        const kwNorm = norm(kw);
        if (fNorm.includes(kwNorm) && (!bestFolderMatch || kwNorm.length > bestFolderMatch.len)) {
          bestFolderMatch = { pack: p, len: kwNorm.length };
        }
      }
    }
    if (bestFolderMatch) {
      return { pack: bestFolderMatch.pack.name, suggestedArtist: bestFolderMatch.pack.defaultArtist };
    }
    return { pack: folderHint.trim() };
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
