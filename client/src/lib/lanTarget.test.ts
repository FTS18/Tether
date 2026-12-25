import { describe, expect, it } from "vitest";
import { parseLanTarget } from "@/lib/lanTarget";

describe("parseLanTarget", () => {
  it("parses bare IPv4 with explicit port as https", () => {
    const target = parseLanTarget("192.168.1.2:8765");
    expect(target).toEqual({
      url: "https://192.168.1.2:8765/play",
      deepLink: "tether://pair?host=192.168.1.2&port=8765&scheme=https",
      hostname: "192.168.1.2",
      port: 8765,
      scheme: "https",
    });
  });

  it("defaults port to 8765 and preserves http scheme", () => {
    const target = parseLanTarget("http://my-pc.local");
    expect(target?.url).toBe("http://my-pc.local:8765/play");
    expect(target?.deepLink).toBe("tether://pair?host=my-pc.local&port=8765&scheme=http");
    expect(parseLanTarget("my-pc.local:8765")?.url).toBe("https://my-pc.local:8765/play");
  });

  it("rejects empty, invalid ports, and unsupported schemes", () => {
    expect(parseLanTarget("")).toBeNull();
    expect(parseLanTarget("192.168.1.2:99999")).toBeNull();
    expect(parseLanTarget("ftp://192.168.1.2:8765")).toBeNull();
    expect(parseLanTarget("192.168.1.2/bad path")).not.toBeNull();
    expect(parseLanTarget("javascript:alert(1)")).toBeNull();
  });
});
