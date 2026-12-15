package com.jdirk90.keystrike;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiInputPort;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Native Android MIDI bridge using android.media.midi.MidiManager.
 * Uses Android's official MidiManager.openBluetoothDevice() (the exact API used by
 * Roland's own Android app) plus native USB MIDI input/output.
 */
@CapacitorPlugin(
    name = "NativeMidi",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            }
        ),
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION
            }
        )
    }
)
public class NativeMidiPlugin extends Plugin {
    private static final String BLE_MIDI_SERVICE_UUID = "03b80e5a-ede8-4b33-a751-6ce34ec4c700";

    private MidiManager midiManager;
    private BluetoothManager bluetoothManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private static class OpenMidiHandle {
        final String id;
        final String name;
        final String transport; // "bluetooth" | "usb"
        final int infoId;
        final MidiDevice device;
        final List<MidiOutputPort> outputPorts = new ArrayList<>();
        MidiInputPort inputPort;

        OpenMidiHandle(String id, String name, String transport, int infoId, MidiDevice device) {
            this.id = id;
            this.name = name;
            this.transport = transport;
            this.infoId = infoId;
            this.device = device;
        }

        void closeQuietly() {
            for (MidiOutputPort p : outputPorts) {
                try { p.close(); } catch (IOException ignored) {}
            }
            outputPorts.clear();
            if (inputPort != null) {
                try { inputPort.close(); } catch (IOException ignored) {}
                inputPort = null;
            }
            try { device.close(); } catch (IOException ignored) {}
        }
    }

    private final Map<String, OpenMidiHandle> openHandles = new ConcurrentHashMap<>();
    private MidiManager.DeviceCallback deviceCallback;
    private ScanCallback activeScanCallback;

    @Override
    public void load() {
        Context ctx = getContext();
        midiManager = (MidiManager) ctx.getSystemService(Context.MIDI_SERVICE);
        bluetoothManager = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);

        if (midiManager != null) {
            deviceCallback = new MidiManager.DeviceCallback() {
                @Override
                public void onDeviceAdded(MidiDeviceInfo device) {
                    if (device.getType() == MidiDeviceInfo.TYPE_USB) {
                        openNonBluetoothDevice(device, null);
                    }
                }

                @Override
                public void onDeviceRemoved(MidiDeviceInfo device) {
                    boolean removed = false;
                    for (Map.Entry<String, OpenMidiHandle> entry : openHandles.entrySet()) {
                        if (entry.getValue().infoId == device.getId()) {
                            entry.getValue().closeQuietly();
                            openHandles.remove(entry.getKey());
                            removed = true;
                        }
                    }
                    if (removed) {
                        emitDevicesChanged();
                    }
                }
            };
            midiManager.registerDeviceCallback(deviceCallback, mainHandler);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (midiManager != null && deviceCallback != null) {
            try {
                midiManager.unregisterDeviceCallback(deviceCallback);
            } catch (Exception ignored) {}
        }
        stopActiveScan();
        for (OpenMidiHandle handle : openHandles.values()) {
            handle.closeQuietly();
        }
        openHandles.clear();
    }

    private boolean hasBlePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return getPermissionState("bluetooth") == PermissionState.GRANTED;
        }
        return getPermissionState("location") == PermissionState.GRANTED;
    }

    private void requestBlePermissions(PluginCall call, String callbackName) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            requestPermissionForAlias("bluetooth", call, callbackName);
        } else {
            requestPermissionForAlias("location", call, callbackName);
        }
    }

    @PluginMethod
    public void scanBluetoothMidi(PluginCall call) {
        if (!hasBlePermissions()) {
            requestBlePermissions(call, "scanBluetoothPermissionsCallback");
            return;
        }
        performBleScan(call);
    }

    @PermissionCallback
    private void scanBluetoothPermissionsCallback(PluginCall call) {
        if (!hasBlePermissions()) {
            call.reject("Bluetooth permission is required to find your Roland piano.");
            return;
        }
        performBleScan(call);
    }

    @SuppressLint("MissingPermission")
    private void performBleScan(PluginCall call) {
        BluetoothAdapter adapter = bluetoothManager != null ? bluetoothManager.getAdapter() : null;
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Turn on Bluetooth on your tablet first.");
            return;
        }

        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            call.reject("Bluetooth LE scanner unavailable on this device.");
            return;
        }

        stopActiveScan();

        final Map<String, JSObject> found = new LinkedHashMap<>();

        // Also inspect already-bonded BLE MIDI devices in case the piano isn't advertising right now
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice d : bonded) {
                    String name = d.getName();
                    if (name != null) {
                        String upper = name.toUpperCase();
                        if (upper.contains("MIDI") || upper.contains("NUVOLA") || upper.contains("ROLAND")) {
                            JSObject obj = new JSObject();
                            obj.put("address", d.getAddress());
                            obj.put("name", name);
                            obj.put("rssi", -50);
                            obj.put("bonded", true);
                            found.put(d.getAddress(), obj);
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        ScanFilter filter = new ScanFilter.Builder()
            .setServiceUuid(ParcelUuid.fromString(BLE_MIDI_SERVICE_UUID))
            .build();
        ScanSettings settings = new ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build();

        final AtomicBoolean finished = new AtomicBoolean(false);
        ScanCallback cb = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                BluetoothDevice dev = result.getDevice();
                if (dev == null) return;
                String addr = dev.getAddress();
                String name = dev.getName();
                if ((name == null || name.isEmpty()) && result.getScanRecord() != null) {
                    name = result.getScanRecord().getDeviceName();
                }
                if (name == null || name.isEmpty()) {
                    name = "BLE MIDI (" + addr + ")";
                }
                JSObject obj = new JSObject();
                obj.put("address", addr);
                obj.put("name", name);
                obj.put("rssi", result.getRssi());
                obj.put("bonded", dev.getBondState() == BluetoothDevice.BOND_BONDED);
                found.put(addr, obj);
            }

            @Override
            public void onScanFailed(int errorCode) {
                if (finished.compareAndSet(false, true)) {
                    activeScanCallback = null;
                    if (!found.isEmpty()) {
                        resolveFoundDevices(call, found);
                    } else {
                        call.reject("Bluetooth scan failed (code " + errorCode + ").");
                    }
                }
            }
        };

        activeScanCallback = cb;
        try {
            scanner.startScan(Collections.singletonList(filter), settings, cb);
        } catch (Exception e) {
            activeScanCallback = null;
            call.reject("Failed to start Bluetooth scan: " + e.getMessage());
            return;
        }

        // Scan for 3.2 seconds to reliably catch Roland BLE MIDI advertisements
        mainHandler.postDelayed(() -> {
            if (finished.compareAndSet(false, true)) {
                stopActiveScan();
                resolveFoundDevices(call, found);
            }
        }, 3200);
    }

    private void resolveFoundDevices(PluginCall call, Map<String, JSObject> found) {
        JSArray arr = new JSArray();
        for (JSObject o : found.values()) {
            arr.put(o);
        }
        JSObject res = new JSObject();
        res.put("devices", arr);
        call.resolve(res);
    }

    @SuppressLint("MissingPermission")
    private void stopActiveScan() {
        if (activeScanCallback != null && bluetoothManager != null) {
            BluetoothAdapter adapter = bluetoothManager.getAdapter();
            if (adapter != null && adapter.isEnabled()) {
                BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
                if (scanner != null) {
                    try {
                        scanner.stopScan(activeScanCallback);
                    } catch (Exception ignored) {}
                }
            }
            activeScanCallback = null;
        }
    }

    @PluginMethod
    public void connectBluetoothMidi(PluginCall call) {
        if (!hasBlePermissions()) {
            requestBlePermissions(call, "connectBluetoothPermissionsCallback");
            return;
        }
        performConnectBluetooth(call);
    }

    @PermissionCallback
    private void connectBluetoothPermissionsCallback(PluginCall call) {
        if (!hasBlePermissions()) {
            call.reject("Bluetooth permission is required to connect to your Roland piano.");
            return;
        }
        performConnectBluetooth(call);
    }

    @SuppressLint("MissingPermission")
    private void performConnectBluetooth(PluginCall call) {
        if (midiManager == null) {
            call.reject("Android MIDI service is not available on this device.");
            return;
        }
        String address = call.getString("address");
        String requestedName = call.getString("name");
        if (address == null || address.isEmpty()) {
            call.reject("Bluetooth device address is required.");
            return;
        }

        BluetoothAdapter adapter = bluetoothManager != null ? bluetoothManager.getAdapter() : null;
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth is turned off.");
            return;
        }

        stopActiveScan();

        // Close any existing BLE handle before opening a new one
        closeHandlesByTransport("bluetooth");

        final BluetoothDevice btDevice;
        try {
            btDevice = adapter.getRemoteDevice(address);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid Bluetooth address.");
            return;
        }

        final String fallbackName =
            (requestedName != null && !requestedName.isEmpty())
                ? requestedName
                : (btDevice.getName() != null ? btDevice.getName() : "Roland Bluetooth MIDI");

        final AtomicBoolean settled = new AtomicBoolean(false);

        // Safety timeout so UI never hangs if piano goes out of range
        Runnable timeoutTask = () -> {
            if (settled.compareAndSet(false, true)) {
                call.reject("Timed out connecting to " + fallbackName + ". Make sure the piano is on and nearby.");
            }
        };
        mainHandler.postDelayed(timeoutTask, 12000);

        midiManager.openBluetoothDevice(btDevice, midiDevice -> {
            mainHandler.removeCallbacks(timeoutTask);
            if (!settled.compareAndSet(false, true)) {
                if (midiDevice != null) {
                    try { midiDevice.close(); } catch (IOException ignored) {}
                }
                return;
            }
            if (midiDevice == null) {
                call.reject("Android could not open Bluetooth MIDI on " + fallbackName + ".");
                return;
            }

            MidiDeviceInfo info = midiDevice.getInfo();
            String label = extractDeviceName(info, fallbackName);
            String handleId = "ble:" + address;

            OpenMidiHandle handle = attachMidiPorts(handleId, label, "bluetooth", info, midiDevice);
            openHandles.put(handleId, handle);
            emitDevicesChanged();

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("id", handleId);
            res.put("name", label);
            res.put("hasOutput", handle.inputPort != null);
            call.resolve(res);
        }, mainHandler);
    }

    @PluginMethod
    public void disconnectBluetoothMidi(PluginCall call) {
        closeHandlesByTransport("bluetooth");
        emitDevicesChanged();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void connectUsbMidi(PluginCall call) {
        if (midiManager == null) {
            call.reject("Android MIDI service is not available on this device.");
            return;
        }

        MidiDeviceInfo[] infos = midiManager.getDevices();
        List<MidiDeviceInfo> usbInfos = new ArrayList<>();
        if (infos != null) {
            for (MidiDeviceInfo info : infos) {
                if (info.getType() == MidiDeviceInfo.TYPE_USB) {
                    usbInfos.add(info);
                }
            }
        }

        if (usbInfos.isEmpty()) {
            JSObject res = new JSObject();
            res.put("devices", buildDevicesArray());
            call.resolve(res);
            return;
        }

        final int total = usbInfos.size();
        final int[] remaining = { total };
        final AtomicBoolean resolved = new AtomicBoolean(false);

        for (MidiDeviceInfo info : usbInfos) {
            openNonBluetoothDevice(info, () -> {
                remaining[0]--;
                if (remaining[0] <= 0 && resolved.compareAndSet(false, true)) {
                    JSObject res = new JSObject();
                    res.put("devices", buildDevicesArray());
                    call.resolve(res);
                }
            });
        }

        mainHandler.postDelayed(() -> {
            if (resolved.compareAndSet(false, true)) {
                JSObject res = new JSObject();
                res.put("devices", buildDevicesArray());
                call.resolve(res);
            }
        }, 4000);
    }

    private void openNonBluetoothDevice(MidiDeviceInfo info, Runnable onDone) {
        String handleId = "usb:" + info.getId();
        if (openHandles.containsKey(handleId)) {
            if (onDone != null) onDone.run();
            return;
        }
        if (midiManager == null) {
            if (onDone != null) onDone.run();
            return;
        }
        midiManager.openDevice(info, midiDevice -> {
            if (midiDevice != null) {
                String label = extractDeviceName(info, "USB MIDI Piano");
                OpenMidiHandle handle = attachMidiPorts(handleId, label, "usb", info, midiDevice);
                openHandles.put(handleId, handle);
                emitDevicesChanged();
            }
            if (onDone != null) onDone.run();
        }, mainHandler);
    }

    @PluginMethod
    public void getConnectedDevices(PluginCall call) {
        JSObject res = new JSObject();
        res.put("devices", buildDevicesArray());
        call.resolve(res);
    }

    @PluginMethod
    public void sendMidi(PluginCall call) {
        JSArray arr = call.getArray("bytes");
        if (arr == null || arr.length() == 0) {
            JSObject res = new JSObject();
            res.put("sent", false);
            res.put("targets", 0);
            call.resolve(res);
            return;
        }
        String transportFilter = call.getString("transport", "all");

        byte[] bytes = new byte[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            bytes[i] = (byte) (arr.optInt(i, 0) & 0xFF);
        }

        int targets = 0;
        for (OpenMidiHandle handle : openHandles.values()) {
            if (handle.inputPort == null) continue;
            if (!"all".equals(transportFilter) && !handle.transport.equals(transportFilter)) {
                continue;
            }
            try {
                handle.inputPort.send(bytes, 0, bytes.length);
                targets++;
            } catch (IOException ignored) {}
        }

        JSObject res = new JSObject();
        res.put("sent", targets > 0);
        res.put("targets", targets);
        call.resolve(res);
    }

    private OpenMidiHandle attachMidiPorts(
        String handleId,
        String label,
        String transport,
        MidiDeviceInfo info,
        MidiDevice midiDevice
    ) {
        OpenMidiHandle handle = new OpenMidiHandle(handleId, label, transport, info.getId(), midiDevice);

        // Open device's OUTPUT ports (MIDI coming FROM piano -> KeyStrike)
        int outCount = info.getOutputPortCount();
        for (int i = 0; i < outCount; i++) {
            MidiOutputPort port = midiDevice.openOutputPort(i);
            if (port != null) {
                port.connect(new MidiStreamReceiver(transport));
                handle.outputPorts.add(port);
            }
        }

        // Open device's INPUT port 0 (MIDI going FROM KeyStrike -> Roland speakers/tones)
        if (info.getInputPortCount() > 0) {
            handle.inputPort = midiDevice.openInputPort(0);
        }

        return handle;
    }

    private void closeHandlesByTransport(String transport) {
        for (Map.Entry<String, OpenMidiHandle> entry : openHandles.entrySet()) {
            if (transport.equals(entry.getValue().transport)) {
                entry.getValue().closeQuietly();
                openHandles.remove(entry.getKey());
            }
        }
    }

    private String extractDeviceName(MidiDeviceInfo info, String fallback) {
        if (info == null) return fallback;
        Bundle props = info.getProperties();
        if (props != null) {
            String name = props.getString(MidiDeviceInfo.PROPERTY_NAME);
            if (name != null && !name.trim().isEmpty()) return name.trim();
            String product = props.getString(MidiDeviceInfo.PROPERTY_PRODUCT);
            if (product != null && !product.trim().isEmpty()) return product.trim();
        }
        return fallback;
    }

    private JSArray buildDevicesArray() {
        JSArray arr = new JSArray();
        for (OpenMidiHandle h : openHandles.values()) {
            JSObject obj = new JSObject();
            obj.put("id", h.id);
            obj.put("name", h.name);
            obj.put("transport", h.transport);
            obj.put("connected", true);
            obj.put("hasOutput", h.inputPort != null);
            arr.put(obj);
        }
        return arr;
    }

    private void emitDevicesChanged() {
        JSObject payload = new JSObject();
        payload.put("devices", buildDevicesArray());
        notifyListeners("devicesChanged", payload);
    }

    /**
     * Parses raw Android MidiReceiver byte slices (handling multiple messages per packet,
     * running status, and SysEx skipping) and emits clean note/CC events to KeyStrike JS.
     */
    private class MidiStreamReceiver extends MidiReceiver {
        private final String transport;
        private int runningStatus = 0;

        MidiStreamReceiver(String transport) {
            this.transport = transport;
        }

        @Override
        public void onSend(byte[] msg, int offset, int count, long timestamp) {
            int i = offset;
            int end = offset + count;

            while (i < end) {
                int b = msg[i] & 0xFF;

                // System Real-Time (1 byte, can appear anywhere)
                if (b >= 0xF8) {
                    i++;
                    continue;
                }

                // SysEx start -> skip until 0xF7 or next status byte
                if (b == 0xF0) {
                    i++;
                    while (i < end && (msg[i] & 0xFF) != 0xF7 && (msg[i] & 0x80) == 0) {
                        i++;
                    }
                    if (i < end && (msg[i] & 0xFF) == 0xF7) i++;
                    continue;
                }

                // Other System Common
                if (b >= 0xF1 && b <= 0xF7) {
                    runningStatus = 0;
                    if (b == 0xF2) i += 3;
                    else if (b == 0xF1 || b == 0xF3) i += 2;
                    else i++;
                    continue;
                }

                if ((b & 0x80) != 0) {
                    runningStatus = b;
                    i++;
                }

                if (runningStatus == 0) {
                    i++;
                    continue;
                }

                int type = runningStatus & 0xF0;
                int dataLen = (type == 0xC0 || type == 0xD0) ? 1 : 2;
                if (i + dataLen > end) break;

                int d1 = msg[i] & 0x7F;
                int d2 = dataLen == 2 ? (msg[i + 1] & 0x7F) : 0;
                i += dataLen;

                // Forward Note On (0x90), Note Off (0x80), and Control Change (0xB0, e.g. Sustain)
                if (type == 0x90 || type == 0x80 || type == 0xB0) {
                    JSObject ev = new JSObject();
                    ev.put("status", runningStatus);
                    ev.put("data1", d1);
                    ev.put("data2", d2);
                    ev.put("transport", transport);
                    notifyListeners("midiMessage", ev);
                }
            }
        }
    }
}
