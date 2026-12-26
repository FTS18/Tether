import { describe, expect, it } from "vitest";
import { extractApiBase, parseHostTarget, resolveDiscoveredBase } from "@/lib/pairing";

describe("parseHostTarget", () => {
  it("parses tether://pair deep links for both http and https", () => {
    expect(parseHostTarget("tether://pair?host=192.168.1.5&port=8767&scheme=http")).toBe(
      "http://192.168.1.5:8767/play",
    );
    expect(parseHostTarget("tether://pair?host=192.168.1.5&port=8765&scheme=https")).toBe(
      "https://192.168.1.5:8765/play",
    );
  });

  it("normalizes bare IPs to http:8767 when preferHttp is true and https:8765 otherwise", () => {
    expect(parseHostTarget("192.168.1.10", true)).toBe("http://192.168.1.10:8767/play");
    expect(parseHostTarget("192.168.1.10", false)).toBe("https://192.168.1.10:8765/play");
    expect(parseHostTarget("192.168.1.10:8443", true)).toBe("http://192.168.1.10:8443/play");
  });

  it("keeps explicit http/https URLs and defaults root path to /play", () => {
    expect(parseHostTarget("https://192.168.1.5:8765")).toBe("https://192.168.1.5:8765/play");
    expect(parseHostTarget("http://192.168.1.5:8767/play")).toBe("http://192.168.1.5:8767/play");
  });

  it("rejects empty, invalid ports, and unsafe schemes", () => {
    expect(parseHostTarget("")).toBeNull();
    expect(parseHostTarget("ftp://192.168.1.5:21")).toBeNull();
    expect(parseHostTarget("javascript:alert(1)")).toBeNull();
    expect(parseHostTarget("192.168.1.5:99999")).toBeNull();
    expect(parseHostTarget("tether://pair?host=bad host")).toBeNull();
  });

  it("extracts API origin and prefers httpPort for zero-CA APK pairing", () => {
    expect(extractApiBase("http://192.168.1.5:8767/play")).toBe("http://192.168.1.5:8767");
    expect(
      resolveDiscoveredBase(
        { name: "PC", host: "192.168.1.5", port: 8765, httpPort: 8767, scheme: "https" },
        true,
      ),
    ).toBe("http://192.168.1.5:8767");
    expect(
      resolveDiscoveredBase(
        { name: "PC", host: "192.168.1.5", port: 8765, httpPort: 8767, scheme: "https" },
        false,
      ),
    ).toBe("https://192.168.1.5:8765");
  });
});
