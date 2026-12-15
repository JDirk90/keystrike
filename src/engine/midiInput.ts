import type { InstrumentId, MidiDeviceSummary } from '../types';
import { INSTRUMENTS } from './instruments';
import {
  isNativeAndroidMidi,
  NativeMidi,
  type NativeBleMidiCandidate,
  type NativeConnectedMidiDevice,
} from './nativeMidi';

export type MidiEventCallback = (event: {
  type: 'noteon' | 'noteoff' | 'sustain';
  midi?: number;
  velocity?: number; // 0..1
  sustain?: boolean;
  source: 'usb' | 'bluetooth' | 'keyboard' | 'touch';
  timestamp: number;
}) => void;

export type DeviceListCallback = (devices: MidiDeviceSummary[]) => void;

// Official MIDI over BLE GATT UUIDs (supported by Roland NUVOLA-GX / FP series)
const BLE_MIDI_SERVICE_UUID = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const BLE_MIDI_CHAR_UUID = '7772e5db-3868-4112-a1a9-f2669d106bf3';

// Minimal TypeScript definitions for Web Bluetooth (not included in standard DOM lib)
interface BleCharacteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<BleCharacteristic>;
  readValue?(): Promise<DataView>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue?(value: BufferSource): Promise<void>;
}
interface BleService {
  getCharacteristic(uuid: string): Promise<BleCharacteristic>;
}
interface BleGattServer {
  connected: boolean;
  connect(): Promise<BleGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BleService>;
}
interface BleDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: BleGattServer;
}
interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice(options: {
      filters?: Array<{ services?: string[]; namePrefix?: string }>;
      optionalServices?: string[];
    }): Promise<BleDevice>;
  };
}

// QWERTY piano mapping (starting at baseOctave * 12 + 12, default C4 = 60)
const KEY_OFFSETS: Record<string, number> = {
  a: 0,  // C
  w: 1,  // C#
  s: 2,  // D
  e: 3,  // D#
  d: 4,  // E
  f: 5,  // F
  t: 6,  // F#
  g: 7,  // G
  y: 8,  // G#
  h: 9,  // A
  u: 10, // A#
  j: 11, // B
  k: 12, // C+1
  o: 13, // C#+1
  l: 14, // D+1
  p: 15, // D#+1
  ';': 16, // E+1
  "'": 17, // F+1
};

export class MidiInputManager {
  private midiAccess: MIDIAccess | null = null;
  private bleDevice: BleDevice | null = null;
  private bleCharacteristic: BleCharacteristic | null = null;
  private listeners = new Set<MidiEventCallback>();
  private deviceListeners = new Set<DeviceListCallback>();
  private bleStatusListeners = new Set<(message: string) => void>();
  private usbDevices = new Map<string, MidiDeviceSummary>();
  private bleSummary: MidiDeviceSummary | null = null;
  private bleUserDisconnected = false;
  private bleReconnecting = false;
  private blePendingPair = false;
  private bleListenerAttachedTo: BleDevice | null = null;
  private bleLastLog = '';
  private outNoteTimers = new Map<string, number>();
  private nativeDevices: NativeConnectedMidiDevice[] = [];
  private nativeBridgeReady = false;

  constructor() {
    if (isNativeAndroidMidi()) {
      this.initNativeBridge();
    }
  }

  private initNativeBridge() {
    if (this.nativeBridgeReady) return;
    this.nativeBridgeReady = true;

    NativeMidi.addListener('midiMessage', (ev) => {
      this.handleRawMidiMessage(ev.status, ev.data1, ev.data2, ev.transport);
    }).catch(() => undefined);

    NativeMidi.addListener('devicesChanged', (ev) => {
      this.nativeDevices = ev.devices || [];
      this.notifyDevices();
    }).catch(() => undefined);

    NativeMidi.addListener('bleStatus', (ev) => {
      if (ev.message) {
        this.bleLastLog = ev.message;
        this.bleStatusListeners.forEach((cb) => cb(ev.message));
      }
    }).catch(() => undefined);

    NativeMidi.getConnectedDevices()
      .then((res) => {
        this.nativeDevices = res.devices || [];
        this.notifyDevices();
      })
      .catch(() => undefined);
  }

  public isNativeAndroid(): boolean {
    return isNativeAndroidMidi();
  }

  public subscribeBleStatus(cb: (message: string) => void): () => void {
    this.bleStatusListeners.add(cb);
    return () => this.bleStatusListeners.delete(cb);
  }

  public getBleLog(): string {
    return this.bleLastLog;
  }

  public hasPendingBlePairing(): boolean {
    return this.blePendingPair && this.bleDevice !== null;
  }

  // Computer keyboard simulation state
  private keyboardOctave = 4; // C4 = 60
  private pressedKeys = new Map<string, number>();
  private keyboardBound = false;

  public subscribe(cb: MidiEventCallback): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public subscribeDevices(cb: DeviceListCallback): () => void {
    this.deviceListeners.add(cb);
    cb(this.getDevices());
    return () => this.deviceListeners.delete(cb);
  }

  public getDevices(): MidiDeviceSummary[] {
    if (isNativeAndroidMidi()) {
      return this.nativeDevices.map((d) => ({
        id: d.id,
        name: d.name,
        transport: d.transport,
        connected: d.connected,
      }));
    }
    const list = Array.from(this.usbDevices.values());
    if (this.bleSummary) list.push(this.bleSummary);
    return list;
  }

  public isWebMidiSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  public isWebBluetoothSupported(): boolean {
    const nav = navigator as NavigatorWithBluetooth;
    return typeof navigator !== 'undefined' && Boolean(nav.bluetooth);
  }

  public isSecureContext(): boolean {
    return typeof window !== 'undefined' && window.isSecureContext;
  }

  private emit(event: Parameters<MidiEventCallback>[0]) {
    for (const cb of this.listeners) {
      cb(event);
    }
  }

  private notifyDevices() {
    const devices = this.getDevices();
    for (const cb of this.deviceListeners) {
      cb(devices);
    }
  }

  /**
   * Connects to USB MIDI via Web MIDI API (works natively in Chrome on Android, Windows, macOS).
   */
  public async connectUsbMidi(): Promise<{ ok: boolean; message: string }> {
    if (isNativeAndroidMidi()) {
      try {
        const res = await NativeMidi.connectUsbMidi();
        this.nativeDevices = res.devices || [];
        this.notifyDevices();
        const usbCount = this.nativeDevices.filter((d) => d.transport === 'usb').length;
        return usbCount > 0
          ? { ok: true, message: `Connected to ${usbCount} USB MIDI device${usbCount > 1 ? 's' : ''}.` }
          : {
              ok: true,
              message: 'USB MIDI ready — plug your Roland into the USB Computer port and press a key.',
            };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'USB MIDI check failed.',
        };
      }
    }

    if (!this.isWebMidiSupported()) {
      return {
        ok: false,
        message: this.isSecureContext()
          ? 'Web MIDI is not supported in this browser. Open in Chrome on Android or desktop.'
          : 'Web MIDI requires HTTPS (or localhost). Use the HTTPS dev link on your tablet.',
      };
    }

    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this.bindUsbInputs();
      this.midiAccess.onstatechange = () => {
        this.bindUsbInputs();
      };
      const count = this.usbDevices.size;
      return {
        ok: true,
        message:
          count > 0
            ? `Connected ${count} USB MIDI device${count > 1 ? 's' : ''}.`
            : 'USB MIDI ready — plug in your Roland NUVOLA-GX and it will connect automatically.',
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'MIDI permission was denied.',
      };
    }
  }

  private bindUsbInputs() {
    if (!this.midiAccess) return;
    this.usbDevices.clear();
    this.midiAccess.inputs.forEach((input) => {
      if (input.state === 'connected') {
        this.usbDevices.set(input.id, {
          id: input.id,
          name: input.name || 'USB MIDI Piano',
          transport: 'usb',
          connected: true,
        });
        input.onmidimessage = (msg: MIDIMessageEvent) => {
          if (!msg.data || msg.data.length < 2) return;
          this.handleRawMidiMessage(msg.data[0], msg.data[1], msg.data[2] ?? 0, 'usb');
        };
      }
    });
    this.notifyDevices();
  }

  /**
   * Connects wirelessly to Roland NUVOLA-GX Bluetooth MIDI via Web Bluetooth API in Android Chrome.
   * Two-phase Android bonding flow:
   * - If already bonded: startNotifications() succeeds immediately on the first tap.
   * - If not yet bonded: calls readValue() once to trigger Android's OS Pair prompt and then
   *   stops all GATT traffic so we never collide with Android's pairing dialog.
   */
  public async connectBluetoothMidi(): Promise<{
    ok: boolean;
    message: string;
    needsPairConfirm?: boolean;
  }> {
    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth) {
      return {
        ok: false,
        message: this.isSecureContext()
          ? 'Web Bluetooth is not available in this browser. Use Chrome on your Pixel Tablet.'
          : 'Bluetooth MIDI requires HTTPS. Open the app over HTTPS on your Pixel Tablet.',
      };
    }

    try {
      if (this.bleDevice?.gatt?.connected) {
        try {
          this.bleDevice.gatt.disconnect();
        } catch {
          // ignore
        }
      }

      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: [BLE_MIDI_SERVICE_UUID] }],
        optionalServices: [BLE_MIDI_SERVICE_UUID],
      });

      this.bleUserDisconnected = false;
      this.blePendingPair = false;
      this.bleDevice = device;
      this.bleLastLog = `Picked ${device.name || device.id}, connecting…`;

      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const server = await device.gatt?.connect();
      if (!server) {
        return { ok: false, message: '[connect] GATT server unavailable' };
      }

      await sleep(400);
      const service = await server.getPrimaryService(BLE_MIDI_SERVICE_UUID);
      const ch = await service.getCharacteristic(BLE_MIDI_CHAR_UUID);

      // Step 1 (BLE-MIDI spec order): issue readValue() FIRST before startNotifications().
      // - If already bonded: readValue() resolves cleanly -> subscribe immediately.
      // - If unbonded: readValue() rejects while Android opens the OS Pair dialog -> STOP
      //   touching GATT completely so Android can finish pairing undisturbed.
      let readOk = false;
      if (ch.readValue) {
        try {
          await ch.readValue();
          readOk = true;
        } catch {
          readOk = false;
        }
      } else {
        readOk = true;
      }

      if (!readOk) {
        this.blePendingPair = true;
        this.bleLastLog = 'Waiting for Android Pair dialog…';
        return {
          ok: false,
          needsPairConfirm: true,
          message:
            'Tap PAIR on the Android popup (leave Contacts unchecked), wait 2–3 seconds, then tap "Finish Pairing".',
        };
      }

      // Already bonded — subscribe right away on this open session
      await sleep(250);
      ch.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as BleCharacteristic;
        if (target.value) {
          this.parseBleMidiPacket(target.value);
        }
      });

      try {
        await ch.startNotifications();
        return this.finalizeBleConnected(device, ch);
      } catch (notifyErr) {
        this.blePendingPair = true;
        const msg = notifyErr instanceof Error ? notifyErr.message : 'startNotifications failed';
        this.bleLastLog = `[notify] ${msg}`;
        return {
          ok: false,
          needsPairConfirm: true,
          message: `${this.bleLastLog} — if a Pair popup appeared, tap Pair then "Finish Pairing".`,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth connection cancelled.';
      this.bleLastLog = msg;
      return { ok: false, message: msg };
    }
  }

  /**
   * Phase 2 after the user taps "Pair" on Android's system pairing popup:
   * opens a brand-new GATT server -> service -> characteristic and subscribes cleanly.
   */
  public async finishBluetoothPairing(): Promise<{ ok: boolean; message: string }> {
    if (!this.bleDevice) {
      return this.connectBluetoothMidi();
    }
    const device = this.bleDevice;
    this.bleUserDisconnected = false;
    this.bleLastLog = `Finishing link to ${device.name || device.id}…`;

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let attempt = 1; attempt <= 2; attempt++) {
      const res = await this.openBleSubscribed(device);
      if (res.ch) {
        this.blePendingPair = false;
        return this.finalizeBleConnected(device, res.ch);
      }
      if (attempt < 2) {
        await sleep(1200);
      } else {
        return {
          ok: false,
          message: res.error || this.bleLastLog,
        };
      }
    }

    return { ok: false, message: this.bleLastLog };
  }

  private finalizeBleConnected(
    device: BleDevice,
    characteristic: BleCharacteristic
  ): { ok: boolean; message: string } {
    if (this.bleListenerAttachedTo !== device) {
      this.bleListenerAttachedTo = device;
      device.addEventListener('gattserverdisconnected', () => {
        this.bleCharacteristic = null;
        this.bleLastLog = 'BLE link dropped — reconnecting…';
        if (this.bleUserDisconnected || this.blePendingPair || this.bleDevice !== device) {
          this.bleSummary = null;
          this.notifyDevices();
          return;
        }
        window.setTimeout(() => {
          if (
            !this.bleUserDisconnected &&
            !this.blePendingPair &&
            this.bleDevice === device &&
            !device.gatt?.connected
          ) {
            this.attemptBleReconnect(device);
          }
        }, 2000);
      });
    }

    this.bleCharacteristic = characteristic;
    this.bleSummary = {
      id: device.id,
      name: device.name || 'Roland Bluetooth MIDI',
      transport: 'bluetooth',
      connected: true,
    };
    this.bleLastLog = `Live on ${this.bleSummary.name}`;
    this.notifyDevices();

    return {
      ok: true,
      message: `Connected wirelessly to ${this.bleSummary.name}!`,
    };
  }

  /**
   * Always fetches a fresh GATT server -> MIDI service -> MIDI characteristic
   * and starts notifications (never reuses a stale characteristic across reconnects).
   */
  private async openBleSubscribed(
    device: BleDevice
  ): Promise<{ ch: BleCharacteristic | null; error?: string }> {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let step = 'connect';
    try {
      const server = await device.gatt?.connect();
      if (!server) {
        this.bleLastLog = '[connect] GATT server unavailable';
        return { ch: null, error: this.bleLastLog };
      }

      step = 'service';
      await sleep(450);
      const service = await server.getPrimaryService(BLE_MIDI_SERVICE_UUID);

      step = 'char';
      const ch = await service.getCharacteristic(BLE_MIDI_CHAR_UUID);

      if (ch.readValue) {
        step = 'read';
        try {
          await ch.readValue();
        } catch {
          // continue to notify on bonded session
        }
        await sleep(250);
      }

      ch.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as BleCharacteristic;
        if (target.value) {
          this.parseBleMidiPacket(target.value);
        }
      });

      step = 'notify';
      await ch.startNotifications();
      return { ch };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GATT handshake failed';
      this.bleLastLog = `[${step}] ${msg}`;
      return { ch: null, error: this.bleLastLog };
    }
  }

  private async attemptBleReconnect(device: BleDevice) {
    if (this.bleReconnecting || this.bleUserDisconnected) return;
    this.bleReconnecting = true;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (this.bleUserDisconnected || this.bleDevice !== device) break;
        const res = await this.openBleSubscribed(device);
        if (res.ch && !this.bleUserDisconnected && this.bleDevice === device) {
          this.bleCharacteristic = res.ch;
          this.bleSummary = {
            id: device.id,
            name: device.name || 'Roland Bluetooth MIDI',
            transport: 'bluetooth',
            connected: true,
          };
          this.bleLastLog = `Reconnected to ${this.bleSummary.name}`;
          return;
        }
        if (attempt < 2) await sleep(1500);
      }
      this.bleSummary = null;
    } finally {
      this.bleReconnecting = false;
      this.notifyDevices();
    }
  }

  /**
   * Native Android APK: scans for nearby BLE MIDI pianos via Android's BluetoothLeScanner.
   */
  public async scanNativeBluetoothMidi(): Promise<{
    ok: boolean;
    devices: NativeBleMidiCandidate[];
    message?: string;
  }> {
    try {
      const res = await NativeMidi.scanBluetoothMidi();
      const list = res.devices || [];
      return { ok: true, devices: list };
    } catch (err) {
      return {
        ok: false,
        devices: [],
        message: err instanceof Error ? err.message : 'Bluetooth scan failed.',
      };
    }
  }

  /**
   * Native Android APK: connects via Android's official MidiManager.openBluetoothDevice().
   */
  public async connectNativeBluetoothMidi(
    address: string,
    name?: string
  ): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await NativeMidi.connectBluetoothMidi({ address, name });
      const devRes = await NativeMidi.getConnectedDevices();
      this.nativeDevices = devRes.devices || [];
      this.notifyDevices();
      return {
        ok: true,
        message: `Connected wirelessly to ${res.name || name || 'Roland Bluetooth MIDI'}!`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Could not open Bluetooth MIDI.',
      };
    }
  }

  public disconnectBluetoothMidi() {
    if (isNativeAndroidMidi()) {
      NativeMidi.disconnectBluetoothMidi().catch(() => undefined);
      this.nativeDevices = this.nativeDevices.filter((d) => d.transport !== 'bluetooth');
      this.notifyDevices();
      return;
    }
    this.bleUserDisconnected = true;
    this.blePendingPair = false;
    if (this.bleDevice?.gatt?.connected) {
      this.bleDevice.gatt.disconnect();
    }
    this.bleDevice = null;
    this.bleCharacteristic = null;
    this.bleSummary = null;
    this.notifyDevices();
  }

  /**
   * Sends Bank Select (CC 0 MSB + CC 32 LSB) + Program Change to connected
   * Roland NUVOLA-GX / FP-30X hardware.
   * By default sends over USB MIDI only (BLE writes are opt-in via allowBle=true
   * so outgoing BLE packets never disrupt Roland's wireless MIDI notification stream).
   */
  public async sendInstrumentChange(
    instrumentId: InstrumentId,
    channel1Based = 4,
    allowBle = false
  ): Promise<{ sent: boolean; targets: number }> {
    const def = INSTRUMENTS[instrumentId] ?? INSTRUMENTS.piano;
    const ch = Math.max(0, Math.min(15, Math.round(channel1Based) - 1));
    const { msb, lsb, pc } = def.roland;

    const ccMsb = [0xb0 | ch, 0, msb];
    const ccLsb = [0xb0 | ch, 32, lsb];
    const prog = [0xc0 | ch, pc];
    let targets = 0;

    // 0. Native Android APK: send directly via Android MidiManager (works cleanly over BOTH Bluetooth & USB!)
    if (isNativeAndroidMidi()) {
      try {
        const res = await NativeMidi.sendMidi({ bytes: [...ccMsb, ...ccLsb, ...prog], transport: 'all' });
        return { sent: Boolean(res.sent), targets: res.targets || 0 };
      } catch {
        return { sent: false, targets: 0 };
      }
    }

    // 1. Send to all connected USB MIDI outputs
    if (this.midiAccess) {
      this.midiAccess.outputs.forEach((output) => {
        if (output.state === 'connected') {
          try {
            output.send(ccMsb);
            output.send(ccLsb);
            output.send(prog);
            targets++;
          } catch {
            // Ignore transient output errors
          }
        }
      });
    }

    // 2. Send over Bluetooth BLE MIDI only when explicitly requested (e.g. Test Tone button)
    if (allowBle && this.bleCharacteristic && this.bleDevice?.gatt?.connected) {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const writePacket = async (bytes: number[]) => {
        if (!this.bleCharacteristic) return;
        const pkt = new Uint8Array([0x80, 0x80, ...bytes]);
        if (this.bleCharacteristic.writeValueWithoutResponse) {
          await this.bleCharacteristic.writeValueWithoutResponse(pkt);
        } else if (this.bleCharacteristic.writeValue) {
          await this.bleCharacteristic.writeValue(pkt);
        }
      };
      try {
        await writePacket(ccMsb);
        await sleep(25);
        await writePacket(ccLsb);
        await sleep(25);
        await writePacket(prog);
        targets++;
      } catch {
        // Ignore transient BLE write errors
      }
    }

    return { sent: targets > 0, targets };
  }

  /**
   * True when a hardware piano / MIDI device with an output port is connected
   * (native Android Bluetooth/USB MIDI or browser USB Web MIDI).
   */
  public hasUsbMidiOutput(): boolean {
    if (isNativeAndroidMidi()) {
      return this.nativeDevices.some((d) => d.connected && d.hasOutput !== false);
    }
    if (!this.midiAccess) return false;
    let found = false;
    this.midiAccess.outputs.forEach((output) => {
      if (output.state === 'connected') found = true;
    });
    return found;
  }

  /**
   * Plays a Listen / Backing note directly on the connected Roland NUVOLA-GX / FP-30X
   * SuperNATURAL speakers over native Android MIDI or USB MIDI, with tracked Note Off.
   */
  public playOutputNote(
    midi: number,
    velocity01: number,
    durationSec: number,
    channel1Based = 4
  ): boolean {
    const ch = Math.max(0, Math.min(15, Math.round(channel1Based) - 1));
    const note = Math.max(0, Math.min(127, Math.round(midi)));
    const vel = Math.max(12, Math.min(127, Math.round(velocity01 * 127)));
    const key = `${ch}:${note}`;

    if (isNativeAndroidMidi()) {
      if (!this.hasUsbMidiOutput()) return false;
      const prevTimer = this.outNoteTimers.get(key);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
        this.outNoteTimers.delete(key);
        NativeMidi.sendMidi({ bytes: [0x80 | ch, note, 0], transport: 'all' }).catch(() => undefined);
      }
      NativeMidi.sendMidi({ bytes: [0x90 | ch, note, vel], transport: 'all' }).catch(() => undefined);
      const durMs = Math.max(55, Math.min(8000, Math.round(durationSec * 1000)));
      const timer = window.setTimeout(() => {
        this.outNoteTimers.delete(key);
        NativeMidi.sendMidi({ bytes: [0x80 | ch, note, 0], transport: 'all' }).catch(() => undefined);
      }, durMs);
      this.outNoteTimers.set(key, timer);
      return true;
    }

    if (!this.midiAccess) return false;

    const prevTimer = this.outNoteTimers.get(key);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      this.outNoteTimers.delete(key);
      // Crisp re-articulation on repeated notes
      this.midiAccess.outputs.forEach((output) => {
        if (output.state === 'connected') {
          try {
            output.send([0x80 | ch, note, 0]);
          } catch {
            // ignore
          }
        }
      });
    }

    let sent = false;
    this.midiAccess.outputs.forEach((output) => {
      if (output.state === 'connected') {
        try {
          output.send([0x90 | ch, note, vel]);
          sent = true;
        } catch {
          // ignore
        }
      }
    });

    if (!sent) return false;

    const durMs = Math.max(55, Math.min(8000, Math.round(durationSec * 1000)));
    const timer = window.setTimeout(() => {
      this.outNoteTimers.delete(key);
      if (!this.midiAccess) return;
      this.midiAccess.outputs.forEach((output) => {
        if (output.state === 'connected') {
          try {
            output.send([0x80 | ch, note, 0]);
          } catch {
            // ignore
          }
        }
      });
    }, durMs);
    this.outNoteTimers.set(key, timer);
    return true;
  }

  /**
   * Sustain pedal (MIDI CC 64) to the connected piano, for auto-pedal (engine/pedal.ts). Goes the
   * same way as Listen notes: native Android MIDI or USB. Returns false if no piano output.
   */
  public sendSustain(down: boolean, channel1Based = 4): boolean {
    const ch = Math.max(0, Math.min(15, Math.round(channel1Based) - 1));
    const bytes = [0xb0 | ch, 64, down ? 127 : 0];
    if (isNativeAndroidMidi()) {
      if (!this.hasUsbMidiOutput()) return false;
      NativeMidi.sendMidi({ bytes, transport: 'all' }).catch(() => undefined);
      return true;
    }
    if (!this.midiAccess) return false;
    let sent = false;
    this.midiAccess.outputs.forEach((output) => {
      if (output.state === 'connected') {
        try {
          output.send(bytes);
          sent = true;
        } catch {
          // ignore transient output errors
        }
      }
    });
    return sent;
  }

  /**
   * Immediately silences all scheduled outgoing USB MIDI notes (on pause, seek, exit, or restart).
   */
  public stopAllOutputNotes() {
    if (isNativeAndroidMidi()) {
      for (const timer of this.outNoteTimers.values()) {
        window.clearTimeout(timer);
      }
      this.outNoteTimers.clear();
      NativeMidi.sendMidi({
        bytes: [0xb3, 123, 0, 0xb0, 123, 0],
        transport: 'all',
      }).catch(() => undefined);
      return;
    }

    for (const [key, timer] of this.outNoteTimers.entries()) {
      window.clearTimeout(timer);
      if (this.midiAccess) {
        const [chStr, noteStr] = key.split(':');
        const ch = parseInt(chStr, 10);
        const note = parseInt(noteStr, 10);
        this.midiAccess.outputs.forEach((output) => {
          if (output.state === 'connected') {
            try {
              output.send([0x80 | ch, note, 0]);
            } catch {
              // ignore
            }
          }
        });
      }
    }
    this.outNoteTimers.clear();

    if (this.midiAccess) {
      this.midiAccess.outputs.forEach((output) => {
        if (output.state === 'connected') {
          // Send All Notes Off (CC 123) on Ch 4 (Roland default) and Ch 1 (GM)
          for (const ch of [3, 0]) {
            try {
              output.send([0xb0 | ch, 123, 0]);
            } catch {
              // ignore
            }
          }
        }
      });
    }
  }

  /**
   * Spec-compliant BLE MIDI packet decoder (handles header, timestamp bytes, running status).
   * Format: [header (bit7=1)] ([timestamp (bit7=1)] [status (bit7=1)]? [data1 (bit7=0)] [data2?])*
   */
  private parseBleMidiPacket(dataView: DataView) {
    const len = dataView.byteLength;
    if (len < 3) return;

    let i = 1; // skip header byte 0
    let runningStatus = 0;

    while (i < len) {
      // Skip timestamp byte if high bit is set and next byte is either status or data
      if ((dataView.getUint8(i) & 0x80) !== 0) {
        i++;
        if (i >= len) break;
      }

      let byte = dataView.getUint8(i);
      if ((byte & 0x80) !== 0) {
        // Status byte
        runningStatus = byte;
        i++;
      }

      if (runningStatus === 0) continue;

      const msgType = runningStatus & 0xf0;
      if (msgType === 0xf0) {
        // System common/realtime — skip until next high-bit timestamp
        if (runningStatus === 0xf0) {
          while (i < len && dataView.getUint8(i) !== 0xf7) i++;
          i++;
        }
        continue;
      }

      // Program Change (0xC0) & Channel Pressure (0xD0) take 1 data byte; others take 2
      const needsTwo = msgType !== 0xc0 && msgType !== 0xd0;
      if (i >= len) break;
      const data1 = dataView.getUint8(i++);
      if ((data1 & 0x80) !== 0) {
        // Unexpected high bit, rewind
        i--;
        continue;
      }

      let data2 = 0;
      if (needsTwo) {
        if (i >= len) break;
        data2 = dataView.getUint8(i++);
      }

      this.handleRawMidiMessage(runningStatus, data1, data2, 'bluetooth');
    }
  }

  private handleRawMidiMessage(
    status: number,
    data1: number,
    data2: number,
    source: 'usb' | 'bluetooth'
  ) {
    const cmd = status & 0xf0;
    const now = performance.now();

    if (cmd === 0x90 && data2 > 0) {
      this.emit({
        type: 'noteon',
        midi: data1,
        velocity: Math.max(0.08, data2 / 127),
        source,
        timestamp: now,
      });
    } else if (cmd === 0x80 || (cmd === 0x90 && data2 === 0)) {
      this.emit({
        type: 'noteoff',
        midi: data1,
        velocity: 0,
        source,
        timestamp: now,
      });
    } else if (cmd === 0xb0 && data1 === 64) {
      // Sustain / Damper pedal (continuous detection on Roland NUVOLA-GX)
      this.emit({
        type: 'sustain',
        sustain: data2 >= 64,
        source,
        timestamp: now,
      });
    }
  }

  /**
   * Direct virtual note injection (for touching piano keys on screen).
   */
  public triggerVirtualNoteOn(midi: number, velocity = 0.8) {
    this.emit({
      type: 'noteon',
      midi,
      velocity,
      source: 'touch',
      timestamp: performance.now(),
    });
  }

  public triggerVirtualNoteOff(midi: number) {
    this.emit({
      type: 'noteoff',
      midi,
      velocity: 0,
      source: 'touch',
      timestamp: performance.now(),
    });
  }

  public getKeyboardOctave(): number {
    return this.keyboardOctave;
  }

  public enableComputerKeyboard() {
    if (this.keyboardBound || typeof window === 'undefined') return;
    this.keyboardBound = true;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  public disableComputerKeyboard() {
    if (!this.keyboardBound || typeof window === 'undefined') return;
    this.keyboardBound = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.onWindowBlur();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;

    const k = e.key.toLowerCase();
    if (k === 'z') {
      this.keyboardOctave = Math.max(1, this.keyboardOctave - 1);
      return;
    }
    if (k === 'x') {
      this.keyboardOctave = Math.min(6, this.keyboardOctave + 1);
      return;
    }

    const offset = KEY_OFFSETS[k];
    if (offset === undefined) return;

    const midi = (this.keyboardOctave + 1) * 12 + offset;
    if (midi < 21 || midi > 108) return;
    if (this.pressedKeys.has(k)) return;

    this.pressedKeys.set(k, midi);
    this.emit({
      type: 'noteon',
      midi,
      velocity: 0.78,
      source: 'keyboard',
      timestamp: performance.now(),
    });
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const midi = this.pressedKeys.get(k);
    if (midi === undefined) return;
    this.pressedKeys.delete(k);
    this.emit({
      type: 'noteoff',
      midi,
      velocity: 0,
      source: 'keyboard',
      timestamp: performance.now(),
    });
  };

  private onWindowBlur = () => {
    for (const midi of this.pressedKeys.values()) {
      this.emit({
        type: 'noteoff',
        midi,
        velocity: 0,
        source: 'keyboard',
        timestamp: performance.now(),
      });
    }
    this.pressedKeys.clear();
  };
}

export const midiInput = new MidiInputManager();
