import { describe, expect, it } from "vitest";
import { parseHostTarget } from "@/lib/pairing";

describe("parseHostTarget", () => {
  it("parses tether://pair deep links", () => {
    expect(parseHostTarget("tether://pair?host=192.168.1.5&port=8765&scheme=https")).toBe(
      "https://192.168.1.5:8765/play",
    );
    expect(parseHostTarget("tether://pair?host=10.0.0.4&port=9000&scheme=http")).toBe(
      "http://10.0.0.4:9000/play",
    );
  });

  it("normalizes bare IPs and IP:port entries to https /play", () => {
    expect(parseHostTarget("192.168.1.10")).toBe("https://192.168.1.10:8765/play");
    expect(parseHostTarget("192.168.1.10:8443")).toBe("https://192.168.1.10:8443/play");
  });

  it("keeps explicit http/https URLs and defaults root path to /play", () => {
    expect(parseHostTarget("https://192.168.1.5:8765")).toBe("https://192.168.1.5:8765/play");
    expect(parseHostTarget("http://192.168.1.5:8765/play")).toBe("http://192.168.1.5:8765/play");
  });

  it("rejects empty, invalid ports, and unsafe schemes", () => {
    expect(parseHostTarget("")).toBeNull();
    expect(parseHostTarget("ftp://192.168.1.5:21")).toBeNull();
    expect(parseHostTarget("javascript:alert(1)")).toBeNull();
    expect(parseHostTarget("192.168.1.5:99999")).toBeNull();
    expect(parseHostTarget("tether://pair?host=bad host")).toBeNull();
  });
});
