import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeBleMidiCandidate {
  address: string;
  name: string;
  rssi: number;
  bonded?: boolean;
}

export interface NativeConnectedMidiDevice {
  id: string;
  name: string;
  transport: 'usb' | 'bluetooth';
  connected: boolean;
  hasOutput?: boolean;
}

export interface NativeMidiMessageEvent {
  status: number;
  data1: number;
  data2: number;
  transport: 'usb' | 'bluetooth';
}

export interface NativeMidiPluginInterface {
  scanBluetoothMidi(): Promise<{ devices: NativeBleMidiCandidate[] }>;
  connectBluetoothMidi(options: {
    address: string;
    name?: string;
  }): Promise<{ ok: boolean; id: string; name: string; hasOutput?: boolean }>;
  disconnectBluetoothMidi(): Promise<{ ok: boolean }>;
  connectUsbMidi(): Promise<{ devices: NativeConnectedMidiDevice[] }>;
  getConnectedDevices(): Promise<{ devices: NativeConnectedMidiDevice[] }>;
  sendMidi(options: {
    bytes: number[];
    transport?: 'all' | 'usb' | 'bluetooth';
  }): Promise<{ sent: boolean; targets: number }>;
  addListener(
    eventName: 'midiMessage',
    listenerFunc: (event: NativeMidiMessageEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'devicesChanged',
    listenerFunc: (event: { devices: NativeConnectedMidiDevice[] }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'bleStatus',
    listenerFunc: (event: { message: string }) => void
  ): Promise<PluginListenerHandle>;
}

export const NativeMidi = registerPlugin<NativeMidiPluginInterface>('NativeMidi');

export function isNativeAndroidMidi(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}
