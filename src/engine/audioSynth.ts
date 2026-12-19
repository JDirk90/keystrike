import type { InstrumentId } from '../types';
import { midiToFrequency } from './musicUtils';

interface ActiveVoice {
  key: string;
  stop: (releaseSeconds?: number) => void;
  heldByKey: boolean;
  startedAt: number;
  releaseDefault: number;
}

const MAX_VOICES_SAMPLED = 48; // recorded grand piano uses 1 buffer node per note (lightweight)
const MAX_VOICES_SYNTH = 24; // multi-oscillator synth voices stay capped for smooth mobile playback

/**
 * Recorded grand piano for the "Grand Piano" sound (v20): Salamander Grand Piano V3 by Alexander
 * Holm (Yamaha C5), CC BY 3.0 (credit in public/samples/piano/CREDITS.txt and the Sound menu).
 * One recording every three notes, A0 to C8 (30 MP3s, 2 MB); each note plays the nearest
 * recording, pitched at most one semitone (about 6% faster or slower). Real recordings fade naturally, so dense chords blend
 * instead of turning to mush (Jaden heard "Blue (Da Ba Dee)" on Expert as garbage with the synth).
 * Until they load, the synthesised piano below plays.
 */
const PIANO_SAMPLE_NAMES: [string, number][] = (() => {
  const out: [string, number][] = [['A0', 21]];
  for (let oct = 1; oct <= 7; oct++) {
    const c = 12 * (oct + 1);
    out.push([`C${oct}`, c], [`Ds${oct}`, c + 3], [`Fs${oct}`, c + 6], [`A${oct}`, c + 9]);
  }
  out.push(['C8', 108]);
  return out;
})();
/**
 * Which sounds play the recorded grand piano on the tablet/PC (v20, Jaden: "always hear these piano
 * notes ... except for 8bit"): the song-pack sounds. With a piano connected nothing changes: the piano
 * plays the proper sound for each song. The 16 extra Sound-menu sounds keep their own tablet versions.
 * TO UNDO: shrink this to just 'piano' (only Grand Piano uses the recordings).
 */
export const TABLET_PIANO_VOICES = new Set<InstrumentId>([
  'piano',
  'epiano',
  'musicbox',
  'harpsichord',
  'organ',
  'strings',
]);
const PIANO_SAMPLE_LEVEL = 1.3; // matches the synth piano's loudness (samples are normalised first)
const MASTER_LEVEL = 0.55;

/** Voices that build their own tone colour and skip the shared lowpass filter. */
const NO_LOWPASS_VOICES = new Set<InstrumentId>([
  'chiptune',
  'musicbox',
  'xylophone',
  'kalimba',
  'steeldrums',
  'choir',
  'scat',
  'dog',
  'bird',
  'laughing',
]);

/** First three formant frequencies (Hz) of sung vowels; "l" and "w" are the consonant shapes. */
type Vowel = 'a' | 'o' | 'u' | 'e' | 'i' | 'l' | 'w';
const VOWELS: Record<Vowel, [number, number, number]> = {
  a: [800, 1150, 2900], // "aah"
  o: [450, 800, 2830], // "oh"
  u: [325, 700, 2530], // "ooh"
  e: [400, 1700, 2600], // "eh"
  i: [300, 2200, 3000], // "ee"
  l: [350, 1250, 2700], // tongue "l"
  w: [300, 610, 2200], // lips "w" / "b"
};
const FORMANT_Q = [9, 12, 20];
const FORMANT_GAIN = [1, 0.55, 0.3];

/** Jazz Scat cycles through these syllables, one per note: [start shape, vowel]. */
const SCAT_SYLLABLES: [Vowel, Vowel][] = [
  ['l', 'a'], // la
  ['l', 'a'], // la
  ['w', 'u'], // doo
  ['w', 'a'], // ba
  ['l', 'i'], // lee
  ['l', 'a'], // la
  ['w', 'o'], // bop
];

/**
 * Polyphonic Web Audio synthesizer: the tablet/PC fallback sound for every instrument in
 * instruments.ts (the Roland plays its own tones when connected).
 * Strictly disconnects finished audio graphs on `onended` and caps polyphony so mobile
 * tablets stay butter-smooth even on dense 15–20 NPS charts.
 */
export class PianoAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices = new Map<string, ActiveVoice>();
  private sustainDown = false;
  private currentVoice: InstrumentId = 'piano';
  private noiseBuffer: AudioBuffer | null = null;
  private pianoSamples: { midi: number; buffer: AudioBuffer; gain: number }[] = [];
  private pianoLoadStarted = false;

  /** Load the recorded piano once (in the background; failures just keep the synth piano). */
  private loadPianoSamples(ctx: AudioContext) {
    if (this.pianoLoadStarted) return;
    this.pianoLoadStarted = true;
    for (const [name, midi] of PIANO_SAMPLE_NAMES) {
      fetch(`${import.meta.env.BASE_URL}samples/piano/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
        .then((data) => ctx.decodeAudioData(data))
        .then((decoded) => {
          // Mono (half the memory) and normalised to the same peak
          const mono = ctx.createBuffer(1, decoded.length, decoded.sampleRate);
          const out = mono.getChannelData(0);
          const chans = decoded.numberOfChannels;
          let peak = 0;
          for (let c = 0; c < chans; c++) {
            const d = decoded.getChannelData(c);
            for (let i = 0; i < d.length; i++) out[i] += d[i] / chans;
          }
          for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
          this.pianoSamples.push({ midi, buffer: mono, gain: peak > 0 ? 0.7 / peak : 1 });
          this.pianoSamples.sort((a, b) => a.midi - b.midi);
        })
        .catch(() => undefined);
    }
  }

  /** The recording nearest this note, if loaded. */
  private nearestPianoSample(midi: number) {
    let best: { midi: number; buffer: AudioBuffer; gain: number } | null = null;
    for (const s of this.pianoSamples) {
      if (!best || Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    }
    return best && Math.abs(best.midi - midi) <= 3 ? best : null;
  }
  private scatStep = 0;
  private volume = 1;

  /** Tablet loudness, 0..1 (Sound menu). */
  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(MASTER_LEVEL * this.volume, this.ctx.currentTime, 0.02);
    }
  }

  /** One second of white noise, made once and looped by every noise source. */
  private getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
    if (!this.noiseBuffer || this.noiseBuffer.sampleRate !== ctx.sampleRate) {
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    return this.noiseBuffer;
  }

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
      this.masterGain.gain.value = MASTER_LEVEL * this.volume;
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
      this.loadPianoSamples(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  // The tablet sound sustains if the player's real pedal OR the game's auto-pedal is down
  private physicalSustain = false;
  private autoSustain = false;

  /** The player's own sustain pedal. */
  public setSustain(down: boolean) {
    this.physicalSustain = down;
    this.applySustain();
  }

  /** Auto-pedal (Easy / Medium / Listen): the game presses the pedal for the player (engine/pedal.ts). */
  public setAutoSustain(down: boolean) {
    this.autoSustain = down;
    this.applySustain();
  }

  private applySustain() {
    const down = this.physicalSustain || this.autoSustain;
    const wasDown = this.sustainDown;
    this.sustainDown = down;
    if (wasDown && !down) {
      // Pedal lifted: every note whose finger/duration already ended damps cleanly
      for (const [key, voice] of this.voices.entries()) {
        if (!voice.heldByKey) {
          voice.stop(voice.releaseDefault);
          this.voices.delete(key);
        }
      }
    }
  }

  private enforcePolyphonyCap(maxVoices: number) {
    if (this.voices.size < maxVoices) return;
    // Evict oldest already-released backing voice first, then oldest backing, then oldest player
    const rank = (v: ActiveVoice) =>
      (v.key.startsWith('backing:') ? 0 : 2) + (v.heldByKey ? 1 : 0);
    let victim: ActiveVoice | null = null;
    let victimRank = 99;
    for (const v of this.voices.values()) {
      const r = rank(v);
      if (!victim || r < victimRank || (r === victimRank && v.startedAt < victim.startedAt)) {
        victim = v;
        victimRank = r;
      }
    }
    if (victim) {
      victim.stop(0.06);
      this.voices.delete(victim.key);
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

    const voiceType = this.currentVoice;
    const isBacking = channel === 'backing';
    const sampledPiano = TABLET_PIANO_VOICES.has(voiceType) ? this.nearestPianoSample(midi) : null;

    this.enforcePolyphonyCap(sampledPiano ? MAX_VOICES_SAMPLED : MAX_VOICES_SYNTH);

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const vel = Math.max(0.1, Math.min(1, velocity));

    // Every sound source (tone oscillators, LFOs, noise). oscs[0] is always a tone oscillator.
    const oscs: AudioScheduledSourceNode[] = [];
    const toneOscs: OscillatorNode[] = [];
    const nodesToDisconnect: AudioNode[] = [];

    const env = ctx.createGain();
    nodesToDisconnect.push(env);

    // Only allocate a lowpass BiquadFilter when the voice actually shapes cutoff
    let targetNode: AudioNode = env;
    let filter: BiquadFilterNode | null = null;
    if (!NO_LOWPASS_VOICES.has(voiceType)) {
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
      toneOscs.push(osc);
      nodesToDisconnect.push(osc, g);
      return { osc, g };
    };

    /** Vowel shaping: parallel band-pass filters ("formants"). Oscillators added afterwards feed it. */
    const addFormants = (vowel: Vowel, makeup: number, out: AudioNode = env) => {
      const input = ctx.createGain();
      nodesToDisconnect.push(input);
      const bands: BiquadFilterNode[] = [];
      // Background (backing) notes use the two main vowel bands only: lighter, barely audible difference
      VOWELS[vowel].slice(0, isBacking ? 2 : 3).forEach((f, i) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f, now);
        bp.Q.value = FORMANT_Q[i];
        const bg = ctx.createGain();
        bg.gain.value = FORMANT_GAIN[i] * makeup;
        input.connect(bp).connect(bg).connect(out);
        bands.push(bp);
        nodesToDisconnect.push(bp, bg);
      });
      targetNode = input;
      return bands;
    };

    /** Glide the formants from one vowel to another (e.g. "l" -> "a" makes "la"). */
    const glideVowel = (bands: BiquadFilterNode[], from: Vowel, to: Vowel, at: number, overSec: number) => {
      bands.forEach((bp, i) => {
        bp.frequency.setValueAtTime(VOWELS[from][i], at);
        bp.frequency.linearRampToValueAtTime(VOWELS[to][i], at + overSec);
      });
    };

    /** Pitch wobble on every tone oscillator, fading in after `delaySec`. */
    const addVibrato = (rateHz: number, depthCents: number, delaySec = 0) => {
      if (isBacking) return; // background notes skip vibrato to stay light
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = rateHz;
      depth.gain.setValueAtTime(0, now);
      depth.gain.setValueAtTime(0, now + delaySec);
      depth.gain.linearRampToValueAtTime(depthCents, now + delaySec + 0.25);
      lfo.connect(depth);
      for (const o of toneOscs) depth.connect(o.detune);
      lfo.start(now);
      oscs.push(lfo);
      nodesToDisconnect.push(lfo, depth);
    };

    /** Filtered noise (breath, clicks, bursts). Returns its gain so callers can shape it. */
    const addNoise = (
      gainAmt: number,
      type: BiquadFilterType,
      filterHz: number,
      q = 1,
      dest: AudioNode = env
    ) => {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      src.loop = true;
      const nf = ctx.createBiquadFilter();
      nf.type = type;
      nf.frequency.value = Math.min(ctx.sampleRate / 2 - 100, filterHz);
      nf.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gainAmt, now);
      src.connect(nf).connect(g).connect(dest);
      src.start(now);
      oscs.push(src);
      nodesToDisconnect.push(src, nf, g);
      return g;
    };

    /** Short burst: gain jumps to `peak` then dies away over `decaySec`. */
    const burst = (g: GainNode, peak: number, decaySec: number, at = now) => {
      g.gain.setValueAtTime(peak, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + decaySec);
    };

    let releaseDefault = 0.2;
    let maxNaturalDur = 4.2;

    // On the tablet/PC, the song-pack sounds (except 8-bit) play the recorded grand piano (v20)
    if (sampledPiano) {
      // Recorded grand piano (Salamander): nearest recording (at most a semitone away), pitched; it fades on its own
      const sample = sampledPiano;
      const rate = Math.pow(2, (midi - sample.midi) / 12);
      const src = ctx.createBufferSource();
      src.buffer = sample.buffer;
      src.playbackRate.setValueAtTime(rate, now);
      src.connect(targetNode);
      src.start(now);
      oscs.push(src);
      nodesToDisconnect.push(src);
      if (filter) {
        // softer notes sound gently warmer without getting muffled on quiet ballads
        filter.Q.value = 0.5;
        filter.frequency.setValueAtTime(Math.min(18000, 2800 + Math.pow(vel, 1.4) * 14000), now);
      }
      const level = baseAmp * sample.gain * PIANO_SAMPLE_LEVEL;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(level, now + 0.003);
      releaseDefault = 0.42; // natural grand piano damper fade
      maxNaturalDur = sample.buffer.duration / rate;
    } else if (voiceType === 'epiano') {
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
    } else if (voiceType === 'trumpet') {
      // Bright brass: two saws, filter opens fast for the "bwah", vibrato after a moment
      addOsc('sawtooth', 1, 0.34, -4);
      addOsc('sawtooth', 1, 0.34, 4);
      if (filter) {
        filter.Q.value = 2;
        filter.frequency.setValueAtTime(freq * 1.2, now);
        filter.frequency.exponentialRampToValueAtTime(Math.min(6500, freq * 7), now + 0.07);
        filter.frequency.exponentialRampToValueAtTime(Math.min(5000, freq * 4.5), now + 0.4);
      }
      if (!isBacking) addVibrato(5.5, 12, 0.35);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.03);
      env.gain.linearRampToValueAtTime(baseAmp * 0.78, now + 0.2);
      releaseDefault = 0.12;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'tuba') {
      // Big round oom-pah: scoops up into pitch, dark filter
      const a = addOsc('sawtooth', 1, 0.45);
      const b = addOsc('square', 1, 0.22);
      for (const { osc } of [a, b]) {
        osc.frequency.setValueAtTime(freq * 0.94, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.07);
      }
      if (filter) {
        filter.frequency.setValueAtTime(freq * 1.1, now);
        filter.frequency.exponentialRampToValueAtTime(Math.min(1400, freq * 3.5), now + 0.06);
        filter.frequency.exponentialRampToValueAtTime(Math.min(1000, freq * 2.5), now + 0.5);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.1, now + 0.04);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.55, now + 0.6);
      releaseDefault = 0.1;
      maxNaturalDur = 5.0;
    } else if (voiceType === 'accordion') {
      // Reeds tuned slightly apart give the wobbly "musette" sound
      addOsc('sawtooth', 1, 0.26, -11);
      addOsc('sawtooth', 1, 0.26, 11);
      addOsc('square', 1, 0.12);
      if (filter) filter.frequency.setValueAtTime(Math.min(5000, freq * 5), now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.8, now + 0.035);
      env.gain.setValueAtTime(baseAmp * 0.75, now + 0.08);
      releaseDefault = 0.1;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'banjo') {
      // Twangy pluck: bright attack that dulls quickly, short ring, pick click
      addOsc('sawtooth', 1, 0.42);
      addOsc('square', 2, 0.14);
      if (filter) {
        filter.Q.value = 3;
        filter.frequency.setValueAtTime(Math.min(9000, freq * 11), now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 2), now + 0.18);
      }
      if (!isBacking) burst(addNoise(0.2, 'highpass', 3500), 0.2, 0.025);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.003);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.12, now + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      releaseDefault = 0.08;
      maxNaturalDur = 1.05;
    } else if (voiceType === 'xylophone') {
      // Wooden bar: fundamental plus a tuned 3rd partial, very short
      addOsc('sine', 1, 0.75);
      const p = addOsc('sine', 3, 0.3 * vel);
      burst(p.g, 0.3 * vel, 0.08);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.05, now + 0.002);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.1, now + 0.3);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      releaseDefault = 0.08;
      maxNaturalDur = 0.65;
    } else if (voiceType === 'kalimba') {
      // Thumb piano: soft round tone with a quick metallic "tink"
      addOsc('sine', 1, 0.8);
      const tink = addOsc('sine', 5.4, 0.22);
      burst(tink.g, 0.22, 0.06);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.05, now + 0.003);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.2, now + 0.5);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
      releaseDefault = 0.2;
      maxNaturalDur = 1.45;
    } else if (voiceType === 'steeldrums') {
      // Island pan: tiny pitch "bloop" into the note, bright overtones
      const a = addOsc('sine', 1, 0.6);
      addOsc('sine', 2, 0.3);
      const c = addOsc('sine', 3, 0.14);
      burst(c.g, 0.14, 0.25);
      a.osc.frequency.setValueAtTime(freq * 1.03, now);
      a.osc.frequency.exponentialRampToValueAtTime(freq, now + 0.04);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.0, now + 0.004);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.25, now + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
      releaseDefault = 0.18;
      maxNaturalDur = 1.25;
    } else if (voiceType === 'ocarina') {
      // Pure hollow flute tone with breath and gentle vibrato
      addOsc('sine', 1, 0.8);
      addOsc('triangle', 1, 0.12);
      if (filter) filter.frequency.setValueAtTime(Math.min(4000, freq * 3), now);
      if (!isBacking) addNoise(0.05, 'bandpass', freq * 2, 6);
      addVibrato(5, 10, 0.25);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.05);
      env.gain.setValueAtTime(baseAmp * 0.9, now + 0.1);
      releaseDefault = 0.12;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'choir') {
      // Three slightly out-of-tune singers on "aah", slow swell, vibrato, a little breath
      addFormants('a', 2.6);
      if (isBacking) {
        addOsc('sawtooth', 1, 0.6);
      } else {
        addOsc('sawtooth', 1, 0.3, -10);
        addOsc('sawtooth', 1, 0.3, 0);
        addOsc('sawtooth', 1, 0.3, 11);
      }
      addVibrato(5.2, 14, 0.15);
      if (!isBacking) addNoise(0.04, 'highpass', 1500, 0.7, targetNode);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.9, now + 0.18);
      env.gain.setValueAtTime(baseAmp * 0.85, now + 0.25);
      releaseDefault = 0.35;
      maxNaturalDur = 8.0;
    } else if (voiceType === 'humming') {
      // Closed-mouth "mmm": soft, dark, warm
      addOsc('triangle', 1, 0.65);
      addOsc('sine', 1, 0.4);
      if (!isBacking) addOsc('sine', 2, 0.1);
      if (filter) {
        filter.Q.value = 1.5;
        filter.frequency.setValueAtTime(Math.min(1000, freq * 2.2), now);
      }
      addVibrato(5, 10, 0.2);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.1);
      env.gain.setValueAtTime(baseAmp * 0.9, now + 0.15);
      releaseDefault = 0.25;
      maxNaturalDur = 8.0;
    } else if (voiceType === 'scat') {
      // "La la doo ba lee la bop": each note sings the next syllable, with a jazzy scoop up
      const [from, to] = SCAT_SYLLABLES[this.scatStep++ % SCAT_SYLLABLES.length];
      const bands = addFormants(from, 2.4);
      const v = addOsc('sawtooth', 1, 0.5);
      if (!isBacking) addOsc('triangle', 1, 0.2);
      v.osc.frequency.setValueAtTime(freq * 0.95, now);
      v.osc.frequency.exponentialRampToValueAtTime(freq, now + 0.06);
      glideVowel(bands, from, to, now + 0.015, 0.07);
      addVibrato(5.5, 12, 0.3);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.02);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.5, now + 1.5);
      releaseDefault = 0.12;
      maxNaturalDur = 5.0;
    } else if (voiceType === 'dog') {
      // "Woof": rough voice that opens from "w" to "ah" and drops in pitch, all in a blink
      const bands = addFormants('w', 3.2);
      const a = addOsc('sawtooth', 1, 0.5);
      const layers: [OscillatorNode, number][] = [[a.osc, 1]];
      if (!isBacking) layers.push([addOsc('square', 0.5, 0.25).osc, 0.5]);
      for (const [osc, mult] of layers) {
        osc.frequency.setValueAtTime(freq * mult * 1.3, now);
        osc.frequency.exponentialRampToValueAtTime(freq * mult * 0.7, now + 0.16);
      }
      glideVowel(bands, 'w', 'a', now, 0.035);
      glideVowel(bands, 'a', 'u', now + 0.08, 0.1);
      burst(addNoise(0.3, 'bandpass', 1100, 1.2, targetNode), 0.3, 0.12);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.2, now + 0.012);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.4, now + 0.12);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      releaseDefault = 0.05;
      maxNaturalDur = 0.25;
    } else if (voiceType === 'bird') {
      // Three quick tweets, high up, with a fluttery trill
      const base = Math.max(1400, Math.min(5200, freq * 4));
      const t = addOsc('sine', 1, 0.8);
      t.osc.frequency.setValueAtTime(base, now);
      env.gain.setValueAtTime(0.0001, now);
      for (let k = 0; k < 3; k++) {
        const at = now + k * 0.14;
        t.osc.frequency.setValueAtTime(base * 0.8, at);
        t.osc.frequency.exponentialRampToValueAtTime(base * 1.3, at + 0.05);
        t.osc.frequency.exponentialRampToValueAtTime(base * 0.95, at + 0.1);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.linearRampToValueAtTime(baseAmp * 0.8, at + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
      }
      addVibrato(28, 90);
      releaseDefault = 0.04;
      maxNaturalDur = 0.45;
    } else if (voiceType === 'laughing') {
      // "Ha-ha-ha-ha": breathy "ah" pulsing about 6 times a second, sliding down in pitch
      const pulse = ctx.createGain();
      pulse.gain.value = 0.5;
      pulse.connect(env);
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.frequency.value = 6.2;
      lfoDepth.gain.value = 0.5;
      lfo.connect(lfoDepth).connect(pulse.gain);
      nodesToDisconnect.push(pulse, lfoDepth);
      addFormants('a', 2.8, pulse);
      const v = addOsc('sawtooth', 1, 0.45);
      v.osc.frequency.setValueAtTime(freq * 1.2, now);
      v.osc.frequency.exponentialRampToValueAtTime(freq * 0.8, now + 1.1);
      if (!isBacking) addNoise(0.12, 'highpass', 900, 0.7, targetNode);
      lfo.start(now);
      oscs.push(lfo);
      nodesToDisconnect.push(lfo);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.05, now + 0.02);
      env.gain.setValueAtTime(baseAmp * 1.0, now + 0.6);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
      releaseDefault = 0.1;
      maxNaturalDur = 1.35;
    } else if (voiceType === 'bottle') {
      // Blowing across a bottle: hollow tone buried in breath
      addOsc('sine', 1, 0.7);
      if (filter) filter.frequency.setValueAtTime(Math.min(3000, freq * 2.5), now);
      addNoise(0.35, 'bandpass', freq, 14);
      if (!isBacking) addNoise(0.04, 'bandpass', freq * 3, 1);
      addVibrato(4, 8, 0.3);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 0.95, now + 0.12);
      env.gain.setValueAtTime(baseAmp * 0.9, now + 0.18);
      releaseDefault = 0.2;
      maxNaturalDur = 6.0;
    } else if (voiceType === 'orchhit') {
      // BWAMP: a whole orchestra hits one chord (octaves + fifth) and stops
      addOsc('sawtooth', 1, 0.3, -6);
      addOsc('sawtooth', 1, 0.3, 6);
      addOsc('sawtooth', 0.5, 0.25);
      if (!isBacking) {
        addOsc('sawtooth', 1.5, 0.15);
        addOsc('sawtooth', 2, 0.15);
      }
      if (filter) {
        filter.frequency.setValueAtTime(Math.min(9000, freq * 14), now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(500, freq * 2.5), now + 0.3);
      }
      if (!isBacking) burst(addNoise(0.25, 'highpass', 2000), 0.25, 0.06);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(baseAmp * 1.1, now + 0.005);
      env.gain.exponentialRampToValueAtTime(baseAmp * 0.2, now + 0.3);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      releaseDefault = 0.08;
      maxNaturalDur = 0.65;
    } else {
      // Default: Warm electric-grand piano (synthesised; also the fallback while recordings load)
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

    let releaseTimer: number | null = null;
    const clearReleaseTimer = () => {
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
    };

    let cleaned = false;
    const cleanupGraph = () => {
      if (cleaned) return;
      cleaned = true;
      clearReleaseTimer();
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
      clearReleaseTimer();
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
      heldByKey: true,
      startedAt: now,
      releaseDefault,
    };
    this.voices.set(voiceKey, voice);

    // Guarantee full audio node disconnection the instant the primary oscillator finishes
    oscs[0].onended = cleanupGraph;

    // Hard safety stop so held or sustained notes can never leak forever
    for (const osc of oscs) {
      osc.stop(now + maxNaturalDur + 0.25);
    }

    if (autoReleaseSec !== undefined) {
      // Timed playback (Listen / Fill In Extra Notes): release after the note's written length,
      // unless the sustain pedal is currently down — in which case applySustain() damps it when lifted.
      const holdSec = Math.max(0.06, Math.min(autoReleaseSec, maxNaturalDur));
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        if (stopped || cleaned) return;
        voice.heldByKey = false;
        if (this.sustainDown) return;
        voice.stop(releaseDefault);
        if (this.voices.get(voiceKey) === voice) {
          this.voices.delete(voiceKey);
        }
      }, holdSec * 1000);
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
    voice.stop(voice.releaseDefault);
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
