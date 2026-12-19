package com.jdirk90.keystrike;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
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
import android.os.SystemClock;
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
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Native Android MIDI bridge:
 * - Bluetooth MIDI (v18): FIRST tries Android's standard, documented Bluetooth MIDI connection
 *   (MidiManager.openBluetoothDevice: Android handles pairing, notifications and BLE-MIDI packets).
 *   If that fails, or drops within 10 s of connecting, it falls back automatically to:
 * - Bluetooth MIDI (direct, v15): direct Android BluetoothGatt with BluetoothDevice.TRANSPORT_LE
 *   (avoids AOSP BluetoothMidiService's 5-second drop on dual-mode Roland pianos,
 *   handles Android 13-15 API 33+ GATT callbacks, waits cleanly for OS bonding,
 *   and negotiates CONNECTION_PRIORITY_HIGH for low-latency playing).
 * - USB MIDI: native android.media.midi.MidiManager for plug-and-play USB cables.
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
    private static final UUID BLE_MIDI_SERVICE_UUID =
        UUID.fromString("03b80e5a-ede8-4b33-a751-6ce34ec4c700");
    private static final UUID BLE_MIDI_CHAR_UUID =
        UUID.fromString("7772e5db-3868-4112-a1a9-f2669d106bf3");
    private static final UUID CCCD_UUID =
        UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private MidiManager midiManager;
    private BluetoothManager bluetoothManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // ---- Native USB MIDI handles (via MidiManager) ----
    private static class OpenUsbHandle {
        final String id;
        final String name;
        final int infoId;
        final MidiDevice device;
        final List<MidiOutputPort> outputPorts = new ArrayList<>();
        MidiInputPort inputPort;

        OpenUsbHandle(String id, String name, int infoId, MidiDevice device) {
            this.id = id;
            this.name = name;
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

    private final Map<String, OpenUsbHandle> usbHandles = new ConcurrentHashMap<>();
    private MidiManager.DeviceCallback usbDeviceCallback;

    // ---- Direct BLE-MIDI GATT state (TRANSPORT_LE) ----
    private ScanCallback activeScanCallback;
    private BluetoothGatt bleGatt;
    private BluetoothDevice bleDevice;
    private BluetoothGattCharacteristic bleMidiChar;
    private String bleHandleId;
    private String bleName;
    private volatile boolean bleLive = false;
    private volatile boolean bleWaitingForBond = false;
    private volatile boolean bleUserDisconnected = false;
    private PluginCall pendingBleConnectCall;
    private Runnable pendingBleTimeout;
    private int bleConnectAttempt = 0;
    private int bleRunningStatus = 0;
    private final StringBuilder bleTrace = new StringBuilder();
    private BroadcastReceiver bondReceiver;

    // ---- Standard Android Bluetooth MIDI (MidiManager.openBluetoothDevice), tried FIRST (v18) ----
    // Android's own documented Bluetooth MIDI path, the same system the USB code below uses. If it
    // fails, or the connection drops within STD_EARLY_DROP_MS (the "5-second drop on dual-mode
    // Roland pianos" the direct path was written to avoid), the direct GATT path takes over
    // automatically. TO UNDO: set USE_STANDARD_BLE_FIRST = false (always the direct path, as in v15).
    private static final boolean USE_STANDARD_BLE_FIRST = true;
    private static final long STD_EARLY_DROP_MS = 10000;
    private MidiDevice bleStdDevice;
    private MidiInputPort bleStdInput; // app -> piano
    private MidiOutputPort bleStdOutput; // piano -> app
    private volatile boolean bleStdLive = false;
    private volatile boolean bleDirectFallback = false;
    private long bleStdConnectedAt = 0;

    private void addBleTrace(String step) {
        synchronized (bleTrace) {
            if (bleTrace.length() > 0) bleTrace.append(" -> ");
            bleTrace.append(step);
        }
    }

    private String getBleTrace() {
        synchronized (bleTrace) {
            return bleTrace.toString();
        }
    }

    @Override
    public void load() {
        Context ctx = getContext();
        midiManager = (MidiManager) ctx.getSystemService(Context.MIDI_SERVICE);
        bluetoothManager = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);

        if (midiManager != null) {
            usbDeviceCallback = new MidiManager.DeviceCallback() {
                @Override
                public void onDeviceAdded(MidiDeviceInfo device) {
                    if (device.getType() == MidiDeviceInfo.TYPE_USB) {
                        openUsbDevice(device, null);
                    }
                }

                @Override
                public void onDeviceRemoved(MidiDeviceInfo device) {
                    if (bleStdDevice != null && bleStdDevice.getInfo() != null
                        && bleStdDevice.getInfo().getId() == device.getId()) {
                        handleStandardBleDropped();
                    }
                    boolean removed = false;
                    for (Map.Entry<String, OpenUsbHandle> entry : usbHandles.entrySet()) {
                        if (entry.getValue().infoId == device.getId()) {
                            entry.getValue().closeQuietly();
                            usbHandles.remove(entry.getKey());
                            removed = true;
                        }
                    }
                    if (removed) {
                        emitDevicesChanged();
                    }
                }
            };
            midiManager.registerDeviceCallback(usbDeviceCallback, mainHandler);
        }

        registerBondReceiver();
    }

    @SuppressLint("MissingPermission")
    private void registerBondReceiver() {
        if (bondReceiver != null) return;
        bondReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(intent.getAction())) return;
                BluetoothDevice dev = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                if (dev == null || bleDevice == null) return;
                if (!dev.getAddress().equalsIgnoreCase(bleDevice.getAddress())) return;

                int state = intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.ERROR);
                addBleTrace("bond(" + state + ")");
                if (state == BluetoothDevice.BOND_BONDING) {
                    // Android started OS pairing organically — pause all timeouts/retries until user taps Pair
                    bleWaitingForBond = true;
                    if (pendingBleTimeout != null) {
                        mainHandler.removeCallbacks(pendingBleTimeout);
                        mainHandler.postDelayed(pendingBleTimeout, 25000);
                    }
                    emitBleStatus("Tap PAIR on the Android popup to link " + bleName + "…");
                } else if (state == BluetoothDevice.BOND_BONDED && bleWaitingForBond) {
                    bleWaitingForBond = false;
                    // Bonding just completed! Wait 500ms for encryption to settle, then enable notifications.
                    mainHandler.postDelayed(() -> {
                        if (bleGatt != null && bleMidiChar != null && !bleLive) {
                            enableBleMidiNotifications(bleGatt, bleMidiChar);
                        } else if (bleDevice != null && !bleLive) {
                            startGattConnect(bleDevice);
                        }
                    }, 500);
                } else if (state == BluetoothDevice.BOND_NONE && bleWaitingForBond) {
                    bleWaitingForBond = false;
                    failPendingBleCall("Android Bluetooth pairing was rejected by piano or cancelled.");
                }
            }
        };
        IntentFilter filter = new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(bondReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            getContext().registerReceiver(bondReceiver, filter);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (midiManager != null && usbDeviceCallback != null) {
            try { midiManager.unregisterDeviceCallback(usbDeviceCallback); } catch (Exception ignored) {}
        }
        if (bondReceiver != null) {
            try { getContext().unregisterReceiver(bondReceiver); } catch (Exception ignored) {}
            bondReceiver = null;
        }
        stopActiveScan();
        closeBleGattQuietly();
        for (OpenUsbHandle handle : usbHandles.values()) {
            handle.closeQuietly();
        }
        usbHandles.clear();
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

    // ---- BLE MIDI SCANNING ----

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
            call.reject("Bluetooth permission is required to find your piano.");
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

        // Include already-bonded BLE MIDI devices (excluding Classic Bluetooth Audio entries!)
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice d : bonded) {
                    if (d.getType() == BluetoothDevice.DEVICE_TYPE_CLASSIC) continue;
                    String name = d.getName();
                    if (name != null) {
                        String upper = name.toUpperCase();
                        if (upper.contains("AUDIO")) continue;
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

        // Fast-path only when direct mode is forced; when trying Android's standard path first,
        // always run a fresh BLE scan so a leftover system-settings pairing never skips scanning.
        if (!USE_STANDARD_BLE_FIRST && !found.isEmpty()) {
            resolveFoundDevices(call, found);
            return;
        }

        ScanFilter filter = new ScanFilter.Builder()
            .setServiceUuid(new ParcelUuid(BLE_MIDI_SERVICE_UUID))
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

        mainHandler.postDelayed(() -> {
            if (finished.compareAndSet(false, true)) {
                stopActiveScan();
                resolveFoundDevices(call, found);
            }
        }, 3000);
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
                    try { scanner.stopScan(activeScanCallback); } catch (Exception ignored) {}
                }
            }
            activeScanCallback = null;
        }
    }

    // ---- DIRECT BLE MIDI CONNECTION (TRANSPORT_LE) ----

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
            call.reject("Bluetooth permission is required to connect to your piano.");
            return;
        }
        performConnectBluetooth(call);
    }

    @SuppressLint("MissingPermission")
    private void performConnectBluetooth(PluginCall call) {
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
        closeBleGattQuietly();

        final BluetoothDevice dev;
        try {
            dev = adapter.getRemoteDevice(address);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid Bluetooth address.");
            return;
        }

        bleUserDisconnected = false;
        bleWaitingForBond = false;
        bleDirectFallback = false;
        bleDevice = dev;
        bleHandleId = "ble:" + address;
        bleName =
            (requestedName != null && !requestedName.isEmpty())
                ? requestedName
                : (dev.getName() != null ? dev.getName() : "Bluetooth piano");
        bleConnectAttempt = 1;
        bleRunningStatus = 0;
        synchronized (bleTrace) { bleTrace.setLength(0); }
        addBleTrace("start(b=" + dev.getBondState() + ")");
        pendingBleConnectCall = call;

        // 15-second timeout (gives user time to tap Pair if Android prompts)
        pendingBleTimeout = () -> failPendingBleCall(
            "Timed out connecting to " + bleName + " (GATT handshake did not finish)."
        );
        mainHandler.postDelayed(pendingBleTimeout, 15000);

        // Give the BLE scanner 300ms to fully stop before connecting.
        // v18: try Android's standard Bluetooth MIDI first; the direct GATT path is the fallback.
        if (USE_STANDARD_BLE_FIRST && midiManager != null) {
            mainHandler.postDelayed(() -> startStandardConnect(dev), 300);
        } else {
            mainHandler.postDelayed(() -> startGattConnect(dev), 300);
        }
    }

    @SuppressLint("MissingPermission")
    private void startGattConnect(BluetoothDevice dev) {
        if (bleUserDisconnected || dev == null) return;
        if (bleGatt != null) {
            try { bleGatt.close(); } catch (Exception ignored) {}
            bleGatt = null;
        }
        // CRITICAL: Explicitly pass BluetoothDevice.TRANSPORT_LE so dual-mode Roland pianos
        // (which also advertise Classic Bluetooth Audio) never route over BR/EDR!
        bleGatt = dev.connectGatt(getContext(), false, gattCallback, BluetoothDevice.TRANSPORT_LE);
        if (bleGatt == null) {
            failPendingBleCall("Android connectGatt returned null.");
        }
    }

    /** v18: Android's documented Bluetooth MIDI connection. Falls back to startGattConnect. */
    @SuppressLint("MissingPermission")
    private void startStandardConnect(BluetoothDevice dev) {
        if (bleUserDisconnected || dev == null) return;
        addBleTrace("std:open");
        try {
            midiManager.openBluetoothDevice(dev, device -> {
                if (bleUserDisconnected || dev != bleDevice) {
                    if (device != null) {
                        try { device.close(); } catch (IOException ignored) {}
                    }
                    return;
                }
                if (device == null) {
                    addBleTrace("std:null->direct");
                    startGattConnect(dev);
                    return;
                }
                bleStdDevice = device;
                MidiOutputPort out = device.openOutputPort(0);
                if (out != null) {
                    out.connect(new UsbMidiStreamReceiver("bluetooth"));
                    bleStdOutput = out;
                }
                bleStdInput = device.openInputPort(0);
                bleStdLive = true;
                bleStdConnectedAt = SystemClock.elapsedRealtime();
                addBleTrace("std:live(send=" + (bleStdInput != null) + ",receive=" + (out != null) + ")");
                emitDevicesChanged();
                resolvePendingBleCall();
            }, mainHandler);
        } catch (Exception e) {
            addBleTrace("std:error->direct");
            startGattConnect(dev);
        }
    }

    private void closeStandardBleQuietly() {
        bleStdLive = false;
        if (bleStdOutput != null) {
            try { bleStdOutput.close(); } catch (IOException ignored) {}
            bleStdOutput = null;
        }
        if (bleStdInput != null) {
            try { bleStdInput.close(); } catch (IOException ignored) {}
            bleStdInput = null;
        }
        if (bleStdDevice != null) {
            try { bleStdDevice.close(); } catch (IOException ignored) {}
            bleStdDevice = null;
        }
    }

    /** The standard connection went away. An early drop switches to the direct path automatically. */
    private void handleStandardBleDropped() {
        long aliveMs = SystemClock.elapsedRealtime() - bleStdConnectedAt;
        closeStandardBleQuietly();
        emitDevicesChanged();
        if (bleUserDisconnected || bleDevice == null) return;
        addBleTrace("std:dropped@" + aliveMs + "ms");
        if (aliveMs < STD_EARLY_DROP_MS) {
            bleDirectFallback = true;
            bleConnectAttempt = 1;
            emitBleStatus("Bluetooth dropped after " + (aliveMs / 1000) + "s. Trying direct mode...");
            if (pendingBleTimeout != null) {
                mainHandler.removeCallbacks(pendingBleTimeout);
            }
            pendingBleTimeout = () -> failPendingBleCall(
                "Direct Bluetooth fallback timed out [" + getBleTrace() + "]"
            );
            mainHandler.postDelayed(pendingBleTimeout, 15000);
            // Brief settle so Android's BluetoothMidiService finishes closing its GATT client first
            final BluetoothDevice target = bleDevice;
            mainHandler.postDelayed(() -> {
                if (!bleUserDisconnected && bleDirectFallback && bleDevice == target) {
                    startGattConnect(target);
                }
            }, 400);
        } else {
            emitBleStatus("Bluetooth piano disconnected.");
        }
    }

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            if (gatt != bleGatt) return;

            if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                addBleTrace("conn(0)");
                // Never run discoverServices() while Android is actively bonding
                if (bleWaitingForBond
                    || (bleDevice != null && bleDevice.getBondState() == BluetoothDevice.BOND_BONDING)) {
                    bleWaitingForBond = true;
                    return;
                }
                // Brief settle before service discovery (prevents Android 14/15 Error 133 races)
                mainHandler.postDelayed(() -> {
                    if (bleGatt == gatt && !bleUserDisconnected && !bleWaitingForBond) {
                        boolean ok = gatt.discoverServices();
                        if (!ok) {
                            failPendingBleCall("[discoverServices] failed (" + getBleTrace() + ")");
                        }
                    }
                }, 400);
                return;
            }

            if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                addBleTrace("disc(" + status + ")");
                boolean wasLive = bleLive;
                bleLive = false;
                bleMidiChar = null;
                try { gatt.close(); } catch (Exception ignored) {}
                if (bleGatt == gatt) bleGatt = null;

                // Always check active bonding FIRST before retrying or failing!
                if (bleWaitingForBond
                    || (bleDevice != null && bleDevice.getBondState() == BluetoothDevice.BOND_BONDING)) {
                    bleWaitingForBond = true;
                    return;
                }

                // If Android dropped transiently with status 133 during initial connect, retry once cleanly
                if (!wasLive && !bleUserDisconnected
                    && (pendingBleConnectCall != null || bleDirectFallback)
                    && bleConnectAttempt < 2 && status == 133) {
                    bleConnectAttempt++;
                    mainHandler.postDelayed(() -> {
                        if (bleDevice != null && !bleUserDisconnected && !bleWaitingForBond) {
                            startGattConnect(bleDevice);
                        }
                    }, 900);
                    return;
                }

                if (pendingBleConnectCall != null || bleDirectFallback) {
                    failPendingBleCall(
                        "BLE disconnected (status=" + status + ") [" + getBleTrace() + "]"
                    );
                } else if (wasLive && !bleUserDisconnected) {
                    emitDevicesChanged();
                    emitBleStatus("BLE MIDI dropped (status=" + status + ") — reconnecting…");
                    // Attempt one clean automatic reconnect after 1.5s
                    mainHandler.postDelayed(() -> {
                        if (!bleUserDisconnected && !bleLive && bleDevice != null) {
                            bleConnectAttempt = 1;
                            startGattConnect(bleDevice);
                        }
                    }, 1500);
                } else {
                    emitDevicesChanged();
                }
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (gatt != bleGatt) return;
            addBleTrace("svc(" + status + ")");
            if (status != BluetoothGatt.GATT_SUCCESS) {
                failPendingBleCall("[services] failed (" + getBleTrace() + ")");
                return;
            }

            BluetoothGattService svc = gatt.getService(BLE_MIDI_SERVICE_UUID);
            if (svc == null) {
                failPendingBleCall("[services] MIDI service not found on " + bleName + ".");
                return;
            }

            BluetoothGattCharacteristic ch = svc.getCharacteristic(BLE_MIDI_CHAR_UUID);
            if (ch == null) {
                failPendingBleCall("[char] MIDI I/O characteristic not found.");
                return;
            }

            bleMidiChar = ch;
            addBleTrace("p=" + ch.getProperties() + ",d=" + ch.getDescriptors().size());

            // Match kshoji/BLE-MIDI-for-Android: go straight to enabling CCCD notifications
            // (skipping initial readCharacteristic, which returned GATT 133 -> timeout 147 on Roland).
            mainHandler.postDelayed(() -> {
                if (bleGatt == gatt && bleMidiChar != null && !bleUserDisconnected && !bleWaitingForBond) {
                    enableBleMidiNotifications(gatt, ch);
                }
            }, 150);
        }

        // API 33+ (Android 13/14/15/16)
        @Override
        public void onCharacteristicRead(
            BluetoothGatt gatt,
            BluetoothGattCharacteristic characteristic,
            byte[] value,
            int status
        ) {
            handleCharReadResult(gatt, characteristic, status);
        }

        // Legacy API < 33
        @SuppressWarnings("deprecation")
        @Override
        public void onCharacteristicRead(
            BluetoothGatt gatt,
            BluetoothGattCharacteristic characteristic,
            int status
        ) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                handleCharReadResult(gatt, characteristic, status);
            }
        }

        @SuppressLint("MissingPermission")
        private void handleCharReadResult(
            BluetoothGatt gatt,
            BluetoothGattCharacteristic ch,
            int status
        ) {
            if (gatt != bleGatt) return;
            addBleTrace("read(" + status + ")");
            if (status == BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION
                || status == BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION
                || status == 137 /* GATT_AUTH_FAIL */) {
                // Do NOT manually call createBond() here — Android's BLE stack already initiates
                // SMP bonding organically on INSUFFICIENT_AUTHENTICATION, and calling createBond()
                // on top collides with the handshake. Just wait cleanly for BOND_BONDED.
                if (bleDevice != null && bleDevice.getBondState() != BluetoothDevice.BOND_BONDED) {
                    bleWaitingForBond = true;
                    emitBleStatus("Tap PAIR on the Android prompt to link " + bleName + "…");
                    return;
                }
            }
            // Proceed to subscribe to MIDI notifications
            mainHandler.postDelayed(() -> {
                if (bleGatt == gatt && bleMidiChar != null && !bleUserDisconnected) {
                    enableBleMidiNotifications(gatt, ch);
                }
            }, 200);
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onDescriptorWrite(
            BluetoothGatt gatt,
            BluetoothGattDescriptor descriptor,
            int status
        ) {
            if (gatt != bleGatt) return;
            addBleTrace("cccd(" + status + ")");
            if (status == BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION
                || status == BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION
                || status == 137) {
                if (bleDevice != null && bleDevice.getBondState() != BluetoothDevice.BOND_BONDED) {
                    bleWaitingForBond = true;
                    emitBleStatus("Tap PAIR on the Android prompt to link " + bleName + "…");
                    return;
                }
            }

            if (status != BluetoothGatt.GATT_SUCCESS) {
                failPendingBleCall("[notify] CCCD subscribe failed (status=" + status + ").");
                return;
            }

            // Notifications are genuinely live! Request low-latency BLE connection interval.
            try {
                gatt.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
            } catch (Exception ignored) {}

            bleLive = true;
            bleWaitingForBond = false;
            emitDevicesChanged();
            resolvePendingBleCall();
        }

        // API 33+ (Android 13/14/15/16) — receives live BLE MIDI note packets!
        @Override
        public void onCharacteristicChanged(
            BluetoothGatt gatt,
            BluetoothGattCharacteristic characteristic,
            byte[] value
        ) {
            if (gatt == bleGatt && value != null && value.length >= 3) {
                parseBleMidiPacket(value);
            }
        }

        // Legacy API < 33
        @SuppressWarnings("deprecation")
        @Override
        public void onCharacteristicChanged(
            BluetoothGatt gatt,
            BluetoothGattCharacteristic characteristic
        ) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU && gatt == bleGatt) {
                byte[] val = characteristic.getValue();
                if (val != null && val.length >= 3) {
                    parseBleMidiPacket(val);
                }
            }
        }
    };

    @SuppressLint("MissingPermission")
    private void enableBleMidiNotifications(BluetoothGatt gatt, BluetoothGattCharacteristic ch) {
        boolean localOk = gatt.setCharacteristicNotification(ch, true);
        if (!localOk) {
            failPendingBleCall("[notify] setCharacteristicNotification false [" + getBleTrace() + "]");
            return;
        }
        BluetoothGattDescriptor cccd = ch.getDescriptor(CCCD_UUID);
        if (cccd == null) {
            // Some BLE MIDI peripherals lack an explicit CCCD; treat local notify as live
            bleLive = true;
            emitDevicesChanged();
            resolvePendingBleCall();
            return;
        }
        // Match AOSP BluetoothMidiDevice.java: temporarily set WRITE_TYPE_DEFAULT around
        // writeDescriptor() so BLE-MIDI hardware acknowledges CCCD cleanly.
        int originalWriteType = ch.getWriteType();
        ch.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);

        boolean started;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int code = gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            addBleTrace("wCccd(" + code + ")");
            started = (code == BluetoothGatt.GATT_SUCCESS || code == 0);
        } else {
            @SuppressWarnings("deprecation")
            boolean setOk = cccd.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            @SuppressWarnings("deprecation")
            boolean writeOk = setOk && gatt.writeDescriptor(cccd);
            addBleTrace("wCccd(" + (writeOk ? 0 : -1) + ")");
            started = writeOk;
        }

        ch.setWriteType(originalWriteType);

        if (!started) {
            failPendingBleCall("[notify] writeDescriptor failed [" + getBleTrace() + "]");
        }
    }

    private void resolvePendingBleCall() {
        mainHandler.post(() -> {
            if (pendingBleTimeout != null) {
                mainHandler.removeCallbacks(pendingBleTimeout);
                pendingBleTimeout = null;
            }
            boolean wasFallback = bleDirectFallback;
            bleDirectFallback = false;
            PluginCall call = pendingBleConnectCall;
            pendingBleConnectCall = null;
            if (call != null) {
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("id", bleHandleId);
                res.put("name", bleName);
                res.put("hasOutput", bleMidiChar != null || bleStdInput != null);
                call.resolve(res);
            } else if (wasFallback) {
                emitBleStatus("Connected via direct Bluetooth (" + bleName + ") [" + getBleTrace() + "]");
            }
        });
    }

    private void failPendingBleCall(String reason) {
        mainHandler.post(() -> {
            if (pendingBleTimeout != null) {
                mainHandler.removeCallbacks(pendingBleTimeout);
                pendingBleTimeout = null;
            }
            boolean wasFallback = bleDirectFallback;
            bleDirectFallback = false;
            PluginCall call = pendingBleConnectCall;
            pendingBleConnectCall = null;
            closeBleGattQuietly();
            emitDevicesChanged();
            if (call != null) {
                call.reject(reason);
            } else if (wasFallback) {
                emitBleStatus(reason);
            }
        });
    }

    @SuppressLint("MissingPermission")
    private void closeBleGattQuietly() {
        closeStandardBleQuietly();
        bleLive = false;
        bleWaitingForBond = false;
        bleDirectFallback = false;
        bleMidiChar = null;
        if (bleGatt != null) {
            try { bleGatt.disconnect(); } catch (Exception ignored) {}
            try { bleGatt.close(); } catch (Exception ignored) {}
            bleGatt = null;
        }
    }

    @PluginMethod
    public void disconnectBluetoothMidi(PluginCall call) {
        bleUserDisconnected = true;
        if (pendingBleTimeout != null) {
            mainHandler.removeCallbacks(pendingBleTimeout);
            pendingBleTimeout = null;
        }
        pendingBleConnectCall = null;
        closeBleGattQuietly();
        bleDevice = null;
        emitDevicesChanged();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    /**
     * Spec-compliant BLE-MIDI 1.0 packet decoder.
     * Format: [header (bit7=1)] ([timestamp (bit7=1)] [status (bit7=1)]? [d1 (bit7=0)] [d2?])*
     */
    private void parseBleMidiPacket(byte[] data) {
        int len = data.length;
        if (len < 3) return;

        int i = 1; // skip header byte 0
        while (i < len) {
            int b = data[i] & 0xFF;

            // Skip timestamp byte (bit7=1)
            if ((b & 0x80) != 0) {
                i++;
                if (i >= len) break;
                b = data[i] & 0xFF;
            }

            // Status byte (bit7=1)
            if ((b & 0x80) != 0) {
                if (b >= 0xF8) {
                    // System Real-Time — ignore without disturbing running status
                    i++;
                    continue;
                }
                if (b == 0xF0) {
                    // SysEx — skip until 0xF7
                    i++;
                    while (i < len && (data[i] & 0xFF) != 0xF7) i++;
                    if (i < len) i++;
                    continue;
                }
                if (b >= 0xF1 && b <= 0xF7) {
                    bleRunningStatus = 0;
                    i++;
                    continue;
                }
                bleRunningStatus = b;
                i++;
            }

            if (bleRunningStatus == 0) {
                i++;
                continue;
            }

            int type = bleRunningStatus & 0xF0;
            int dataLen = (type == 0xC0 || type == 0xD0) ? 1 : 2;
            if (i + dataLen > len) break;

            int d1 = data[i] & 0x7F;
            int d2 = dataLen == 2 ? (data[i + 1] & 0x7F) : 0;
            i += dataLen;

            if (type == 0x90 || type == 0x80 || type == 0xB0) {
                JSObject ev = new JSObject();
                ev.put("status", bleRunningStatus);
                ev.put("data1", d1);
                ev.put("data2", d2);
                ev.put("transport", "bluetooth");
                notifyListeners("midiMessage", ev);
            }
        }
    }

    // ---- NATIVE USB MIDI (via MidiManager) ----

    @PluginMethod
    public void connectUsbMidi(PluginCall call) {
        if (midiManager == null) {
            call.reject("Android MIDI service is not available on this device.");
            return;
        }

        @SuppressWarnings("deprecation")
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

        final int[] remaining = { usbInfos.size() };
        final AtomicBoolean resolved = new AtomicBoolean(false);

        for (MidiDeviceInfo info : usbInfos) {
            openUsbDevice(info, () -> {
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

    private void openUsbDevice(MidiDeviceInfo info, Runnable onDone) {
        String handleId = "usb:" + info.getId();
        if (usbHandles.containsKey(handleId) || midiManager == null) {
            if (onDone != null) onDone.run();
            return;
        }
        midiManager.openDevice(info, midiDevice -> {
            if (midiDevice != null) {
                String label = extractDeviceName(info, "USB MIDI Piano");
                OpenUsbHandle handle = new OpenUsbHandle(handleId, label, info.getId(), midiDevice);
                int outCount = info.getOutputPortCount();
                for (int i = 0; i < outCount; i++) {
                    MidiOutputPort port = midiDevice.openOutputPort(i);
                    if (port != null) {
                        port.connect(new UsbMidiStreamReceiver());
                        handle.outputPorts.add(port);
                    }
                }
                if (info.getInputPortCount() > 0) {
                    handle.inputPort = midiDevice.openInputPort(0);
                }
                usbHandles.put(handleId, handle);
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

    // ---- OUTGOING MIDI (Program Change + Piano Speaker Playback) ----

    @SuppressLint("MissingPermission")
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

        byte[] raw = new byte[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            raw[i] = (byte) (arr.optInt(i, 0) & 0xFF);
        }

        int targets = 0;

        // 1. Send to connected USB MIDI devices
        if ("all".equals(transportFilter) || "usb".equals(transportFilter)) {
            for (OpenUsbHandle handle : usbHandles.values()) {
                if (handle.inputPort == null) continue;
                try {
                    handle.inputPort.send(raw, 0, raw.length);
                    targets++;
                } catch (IOException ignored) {}
            }
        }

        // 2a. Standard Bluetooth MIDI (v18): Android packages the BLE-MIDI packets itself
        if (("all".equals(transportFilter) || "bluetooth".equals(transportFilter))
            && bleStdLive && bleStdInput != null) {
            try {
                bleStdInput.send(raw, 0, raw.length);
                targets++;
            } catch (IOException ignored) {}
        }

        // 2. Send to connected BLE MIDI piano (wrapped in BLE-MIDI [0x80, 0x80, ...])
        if (("all".equals(transportFilter) || "bluetooth".equals(transportFilter))
            && bleLive && bleGatt != null && bleMidiChar != null) {
            byte[] pkt = new byte[raw.length + 2];
            pkt[0] = (byte) 0x80;
            pkt[1] = (byte) 0x80;
            System.arraycopy(raw, 0, pkt, 2, raw.length);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    int code = bleGatt.writeCharacteristic(
                        bleMidiChar,
                        pkt,
                        BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    );
                    if (code == BluetoothGatt.GATT_SUCCESS || code == 0) targets++;
                } else {
                    @SuppressWarnings("deprecation")
                    boolean ok = writeCharLegacy(bleGatt, bleMidiChar, pkt);
                    if (ok) targets++;
                }
            } catch (Exception ignored) {}
        }

        JSObject res = new JSObject();
        res.put("sent", targets > 0);
        res.put("targets", targets);
        call.resolve(res);
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private boolean writeCharLegacy(
        BluetoothGatt gatt,
        BluetoothGattCharacteristic ch,
        byte[] pkt
    ) {
        ch.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
        ch.setValue(pkt);
        return gatt.writeCharacteristic(ch);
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
        for (OpenUsbHandle h : usbHandles.values()) {
            JSObject obj = new JSObject();
            obj.put("id", h.id);
            obj.put("name", h.name);
            obj.put("transport", "usb");
            obj.put("connected", true);
            obj.put("hasOutput", h.inputPort != null);
            arr.put(obj);
        }
        if ((bleLive || bleStdLive) && bleHandleId != null) {
            JSObject obj = new JSObject();
            obj.put("id", bleHandleId);
            obj.put("name", bleName != null ? bleName : "Bluetooth piano");
            obj.put("transport", "bluetooth");
            obj.put("connected", true);
            obj.put("hasOutput", bleMidiChar != null || bleStdInput != null);
            arr.put(obj);
        }
        return arr;
    }

    private void emitDevicesChanged() {
        JSObject payload = new JSObject();
        payload.put("devices", buildDevicesArray());
        notifyListeners("devicesChanged", payload);
    }

    private void emitBleStatus(String message) {
        JSObject payload = new JSObject();
        payload.put("message", message);
        notifyListeners("bleStatus", payload);
    }

    /**
     * Parses raw Android MidiReceiver byte slices from USB MIDI ports, and (v18) from the standard
     * Bluetooth MIDI connection, which Android delivers as the same plain MIDI bytes.
     */
    private class UsbMidiStreamReceiver extends MidiReceiver {
        private int runningStatus = 0;
        private final String transport;

        UsbMidiStreamReceiver() {
            this("usb");
        }

        UsbMidiStreamReceiver(String transport) {
            this.transport = transport;
        }

        @Override
        public void onSend(byte[] msg, int offset, int count, long timestamp) {
            int i = offset;
            int end = offset + count;

            while (i < end) {
                int b = msg[i] & 0xFF;
                if (b >= 0xF8) { i++; continue; }
                if (b == 0xF0) {
                    i++;
                    while (i < end && (msg[i] & 0xFF) != 0xF7 && (msg[i] & 0x80) == 0) i++;
                    if (i < end && (msg[i] & 0xFF) == 0xF7) i++;
                    continue;
                }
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
                if (runningStatus == 0) { i++; continue; }

                int type = runningStatus & 0xF0;
                int dataLen = (type == 0xC0 || type == 0xD0) ? 1 : 2;
                if (i + dataLen > end) break;

                int d1 = msg[i] & 0x7F;
                int d2 = dataLen == 2 ? (msg[i + 1] & 0x7F) : 0;
                i += dataLen;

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
