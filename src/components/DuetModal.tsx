import React, { useState } from 'react';
import { ArrowLeftRight, Plus, Users, X } from 'lucide-react';
import type { DuetConfig, PlayerProfile } from '../types';
import { PLAY_DIFFICULTY_INFO } from '../engine/difficultyEngine';

interface DuetModalProps {
  profiles: PlayerProfile[];
  activeProfileId: string;
  duet: DuetConfig | null;
  onStartDuet: (config: DuetConfig) => void;
  onSwapDuet: () => void;
  onEndDuet: () => void;
  onCreateProfile: () => void;
  onClose: () => void;
}

export const DuetModal: React.FC<DuetModalProps> = ({
  profiles,
  activeProfileId,
  duet,
  onStartDuet,
  onSwapDuet,
  onEndDuet,
  onCreateProfile,
  onClose,
}) => {
  const others = profiles.filter((p) => p.id !== activeProfileId);
  const [partnerId, setPartnerId] = useState<string>(others[0]?.id ?? '');
  const [activeOnLeft, setActiveOnLeft] = useState<boolean>(true);

  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const activeProf = profileMap.get(activeProfileId) ?? profiles[0];
  const partnerProf = profileMap.get(partnerId);

  // Active Duet -> clean "End Duet Mode?" dialog
  if (duet) {
    const leftP = profileMap.get(duet.leftProfileId);
    const rightP = profileMap.get(duet.rightProfileId);
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal-card duet-modal" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div className="modal-title-row">
              <Users size={20} />
              <h2>End Duet Mode?</h2>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>

          <div className="modal-body">
            <div className="duet-slots">
              <div className="duet-slot red">
                <span className="duet-side-tag">RED · LEFT</span>
                <div className="duet-slot-player">
                  <span className="mini-avatar" style={{ background: leftP?.color }}>
                    {leftP?.avatar ?? '🎹'}
                  </span>
                  <strong>
                    {leftP?.name ?? 'Player 1'}
                    {leftP?.littleHands ? ' ✋' : ''}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                className="icon-btn duet-swap-btn"
                onClick={onSwapDuet}
                title="Swap Red & Blue"
                aria-label="Swap Red and Blue"
              >
                <ArrowLeftRight size={18} />
              </button>

              <div className="duet-slot blue">
                <span className="duet-side-tag">BLUE · RIGHT</span>
                <div className="duet-slot-player">
                  <span className="mini-avatar" style={{ background: rightP?.color }}>
                    {rightP?.avatar ?? '🎹'}
                  </span>
                  <strong>
                    {rightP?.name ?? 'Player 2'}
                    {rightP?.littleHands ? ' ✋' : ''}
                  </strong>
                </div>
              </div>
            </div>

            <div className="results-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onEndDuet();
                  onClose();
                }}
              >
                End Duet
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Keep Playing
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const leftPreview = activeOnLeft ? activeProf : partnerProf;
  const rightPreview = activeOnLeft ? partnerProf : activeProf;

  const handleStart = () => {
    if (!activeProf || !partnerProf) return;
    const leftP = activeOnLeft ? activeProf : partnerProf;
    const rightP = activeOnLeft ? partnerProf : activeProf;
    onStartDuet({
      leftProfileId: leftP.id,
      rightProfileId: rightP.id,
      leftDifficulty: leftP.preferredDifficulty ?? 'medium',
      rightDifficulty: rightP.preferredDifficulty ?? 'medium',
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide duet-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Users size={20} />
            <h2>Duet Mode</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {others.length === 0 ? (
            <div className="duet-empty">
              <p>Add a second player profile to play duets together.</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose();
                  onCreateProfile();
                }}
              >
                <Plus size={16} /> New Player
              </button>
            </div>
          ) : (
            <>
              {/* RED vs BLUE bench preview with one-tap swap */}
              <div className="duet-slots">
                <div className="duet-slot red">
                  <span className="duet-side-tag">RED · LEFT</span>
                  <div className="duet-slot-player">
                    <span className="mini-avatar" style={{ background: leftPreview?.color }}>
                      {leftPreview?.avatar ?? '🎹'}
                    </span>
                    <strong>
                      {leftPreview?.name ?? 'Pick player'}
                      {leftPreview?.littleHands ? ' ✋' : ''}
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="icon-btn duet-swap-btn"
                  onClick={() => setActiveOnLeft((v) => !v)}
                  title="Swap Red & Blue"
                  aria-label="Swap Red and Blue"
                >
                  <ArrowLeftRight size={18} />
                </button>

                <div className="duet-slot blue">
                  <span className="duet-side-tag">BLUE · RIGHT</span>
                  <div className="duet-slot-player">
                    <span className="mini-avatar" style={{ background: rightPreview?.color }}>
                      {rightPreview?.avatar ?? '🎹'}
                    </span>
                    <strong>
                      {rightPreview?.name ?? 'Pick player'}
                      {rightPreview?.littleHands ? ' ✋' : ''}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Pick 2nd player */}
              <div className="cust-group">
                <span className="cust-label">Second Player</span>
                <div className="duet-partner-grid">
                  {others.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className={`duet-partner-btn ${partnerId === p.id ? 'selected' : ''}`}
                      onClick={() => setPartnerId(p.id)}
                    >
                      <span className="mini-avatar" style={{ background: p.color }}>
                        {p.avatar}
                      </span>
                      <div className="duet-partner-meta">
                        <strong>
                          {p.name}
                          {p.littleHands ? ' ✋' : ''}
                        </strong>
                        <span>{PLAY_DIFFICULTY_INFO[p.preferredDifficulty ?? 'medium'].label}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="results-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!partnerProf}
                  onClick={handleStart}
                >
                  Start Duet
                </button>
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
