import React, { useEffect, useRef } from 'react';
import { Check, Music, X } from 'lucide-react';
import type { AppSettings, InstrumentId, PlayerProfile } from '../types';
import { INSTRUMENT_GROUPS, INSTRUMENT_LIST } from '../engine/instruments';
import { audioSynth } from '../engine/audioSynth';
import { midiInput } from '../engine/midiInput';

interface SoundModalProps {
  player: PlayerProfile;
  /** undefined = each song's own sound */
  choice: InstrumentId | undefined;
  onChoose: (choice: InstrumentId | undefined) => void;
  pianoConnected: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

const PREVIEW_NOTES = [60, 64, 67];

/**
 * The 🎵 menu: how every song the current player starts from now on will sound.
 * Open to every player; the pick is saved on their own profile.
 */
export const SoundModal: React.FC<SoundModalProps> = ({
  player,
  choice,
  onChoose,
  pianoConnected,
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const timers = useRef<number[]>([]);
  const rolandCh = settings.rolandMidiChannel ?? 4;
  const volumePct = Math.round((settings.tabletVolume ?? 1) * 100);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  /** Switch to the sound and play a little C-E-G so the player hears it straight away. */
  const preview = async (id: InstrumentId) => {
    clearTimers();
    audioSynth.unlock();
    audioSynth.stopAll();
    audioSynth.setVoice(id);

    let onPiano = false;
    if (pianoConnected) {
      const res = await midiInput.sendInstrumentChange(id, rolandCh, true);
      onPiano = res.sent;
    }
    // Roland got the new tone: play the preview through its speakers when we can (USB);
    // over Bluetooth only the tone switches and the next key press shows it off.
    const pianoNotes = onPiano && midiInput.hasUsbMidiOutput();
    if (onPiano && !pianoNotes) return;

    PREVIEW_NOTES.forEach((midi, i) => {
      timers.current.push(
        window.setTimeout(() => {
          if (pianoNotes) midiInput.playOutputNote(midi, 0.7, 0.32, rolandCh);
          else audioSynth.noteOn(midi, 0.72, 'preview', 0.32);
        }, i * 150)
      );
    });
  };

  const choose = (id: InstrumentId | undefined) => {
    onChoose(id);
    if (id) preview(id);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card sound-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Music size={20} />
            <h2>Sound</h2>
            <span className="sound-player-tag">
              <span className="mini-avatar" style={{ background: player.color }}>
                {player.avatar}
              </span>
              {player.name}
            </span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <button
            className={`sound-tile sound-tile-wide ${choice === undefined ? 'active' : ''}`}
            onClick={() => choose(undefined)}
          >
            <span className="sound-tile-icon">🎶</span>
            <span className="sound-tile-label">Song's Own Sound</span>
            {choice === undefined && <Check size={18} className="sound-tile-check" />}
          </button>

          {INSTRUMENT_GROUPS.map((grp) => (
            <div key={grp.id} className="sound-group">
              <div className="sound-group-head">{grp.label}</div>
              <div className="sound-grid">
                {INSTRUMENT_LIST.filter((inst) => inst.group === grp.id).map((inst) => (
                  <button
                    key={inst.id}
                    className={`sound-tile ${choice === inst.id ? 'active' : ''}`}
                    onClick={() => choose(inst.id)}
                  >
                    <span className="sound-tile-icon">{inst.icon}</span>
                    <span className="sound-tile-label">{inst.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="sound-group">
            <div className="sound-group-head">Options</div>
            <div className="toggle-list">
              <label className="toggle-row">
                <div className="toggle-title">Metronome Click</div>
                <input
                  type="checkbox"
                  checked={settings.metronome}
                  onChange={(e) => onUpdateSettings({ metronome: e.target.checked })}
                />
              </label>
              <label className="toggle-row">
                <div className="toggle-title">Fill In Extra Notes</div>
                <input
                  type="checkbox"
                  checked={settings.backingHandAudio}
                  onChange={(e) => onUpdateSettings({ backingHandAudio: e.target.checked })}
                />
              </label>
              <div className="toggle-row sound-volume-row">
                <div className="toggle-title">
                  Tablet Volume · <strong>{volumePct}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={volumePct}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10) / 100;
                    audioSynth.setVolume(v);
                    onUpdateSettings({ tabletVolume: v });
                  }}
                  onPointerUp={() => {
                    audioSynth.unlock();
                    audioSynth.noteOn(72, 0.75, 'preview', 0.3);
                  }}
                />
              </div>
            </div>
          </div>
          <div className="sound-credit">
            Grand Piano recording: Salamander Grand Piano by Alexander Holm (CC BY 3.0)
          </div>
        </div>
      </div>
    </div>
  );
};
