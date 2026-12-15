import React, { useEffect, useState } from 'react';
import { Bluetooth, CheckCircle2, Piano, Usb, X, AlertCircle } from 'lucide-react';
import type { AppSettings, InstrumentId, MidiDeviceSummary } from '../types';
import { midiInput } from '../engine/midiInput';
import type { NativeBleMidiCandidate } from '../engine/nativeMidi';
import { audioSynth } from '../engine/audioSynth';
import { INSTRUMENTS } from '../engine/instruments';

interface MidiModalProps {
  devices: MidiDeviceSummary[];
  lastActivity: { noteName: string; velocity: number; sustain: boolean } | null;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

export const MidiModal: React.FC<MidiModalProps> = ({
  devices,
  lastActivity,
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'usb' | 'ble' | null>(null);
  const [pendingPair, setPendingPair] = useState<boolean>(() => midiInput.hasPendingBlePairing());
  const [nativeCandidates, setNativeCandidates] = useState<NativeBleMidiCandidate[]>([]);
  const isNative = midiInput.isNativeAndroid();

  useEffect(() => {
    return midiInput.subscribeBleStatus((msg) => {
      setStatusMsg({ ok: !msg.toLowerCase().includes('dropped'), text: msg });
    });
  }, []);

  const handleUsb = async () => {
    setBusy('usb');
    const res = await midiInput.connectUsbMidi();
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(null);
  };

  const handlePickNativeBle = async (cand: NativeBleMidiCandidate) => {
    setBusy('ble');
    setStatusMsg({ ok: true, text: `Connecting to ${cand.name} via Android MIDI…` });
    const res = await midiInput.connectNativeBluetoothMidi(cand.address, cand.name);
    setStatusMsg({ ok: res.ok, text: res.message });
    if (res.ok) setNativeCandidates([]);
    setBusy(null);
  };

  const handleBle = async () => {
    setBusy('ble');
    if (isNative) {
      setNativeCandidates([]);
      setStatusMsg({ ok: true, text: 'Scanning for Bluetooth MIDI pianos (3s)…' });
      const scan = await midiInput.scanNativeBluetoothMidi();
      if (!scan.ok) {
        setStatusMsg({ ok: false, text: scan.message || 'Bluetooth scan failed.' });
        setBusy(null);
        return;
      }
      if (scan.devices.length === 0) {
        setStatusMsg({
          ok: false,
          text: 'No Bluetooth MIDI pianos found. Make sure your Roland is turned on and nearby.',
        });
        setBusy(null);
        return;
      }
      if (scan.devices.length === 1) {
        await handlePickNativeBle(scan.devices[0]);
        return;
      }
      setNativeCandidates(scan.devices);
      setStatusMsg({
        ok: true,
        text: `Found ${scan.devices.length} Bluetooth MIDI devices — tap your Roland below:`,
      });
      setBusy(null);
      return;
    }

    const res = await midiInput.connectBluetoothMidi();
    setPendingPair(Boolean(res.needsPairConfirm));
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(null);
  };

  const handleFinishBle = async () => {
    setBusy('ble');
    const res = await midiInput.finishBluetoothPairing();
    setPendingPair(false);
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(null);
  };

  const bleDevice = devices.find((d) => d.transport === 'bluetooth');
  const rolandCh = settings.rolandMidiChannel ?? 4;
  const bleLatencyMs = settings.bleLatencyMs ?? 20;

  const handleTestTone = async (id: InstrumentId) => {
    const def = INSTRUMENTS[id];
    audioSynth.unlock();
    audioSynth.setVoice(id);
    const res = await midiInput.sendInstrumentChange(id, rolandCh, true);
    if (res.sent) {
      setStatusMsg({
        ok: true,
        text: `Sent ${def.label} to piano (Ch ${rolandCh}) — press a key to check!`,
      });
    } else {
      // Preview via built-in synth if no hardware piano is connected
      audioSynth.noteOn(60, 0.72, 'player', 0.45);
      audioSynth.noteOn(64, 0.72, 'player', 0.45);
      audioSynth.noteOn(67, 0.72, 'player', 0.45);
      setStatusMsg({
        ok: true,
        text: `Previewed ${def.label} (connect Roland to test hardware tone switching).`,
      });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Piano size={20} />
            <h2>MIDI Setup</h2>
            <span style={{ fontSize: 11, opacity: 0.55, marginLeft: 4 }}>
              {isNative ? 'Android APK v14' : 'v14'}
            </span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="midi-connect-row">
            <button className="connect-btn" onClick={handleUsb} disabled={busy !== null}>
              <Usb size={24} />
              <span>{busy === 'usb' ? 'Scanning…' : 'USB / System MIDI'}</span>
              <small>Lowest latency</small>
            </button>

            <button
              className="connect-btn"
              onClick={
                bleDevice
                  ? () => {
                      midiInput.disconnectBluetoothMidi();
                      setPendingPair(false);
                    }
                  : pendingPair
                  ? handleFinishBle
                  : handleBle
              }
              disabled={busy !== null}
            >
              <Bluetooth size={24} />
              <span>
                {busy === 'ble'
                  ? 'Connecting…'
                  : bleDevice
                  ? 'Disconnect BLE'
                  : pendingPair
                  ? 'Finish Pairing'
                  : 'Bluetooth MIDI'}
              </span>
              <small>
                {bleDevice
                  ? bleDevice.name
                  : pendingPair
                  ? 'Tap after Android Pair'
                  : 'Wireless'}
              </small>
            </button>
          </div>

          {statusMsg && (
            <div className={`status-banner ${statusMsg.ok ? 'ok' : 'warn'}`}>
              {statusMsg.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {nativeCandidates.length > 0 && (
            <div className="device-chip-list" style={{ marginTop: 8, flexWrap: 'wrap', gap: 8 }}>
              {nativeCandidates.map((cand) => (
                <button
                  key={cand.address}
                  className="tone-test-btn"
                  disabled={busy !== null}
                  onClick={() => handlePickNativeBle(cand)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px' }}
                >
                  <Bluetooth size={14} />
                  <span>{cand.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="midi-monitor">
            {devices.length === 0 ? (
              <span className="device-chip offline">No piano connected</span>
            ) : (
              <div className="device-chip-list">
                {devices.map((d) => (
                  <span key={d.id} className="device-chip online">
                    {d.transport === 'usb' ? <Usb size={13} /> : <Bluetooth size={13} />}
                    {d.name}
                  </span>
                ))}
              </div>
            )}

            {lastActivity ? (
              <div className="signal-readout">
                <span className="note-badge">{lastActivity.noteName}</span>
                {lastActivity.velocity > 0 && (
                  <div className="vel-meter">
                    <div
                      className="vel-fill"
                      style={{ width: `${Math.round((lastActivity.velocity / 127) * 100)}%` }}
                    />
                  </div>
                )}
                <span className={`sustain-tag ${lastActivity.sustain ? 'active' : ''}`}>
                  PEDAL {lastActivity.sustain ? 'ON' : 'OFF'}
                </span>
              </div>
            ) : (
              <span className="hint-text">Press any key to test signal</span>
            )}
          </div>

          <div className="toggle-list">
            <label className="toggle-row">
              <div>
                <div className="toggle-title">Tablet Synth</div>
                <div className="toggle-sub">Off = use Roland speakers</div>
              </div>
              <input
                type="checkbox"
                checked={settings.synthForPlayer}
                onChange={(e) => onUpdateSettings({ synthForPlayer: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="toggle-title">Backing Audio</div>
                <div className="toggle-sub">Plays muted hand &amp; omitted chords</div>
              </div>
              <input
                type="checkbox"
                checked={settings.backingHandAudio}
                onChange={(e) => onUpdateSettings({ backingHandAudio: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="toggle-title">Piano Speakers (Listen &amp; Backing)</div>
                <div className="toggle-sub">
                  {isNative
                    ? 'Plays demo & backing out of Roland speakers'
                    : 'Plays demo & backing out of Roland over USB'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.playBackingOnPiano !== false}
                onChange={(e) => onUpdateSettings({ playBackingOnPiano: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="toggle-title">Auto-Switch Roland Tone</div>
                <div className="toggle-sub">Sends song instrument to piano on start</div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSwitchRolandTone !== false}
                onChange={(e) => onUpdateSettings({ autoSwitchRolandTone: e.target.checked })}
              />
            </label>

            <div className="toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div className="toggle-title">Bluetooth Hit Offset</div>
                  <div className="toggle-sub">Compensates wireless lag (USB stays 0 ms)</div>
                </div>
                <strong style={{ fontSize: 13 }}>{bleLatencyMs} ms</strong>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={bleLatencyMs}
                onChange={(e) => onUpdateSettings({ bleLatencyMs: parseInt(e.target.value, 10) })}
              />
            </div>
          </div>

          <div className="roland-tone-test">
            <div className="roland-test-head">
              <span>Test Roland Tone</span>
              <div className="segmented-control">
                <button
                  className={rolandCh === 4 ? 'active' : ''}
                  onClick={() => onUpdateSettings({ rolandMidiChannel: 4 })}
                  title="Roland FP-30X / NUVOLA-GX live keyboard channel"
                >
                  Ch 4
                </button>
                <button
                  className={rolandCh === 1 ? 'active' : ''}
                  onClick={() => onUpdateSettings({ rolandMidiChannel: 1 })}
                  title="Standard General MIDI channel"
                >
                  Ch 1
                </button>
              </div>
            </div>
            <div className="test-tone-chips">
              {(['piano', 'epiano', 'organ', 'harpsichord', 'strings'] as InstrumentId[]).map(
                (id) => (
                  <button key={id} className="tone-test-btn" onClick={() => handleTestTone(id)}>
                    {INSTRUMENTS[id].icon} {INSTRUMENTS[id].label.split(' ')[0]}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
