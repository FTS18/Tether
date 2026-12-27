package com.tether.pad;

import android.app.Activity;
import android.content.pm.ActivityInfo;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TetherOrientation")
public class TetherOrientationPlugin extends Plugin {
    @PluginMethod
    public void setMode(PluginCall call) {
        String mode = call.getString("mode", "portrait");
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if ("landscape".equalsIgnoreCase(mode)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                if (activity instanceof MainActivity) {
                    ((MainActivity) activity).setImmersiveLandscape(true);
                }
            } else if ("auto".equalsIgnoreCase(mode)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                if (activity instanceof MainActivity) {
                    ((MainActivity) activity).setImmersiveLandscape(false);
                }
            } else {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                if (activity instanceof MainActivity) {
                    ((MainActivity) activity).setImmersiveLandscape(false);
                }
            }
            call.resolve();
        });
    }
}
