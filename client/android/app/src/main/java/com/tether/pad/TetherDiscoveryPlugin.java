package com.tether.pad;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

@CapacitorPlugin(name = "TetherDiscovery")
public class TetherDiscoveryPlugin extends Plugin {
    private static final int DISCOVERY_PORT = 45876;
    private static final byte[] PROBE = "TETHER_DISCOVER".getBytes(StandardCharsets.UTF_8);

    @PluginMethod
    public void discoverHosts(PluginCall call) {
        int timeoutMs = call.getInt("timeoutMs", 1200);
        new Thread(() -> {
            Map<String, JSObject> hosts = new LinkedHashMap<>();
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                socket.setSoTimeout(350);

                DatagramPacket sendPacket = new DatagramPacket(
                        PROBE,
                        PROBE.length,
                        InetAddress.getByName("255.255.255.255"),
                        DISCOVERY_PORT
                );
                socket.send(sendPacket);

                long deadline = System.currentTimeMillis() + Math.max(400, Math.min(timeoutMs, 4000));
                byte[] buf = new byte[1024];
                while (System.currentTimeMillis() < deadline) {
                    DatagramPacket recv = new DatagramPacket(buf, buf.length);
                    try {
                        socket.receive(recv);
                        String raw = new String(recv.getData(), 0, recv.getLength(), StandardCharsets.UTF_8);
                        JSONObject json = new JSONObject(raw);
                        if (!"tether_host".equals(json.optString("type"))) {
                            continue;
                        }
                        String host = json.optString("host", recv.getAddress().getHostAddress());
                        int port = json.optInt("port", 8765);
                        int httpPort = json.optInt("httpPort", 0);
                        String key = host + ":" + port;
                        JSObject item = new JSObject();
                        item.put("name", json.optString("name", "Tether PC"));
                        item.put("host", host);
                        item.put("port", port);
                        if (httpPort > 0 && httpPort <= 65535) {
                            item.put("httpPort", httpPort);
                        }
                        item.put("scheme", json.optString("scheme", "https"));
                        item.put("version", json.optString("version", ""));
                        item.put("pinRequired", json.optBoolean("pinRequired", false));
                        item.put("deepLink", json.optString("deepLink", ""));
                        hosts.put(key, item);
                    } catch (SocketTimeoutException ignored) {
                        // Continue listening until the discovery window ends.
                    }
                }
            } catch (Exception err) {
                call.reject("UDP discovery failed: " + err.getMessage());
                return;
            }

            JSArray arr = new JSArray();
            for (JSObject item : hosts.values()) {
                arr.put(item);
            }
            JSObject result = new JSObject();
            result.put("hosts", arr);
            call.resolve(result);
        }).start();
    }
}
