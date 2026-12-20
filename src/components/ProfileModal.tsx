import React, { useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import type { PlayerProfile, SparkStyle } from '../types';
import {
  PROFILE_AVATARS,
  PROFILE_COLORS,
  SPARK_STYLE_OPTIONS,
} from '../storage/db';

interface ProfileModalProps {
  profiles: PlayerProfile[];
  activeProfileId: string;
  isAdmin: boolean;
  startCreating?: boolean;
  onSelect: (id: string) => void;
  onSaveProfile: (profile: PlayerProfile, isNew: boolean) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  profiles,
  activeProfileId,
  isAdmin,
  startCreating = false,
  onSelect,
  onSaveProfile,
  onDelete,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(startCreating);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const blurName = () => nameInputRef.current?.blur();

  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(
    PROFILE_AVATARS[(profiles.length * 3 + 12) % PROFILE_AVATARS.length]
  );
  const [color, setColor] = useState(PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]);
  const [sparkStyle, setSparkStyle] = useState<SparkStyle>(
    SPARK_STYLE_OPTIONS[(profiles.length + 1) % SPARK_STYLE_OPTIONS.length].id
  );
  const [littleHands, setLittleHands] = useState(false);

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setAvatar(PROFILE_AVATARS[(profiles.length * 3 + 12) % PROFILE_AVATARS.length]);
    setColor(PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]);
    setSparkStyle(SPARK_STYLE_OPTIONS[(profiles.length + 1) % SPARK_STYLE_OPTIONS.length].id);
    setLittleHands(false);
    setShowEditor(true);
  };

  const openEdit = (p: PlayerProfile) => {
    setEditingId(p.id);
    setName(p.name);
    setAvatar(p.avatar);
    setColor(p.color);
    setSparkStyle(p.sparkStyle ?? 'sparks');
    setLittleHands(Boolean(p.littleHands));
    setShowEditor(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    if (editingId) {
      const existing = profiles.find((p) => p.id === editingId);
      if (existing) {
        onSaveProfile(
          {
            ...existing,
            name: trimmed,
            avatar,
            color,
            sparkStyle,
            littleHands,
          },
          false
        );
      }
    } else {
      onSaveProfile(
        {
          id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: trimmed,
          avatar,
          color,
          sparkStyle,
          littleHands,
          createdAt: Date.now(),
        },
        true
      );
    }
    if (startCreating) {
      onClose();
    } else {
      setShowEditor(false);
    }
  };

  const selectedSpark = SPARK_STYLE_OPTIONS.find((s) => s.id === sparkStyle);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Users size={20} />
            <h2>{showEditor ? (editingId ? 'Customize Player' : 'New Player') : 'Players'}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!showEditor ? (
            <>
              <div className="profile-list">
                {profiles.map((p) => {
                  const active = p.id === activeProfileId;
                  const sparkOpt = SPARK_STYLE_OPTIONS.find(
                    (s) => s.id === (p.sparkStyle ?? 'sparks')
                  );
                  return (
                    <div
                      key={p.id}
                      className={`profile-row ${active ? 'active' : ''}`}
                      onClick={() => {
                        onSelect(p.id);
                        onClose();
                      }}
                    >
                      <div className="profile-avatar" style={{ background: p.color }}>
                        {p.avatar}
                      </div>
                      <div className="profile-info-stack">
                        <div className="profile-name-line">
                          <strong className="profile-name-lg">{p.name}</strong>
                        </div>
                        <div className="profile-style-preview">
                          <span className="spark-mini">
                            {sparkOpt?.icon} {sparkOpt?.label}
                          </span>
                        </div>
                      </div>
                      {active && <Check size={18} />}
                      {(isAdmin || active) && (
                        <button
                          className="icon-btn small"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(p);
                          }}
                          title="Customize"
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      {isAdmin && profiles.length > 1 && p.id !== profiles[0].id && (
                        <button
                          className="icon-btn small danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(p.id);
                          }}
                          title="Delete"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {isAdmin && (
                <button className="btn-primary full-width" onClick={openCreate}>
                  <Plus size={16} /> New Player
                </button>
              )}
            </>
          ) : (
            <form className="customizer-form" onSubmit={handleSubmit}>
              {/* LIVE PREVIEW BANNER */}
              <div className="preview-card" style={{ borderColor: color }}>
                <div className="preview-avatar" style={{ background: color }}>
                  {avatar}
                </div>
                <div className="preview-meta">
                  <div className="profile-name-line">
                    <strong className="preview-name-lg">{name.trim() || 'Player'}</strong>
                  </div>
                  <span className="preview-spark-chip">
                    {selectedSpark?.icon} {selectedSpark?.label} hit effect
                  </span>
                </div>
              </div>

              <input
                ref={nameInputRef}
                type="text"
                placeholder="Player name"
                value={name}
                maxLength={20}
                enterKeyHint="done"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className="text-input"
              />

              {/* AVATARS */}
              <div className="cust-group">
                <span className="cust-label">Pic</span>
                <div className="emoji-grid">
                  {PROFILE_AVATARS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      className={`emoji-btn ${avatar === em ? 'selected' : ''}`}
                      onClick={() => {
                        blurName();
                        setAvatar(em);
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              {/* PROFILE COLOR */}
              <div className="cust-group">
                <span className="cust-label">Color</span>
                <div className="picker-row">
                  {PROFILE_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      className={`color-dot ${color === c ? 'selected' : ''}`}
                      style={{ background: c }}
                      onClick={() => {
                        blurName();
                        setColor(c);
                      }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>

              {/* HIT EFFECTS */}
              <div className="cust-group">
                <span className="cust-label">Hit Effect</span>
                <div className="spark-grid">
                  {SPARK_STYLE_OPTIONS.map((sp) => (
                    <button
                      type="button"
                      key={sp.id}
                      className={`spark-btn ${sparkStyle === sp.id ? 'selected' : ''}`}
                      onClick={() => {
                        blurName();
                        setSparkStyle(sp.id);
                      }}
                    >
                      <span className="spark-btn-icon">{sp.icon}</span>
                      <span>{sp.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* LITTLE HANDS: no chords or holds wider than a 5th for this player */}
              <label className="toggle-row">
                <div className="toggle-title">✋ Little Hands</div>
                <input
                  type="checkbox"
                  checked={littleHands}
                  onChange={(e) => {
                    blurName();
                    setLittleHands(e.target.checked);
                  }}
                />
              </label>

              <div className="results-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    blurName();
                    if (startCreating) onClose();
                    else setShowEditor(false);
                  }}
                >
                  Back
                </button>
                <button type="submit" className="btn-primary" disabled={!name.trim()}>
                  {editingId ? 'Save' : 'Create'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
