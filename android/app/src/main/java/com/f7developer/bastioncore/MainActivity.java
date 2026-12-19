package com.f7developer.bastioncore;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BastionBillingPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
