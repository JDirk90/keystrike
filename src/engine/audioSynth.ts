import type { InstrumentId } from '../types';
import { midiToFrequency } from './musicUtils';

interface ActiveVoice {
  key: string;
  stop: (releaseSeconds?: number) => void;
  heldByKey: boolean;
  startedAt: number;
}

const MAX_VOICES = 22;

/**
 * High-performance polyphonic Web Audio synthesizer supporting 7 distinct instruments:
 * Grand Piano, Electric Piano, Music Box, Harpsichord, Pipe Organ, Strings, and 8-Bit Chiptune.
 * Strictly disconnects finished audio graphs on `onended` and caps polyphony so mobile
 * tablets stay butter-smooth even on dense 15–20 NPS charts.
 */
export class PianoAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices = new Map<string, ActiveVoice>();
  private sustainDown = false;
  private currentVoice: InstrumentId = 'piano';

  public setVoice(voice: InstrumentId) {
    this.currentVoice = voice;
  }

  public getVoice(): InstrumentId {
    return this.currentVoice;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.55;
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  public setSustain(down: boolean) {
    this.sustainDown = down;
    if (!down) {
      for (const [key, voice] of this.voices.entries()) {
        if (!voice.heldByKey) {
          voice.stop(0.24);
          this.voices.delete(key);
        }
      }
    }
  }

  private enforcePolyphonyCap() {
    if (this.voices.size < MAX_VOICES) return;
    // Evict oldest voice (preferring backing voices first so player notes stay crisp)
    let oldest: ActiveVoice | null = null;
    for (const v of this.voices.values()) {
      const isBacking = v.key.startsWith('backing:');
      const oldestBacking = oldest ? oldest.key.startsWith('backing:') : false;
      if (
        !oldest ||
        (isBacking && !oldestBacking) ||
        (isBacking === oldestBacking && v.startedAt < oldest.startedAt)
      ) {
        oldest = v;
      }
    }
    if (oldest) {
      oldest.stop(0.03);
      this.voices.delete(oldest.key);
    }
  }

  public noteOn(midi: number, velocity = 0.75, channel = 'player', autoReleaseSec?: number) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const voiceKey = `${channel}:${midi}`;
    const existing = this.voices.get(voiceKey);
    if (existing) {
      existing.stop(0.03);
      this.voices.delete(voiceKey);
    }

    this.enforcePolyphonyCap();

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const vel = Math.max(0.1, Math.min(1, velocity));
    const voiceType = this.currentVoice;
    const isBacking = channel === 'backing';

    const oscs: OscillatorNode[] = [];
    const nodesToDisconnect: AudioNode[] = [];

    const env = ctx.createGain();
    nodesToDisconnect.push(env);

    // Only allocate a BiquadFilter when the voice actually shapes cutoff (skips filter for chiptune/musicbox)
    let targetNode: AudioNode = env;
    let filter: BiquadFilterNode | null = null;
    if (voiceType !== 'chiptune' && voiceType !== 'musicbox') {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.connect(env);
      nodesToDisconnect.push(filter);
      targetNode = filter;
    }

    const baseAmp = (isBacking ? 0.22 : 0.32) * vel;

    const addOsc = (type: OscillatorType, mult: number, gainAmt: number, detuneCents = 0) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, now);
      if (detuneCents !== 0) osc.detune.setValueAtTime(detuneCents, now);
      g.gain.value = gainAmt;
      osc.connect(g).connect(targetNode);
      osc.start(now);
      oscs.push(osc);
      nodesToDisconnect.push(osc, g);
    };

    let releaseDefault = 0.2;
    let maxNaturalDur = 4.2;

    if (voiceType === 'epiano') {
      addOsc('sine', 1, 0.72);
      addOsc('triangle', 2, 0.18 * vel);
      if (!isBacking) addOsc('sine', 4, 0.08 * vel);
      if (filter) {
        filter.frequency.setValueAtTime(Math.min(7000, freq * (4 + vel * 4)), now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(450, freq * 1.9), now + 0.75);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.05, now + 0.007);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.22, now + 2.2);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);
      maxNaturalDur = 3.65;
    } else if (voiceType === 'musicbox') {
      addOsc('sine', 1, 0.65);
      addOsc('sine', 3, 0.22 * vel);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.004);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.14, now + 0.7);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
      releaseDefault = 0.3;
      maxNaturalDur = 1.95;
    } else if (voiceType === 'harpsichord') {
      addOsc('sawtooth', 1, 0.42);
      addOsc('sawtooth', 2, 0.22);
      if (filter) {
        filter.frequency.setValueAtTime(Math.min(9000, freq * 8), now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(800, freq * 3.0), now + 0.35);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.82, now + 0.004);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.15, now + 1.1);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
      releaseDefault = 0.12;
      maxNaturalDur = 1.9;
    } else if (voiceType === 'organ') {
      addOsc('sine', 1, 0.5);
      addOsc('triangle', 2, 0.28);
      if (!isBacking) {
        addOsc('sine', 4, 0.16);
        addOsc('sine', 0.5, 0.2);
      }
      if (filter) filter.frequency.setValueAtTime(Math.min(6000, freq * 6), now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.85, now + 0.025);
      env.gain.setValueAtTime(baseAmp * 0.8, now + 0.05);
      releaseDefault = 0.16;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'strings') {
      addOsc('sawtooth', 1, 0.26, -7);
      addOsc('sawtooth', 1, 0.26, 7);
      if (!isBacking) addOsc('triangle', 2, 0.14);
      if (filter) filter.frequency.setValueAtTime(Math.min(4200, freq * 3.8), now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.82, now + 0.08);
      env.gain.setValueAtTime(baseAmp * 0.78, now + 0.12);
      releaseDefault = 0.32;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'chiptune') {
      addOsc('square', 1, 0.32);
      if (!isBacking) addOsc('square', 2, 0.11);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.58, now + 0.004);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.3, now + 0.25);
      releaseDefault = 0.07;
      maxNaturalDur = 3.0;
    } else {
      // Default: Warm electric-grand piano
      addOsc('triangle', 1, 0.68);
      addOsc('sine', 2, 0.24 * vel);
      if (!isBacking) addOsc('sine', 3, 0.08 * vel);
      if (filter) {
        const peakCutoff = Math.min(9000, freq * (3.5 + vel * 6));
        filter.frequency.setValueAtTime(peakCutoff, now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.1), now + 0.85);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp, now + 0.008);
      const decayTime = Math.max(0.75, 3.2 - (midi - 21) * 0.025);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.18, now + decayTime);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decayTime + 1.5);
      maxNaturalDur = decayTime + 1.55;
    }

    env.connect(this.masterGain);

    let cleaned = false;
    const cleanupGraph = () => {
      if (cleaned) return;
      cleaned = true;
      if (this.voices.get(voiceKey) === voice) {
        this.voices.delete(voiceKey);
      }
      for (const node of nodesToDisconnect) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    };

    let stopped = false;
    const stop = (releaseSeconds = releaseDefault) => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      const rel = Math.max(0.02, releaseSeconds);
      try {
        env.gain.cancelScheduledValues(t);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), t);
        env.gain.exponentialRampToValueAtTime(0.0001, t + rel);
      } catch {
        // ignore if context closed
      }
      const endAt = t + rel + 0.025;
      for (const osc of oscs) {
        try {
          osc.stop(endAt);
        } catch {
          // already stopped
        }
      }
    };

    const voice: ActiveVoice = {
      key: voiceKey,
      stop,
      heldByKey: autoReleaseSec === undefined,
      startedAt: now,
    };
    this.voices.set(voiceKey, voice);

    // Guarantee full audio node disconnection the instant the primary oscillator finishes
    oscs[0].onended = cleanupGraph;

    if (autoReleaseSec !== undefined) {
      // Schedule release directly on Web Audio's hardware clock (zero setTimeout overhead)
      const holdSec = Math.max(0.06, Math.min(autoReleaseSec, maxNaturalDur));
      const relStart = now + holdSec;
      const relEnd = relStart + releaseDefault;
      env.gain.setValueAtTime(Math.max(0.0001, baseAmp * 0.45), relStart);
      env.gain.exponentialRampToValueAtTime(0.0001, relEnd);
      for (const osc of oscs) {
        osc.stop(relEnd + 0.025);
      }
    } else {
      // Hard safety stop so held notes can never leak forever if a noteoff is missed
      for (const osc of oscs) {
        osc.stop(now + maxNaturalDur + 2.0);
      }
    }
  }

  public noteOff(midi: number, channel = 'player') {
    const voiceKey = `${channel}:${midi}`;
    const voice = this.voices.get(voiceKey);
    if (!voice) return;
    voice.heldByKey = false;
    if (channel === 'player' && this.sustainDown) {
      return;
    }
    voice.stop(0.2);
    this.voices.delete(voiceKey);
  }

  public stopAll() {
    for (const voice of this.voices.values()) {
      voice.stop(0.04);
    }
    this.voices.clear();
  }

  public playMetronomeClick(accent: boolean) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 660 : 440, now + 0.035);
    env.gain.setValueAtTime(accent ? 0.25 : 0.14, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(env).connect(this.masterGain);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.05);
  }
}

export const audioSynth = new PianoAudioSynth();
