import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accidental,
  Annotation,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  Voice,
} from 'vexflow';
import type {
  AppSettings,
  HandMode,
  NoteEvent,
  PlayDifficulty,
  SongData,
} from '../types';
import { buildDifficultyNotes, buildDuetNotes } from '../engine/difficultyEngine';
import { applyHandReach } from '../engine/handReach';
import { cleanPedal } from '../engine/pedal';
import { computeBeatGrid } from '../engine/beatGrid';
import { fitNotesToKeyboardSize } from '../engine/musicUtils';
import { assignFingerings } from '../engine/fingering';

interface SheetMusicViewProps {
  song: SongData;
  handMode: HandMode;
  playDifficulty: PlayDifficulty;
  duetDifficulties?: { left: PlayDifficulty; right: PlayDifficulty } | null;
  littleHands?: boolean;
  rightLittleHands?: boolean;
  settings: AppSettings;
  currentTime: number;
  isWaiting: boolean;
  onSeek: (timeSec: number) => void;
  onOpenPauseMenu?: () => void;
}

interface MeasureBox {
  index: number;
  startSec: number;
  endSec: number;
  xStart: number;
  xEnd: number;
  yTop: number;
  yBottom: number;
}

interface StepChord {
  step: number; // 0 .. measureSteps - 1
  midis: number[];
  fingers: Array<number | undefined>;
  durSteps: number;
}

const SHARP_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const FLAT_NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];

// Greedy decomposition of a 16th-note step count into exact standard VexFlow durations
const STEP_DURATIONS: Array<{ steps: number; dur: string; dotted: boolean }> = [
  { steps: 16, dur: 'w', dotted: false },
  { steps: 12, dur: 'h', dotted: true },
  { steps: 8, dur: 'h', dotted: false },
  { steps: 6, dur: 'q', dotted: true },
  { steps: 4, dur: 'q', dotted: false },
  { steps: 3, dur: '8', dotted: true },
  { steps: 2, dur: '8', dotted: false },
  { steps: 1, dur: '16', dotted: false },
];

function splitSteps(total: number): Array<{ steps: number; dur: string; dotted: boolean }> {
  const out: Array<{ steps: number; dur: string; dotted: boolean }> = [];
  let rem = total;
  while (rem > 0) {
    const pick = STEP_DURATIONS.find((d) => d.steps <= rem) ?? STEP_DURATIONS[STEP_DURATIONS.length - 1];
    out.push(pick);
    rem -= pick.steps;
  }
  return out;
}

function preferFlats(notes: NoteEvent[]): boolean {
  let flatBias = 0;
  for (const n of notes) {
    const pc = ((n.midi % 12) + 12) % 12;
    if (pc === 10 || pc === 3 || pc === 8 || pc === 5) flatBias += 1; // Bb, Eb, Ab, F
    if (pc === 6 || pc === 1 || pc === 11) flatBias -= 1; // F#, C#, B
  }
  return flatBias > 0;
}

function midiToVexKey(midi: number, useFlats: boolean): { key: string; letterOct: string; acc: '' | '#' | 'b' } {
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  const raw = (useFlats ? FLAT_NAMES : SHARP_NAMES)[pc];
  const letter = raw[0];
  const acc = raw.length > 1 ? (raw[1] as '#' | 'b') : '';
  return { key: `${raw}/${oct}`, letterOct: `${letter}/${oct}`, acc };
}

function buildHandMeasureNotes(
  chords: StepChord[],
  measureSteps: number,
  clef: 'treble' | 'bass',
  useFlats: boolean,
  showFingers: boolean
): StaveNote[] {
  const restKey = clef === 'treble' ? 'b/4' : 'd/3';
  const out: StaveNote[] = [];

  if (chords.length === 0) {
    // Clean whole/measure rest
    for (const part of splitSteps(measureSteps)) {
      const sn = new StaveNote({
        keys: [restKey],
        duration: `${part.dur}${part.dotted ? 'd' : ''}r`,
        clef,
      });
      if (part.dotted) Dot.buildAndAttach([sn], { all: true });
      out.push(sn);
    }
    return out;
  }

  // Track active accidental per diatonic letter+octave within this measure
  const barAcc = new Map<string, '' | '#' | 'b'>();
  let cursor = 0;

  for (let i = 0; i < chords.length; i++) {
    const ch = chords[i];
    // Leading rest before this chord
    if (ch.step > cursor) {
      for (const part of splitSteps(ch.step - cursor)) {
        const rn = new StaveNote({
          keys: [restKey],
          duration: `${part.dur}${part.dotted ? 'd' : ''}r`,
          clef,
        });
        if (part.dotted) Dot.buildAndAttach([rn], { all: true });
        out.push(rn);
      }
      cursor = ch.step;
    }

    const nextStep = i + 1 < chords.length ? chords[i + 1].step : measureSteps;
    const avail = Math.max(1, nextStep - cursor);
    // Keep note duration clean (snap down to a single clean note value when possible, rest for remainder)
    const wanted = Math.max(1, Math.min(avail, ch.durSteps));
    const mainPart =
      STEP_DURATIONS.find((d) => d.steps <= wanted) ?? STEP_DURATIONS[STEP_DURATIONS.length - 1];

    const parsed = ch.midis.map((m) => midiToVexKey(m, useFlats));
    const sn = new StaveNote({
      keys: parsed.map((p) => p.key),
      duration: `${mainPart.dur}${mainPart.dotted ? 'd' : ''}`,
      clef,
      autoStem: true,
    });

    parsed.forEach((p, idx) => {
      const prev = barAcc.get(p.letterOct) ?? '';
      if (p.acc !== prev) {
        sn.addModifier(new Accidental(p.acc === '' ? 'n' : p.acc), idx);
        barAcc.set(p.letterOct, p.acc);
      }
    });

    if (mainPart.dotted) {
      Dot.buildAndAttach([sn], { all: true });
    }

    if (showFingers) {
      // Show top finger for treble, bottom finger for bass (clean, uncluttered)
      const fVal = clef === 'treble' ? ch.fingers[ch.fingers.length - 1] : ch.fingers[0];
      if (fVal) {
        const ann = new Annotation(String(fVal))
          .setFont('system-ui, sans-serif', 10, '700')
          .setVerticalJustification(
            clef === 'treble' ? Annotation.VerticalJustify.TOP : Annotation.VerticalJustify.BOTTOM
          );
        sn.addModifier(ann, clef === 'treble' ? ch.midis.length - 1 : 0);
      }
    }

    out.push(sn);
    cursor += mainPart.steps;

    // Any remaining silence before the next event in this measure
    if (cursor < nextStep) {
      for (const part of splitSteps(nextStep - cursor)) {
        const rn = new StaveNote({
          keys: [restKey],
          duration: `${part.dur}${part.dotted ? 'd' : ''}r`,
          clef,
        });
        if (part.dotted) Dot.buildAndAttach([rn], { all: true });
        out.push(rn);
      }
      cursor = nextStep;
    }
  }

  if (cursor < measureSteps) {
    for (const part of splitSteps(measureSteps - cursor)) {
      const rn = new StaveNote({
        keys: [restKey],
        duration: `${part.dur}${part.dotted ? 'd' : ''}r`,
        clef,
      });
      if (part.dotted) Dot.buildAndAttach([rn], { all: true });
      out.push(rn);
    }
  }

  return out;
}

export const SheetMusicView: React.FC<SheetMusicViewProps> = ({
  song,
  handMode,
  playDifficulty,
  duetDifficulties = null,
  littleHands = false,
  rightLittleHands,
  settings,
  currentTime,
  isWaiting,
  onSeek,
  onOpenPauseMenu,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState<number>(960);
  const [measureBoxes, setMeasureBoxes] = useState<MeasureBox[]>([]);
  const lastScrolledRowYRef = useRef<number>(-1);

  // Measure the actual SVG host width inside the paper card so bars never clip the right edge
  useEffect(() => {
    const el = svgHostRef.current;
    if (!el) return;
    const sync = () => setHostWidth(Math.max(480, Math.floor(el.clientWidth)));
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fullPedal = useMemo(() => cleanPedal(song.pedal, song.notes), [song]);
  const beatGrid = useMemo(() => computeBeatGrid(song), [song]);
  const keyboardSize = settings.keyboardSize ?? 88;

  // Exact same playable note chart as PianoHighway (so Sheet Music matches Easy/Med/Hard/Exp & Duet!)
  const playableNotes = useMemo(() => {
    const base = duetDifficulties
      ? buildDuetNotes(
          song.notes,
          duetDifficulties.left,
          duetDifficulties.right,
          song.intensityTier ?? 5,
          beatGrid
        )
      : buildDifficultyNotes(song.notes, playDifficulty, song.intensityTier ?? 5, beatGrid);
    const reached = applyHandReach(base, littleHands, fullPedal, rightLittleHands);
    const fitted = fitNotesToKeyboardSize(reached, keyboardSize);
    const fingered = assignFingerings(fitted, littleHands, rightLittleHands);
    return fingered.filter(
      (n) => !n.backingOnly && (duetDifficulties || handMode === 'both' || n.hand === handMode)
    );
  }, [
    song,
    beatGrid,
    playDifficulty,
    duetDifficulties?.left,
    duetDifficulties?.right,
    littleHands,
    rightLittleHands,
    fullPedal,
    keyboardSize,
    handMode,
  ]);

  // Quantize into measures using the verified beat grid
  const scoreData = useMemo(() => {
    const grid = computeBeatGrid(song);
    const bpm = Math.max(45, Math.min(220, grid.bpm || song.bpm || 100));
    const beatsPerMeasure = grid.beatsPerMeasure || song.beatsPerMeasure || 4;
    const beatSec = 60 / bpm;
    const stepSec = beatSec / 4; // 16th-note grid
    const measureSteps = beatsPerMeasure * 4;
    const measureSec = beatsPerMeasure * beatSec;
    const useFlats = preferFlats(playableNotes);

    // Align bar 1 to the grid phase (or song start)
    const firstNoteT = playableNotes.length > 0 ? playableNotes[0].time : 0;
    let origin = grid.phase;
    while (origin > firstNoteT + 0.02) origin -= measureSec;
    while (origin + measureSec <= firstNoteT - 0.02) origin += measureSec;
    if (origin < -measureSec) origin = 0;

    const lastEnd = playableNotes.reduce((m, n) => Math.max(m, n.time + n.duration), song.duration);
    const totalMeasures = Math.max(1, Math.min(180, Math.ceil((lastEnd - origin + 0.1) / measureSec)));

    const buildGridForHand = (hand: 'right' | 'left'): StepChord[][] => {
      const byMeasure: Map<number, Map<number, { midis: number[]; fingers: Array<number | undefined>; dur: number }>> =
        new Map();
      for (const n of playableNotes) {
        if (n.hand !== hand) continue;
        const absStep = Math.max(0, Math.round((n.time - origin) / stepSec));
        const mIdx = Math.floor(absStep / measureSteps);
        if (mIdx >= totalMeasures) continue;
        const localStep = absStep % measureSteps;
        const durSteps = Math.max(1, Math.round(n.duration / stepSec));
        if (!byMeasure.has(mIdx)) byMeasure.set(mIdx, new Map());
        const mMap = byMeasure.get(mIdx)!;
        const existing = mMap.get(localStep);
        if (existing) {
          if (!existing.midis.includes(n.midi) && existing.midis.length < 4) {
            existing.midis.push(n.midi);
            existing.fingers.push(n.finger);
            existing.dur = Math.max(existing.dur, durSteps);
          }
        } else {
          mMap.set(localStep, { midis: [n.midi], fingers: [n.finger], dur: durSteps });
        }
      }

      const out: StepChord[][] = [];
      for (let m = 0; m < totalMeasures; m++) {
        const mMap = byMeasure.get(m);
        if (!mMap) {
          out.push([]);
          continue;
        }
        const steps = Array.from(mMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([step, info]) => {
            // Sort chord pitches low -> high cleanly
            const pairs = info.midis
              .map((midi, idx) => ({ midi, finger: info.fingers[idx] }))
              .sort((a, b) => a.midi - b.midi);
            return {
              step,
              midis: pairs.map((p) => p.midi),
              fingers: pairs.map((p) => p.finger),
              durSteps: info.dur,
            };
          });
        out.push(steps);
      }
      return out;
    };

    const showTreble = playableNotes.some((n) => n.hand === 'right') || handMode !== 'left';
    const showBass = playableNotes.some((n) => n.hand === 'left') || handMode === 'left';

    return {
      bpm,
      beatsPerMeasure,
      measureSteps,
      measureSec,
      origin,
      totalMeasures,
      useFlats,
      showTreble,
      showBass,
      treble: buildGridForHand('right'),
      bass: buildGridForHand('left'),
    };
  }, [song, playableNotes, handMode]);

  // Render full Grand Staff into SVG via VexFlow whenever song/difficulty/width changes
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    host.innerHTML = '';

    const {
      beatsPerMeasure,
      measureSteps,
      measureSec,
      origin,
      totalMeasures,
      useFlats,
      showTreble,
      showBass,
      treble,
      bass,
    } = scoreData;

    const showFingers = (settings.noteDisplay ?? 'finger') === 'finger';
    const measuresPerLine = hostWidth >= 960 ? 4 : hostWidth >= 680 ? 3 : 2;
    const padX = 24;
    const usableW = Math.max(480, hostWidth - padX * 2);
    const firstBarExtra = 46; // extra space for clef + time signature on first bar of each system
    const rowHeight = showTreble && showBass ? 228 : 132;
    const numRows = Math.ceil(totalMeasures / measuresPerLine);
    const totalH = numRows * rowHeight + 40;

    const renderer = new Renderer(host, Renderer.Backends.SVG);
    renderer.resize(hostWidth, totalH);
    const ctx = renderer.getContext();
    ctx.setFont('system-ui, sans-serif', 10);

    const boxes: MeasureBox[] = [];

    for (let row = 0; row < numRows; row++) {
      const startM = row * measuresPerLine;
      const countInRow = Math.min(measuresPerLine, totalMeasures - startM);
      const baseW = Math.floor((usableW - firstBarExtra) / measuresPerLine);
      const yTop = 24 + row * rowHeight;
      const bassOffsetY = showTreble ? 96 : 0;

      let curX = padX;
      for (let col = 0; col < countInRow; col++) {
        const mIdx = startM + col;
        const isFirstInRow = col === 0;
        const mWidth = isFirstInRow ? baseW + firstBarExtra : baseW;

        const trebleStave = showTreble ? new Stave(curX, yTop, mWidth) : null;
        const bassStave = showBass ? new Stave(curX, yTop + bassOffsetY, mWidth) : null;

        if (isFirstInRow) {
          if (trebleStave) {
            trebleStave.addClef('treble');
            if (mIdx === 0) trebleStave.addTimeSignature(`${beatsPerMeasure}/4`);
          }
          if (bassStave) {
            bassStave.addClef('bass');
            if (mIdx === 0) bassStave.addTimeSignature(`${beatsPerMeasure}/4`);
          }
          // Measure number above first bar of every system
          (trebleStave ?? bassStave)?.setMeasure(mIdx + 1);
        }

        if (trebleStave) trebleStave.setContext(ctx).draw();
        if (bassStave) bassStave.setContext(ctx).draw();

        if (trebleStave && bassStave) {
          if (isFirstInRow) {
            new StaveConnector(trebleStave, bassStave)
              .setType('brace')
              .setContext(ctx)
              .draw();
            new StaveConnector(trebleStave, bassStave)
              .setType('singleLeft')
              .setContext(ctx)
              .draw();
          }
          new StaveConnector(trebleStave, bassStave)
            .setType(mIdx === totalMeasures - 1 ? 'boldDoubleRight' : 'singleRight')
            .setContext(ctx)
            .draw();
        }

        const voices: Voice[] = [];
        const beamsToDraw: Beam[] = [];

        if (trebleStave) {
          const tNotes = buildHandMeasureNotes(
            treble[mIdx] ?? [],
            measureSteps,
            'treble',
            useFlats,
            showFingers
          );
          const tVoice = new Voice({ numBeats: beatsPerMeasure, beatValue: 4 }).setStrict(false);
          tVoice.addTickables(tNotes);
          voices.push(tVoice);
          try {
            beamsToDraw.push(...Beam.generateBeams(tNotes));
          } catch {
            // Fall back to individual flags if a beam group is unusual
          }
        }

        if (bassStave) {
          const bNotes = buildHandMeasureNotes(
            bass[mIdx] ?? [],
            measureSteps,
            'bass',
            useFlats,
            showFingers
          );
          const bVoice = new Voice({ numBeats: beatsPerMeasure, beatValue: 4 }).setStrict(false);
          bVoice.addTickables(bNotes);
          voices.push(bVoice);
          try {
            beamsToDraw.push(...Beam.generateBeams(bNotes));
          } catch {
            // Fall back to individual flags
          }
        }

        const refStave = trebleStave ?? bassStave!;
        const noteStartX = refStave.getNoteStartX();
        const formatW = Math.max(40, curX + mWidth - noteStartX - 14);

        try {
          const formatter = new Formatter();
          // Join each staff's voice separately (Treble and Bass live on separate staves)
          // then format together so beat positions align vertically without pushing rests up
          for (const v of voices) formatter.joinVoices([v]);
          formatter.format(voices, formatW);
          if (trebleStave && voices[0]) voices[0].draw(ctx, trebleStave);
          if (bassStave) {
            const bVoice = trebleStave ? voices[1] : voices[0];
            if (bVoice) bVoice.draw(ctx, bassStave);
          }
          for (const bm of beamsToDraw) bm.setContext(ctx).draw();
        } catch {
          // Never crash the page on an unusual measure
        }

        boxes.push({
          index: mIdx,
          startSec: origin + mIdx * measureSec,
          endSec: origin + (mIdx + 1) * measureSec,
          xStart: noteStartX,
          xEnd: curX + mWidth - 8,
          yTop: yTop + 14,
          yBottom: showTreble && showBass ? yTop + bassOffsetY + 94 : yTop + 94,
        });

        curX += mWidth;
      }
    }

    setMeasureBoxes(boxes);
  }, [scoreData, hostWidth, settings.noteDisplay]);

  // Compute live vertical playhead position from currentTime
  const playhead = useMemo(() => {
    if (measureBoxes.length === 0) return null;
    let active = measureBoxes[0];
    for (const box of measureBoxes) {
      if (currentTime >= box.startSec) active = box;
      else break;
    }
    const frac = Math.max(
      0,
      Math.min(1, (currentTime - active.startSec) / Math.max(0.05, active.endSec - active.startSec))
    );
    const x = active.xStart + frac * Math.max(10, active.xEnd - active.xStart);
    return { x, yTop: active.yTop, height: active.yBottom - active.yTop };
  }, [measureBoxes, currentTime]);

  // Auto-scroll smoothly when playback enters a new system line
  useEffect(() => {
    if (!playhead || !scrollRef.current) return;
    if (Math.abs(playhead.yTop - lastScrolledRowYRef.current) < 4) return;
    lastScrolledRowYRef.current = playhead.yTop;
    const container = scrollRef.current;
    const targetTop = Math.max(0, playhead.yTop - container.clientHeight * 0.32);
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [playhead?.yTop]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (svgHostRef.current && measureBoxes.length > 0) {
      const rect = svgHostRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const hit = measureBoxes.find(
        (b) =>
          clickX >= b.xStart - 16 &&
          clickX <= b.xEnd + 10 &&
          clickY >= b.yTop - 8 &&
          clickY <= b.yBottom + 8
      );
      if (hit) {
        onSeek(Math.max(0, hit.startSec));
        return;
      }
    }
    onOpenPauseMenu?.();
  };

  return (
    <div className="sheet-music-overlay" ref={scrollRef} onClick={handleOverlayClick}>
      <div className="sheet-music-paper">
        <div className="sheet-music-header">
          <div>
            <h2>{song.title}</h2>
            <span>
              {song.artist} · ♩ = {Math.round(scoreData.bpm)} · {scoreData.beatsPerMeasure}/4
            </span>
          </div>
          <span className="sheet-music-hint">Tap any measure to jump</span>
        </div>

        <div className="sheet-svg-stage">
          <div ref={svgHostRef} className="sheet-svg-host" />
          {playhead && (
            <div
              className={`sheet-playhead ${isWaiting ? 'waiting' : ''}`}
              style={{
                transform: `translate3d(${playhead.x}px, ${playhead.yTop}px, 0)`,
                height: `${playhead.height}px`,
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
