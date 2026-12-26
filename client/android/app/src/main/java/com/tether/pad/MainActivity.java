package com.tether.pad;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private String pendingPairUrl;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TetherDiscoveryPlugin.class);
        super.onCreate(savedInstanceState);
        applyCutoutFullscreen();
        handlePairIntent(getIntent());
    }

    @Override
    public void onStart() {
        super.onStart();
        flushPendingPairUrl();
    }

    @Override
    public void onResume() {
        super.onResume();
        flushPendingPairUrl();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyCutoutFullscreen();
        }
    }

    private void applyCutoutFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat ctrl =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        ctrl.setSystemBarsBehavior(
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        );
        ctrl.hide(WindowInsetsCompat.Type.systemBars());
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
        pendingPairUrl = targetUrl;
        flushPendingPairUrl();
    }

    private void flushPendingPairUrl() {
        if (pendingPairUrl == null) {
            return;
        }
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        String url = pendingPairUrl;
        pendingPairUrl = null;
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(url));
    }
}
