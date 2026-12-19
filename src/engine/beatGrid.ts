import type { NoteEvent, SongData } from '../types';

export interface BeatGrid {
  /** Whether a steady horizontal beat/measure grid actually fits this song's notes. */
  showLines: boolean;
  /** Beat tempo (quarter-note BPM) to use for the grid and metronome. */
  bpm: number;
  /** Time (seconds) of beat 0 / first bar anchor. */
  phase: number;
  /** Quarter-note beats per measure (4 for 4/4, 3 for 3/4 or 6/8, 2 for 2/4). */
  beatsPerMeasure: number;
}

const HOP_SEC = 0.02; // 20 ms onset envelope resolution
const MAX_ANALYZE_SEC = 90;

interface Cluster {
  time: number;
  weight: number;
}

function buildClusters(notes: NoteEvent[]): Cluster[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time);
  const clusters: Cluster[] = [];
  for (let i = 0; i < sorted.length; ) {
    const t = sorted[i].time;
    let j = i + 1;
    let maxVel = sorted[i].velocity;
    while (j < sorted.length && sorted[j].time - t <= 0.04) {
      if (sorted[j].velocity > maxVel) maxVel = sorted[j].velocity;
      j++;
    }
    clusters.push({ time: t, weight: 0.5 + maxVel });
    i = j;
  }
  return clusters;
}

function scoreGrid(clusters: Cluster[], bpm: number, phase: number): { onBeat: number; onHalf: number } {
  if (clusters.length === 0) return { onBeat: 0, onHalf: 0 };
  const beatSec = 60 / bpm;
  const halfSec = beatSec / 2;
  let onBeat = 0;
  let onHalf = 0;
  for (const c of clusters) {
    const rem = (((c.time - phase) % beatSec) + beatSec) % beatSec;
    const distBeat = Math.min(rem, beatSec - rem);
    const remH = (((c.time - phase) % halfSec) + halfSec) % halfSec;
    const distHalf = Math.min(remH, halfSec - remH);
    if (distBeat <= 0.065) onBeat++;
    if (distHalf <= 0.065) onHalf++;
  }
  return { onBeat: onBeat / clusters.length, onHalf: onHalf / clusters.length };
}

function bestPhaseForBpm(env: Float32Array, bins: number, bpm: number): { phase: number; norm: number } {
  const period = (60 / bpm) / HOP_SEC;
  const steps = Math.max(1, Math.floor(period));
  let bestP = 0;
  let bestNorm = -1;
  for (let p = 0; p < steps; p++) {
    let score = 0;
    let hits = 0;
    for (let t = p; t < bins; t += period) {
      const idx = Math.round(t);
      if (idx >= 0 && idx < bins) {
        score += env[idx];
        if (idx > 0) score += env[idx - 1] * 0.4;
        if (idx + 1 < bins) score += env[idx + 1] * 0.4;
        hits++;
      }
    }
    const norm = score / Math.max(1, hits);
    if (norm > bestNorm) {
      bestNorm = norm;
      bestP = p;
    }
  }
  return { phase: bestP * HOP_SEC, norm: bestNorm };
}

/**
 * Computes a truthful beat/measure grid for a song directly inside the game.
 * - Trusts real file BPMs & time signatures (3/4, 6/8, 4/4, etc.).
 * - For missing or placeholder 120 BPM files (common in audio-converted covers),
 *   automatically checks for a real steady tempo across 60..160 BPM.
 * - Hides horizontal beat lines if no rigid grid genuinely fits the playing (e.g. free rubato),
 *   so misleading lines never drift crookedly across musical notes.
 */
export function computeBeatGrid(song: SongData): BeatGrid {
  const beatsPerMeasure = Math.max(2, Math.min(6, Math.round(song.beatsPerMeasure ?? 4)));
  const fileBpm = song.bpm > 20 && song.bpm < 300 ? song.bpm : 120;

  if (song.notes.length < 8) {
    return { showLines: song.bpm > 0, bpm: fileBpm, phase: 0, beatsPerMeasure };
  }

  // Built-in songs and Practice warmups are strictly quantized on their exact BPM
  if (song.source === 'builtin') {
    return { showLines: true, bpm: fileBpm, phase: 0, beatsPerMeasure };
  }

  const clusters = buildClusters(song.notes);
  const maxT = Math.min(MAX_ANALYZE_SEC, Math.max(1, clusters[clusters.length - 1].time));
  const bins = Math.ceil(maxT / HOP_SEC) + 2;
  const raw = new Float32Array(bins);
  for (const c of clusters) {
    if (c.time > maxT) break;
    const i = Math.round(c.time / HOP_SEC);
    if (i >= 0 && i < bins) raw[i] += c.weight;
  }
  const env = new Float32Array(bins);
  for (let i = 1; i < bins - 1; i++) {
    env[i] = raw[i - 1] * 0.25 + raw[i] * 0.5 + raw[i + 1] * 0.25;
  }

  // First test the file's own BPM (using phase 0 if it already fits cleanly, else best aligned phase)
  const fileZero = scoreGrid(clusters, fileBpm, 0);
  const fileBest = bestPhaseForBpm(env, bins, fileBpm);
  const fileAligned = scoreGrid(clusters, fileBpm, fileBest.phase);
  const usePhase = fileZero.onHalf >= fileAligned.onHalf - 0.04 ? 0 : fileBest.phase;
  const fileScore = usePhase === 0 ? fileZero : fileAligned;

  const isSuspectPlaceholder = !song.hasExplicitTempo || Math.abs(fileBpm - 120) < 0.5;

  // If the file gave a real non-120 BPM (or a 120 BPM that genuinely matches like Jingle Bells), trust it!
  if (!isSuspectPlaceholder || fileScore.onHalf >= 0.55) {
    return {
      showLines: fileScore.onHalf >= 0.42,
      bpm: fileBpm,
      phase: usePhase,
      beatsPerMeasure,
    };
  }

  // Otherwise search 60..160 BPM for a real steady tempo (handles audio-converted songs cleanly)
  let bestBpm = fileBpm;
  let bestPhase = usePhase;
  let bestNorm = -1;
  for (let bpm = 60; bpm <= 160; bpm += 1) {
    const prior = bpm >= 72 && bpm <= 138 ? 1.0 : 0.92;
    const res = bestPhaseForBpm(env, bins, bpm);
    const weighted = res.norm * prior;
    if (weighted > bestNorm) {
      bestNorm = weighted;
      bestBpm = bpm;
      bestPhase = res.phase;
    }
  }

  const detScore = scoreGrid(clusters, bestBpm, bestPhase);
  const steady = detScore.onHalf >= 0.48 && detScore.onBeat >= 0.24;

  return {
    showLines: steady,
    bpm: steady ? bestBpm : fileBpm,
    phase: steady ? bestPhase : 0,
    beatsPerMeasure,
  };
}
