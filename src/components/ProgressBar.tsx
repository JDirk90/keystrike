import React, { useRef, useState } from 'react';
import type { SongSection } from '../engine/sections';

interface ProgressBarProps {
  currentTime: number;
  duration: number;
  sections: SongSection[];
  /** The stretch being practised (highlighted in gold), if any */
  practice: { start: number; end: number } | null;
  /** Tap, or drag the handle: jump to this time */
  onSeek: (time: number) => void;
  /** Drag along the bar (not on the handle): loop this stretch */
  onLoop: (start: number, end: number) => void;
}

const DRAG_START_PX = 8; // movement before a press counts as a drag
const HANDLE_GRAB_PX = 16; // presses this close to the handle grab it (scrub)
const MIN_LOOP_SECONDS = 2; // shorter drags count as a tap

/**
 * The song's progress bar. Three gestures, no buttons:
 *  - tap anywhere: jump there
 *  - drag the round handle: scrub
 *  - press elsewhere and drag: a gold stretch follows the finger; letting go loops it
 */
export const ProgressBar: React.FC<ProgressBarProps> = ({
  currentTime,
  duration,
  sections,
  practice,
  onSeek,
  onLoop,
}) => {
  const barRef = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<{ mode: 'pending' | 'scrub' | 'select'; x0: number; t0: number } | null>(
    null
  );
  const [selection, setSelection] = useState<{ a: number; b: number } | null>(null);

  const total = Math.max(1, duration);
  const pct = (t: number) => `${(Math.max(0, Math.min(total, t)) / total) * 100}%`;
  const timeAt = (clientX: number) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return 0;
    return Math.max(0, Math.min(total, ((clientX - r.left) / r.width) * total));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r) return;
    try {
      barRef.current?.setPointerCapture(e.pointerId); // keep getting moves if the finger leaves the bar
    } catch {
      // capture refused: the gesture still works while the finger stays on the bar
    }
    const handleX = r.left + (Math.min(currentTime, total) / total) * r.width;
    const onHandle = Math.abs(e.clientX - handleX) <= HANDLE_GRAB_PX;
    gesture.current = { mode: onHandle ? 'scrub' : 'pending', x0: e.clientX, t0: timeAt(e.clientX) };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (g.mode === 'scrub') {
      onSeek(timeAt(e.clientX));
      return;
    }
    if (g.mode === 'pending' && Math.abs(e.clientX - g.x0) > DRAG_START_PX) g.mode = 'select';
    if (g.mode === 'select') setSelection({ a: g.t0, b: timeAt(e.clientX) });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    setSelection(null);
    if (!g) return;
    const t = timeAt(e.clientX);
    if (g.mode === 'select' && Math.abs(t - g.t0) >= MIN_LOOP_SECONDS) {
      onLoop(Math.min(g.t0, t), Math.max(g.t0, t));
    } else if (g.mode !== 'scrub') {
      onSeek(g.mode === 'pending' ? g.t0 : t);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5));
    else if (e.key === 'ArrowRight') onSeek(Math.min(total, currentTime + 5));
    else return;
    e.preventDefault();
  };

  const band = selection
    ? { start: Math.min(selection.a, selection.b), end: Math.max(selection.a, selection.b) }
    : practice;

  return (
    <div
      ref={barRef}
      className="progress-bar"
      role="slider"
      tabIndex={0}
      aria-label="Song position"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(Math.min(currentTime, total))}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        gesture.current = null;
        setSelection(null);
      }}
      onKeyDown={onKeyDown}
    >
      <div className="progress-bar-track" />
      <div className="progress-bar-fill" style={{ width: pct(currentTime) }} />
      {sections.slice(1).map((sec, i) => (
        <div key={i} className="section-tick" style={{ left: pct(sec.start) }} />
      ))}
      {band && (
        <div
          className={`practice-band ${selection ? 'selecting' : ''}`}
          style={{ left: pct(band.start), width: pct(band.end - band.start) }}
        />
      )}
      <div className="progress-bar-handle" style={{ left: pct(currentTime) }} />
    </div>
  );
};
