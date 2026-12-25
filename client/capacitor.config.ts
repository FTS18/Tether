import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.CAP_SERVER_URL?.trim() || "http://10.147.38.37:8765/play";

const config: CapacitorConfig = {
  appId: "com.tether.pad",
  appName: "Tether",
  webDir: "dist",
  server: {
    url: serverUrl,
    cleartext: true,
    allowNavigation: ["*"],
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
