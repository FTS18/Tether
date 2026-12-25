import { describe, expect, it } from "vitest";
import { controllerServerMessageSchema, hostStateSchema } from "@/lib/schemas";

const EMPTY_HINTS = {
  south: "",
  east: "",
  west: "",
  north: "",
  lb: "",
  rb: "",
  lt: "",
  rt: "",
  back: "",
  start: "",
  guide: "",
  ls: "",
  rs: "",
  dpad: "",
  leftStick: "",
  rightStick: "",
};

describe("protocol schemas", () => {
  it("parses a joined controller payload with hints and tips", () => {
    const parsed = controllerServerMessageSchema.parse({
      type: "joined",
      buildId: "abc123",
      slot: 2,
      clientId: "pad-abcdef",
      controllerType: "ds4",
      driverKind: "noop",
      followAuto: true,
      activeGame: { processName: "WWE2K25_x64.exe", windowTitle: "WWE 2K25" },
      buttonHints: { ...EMPTY_HINTS, south: "Heavy Attack" },
      tips: ["RT + A: Finisher"],
      profile: {
        id: "ds4-standard",
        name: "DualShock 4",
        description: "DS4",
        controllerType: "ds4",
        layoutKind: "standard",
        matchPatterns: [],
        builtIn: true,
        features: {
          leftStick: true,
          rightStick: true,
          dpad: true,
          triggersAnalog: true,
          shoulders: true,
          faceButtons: "quad",
          systemButtons: true,
          stickClicks: true,
        },
        buttonLabels: {
          south: "Cross",
          east: "Circle",
          west: "Square",
          north: "Triangle",
          lb: "L1",
          rb: "R1",
          lt: "L2",
          rt: "R2",
          back: "Share",
          start: "Options",
          guide: "PS",
          ls: "L3",
          rs: "R3",
        },
        buttonHints: EMPTY_HINTS,
        tips: [],
        combos: [],
      },
    });
    expect(parsed.type).toBe("joined");
    if (parsed.type === "joined") {
      expect(parsed.slot).toBe(2);
      expect(parsed.buttonHints?.south).toBe("Heavy Attack");
    }
  });

  it("parses rumble events", () => {
    const parsed = controllerServerMessageSchema.parse({
      type: "rumble",
      large: 0.8,
      small: 0.4,
    });
    expect(parsed.type).toBe("rumble");
  });

  it("rejects out-of-range slot numbers", () => {
    expect(() =>
      hostStateSchema.parse({
        type: "host_state",
        port: 8765,
        lanIps: ["192.168.1.5"],
        pairUrl: "http://192.168.1.5:8765/play",
        driver: { kind: "noop", available: false, reason: "missing" },
        stream: {
          enabled: true,
          available: true,
          running: false,
          viewers: 0,
          pipeline: null,
          codec: "avc1.42e01f",
          width: 1280,
          fps: 30,
          bitrateKbps: 3500,
          encoders: ["h264_nvenc"],
          lastError: null,
        },
        activeProfile: {
          controllerType: "xbox360",
          matchedBy: null,
          processName: "",
          windowTitle: "",
          autoMode: true,
          buttonHints: EMPTY_HINTS,
          tips: [],
          combos: [],
          profile: {
            id: "xbox-standard",
            name: "Xbox",
            description: "",
            controllerType: "xbox360",
            layoutKind: "standard",
            matchPatterns: [],
            builtIn: true,
            features: {
              leftStick: true,
              rightStick: true,
              dpad: true,
              triggersAnalog: true,
              shoulders: true,
              faceButtons: "quad",
              systemButtons: true,
              stickClicks: true,
            },
            buttonLabels: {
              south: "A",
              east: "B",
              west: "X",
              north: "Y",
              lb: "LB",
              rb: "RB",
              lt: "LT",
              rt: "RT",
              back: "View",
              start: "Menu",
              guide: "Xbox",
              ls: "L3",
              rs: "R3",
            },
            buttonHints: EMPTY_HINTS,
            tips: [],
            combos: [],
          },
        },
        slots: [
          {
            slot: 9,
            status: "empty",
            controller_type: "xbox360",
            profile_id: "xbox-standard",
            client_id: null,
            client_label: null,
            driver_kind: "noop",
            active_buttons: [],
            last_input_at: null,
          },
        ],
        profiles: [],
        bindings: [],
      }),
    ).toThrow();
  });
});
