package com.jdirk90.keystrike;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeMidiPlugin.class);
        super.onCreate(savedInstanceState);
        // Keep the Pixel Tablet display awake while playing KeyStrike
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
