import type { NoteEvent, PlayDifficulty } from '../types';

/**
 * Sustain pedal per difficulty level (added in v17, Dec 2026).
 *
 * Songs carry their pedal from the file (MIDI CC 64, read at import as down..up intervals). The
 * audio converter writes it; most downloaded MIDIs have none. Measured on the 56 library songs
 * with pedal data: the pedal is down a median 72% of the song, pressed about 45 times a minute,
 * and 77% of lifts are re-pressed within 0.3 s (a quick "pedal change" as the harmony changes).
 *
 *  - Easy / Medium: the player never deals with the pedal. AUTO-PEDAL presses it for them
 *    (the Roland gets the pedal over MIDI; the tablet's own sound sustains), following the real
 *    pedal part so their notes ring like the recording. Nothing is shown.
 *  - Hard: the player takes every LONG press (1.5 s or more): shown as a faint band with a press
 *    line at its start; lift at the band's top. Auto-pedal does everything shorter (all the quick
 *    "pedal changes"). Typical song: about 4 player presses a minute (Expert: about 38 pedal
 *    actions). Both follow the real pedal part, so nothing gets muddy; a missed press just
 *    sounds a little dry.
 *  - Expert: the full, real pedal part, all the player's: band, press lines, and a bright line at
 *    each quick change (lift and press again), like the kick-drum line in drum games.
 *  - Listen (any level): auto-pedal for the whole part, so the demo sounds like the recording.
 * The real pedal part also drives the release rule in handReach.ts (a bar may end early when the
 * pedal holds the sound), on every level.
 *
 * Why not a thinned pedal on Hard: tested on all 56 pedal songs (v17). Skipping changes by time
 * (3 s apart) added a lot of clashing ring ("mud"); skipping by harmony was far cleaner but only
 * cut effort by about 30%; other mixes were in between or worse. Splitting the real part between
 * the player and auto-pedal avoids mud completely.
 *
 * Repairs, applied before anything else (v20, from the other agent's check of the files):
 *  - REAL LIFTS: files made from sheet music often write a pedal change as a lift and press at the
 *    same instant. On a real piano that never clears the sound (the pedal effectively never comes
 *    up; Zombie was "down 100%"). Each change now lifts at the new chord and presses again
 *    0.1 s later, the way pianists change the pedal ("up as the chord is played, down just after").
 *  - SPLIT LONG HOLDS AT HARMONY CHANGES: the converter sometimes misses a pianist's quick lifts and
 *    hears one long hold (15, 41, 58 s in Blue). Holds longer than 2.5 s get a pedal change wherever
 *    the bass (the left hand's lowest note) moves to a different note, at most once a second. A hold
 *    only stays long when the music really sits on one chord.
 * Safety: presses shorter than 0.15 s are transcription jitter and are dropped; presses still
 * longer than 15 s after splitting are treated as glitches (a stuck pedal) and dropped. Auto-pedal
 * always lets go when playback stops or the song ends.
 *
 * TO UNDO: PEDAL_SETTINGS.realLifts = false / .splitLongHolds = false (the repairs above);
 * .autoPedal = false (no auto-pedal); .showPedal = false (nothing drawn);
 * .hardPlayerMinPress = 0 (Hard = full pedal like Expert) or a very large number (Hard = all auto).
 */
export const PEDAL_SETTINGS = {
  autoPedal: false,
  showPedal: false,
  hardPlayerMinPress: 1.5, // seconds: Hard players take presses at least this long
  maxPress: 15, // seconds: longer presses (after splitting) are glitches and ignored
  realLifts: true, // instant lift-and-press -> lift at the chord, press 0.1 s later
  splitLongHolds: true, // split holds longer than splitHoldsOver where the bass note changes
  splitHoldsOver: 2.5, // seconds
};

const MIN_LIFT_SEC = 0.1; // how long the pedal is up at a change
const MIN_SPLIT_GAP_SEC = 1.0; // at most one added change per second
const NOTE_GROUP_SEC = 0.035; // notes starting this close together count as one chord

export type PedalSpan = [number, number]; // seconds: pedal down .. pedal up

const JITTER_PRESS_SEC = 0.15; // shorter presses are transcription jitter, dropped
export const QUICK_CHANGE_SEC = 0.3; // lift + re-press within this = one "pedal change"

/** Split one long hold wherever the bass (left hand's lowest note) moves to a different note. */
function splitAtBassChanges(span: PedalSpan, notes: Pick<NoteEvent, 'time' | 'midi' | 'hand'>[]): PedalSpan[] {
  const [a, b] = span;
  const inside = notes
    .filter((n) => n.time > a + 0.25 && n.time < b - 0.25)
    .sort((x, y) => x.time - y.time);
  // the bass at the start of the hold: lowest left-hand note sounding or starting near it
  const leftAt = (n: Pick<NoteEvent, 'hand' | 'midi'>) => n.hand === 'left' || (!n.hand && n.midi < 60);
  const startNotes = notes.filter((n) => leftAt(n) && n.time >= a - 0.25 && n.time <= a + 0.25);
  let bass = startNotes.length ? Math.min(...startNotes.map((n) => n.midi)) % 12 : null;
  const cuts: number[] = [];
  let lastCut = a;
  for (let i = 0; i < inside.length; ) {
    let j = i + 1;
    while (j < inside.length && inside[j].time - inside[i].time <= NOTE_GROUP_SEC) j++;
    const lows = inside.slice(i, j).filter(leftAt);
    if (lows.length) {
      const pc = Math.min(...lows.map((n) => n.midi)) % 12;
      const t = inside[i].time;
      if (bass !== null && pc !== bass && t - lastCut >= MIN_SPLIT_GAP_SEC && b - t >= MIN_SPLIT_GAP_SEC) {
        cuts.push(t);
        lastCut = t;
      }
      bass = pc;
    }
    i = j;
  }
  if (cuts.length === 0) return [span];
  const out: PedalSpan[] = [];
  let start = a;
  for (const t of cuts) {
    out.push([start, t]); // lift as the new chord is played...
    start = t + MIN_LIFT_SEC; // ...and press again just after
  }
  out.push([start, b]);
  return out;
}

/**
 * The song's pedal part, repaired (real lifts, long holds split at harmony changes) and cleaned of
 * jitter and glitches. Undefined if the song has none. Pass the song's notes for the splitting.
 */
export function cleanPedal(
  pedal: PedalSpan[] | undefined,
  notes?: Pick<NoteEvent, 'time' | 'midi' | 'hand'>[]
): PedalSpan[] | undefined {
  if (!pedal || pedal.length === 0) return undefined;
  let spans = pedal
    .filter(([a, b]) => b - a >= JITTER_PRESS_SEC)
    .map(([a, b]) => [a, b] as PedalSpan)
    .sort((x, y) => x[0] - y[0]);

  // Real lifts: an instant (or near-instant) lift-and-press becomes lift at the chord, press 0.1 s later
  if (PEDAL_SETTINGS.realLifts) {
    const out: PedalSpan[] = [];
    for (const sp of spans) {
      const last = out[out.length - 1];
      if (last && sp[0] - last[1] < MIN_LIFT_SEC) {
        const start = Math.max(sp[0], last[1] + MIN_LIFT_SEC);
        if (sp[1] - start >= JITTER_PRESS_SEC) out.push([start, sp[1]]);
        else last[1] = Math.max(last[1], sp[1]); // too short to stand alone: part of the last press
      } else {
        out.push(sp);
      }
    }
    spans = out;
  }

  // Long holds: change the pedal where the harmony changes
  if (PEDAL_SETTINGS.splitLongHolds && notes && notes.length) {
    spans = spans.flatMap((sp) =>
      sp[1] - sp[0] > PEDAL_SETTINGS.splitHoldsOver ? splitAtBassChanges(sp, notes) : [sp]
    );
  }

  const clean = spans.filter(([a, b]) => b - a >= JITTER_PRESS_SEC && b - a <= PEDAL_SETTINGS.maxPress);
  return clean.length ? clean : undefined;
}

/** Who presses which part of the pedal on this level: the player (shown) or auto-pedal. */
export function pedalRoles(
  pedal: PedalSpan[] | undefined,
  level: PlayDifficulty
): { player: PedalSpan[]; auto: PedalSpan[] } {
  if (!pedal) return { player: [], auto: [] };
  if (level === 'expert') return { player: pedal, auto: [] };
  if (level === 'hard') {
    const long = (sp: PedalSpan) => sp[1] - sp[0] >= PEDAL_SETTINGS.hardPlayerMinPress;
    return { player: pedal.filter(long), auto: pedal.filter((sp) => !long(sp)) };
  }
  return { player: [], auto: pedal };
}

/** Moments of quick pedal changes (the lift of a lift-and-press-again), for drawing lines. */
export function pedalChanges(spans: PedalSpan[] | undefined): number[] {
  if (!spans) return [];
  const out: number[] = [];
  for (let i = 0; i + 1 < spans.length; i++) {
    if (spans[i + 1][0] - spans[i][1] <= QUICK_CHANGE_SEC) out.push(spans[i][1]);
  }
  return out;
}

export const pedalDownAt = (spans: PedalSpan[] | undefined, t: number) =>
  !!spans && spans.some(([a, b]) => t >= a && t < b);
