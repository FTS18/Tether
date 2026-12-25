package com.tether.pad;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TetherDiscoveryPlugin.class);
        super.onCreate(savedInstanceState);
        handlePairIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handlePairIntent(intent);
    }

    private void handlePairIntent(Intent intent) {
        if (intent == null || intent.getData() == null) {
            return;
        }
        Uri uri = intent.getData();
        if (!"tether".equalsIgnoreCase(uri.getScheme()) || !"pair".equalsIgnoreCase(uri.getHost())) {
            return;
        }
        String host = uri.getQueryParameter("host");
        String port = uri.getQueryParameter("port");
        String scheme = uri.getQueryParameter("scheme");
        if (host == null || host.trim().isEmpty()) {
            return;
        }
        String safeHost = host.trim();
        if (!safeHost.matches("^[a-zA-Z0-9.-]+$")) {
            return;
        }
        String safeScheme = "http".equalsIgnoreCase(scheme) ? "http" : "https";
        int parsedPort = 8765;
        if (port != null && !port.trim().isEmpty()) {
            try {
                int candidate = Integer.parseInt(port.trim());
                if (candidate >= 1 && candidate <= 65535) {
                    parsedPort = candidate;
                }
            } catch (NumberFormatException ignored) {
                return;
            }
        }
        String targetUrl = safeScheme + "://" + safeHost + ":" + parsedPort + "/play";
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(targetUrl));
        }
    }
}
