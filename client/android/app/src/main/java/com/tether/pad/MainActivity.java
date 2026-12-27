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
    private boolean immersiveLandscape = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TetherDiscoveryPlugin.class);
        registerPlugin(TetherOrientationPlugin.class);
        super.onCreate(savedInstanceState);
        applySystemBars();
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
            applySystemBars();
        }
    }

    public void setImmersiveLandscape(boolean enabled) {
        immersiveLandscape = enabled;
        applySystemBars();
    }

    private void applySystemBars() {
        WindowInsetsControllerCompat ctrl =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (immersiveLandscape) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            ctrl.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            ctrl.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
            ctrl.setAppearanceLightStatusBars(false);
            ctrl.setAppearanceLightNavigationBars(false);
            ctrl.show(WindowInsetsCompat.Type.systemBars());
        }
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
        int defaultPort = "http".equals(safeScheme) ? 8767 : 8765;
        int parsedPort = defaultPort;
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
        String apiBase = safeScheme + "://" + safeHost + ":" + parsedPort;
        pendingPairUrl = apiBase;
        flushPendingPairUrl();
    }

    private void flushPendingPairUrl() {
        if (pendingPairUrl == null) {
            return;
        }
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        String apiBase = pendingPairUrl;
        pendingPairUrl = null;
        String localUrl = getBridge().getLocalUrl();
        if (localUrl == null || localUrl.isEmpty()) {
            localUrl = "https://localhost";
        }
        if (localUrl.endsWith("/")) {
            localUrl = localUrl.substring(0, localUrl.length() - 1);
        }
        // Keep the APK on its bundled local origin so secure APIs work without a Root CA.
        String target = localUrl + "/?pair=" + Uri.encode(apiBase);
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(target));
    }
}
