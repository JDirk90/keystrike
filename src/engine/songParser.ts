import { Midi } from '@tonejs/midi';
import { unzipSync, strFromU8 } from 'fflate';
import type { Hand, NoteEvent, SongData } from '../types';
import { FULL_PIANO_MAX, FULL_PIANO_MIN, midiToName } from './musicUtils';
import { analyzeSongIntensity } from './difficultyEngine';
import { detectSongPack, parsePackTxt, type PackSettings } from './wishlistPacks';
import { assignHandsAuto } from './handSplitter';

/** Bump when the automatic hand splitter changes enough that saved songs should be redone. */
export const AUTO_HANDS_VERSION = 3;

/**
 * True when a song's left/right hands look like a machine guess rather than a real arrangement:
 * the old fixed Middle C rule reproduces them almost exactly (98.5%+). The audio converter
 * (midi-converter/convert.py) splits at Middle C this way and labels the result "Right Hand" /
 * "Left Hand". Hand-arranged songs that happen to split perfectly at Middle C are re-split too;
 * tests showed the automatic splitter keeps those at 100%.
 */
export function handsLookMachineSplit(notes: NoteEvent[], splitPoint = 60): boolean {
  const hasLeft = notes.some((n) => n.hand === 'left');
  const hasRight = notes.some((n) => n.hand === 'right');
  if (!hasLeft || !hasRight || notes.length < 8) return false;
  const original = new Map(notes.map((n) => [n.id, n.hand]));
  const guessed = assignHandsBySplit(notes, splitPoint);
  const same = guessed.filter((n) => original.get(n.id) === n.hand).length;
  return same / notes.length >= 0.985;
}

function clampPianoMidi(m: number): number {
  let val = m;
  while (val < FULL_PIANO_MIN) val += 12;
  while (val > FULL_PIANO_MAX) val -= 12;
  return val;
}

/**
 * The OLD fixed-line hand splitter (everything from Middle C up = right hand, with a small nudge
 * near the line). No longer used to assign hands: handSplitter.ts does that now. Kept because
 * handsLookMachineSplit() uses it to recognise hands that were made this way (the audio converter
 * uses the same rule).
 */
export function assignHandsBySplit(notes: NoteEvent[], splitPoint = 60): NoteEvent[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  let lastLeft = splitPoint - 12;
  let lastRight = splitPoint + 7;

  // Group near-simultaneous notes (within 35ms) as chords
  const result: NoteEvent[] = [];
  let i = 0;
  while (i < sorted.length) {
    const cluster: NoteEvent[] = [sorted[i]];
    let j = i + 1;
    while (j < sorted.length && sorted[j].time - sorted[i].time <= 0.035) {
      cluster.push(sorted[j]);
      j++;
    }

    if (cluster.length === 1) {
      const n = cluster[0];
      let hand: Hand = n.midi >= splitPoint ? 'right' : 'left';
      // Gently respect hand continuity within a 4-semitone zone around the split point
      if (Math.abs(n.midi - splitPoint) <= 3) {
        const distLeft = Math.abs(n.midi - lastLeft);
        const distRight = Math.abs(n.midi - lastRight);
        if (distLeft + 3 < distRight) hand = 'left';
        else if (distRight + 3 < distLeft) hand = 'right';
      }
      if (hand === 'left') lastLeft = n.midi;
      else lastRight = n.midi;
      result.push({ ...n, hand });
    } else {
      // For chords: split by splitPoint, keeping tight clusters (< 10 semitones) together if clearly on one side
      const low = cluster[0].midi;
      const high = cluster[cluster.length - 1].midi;
      if (high - low <= 10) {
        const mid = (low + high) / 2;
        const hand: Hand = mid >= splitPoint ? 'right' : 'left';
        for (const n of cluster) result.push({ ...n, hand });
        if (hand === 'left') lastLeft = mid;
        else lastRight = mid;
      } else {
        for (const n of cluster) {
          const hand: Hand = n.midi >= splitPoint ? 'right' : 'left';
          result.push({ ...n, hand });
          if (hand === 'left') lastLeft = n.midi;
          else lastRight = n.midi;
        }
      }
    }

    i = j;
  }

  return result;
}

/**
 * Extracts `{ title, artist }` from a song filename.
 * If the filename uses `"Artist - Song.mid"` (with spaces around the dash), splits into
 * `artist` and `title` cleanly while preserving inner hyphens like "Can-Can" or "Anti-Hero".
 */
function parseFilenameMeta(fileName: string): { title: string; artist?: string } {
  const stem = fileName
    .replace(/\.(mid|midi|musicxml|xml|mxl)$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const sep = /\s+[-–—]\s+/;
  const match = sep.exec(stem);
  if (match && match.index > 0) {
    const artist = stem.slice(0, match.index).trim();
    const title = stem.slice(match.index + match[0].length).trim();
    if (artist && title) {
      return { title, artist };
    }
  }
  return { title: stem };
}

/**
 * Removes isolated stray MIDI sync-click notes before/after huge (>= 8s) silent gaps
 * (e.g. a stray marker note at 0.00s followed by 15s of silence in "This Is Halloween"),
 * then shifts the first real note cleanly to t = 0.
 */
export function cleanSongBoundaries(inputNotes: NoteEvent[]): {
  notes: NoteEvent[];
  duration: number;
  shift: number;
} {
  if (inputNotes.length === 0) return { notes: [], duration: 0, shift: 0 };

  let notes = [...inputNotes].sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Strip 1–2 isolated leading click/marker notes separated from the real song by >= 8s of silence
  if (notes.length >= 10) {
    for (let k = 1; k <= 2; k++) {
      const prevEnd = notes
        .slice(0, k)
        .reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
      const nextStart = notes[k].time;
      if (nextStart - prevEnd >= 8.0) {
        notes = notes.slice(k);
        break;
      }
    }
  }

  // Strip 1–2 isolated trailing click/marker notes separated from the ending by >= 8s of silence
  if (notes.length >= 10) {
    for (let k = 1; k <= 2; k++) {
      const cutoff = notes.length - k;
      const mainEnd = notes
        .slice(0, cutoff)
        .reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
      const tailStart = notes[cutoff].time;
      if (tailStart - mainEnd >= 8.0) {
        notes = notes.slice(0, cutoff);
        break;
      }
    }
  }

  // Shift so the first real note begins crisply at t = 0
  const minTime = notes.reduce((acc, n) => Math.min(acc, n.time), Infinity);
  const shift = Number.isFinite(minTime) && minTime > 0.25 ? minTime : 0;
  if (shift > 0) {
    notes = notes.map((n) => ({ ...n, time: Math.max(0, n.time - shift) }));
  }

  const duration = notes.reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
  return { notes, duration, shift }; // shift: seconds removed from the start (pedal times must move too)
}

/**
 * Parses a standard .mid / .midi file into a playable SongData object.
 */
export async function parseMidiFile(file: File, folderHint?: string): Promise<SongData> {
  const buf = await file.arrayBuffer();
  const midi = new Midi(buf);

  const hasExplicitTempo = midi.header.tempos.length > 0 && midi.header.tempos[0].bpm > 0;
  const bpm = Math.round(hasExplicitTempo ? midi.header.tempos[0].bpm : 120);
  const ts = midi.header.timeSignatures[0]?.timeSignature;
  const beatsPerMeasure =
    ts && ts[0] > 0 && ts[1] > 0 ? Math.max(2, Math.min(6, Math.round(ts[0] * (4 / ts[1])))) : 4;

  // Filter out empty tracks and drum/percussion tracks (MIDI channel 9 / 0-indexed)
  const pitchedTracks = midi.tracks.filter(
    (t) => t.notes.length > 0 && !t.instrument.percussion && t.channel !== 9
  );

  if (pitchedTracks.length === 0) {
    throw new Error('No playable pitched notes found in this MIDI file.');
  }

  // Try to detect explicit Left/Right hand piano tracks
  const rawNotes: NoteEvent[] = [];
  let singleTrack = false;

  if (pitchedTracks.length === 1) {
    singleTrack = true;
    pitchedTracks[0].notes.forEach((n, idx) => {
      const m = clampPianoMidi(n.midi);
      rawNotes.push({
        id: `m-${idx}-${m}`,
        midi: m,
        time: n.time,
        duration: Math.max(0.08, n.duration),
        velocity: Math.max(0.15, Math.min(1, n.velocity)),
        hand: m >= 60 ? 'right' : 'left',
        name: midiToName(m),
      });
    });
  } else {
    // Check if tracks look like a 2-hand piano score (e.g., 2 tracks or named left/right)
    const trackAvgs = pitchedTracks.map((t, index) => {
      const sum = t.notes.reduce((acc, n) => acc + n.midi, 0);
      const avg = sum / Math.max(1, t.notes.length);
      const nameLower = (t.name || '').toLowerCase();
      return { track: t, index, avg, nameLower };
    });

    // If 2 tracks, check whether they are genuinely separated Right/Left hands OR two overlapping pianos/duets
    if (trackAvgs.length === 2) {
      const [a, b] = trackAvgs;
      const aMin = Math.min(...a.track.notes.map((n) => n.midi));
      const aMax = Math.max(...a.track.notes.map((n) => n.midi));
      const bMin = Math.min(...b.track.notes.map((n) => n.midi));
      const bMax = Math.max(...b.track.notes.map((n) => n.midi));
      const overlap = Math.min(aMax, bMax) - Math.max(aMin, bMin);
      const bothWide = aMax - aMin >= 32 && bMax - bMin >= 32;

      if (bothWide && overlap >= 22) {
        // Overlapping two-piano / 4-hand duet: ignore bogus track labels and split cleanly by pitch!
        singleTrack = true;
        let counter = 0;
        for (const entry of trackAvgs) {
          for (const n of entry.track.notes) {
            const m = clampPianoMidi(n.midi);
            rawNotes.push({
              id: `m-${counter++}-${m}`,
              midi: m,
              time: n.time,
              duration: Math.max(0.08, n.duration),
              velocity: Math.max(0.15, Math.min(1, n.velocity)),
              hand: m >= 60 ? 'right' : 'left',
              name: midiToName(m),
            });
          }
        }
      } else {
        const aIsLeft =
          a.nameLower.includes('left') ||
          a.nameLower.includes('bass') ||
          (!b.nameLower.includes('left') && a.avg < b.avg);

        trackAvgs.forEach((entry, idx) => {
          const hand: Hand = (idx === 0 ? aIsLeft : !aIsLeft) ? 'left' : 'right';
          entry.track.notes.forEach((n, nIdx) => {
            const m = clampPianoMidi(n.midi);
            rawNotes.push({
              id: `m-${idx}-${nIdx}-${m}`,
              midi: m,
              time: n.time,
              duration: Math.max(0.08, n.duration),
              velocity: Math.max(0.15, Math.min(1, n.velocity)),
              hand,
              name: midiToName(m),
            });
          });
        });
      }
    } else {
      // Multi-track MIDI (e.g. from VGMusic): merge piano/melody tracks & split cleanly by pitch
      singleTrack = true;
      let counter = 0;
      for (const entry of trackAvgs) {
        const handHint: Hand | null =
          entry.nameLower.includes('left') || entry.nameLower.includes('bass')
            ? 'left'
            : entry.nameLower.includes('right') || entry.nameLower.includes('melody')
              ? 'right'
              : null;

        for (const n of entry.track.notes) {
          const m = clampPianoMidi(n.midi);
          rawNotes.push({
            id: `m-${counter++}-${m}`,
            midi: m,
            time: n.time,
            duration: Math.max(0.08, n.duration),
            velocity: Math.max(0.15, Math.min(1, n.velocity)),
            hand: handHint ?? (m >= 60 ? 'right' : 'left'),
            name: midiToName(m),
          });
        }
      }
    }
  }

  // Deduplicate identical overlapping notes (common in multi-track VGMusic files)
  rawNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const deduped: NoteEvent[] = [];
  for (const n of rawNotes) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.midi === n.midi && Math.abs(prev.time - n.time) < 0.025) {
      if (n.duration > prev.duration) prev.duration = n.duration;
      continue;
    }
    deduped.push(n);
  }

  // Sustain pedal (CC 64) from every track, as down..up intervals. The audio converter writes it;
  // most downloaded MIDIs have none. Used to tell pedal-held notes from finger-held ones.
  const pedalEvents = midi.tracks
    .flatMap((t) => (t.controlChanges[64] ?? []).map((c) => ({ t: c.time, down: c.value >= 0.5 })))
    .sort((a, b) => a.t - b.t);
  const rawPedal: [number, number][] = [];
  let pedalStart: number | null = null;
  for (const ev of pedalEvents) {
    if (ev.down && pedalStart === null) pedalStart = ev.t;
    else if (!ev.down && pedalStart !== null) {
      if (ev.t > pedalStart) rawPedal.push([pedalStart, ev.t]);
      pedalStart = null;
    }
  }
  if (pedalStart !== null) rawPedal.push([pedalStart, midi.duration]);

  // Hands that are really a Middle C guess (e.g. from the audio converter) get the smarter split too
  if (!singleTrack && handsLookMachineSplit(deduped)) singleTrack = true;
  const cleaned = cleanSongBoundaries(singleTrack ? assignHandsAuto(deduped) : deduped);
  const finalNotes = cleaned.notes;
  const duration = cleaned.duration;
  const pedal = rawPedal
    .map(([a, b]) => [Math.max(0, a - cleaned.shift), Math.max(0, b - cleaned.shift)] as [number, number])
    .filter(([a, b]) => b > a);
  // Prefer clean filename over MIDI header track name (MIDI headers often say "Piano" or "Track 1")
  // Supports "Artist - Song Title.mid" for per-song artist labels inside mixed packs!
  const fileMeta = parseFilenameMeta(file.name);
  const title = fileMeta.title || midi.name?.trim() || 'Imported MIDI';
  const { pack, suggestedArtist, fromFolder } = detectSongPack(`${title} ${file.name}`, folderHint);
  const metrics = analyzeSongIntensity(finalNotes, duration);

  return {
    id: `imported-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    artist: fileMeta.artist || suggestedArtist || 'Imported MIDI',
    pack,
    packSource: fromFolder ? 'folder' : 'guess',
    difficulty: 'Custom',
    intensityTier: metrics.tier,
    intensityMetrics: metrics,
    bpm,
    hasExplicitTempo,
    beatsPerMeasure,
    duration,
    notes: finalNotes,
    source: 'imported',
    format: 'midi',
    singleTrack,
    autoHandsVersion: singleTrack ? AUTO_HANDS_VERSION : undefined,
    pedal: pedal.length ? pedal : undefined,
    addedAt: Date.now(),
  };
}

/**
 * Parses uncompressed (.xml / .musicxml) or compressed (.mxl) MusicXML files.
 * Automatically maps Staff 1 -> Right Hand and Staff 2 -> Left Hand!
 */
export async function parseMusicXmlFile(file: File, folderHint?: string): Promise<SongData> {
  let xmlText = '';
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.mxl')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const archive = unzipSync(bytes);
    let rootPath: string | null = null;

    if (archive['META-INF/container.xml']) {
      const containerXml = strFromU8(archive['META-INF/container.xml']);
      const match = /full-path="([^"]+)"/.exec(containerXml);
      if (match) rootPath = match[1];
    }

    if (!rootPath || !archive[rootPath]) {
      rootPath =
        Object.keys(archive).find(
          (k) =>
            (k.endsWith('.xml') || k.endsWith('.musicxml')) && !k.startsWith('META-INF/')
        ) ?? null;
    }

    if (!rootPath || !archive[rootPath]) {
      throw new Error('Could not find MusicXML score inside this .mxl archive.');
    }
    xmlText = strFromU8(archive[rootPath]);
  } else {
    xmlText = await file.text();
  }

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid MusicXML file format.');
  }

  const fileMeta = parseFilenameMeta(file.name);
  const title =
    doc.querySelector('work > work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    fileMeta.title;

  const artist =
    doc.querySelector('identification > creator[type="composer"]')?.textContent?.trim() ||
    doc.querySelector('identification > creator')?.textContent?.trim() ||
    fileMeta.artist ||
    'Imported Sheet Music';

  const parts = Array.from(doc.querySelectorAll('score-partwise > part'));
  if (parts.length === 0) {
    throw new Error('Only partwise MusicXML scores are supported.');
  }

  // Parse the primary piano part (usually part 0, or whichever part has 2 staves / most notes)
  let bestPart = parts[0];
  let bestScore = -1;
  for (const p of parts) {
    const staves = parseInt(p.querySelector('attributes > staves')?.textContent || '1', 10);
    const noteCount = p.querySelectorAll('note > pitch').length;
    const score = noteCount + (staves >= 2 ? 10000 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestPart = p;
    }
  }

  const stepMap: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let divisions = 1;
  let bpm = 100;
  let hasExplicitTempo = false;
  let beatsPerMeasure = 4;
  let cursorTime = 0; // seconds
  let lastNoteStart = 0;
  let hasTwoStaves = false;

  const notes: NoteEvent[] = [];
  const activeTies = new Map<string, NoteEvent>(); // key = `${staff}:${midi}`
  let noteCounter = 0;

  const measures = Array.from(bestPart.querySelectorAll(':scope > measure'));
  for (const measure of measures) {
    for (const el of Array.from(measure.children)) {
      const tag = el.tagName;

      if (tag === 'attributes') {
        const divText = el.querySelector('divisions')?.textContent;
        if (divText) divisions = Math.max(1, parseFloat(divText));
        const stavesText = el.querySelector('staves')?.textContent;
        if (stavesText && parseInt(stavesText, 10) >= 2) hasTwoStaves = true;
        const beatsText = el.querySelector('time > beats')?.textContent;
        const beatTypeText = el.querySelector('time > beat-type')?.textContent;
        if (beatsText && beatTypeText) {
          const num = parseInt(beatsText, 10);
          const den = parseInt(beatTypeText, 10);
          if (num > 0 && den > 0) beatsPerMeasure = Math.max(2, Math.min(6, Math.round(num * (4 / den))));
        }
      } else if (tag === 'direction') {
        const soundTempo = el.querySelector('sound[tempo]')?.getAttribute('tempo');
        if (soundTempo) {
          const parsed = parseFloat(soundTempo);
          if (parsed > 20 && parsed < 320) {
            bpm = parsed;
            hasExplicitTempo = true;
          }
        }
      } else if (tag === 'sound') {
        const tAttr = el.getAttribute('tempo');
        if (tAttr) {
          const parsed = parseFloat(tAttr);
          if (parsed > 20 && parsed < 320) {
            bpm = parsed;
            hasExplicitTempo = true;
          }
        }
      } else if (tag === 'backup') {
        const dur = parseFloat(el.querySelector('duration')?.textContent || '0');
        cursorTime = Math.max(0, cursorTime - (dur / divisions) * (60 / bpm));
      } else if (tag === 'forward') {
        const dur = parseFloat(el.querySelector('duration')?.textContent || '0');
        cursorTime += (dur / divisions) * (60 / bpm);
      } else if (tag === 'note') {
        const isGrace = el.querySelector('grace') !== null;
        if (isGrace) continue;

        const isChord = el.querySelector('chord') !== null;
        const isRest = el.querySelector('rest') !== null;
        const durDivs = parseFloat(el.querySelector('duration')?.textContent || '0');
        const durSec = (durDivs / divisions) * (60 / bpm);

        const noteStart = isChord ? lastNoteStart : cursorTime;
        if (!isChord) {
          lastNoteStart = cursorTime;
          cursorTime += durSec;
        }

        if (isRest) continue;

        const pitchEl = el.querySelector('pitch');
        if (!pitchEl) continue;

        const step = pitchEl.querySelector('step')?.textContent?.trim() || 'C';
        const alter = parseInt(pitchEl.querySelector('alter')?.textContent || '0', 10);
        const octave = parseInt(pitchEl.querySelector('octave')?.textContent || '4', 10);
        const midi = clampPianoMidi((octave + 1) * 12 + (stepMap[step] ?? 0) + alter);

        const staff = parseInt(el.querySelector('staff')?.textContent || '1', 10);
        if (staff >= 2) hasTwoStaves = true;
        const hand: Hand = hasTwoStaves ? (staff >= 2 ? 'left' : 'right') : midi >= 60 ? 'right' : 'left';

        const tieTypes = Array.from(el.querySelectorAll('tie')).map((t) => t.getAttribute('type'));
        const isTieStop = tieTypes.includes('stop');
        const isTieStart = tieTypes.includes('start');
        const tieKey = `${staff}:${midi}`;

        if (isTieStop && activeTies.has(tieKey)) {
          const prev = activeTies.get(tieKey)!;
          prev.duration += Math.max(0.05, durSec);
          if (!isTieStart) activeTies.delete(tieKey);
          continue;
        }

        const noteObj: NoteEvent = {
          id: `xml-${noteCounter++}-${midi}`,
          midi,
          time: noteStart,
          duration: Math.max(0.08, durSec),
          velocity: 0.78,
          hand,
          name: midiToName(midi),
        };
        notes.push(noteObj);

        if (isTieStart) {
          activeTies.set(tieKey, noteObj);
        }
      }
    }
  }

  if (notes.length === 0) {
    throw new Error('No playable notes found in this MusicXML file.');
  }

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const finalNotes = hasTwoStaves ? notes : assignHandsAuto(notes);
  const duration = finalNotes.reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
  const { pack, suggestedArtist, fromFolder } = detectSongPack(`${title} ${file.name}`, folderHint);
  const metrics = analyzeSongIntensity(finalNotes, duration);

  return {
    id: `imported-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    artist: artist === 'Imported Sheet Music' && suggestedArtist ? suggestedArtist : artist,
    pack,
    packSource: fromFolder ? 'folder' : 'guess',
    difficulty: 'Custom',
    intensityTier: metrics.tier,
    intensityMetrics: metrics,
    bpm: Math.round(bpm),
    hasExplicitTempo,
    beatsPerMeasure,
    duration,
    notes: finalNotes,
    source: 'imported',
    format: 'musicxml',
    singleTrack: !hasTwoStaves,
    autoHandsVersion: hasTwoStaves ? undefined : AUTO_HANDS_VERSION,
    addedAt: Date.now(),
  };
}

export async function parseSongFile(file: File, folderHint?: string): Promise<SongData> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mid') || lower.endsWith('.midi')) {
    return parseMidiFile(file, folderHint);
  }
  if (lower.endsWith('.xml') || lower.endsWith('.musicxml') || lower.endsWith('.mxl')) {
    return parseMusicXmlFile(file, folderHint);
  }
  throw new Error('Unsupported file type. Choose .mid, .midi, .musicxml, .xml, .mxl, or .zip.');
}

const VALID_SONG_EXT_RE = /\.(mid|midi|musicxml|xml|mxl)$/i;

/**
 * Unpacks a .zip archive containing .mid / .musicxml / .mxl files (including pack subfolders
 * like `Converted Songs/Frozen/Let It Go.mid`) and parses every track.
 */
/** Pack settings found in an import, keyed by pack name (from the pack.txt's folder). */
export type ImportedPackSettings = Record<string, PackSettings>;

export async function parseZipArchive(
  zipFile: File
): Promise<{ songs: SongData[]; errors: string[]; packs: ImportedPackSettings }> {
  const bytes = new Uint8Array(await zipFile.arrayBuffer());
  const archive = unzipSync(bytes);
  const songs: SongData[] = [];
  const errors: string[] = [];
  const packs: ImportedPackSettings = {};

  for (const [rawPath, content] of Object.entries(archive)) {
    const cleanPath = rawPath.replace(/\\/g, '/');
    if (cleanPath.endsWith('/') || cleanPath.includes('__MACOSX/')) continue;
    const segments = cleanPath.split('/').filter(Boolean);
    const baseName = segments[segments.length - 1];
    if (!baseName || baseName.startsWith('.')) continue;

    // Extract Pack subfolder hint (ignoring generic root wrapper like "Converted Songs")
    const dirs = segments.slice(0, -1).filter((d) => !/^converted[\s_-]*songs$/i.test(d));
    const folderHint = dirs.length > 0 ? dirs[dirs.length - 1] : undefined;

    // A pack folder's pack.txt: icon, colour and artist for that pack
    if (baseName.toLowerCase() === 'pack.txt') {
      if (folderHint) packs[detectSongPack('', folderHint).pack] = parsePackTxt(strFromU8(content));
      continue;
    }
    if (!VALID_SONG_EXT_RE.test(baseName)) continue;

    try {
      const copy = new Uint8Array(content.byteLength);
      copy.set(content);
      const virtualFile = new File([copy.buffer], baseName);
      const parsed = await parseSongFile(virtualFile, folderHint);
      songs.push(parsed);
    } catch (err) {
      errors.push(`${baseName}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  return { songs, errors, packs };
}

export async function parseImportedFiles(
  files: FileList | File[]
): Promise<{ songs: SongData[]; errors: string[]; packs: ImportedPackSettings }> {
  const songs: SongData[] = [];
  const errors: string[] = [];
  const packs: ImportedPackSettings = {};

  for (const file of Array.from(files)) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      try {
        const res = await parseZipArchive(file);
        songs.push(...res.songs);
        errors.push(...res.errors);
        Object.assign(packs, res.packs);
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'invalid zip'}`);
      }
    } else {
      try {
        songs.push(await parseSongFile(file));
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }
  }

  return { songs, errors, packs };
}
