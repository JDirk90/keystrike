import type { NoteEvent } from '../types';

/**
 * Practice sections, found from the notes themselves.
 *
 * Song files don't help here: none of the library's MIDIs carry real section markers, and the
 * audio-converted ones all claim 120 BPM, so their bar lines don't match the music. Instead the
 * song is cut at its breathing points, the way a person hears phrases:
 *  - a pause before a note (longer than this song's usual gap between notes),
 *  - silence (nothing sounding) just before it,
 *  - a long held note just before it (the end of a phrase).
 *
 * How many: about one section per 30 seconds of music, at most 5 (Jaden's cap). Songs under
 * 30 seconds stay whole. The cuts are chosen together (a whole-song search) so they land on the
 * strongest breathing points while keeping the sections close to equal length.
 *
 * Tested on the 125 library songs (Dec 2026): the pause before a chosen cut averaged 3.2x an
 * ordinary gap between notes; the most uneven song's longest section was 2.8x its shortest;
 * all 125 songs together took under a second.
 */

export interface SongSection {
  start: number; // seconds: first note of the section
  end: number; // seconds: where the next section starts (or the song's end)
}

export const MAX_SECTIONS = 5;
const SECONDS_PER_SECTION = 30;
const CHORD_WINDOW_SEC = 0.05;
const EVENNESS_WEIGHT = 6; // how strongly section lengths are pulled toward equal

interface Moment {
  t: number;
  from: number;
  to: number;
}

export function findSections(notes: NoteEvent[]): SongSection[] {
  if (notes.length === 0) return [];
  const s = [...notes].sort((a, b) => a.time - b.time);
  const songStart = s[0].time;
  let songEnd = 0;
  for (const n of s) songEnd = Math.max(songEnd, n.time + n.duration);
  const dur = songEnd - songStart;
  if (dur < SECONDS_PER_SECTION) return [{ start: songStart, end: songEnd }];

  const K = Math.min(MAX_SECTIONS, Math.max(2, Math.round(dur / SECONDS_PER_SECTION)));
  const ideal = dur / K;

  // Moments: notes starting together count as one place a section could begin
  const moments: Moment[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i + 1;
    while (j < s.length && s[j].time - s[i].time <= CHORD_WINDOW_SEC) j++;
    moments.push({ t: s[i].time, from: i, to: j });
    i = j;
  }
  const n = moments.length;
  if (n < K) return [{ start: songStart, end: songEnd }];

  // This song's usual gap between moments, so "a pause" is judged relative to the song
  const gaps = moments.slice(1).map((m, k) => m.t - moments[k].t).sort((a, b) => a - b);
  const typical = gaps[gaps.length >> 1] || 0.25;

  // How good a place to cut, just before each moment
  const strength = new Float64Array(n);
  for (let k = 1; k < n; k++) {
    const prev = moments[k - 1];
    let lastEnd = 0;
    for (let q = prev.from; q < prev.to; q++) lastEnd = Math.max(lastEnd, s[q].time + s[q].duration);
    const silence = Math.max(0, moments[k].t - lastEnd);
    const held = Math.min(2, lastEnd - prev.t);
    strength[k] = Math.min(4, (moments[k].t - prev.t) / typical) + Math.min(2, silence) * 2 + held * 0.5;
  }

  // Whole-song search: exactly K sections, best total cut strength minus unevenness
  const endT = (k: number) => (k === n ? songEnd : moments[k].t);
  const minLen = ideal * 0.5;
  const maxLen = ideal * 1.6;
  const best = Array.from({ length: K + 1 }, () => new Float64Array(n + 1).fill(-Infinity));
  const back = Array.from({ length: K + 1 }, () => new Int32Array(n + 1).fill(-1));
  best[0][0] = 0;
  for (let c = 1; c <= K; c++) {
    for (let k = 1; k <= n; k++) {
      if (c === K && k !== n) continue;
      for (let p = k - 1; p >= 0; p--) {
        const len = endT(k) - moments[p].t;
        if (len > maxLen) break;
        if (len < minLen || best[c - 1][p] === -Infinity) continue;
        const v =
          best[c - 1][p] + (k === n ? 0 : strength[k]) - (Math.abs(len - ideal) / ideal) * EVENNESS_WEIGHT;
        if (v > best[c][k]) {
          best[c][k] = v;
          back[c][k] = p;
        }
      }
    }
  }

  // No layout fits the length limits (very uneven music): fall back to equal-time cuts at the nearest notes
  if (best[K][n] === -Infinity) {
    const out: SongSection[] = [];
    let startIdx = 0;
    for (let c = 1; c <= K; c++) {
      const targetT = songStart + ideal * c;
      let k = startIdx + 1;
      while (c < K && k < n && moments[k].t < targetT) k++;
      const endIdx = c === K ? n : Math.min(k, n);
      out.push({ start: moments[startIdx].t, end: endT(endIdx) });
      startIdx = endIdx;
      if (startIdx >= n) break;
    }
    return out;
  }

  const cuts: number[] = [];
  for (let c = K, k = n; c > 0; c--) {
    const p = back[c][k];
    cuts.unshift(p);
    k = p;
  }
  return cuts.map((p, i) => ({
    start: moments[p].t,
    end: i + 1 < cuts.length ? moments[cuts[i + 1]].t : songEnd,
  }));
}

/** Sections are worked out once per song and remembered (they only depend on the notes). */
const cache = new Map<string, { noteCount: number; sections: SongSection[] }>();
export function getSongSections(song: { id: string; notes: NoteEvent[] }): SongSection[] {
  const hit = cache.get(song.id);
  if (hit && hit.noteCount === song.notes.length) return hit.sections;
  const sections = findSections(song.notes);
  cache.set(song.id, { noteCount: song.notes.length, sections });
  return sections;
}

/** How each section went, for the end-of-song screen. */
export interface SectionResult {
  index: number;
  section: SongSection;
  notes: number; // judged notes in the section
  accuracy: number; // 0..100, same weighting as the game (Perfect 1, Great 0.8, Good 0.55, Miss 0)
  grade: 'good' | 'ok' | 'rough'; // green 90%+, amber 70-89%, red below 70%
}

const JUDGMENT_WEIGHT: Record<string, number> = { perfect: 1, great: 0.8, good: 0.55, miss: 0 };

export function gradeSections(
  sections: SongSection[],
  results: { time: number; judgment: string }[]
): SectionResult[] {
  return sections.map((section, index) => {
    const inSec = results.filter((r) => r.time >= section.start - 0.01 && r.time < section.end - 0.001);
    const total = inSec.reduce((sum, r) => sum + (JUDGMENT_WEIGHT[r.judgment] ?? 0), 0);
    const accuracy = inSec.length ? Math.round((total / inSec.length) * 100) : 100;
    return {
      index,
      section,
      notes: inSec.length,
      accuracy,
      grade: accuracy >= 90 ? 'good' : accuracy >= 70 ? 'ok' : 'rough',
    };
  });
}

/** Smoothness grading for Wait mode: based on average pause time per note in each section. */
export function gradeWaitSections(
  sections: SongSection[],
  results: { time: number; waitSec?: number }[]
): SectionResult[] {
  return sections.map((section, index) => {
    const inSec = results.filter((r) => r.time >= section.start - 0.01 && r.time < section.end - 0.001);
    const totalWait = inSec.reduce((sum, r) => sum + (r.waitSec ?? 0), 0);
    const avgWait = inSec.length ? totalWait / inSec.length : 0;
    const grade: SectionResult['grade'] = avgWait <= 0.35 ? 'good' : avgWait <= 0.9 ? 'ok' : 'rough';
    const smoothness = Math.max(0, Math.min(100, Math.round(100 - avgWait * 50)));
    return {
      index,
      section,
      notes: inSec.length,
      accuracy: smoothness,
      grade,
    };
  });
}

/** A section chosen for practice (its number in the song, counting from 0). */
export interface PracticeSection extends SongSection {
  index: number;
}
