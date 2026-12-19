import React from 'react';
import { X, Play, PauseCircle } from 'lucide-react';
import { PRACTICE_EXERCISES, type PracticeExercise } from '../engine/practiceExercises';
import type { GameMode } from '../types';

interface PracticeModalProps {
  onStart: (exercise: PracticeExercise, mode: GameMode) => void;
  onClose: () => void;
}

export const PracticeModal: React.FC<PracticeModalProps> = ({ onStart, onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2>Practice</h2>
            <span className="modal-sub">Scales & chords warmups</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {PRACTICE_EXERCISES.map((ex) => (
            <div
              key={ex.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.09)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <span style={{ fontSize: 22, lineHeight: 1 }}>{ex.icon}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{ex.title}</div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>{ex.subtitle}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <button
                  className="tone-test-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 11px' }}
                  onClick={() => onStart(ex, 'wait')}
                  title="Wait for each note"
                >
                  <PauseCircle size={14} />
                  <span>Wait</span>
                </button>
                <button
                  className="tone-test-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 11px' }}
                  onClick={() => onStart(ex, 'arcade')}
                  title="Play in rhythm"
                >
                  <Play size={14} />
                  <span>Play</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
