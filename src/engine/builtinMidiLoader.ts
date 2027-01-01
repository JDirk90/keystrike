import type { SongData } from '../types';
import { parseMidiFile } from './songParser';

interface BundledMidiEntry {
  id: string;
  path: string;
  title: string;
  artist: string;
  pack: string;
}

/**
 * Royalty-free public-domain Classical Classics, Carol of the Bells, and the original
 * Glass Apiary soundtrack bundled right inside public/builtin-songs/.
 */
const BUNDLED_MIDI_MANIFEST: BundledMidiEntry[] = [
  // Christmas (+1 public-domain classic)
  {
    id: 'builtin-mid-carol-of-the-bells',
    path: 'Christmas/Carol of the Bells.mid',
    title: 'Carol of the Bells',
    artist: 'Mykola Leontovych',
    pack: 'Christmas',
  },

  // Classical Classics (19 full public-domain works)
  {
    id: 'builtin-mid-can-can',
    path: 'Classical Classics/Can-Can.mid',
    title: 'Can-Can',
    artist: 'Jacques Offenbach',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-canon-in-d',
    path: 'Classical Classics/Canon in D.mid',
    title: 'Canon in D',
    artist: 'Johann Pachelbel',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-chopsticks',
    path: 'Classical Classics/Chopsticks.mid',
    title: 'Chopsticks',
    artist: 'Euphemia Allen',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-clair-de-lune',
    path: 'Classical Classics/Clair de Lune.mid',
    title: 'Clair de Lune',
    artist: 'Claude Debussy',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-eine-kleine-nachtmusik',
    path: 'Classical Classics/Eine kleine Nachtmusik.mid',
    title: 'Eine kleine Nachtmusik',
    artist: 'Wolfgang Amadeus Mozart',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-flight-of-the-bumblebee',
    path: 'Classical Classics/Flight of the Bumblebee.mid',
    title: 'Flight of the Bumblebee',
    artist: 'Nikolai Rimsky-Korsakov',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-fur-elise',
    path: 'Classical Classics/Fur Elise.mid',
    title: 'Für Elise',
    artist: 'Ludwig van Beethoven',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-gymnopedie-1',
    path: 'Classical Classics/Gymnopedie No. 1.mid',
    title: 'Gymnopédie No. 1',
    artist: 'Erik Satie',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-mountain-king',
    path: 'Classical Classics/In the Hall of the Mountain King.mid',
    title: 'In the Hall of the Mountain King',
    artist: 'Edvard Grieg',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-minuet-in-g',
    path: 'Classical Classics/Minuet in G.mid',
    title: 'Minuet in G',
    artist: 'Christian Petzold / J.S. Bach',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-moonlight-sonata',
    path: 'Classical Classics/Moonlight Sonata.mid',
    title: 'Moonlight Sonata',
    artist: 'Ludwig van Beethoven',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-morning-mood',
    path: 'Classical Classics/Morning Mood.mid',
    title: 'Morning Mood',
    artist: 'Edvard Grieg',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-nocturne-op9-no2',
    path: 'Classical Classics/Nocturne Op. 9 No. 2.mid',
    title: 'Nocturne Op. 9 No. 2',
    artist: 'Frédéric Chopin',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-prelude-in-c',
    path: 'Classical Classics/Prelude in C Major.mid',
    title: 'Prelude in C Major',
    artist: 'Johann Sebastian Bach',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-swan-lake',
    path: 'Classical Classics/Swan Lake.mid',
    title: 'Swan Lake',
    artist: 'Pyotr Ilyich Tchaikovsky',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-the-entertainer',
    path: 'Classical Classics/The Entertainer.mid',
    title: 'The Entertainer',
    artist: 'Scott Joplin',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-toccata-and-fugue',
    path: 'Classical Classics/Toccata and Fugue in D Minor.mid',
    title: 'Toccata and Fugue in D Minor',
    artist: 'Johann Sebastian Bach',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-turkish-march',
    path: 'Classical Classics/Turkish March.mid',
    title: 'Turkish March',
    artist: 'Wolfgang Amadeus Mozart',
    pack: 'Classical Classics',
  },
  {
    id: 'builtin-mid-william-tell',
    path: 'Classical Classics/William Tell Overture.mid',
    title: 'William Tell Overture',
    artist: 'Gioachino Rossini',
    pack: 'Classical Classics',
  },

  // Glass Apiary (6 original soundtrack pieces)
  {
    id: 'builtin-mid-glass-apiary',
    path: 'Glass Apiary/Glass Apiary.mid',
    title: 'Glass Apiary',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
  {
    id: 'builtin-mid-from-above-oriole',
    path: 'Glass Apiary/From Above (Oriole).mid',
    title: 'From Above (Oriole)',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
  {
    id: 'builtin-mid-heavy-burden-toad',
    path: 'Glass Apiary/The Heavy Burden (Toad).mid',
    title: 'The Heavy Burden (Toad)',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
  {
    id: 'builtin-mid-own-the-road-hornet',
    path: 'Glass Apiary/Own the Road (Hornet).mid',
    title: 'Own the Road (Hornet)',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
  {
    id: 'builtin-mid-finis-mundi-ant-queen',
    path: 'Glass Apiary/Finis Mundi (Ant Queen).mid',
    title: 'Finis Mundi (Ant Queen)',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
  {
    id: 'builtin-mid-game-over',
    path: 'Glass Apiary/Game Over.mid',
    title: 'Game Over',
    artist: 'Glass Apiary',
    pack: 'Glass Apiary',
  },
];

let cachedPromise: Promise<SongData[]> | null = null;

/**
 * Fetches and parses all bundled royalty-free MIDIs in parallel, cached for the session.
 */
export function loadBundledBuiltinSongs(): Promise<SongData[]> {
  if (cachedPromise) return cachedPromise;
  const base = import.meta.env.BASE_URL || './';

  cachedPromise = Promise.all(
    BUNDLED_MIDI_MANIFEST.map(async (entry): Promise<SongData | null> => {
      try {
        const url = `${base}builtin-songs/${entry.path
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/')}`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const fileName = entry.path.split('/').pop() || `${entry.title}.mid`;
        const file = new File([blob], fileName, { type: 'audio/midi' });
        const parsed = await parseMidiFile(file, entry.pack);
        return {
          ...parsed,
          id: entry.id,
          title: entry.title,
          artist: entry.artist,
          pack: entry.pack,
          source: 'builtin',
          addedAt: 0,
        };
      } catch {
        return null;
      }
    })
  ).then((list) => list.filter((s): s is SongData => s !== null));

  return cachedPromise;
}
