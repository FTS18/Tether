import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.CAP_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "com.tether.pad",
  appName: "Tether",
  webDir: "dist",
  server: serverUrl
    ? {
        url: serverUrl,
        cleartext: true,
        allowNavigation: ["*"],
      }
    : {
        cleartext: true,
        allowNavigation: ["*"],
      },
  android: {
    allowMixedContent: true,
  },
};

export default config;
