import type { PlayDifficulty } from '../types';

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
 * Safety: presses shorter than 0.15 s are transcription jitter and are dropped; presses longer
 * than 15 s are treated as glitches (a stuck pedal in the file) and dropped. Auto-pedal always
 * lets go when playback stops or the song ends.
 *
 * TO UNDO: PEDAL_SETTINGS.autoPedal = false (no auto-pedal); .showPedal = false (nothing drawn);
 * .hardPlayerMinPress = 0 (Hard = full pedal like Expert) or a very large number (Hard = all auto).
 */
export const PEDAL_SETTINGS = {
  autoPedal: true,
  showPedal: true,
  hardPlayerMinPress: 1.5, // seconds: Hard players take presses at least this long
  maxPress: 15, // seconds: longer presses are glitches and ignored
};

export type PedalSpan = [number, number]; // seconds: pedal down .. pedal up

const JITTER_PRESS_SEC = 0.15; // shorter presses are transcription jitter, dropped
export const QUICK_CHANGE_SEC = 0.3; // lift + re-press within this = one "pedal change"

/** The song's real pedal part, cleaned of jitter and glitches. Undefined if the song has none. */
export function cleanPedal(pedal: PedalSpan[] | undefined): PedalSpan[] | undefined {
  if (!pedal || pedal.length === 0) return undefined;
  const clean = pedal
    .filter(([a, b]) => b - a >= JITTER_PRESS_SEC && b - a <= PEDAL_SETTINGS.maxPress)
    .map(([a, b]) => [a, b] as PedalSpan);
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
