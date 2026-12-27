package com.kyousuke.homeai;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VoicevoxPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
