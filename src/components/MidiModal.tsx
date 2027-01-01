import React, { useEffect, useState } from 'react';
import { Bluetooth, CheckCircle2, Piano, Usb, X, AlertCircle } from 'lucide-react';
import type { AppSettings, KeyboardSize, MidiDeviceSummary } from '../types';
import { KEYBOARD_SIZE_RANGES } from '../engine/musicUtils';
import { midiInput } from '../engine/midiInput';
import type { NativeBleMidiCandidate } from '../engine/nativeMidi';
import { cleanMidiDeviceName } from '../engine/musicUtils';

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
      const lower = msg.toLowerCase();
      const isErr =
        lower.includes('dropped') ||
        lower.includes('disconnected') ||
        lower.includes('failed') ||
        lower.includes('timed out') ||
        lower.includes('rejected') ||
        lower.includes('error');
      setStatusMsg({ ok: !isErr, text: msg });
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
          text: 'No Bluetooth MIDI pianos found. Make sure your piano is turned on and nearby.',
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
        text: `Found ${scan.devices.length} Bluetooth MIDI devices — tap your piano below:`,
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
  const keyboardSize: KeyboardSize = settings.keyboardSize ?? 88;
  const bleLatencyMs = settings.bleLatencyMs ?? 20;
  const usbLatencyMs = settings.usbLatencyMs ?? 0;
  const usbConnected = devices.some((d) => d.transport === 'usb');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Piano size={20} />
            <h2>MIDI Setup</h2>
            <span style={{ fontSize: 11, opacity: 0.55, marginLeft: 4 }}>
              {isNative ? 'Android APK v27' : 'v27'}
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
                    {cleanMidiDeviceName(d.name)}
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

          <div className="kb-size-card">
            <div className="roland-test-head">
              <span>Keyboard Size</span>
              <span className="kb-size-hint">
                {keyboardSize === 88 ? 'Full range' : 'Auto-fits every song'}
              </span>
            </div>
            <div className="kb-size-grid">
              {([88, 76, 61, 49] as KeyboardSize[]).map((sz) => {
                const info = KEYBOARD_SIZE_RANGES[sz];
                return (
                  <button
                    key={sz}
                    type="button"
                    className={`kb-size-btn ${keyboardSize === sz ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ keyboardSize: sz })}
                  >
                    <strong>{info.label}</strong>
                    <small>{info.sub}</small>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="toggle-list">
            <label className="toggle-row">
              <div>
                <div className="toggle-title">Tablet Plays My Notes</div>
                <div className="toggle-sub">For keyboards with no speakers of their own</div>
              </div>
              <input
                type="checkbox"
                checked={settings.synthForPlayer}
                onChange={(e) => onUpdateSettings({ synthForPlayer: e.target.checked })}
              />
            </label>

            {/* Hit timing offsets: one per connection type, shown while that connection is active */}
            {usbConnected && (
              <div className="toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="toggle-title">USB Hit Offset</div>
                    <div className="toggle-sub">Usually 0. Raise it if hits feel late.</div>
                  </div>
                  <strong style={{ fontSize: 13 }}>{usbLatencyMs} ms</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={5}
                  value={usbLatencyMs}
                  onChange={(e) => onUpdateSettings({ usbLatencyMs: parseInt(e.target.value, 10) })}
                />
              </div>
            )}
            {bleDevice && (
              <div className="toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="toggle-title">Bluetooth Hit Offset</div>
                    <div className="toggle-sub">Makes up for wireless delay</div>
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
            )}
          </div>

          <div className="roland-tone-test">
            <div className="roland-test-head">
              <span>Piano Channel</span>
              <div className="segmented-control">
                <button
                  className={rolandCh === 4 ? 'active' : ''}
                  onClick={() => onUpdateSettings({ rolandMidiChannel: 4 })}
                  title="Channel 4: the keyboard channel on some digital pianos"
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
          </div>
        </div>
      </div>
    </div>
  );
};
