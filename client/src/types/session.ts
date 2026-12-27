import type {
  ActiveGameInfo,
  ButtonName,
  ControllerType,
  DriverKind,
  DriverStatus,
  SlotStatus,
} from "@/types/controller";
import type {
  ButtonHints,
  ControllerProfile,
  GameBinding,
  MacroCombo,
  ResolvedProfile,
} from "@/types/profile";

export type StreamQualityPreset = "720p30" | "720p60" | "1080p30" | "1080p60";

export interface StreamStatus {
  enabled: boolean;
  available: boolean;
  running: boolean;
  viewers: number;
  pipeline: string | null;
  codec: string;
  width: number;
  fps: number;
  bitrateKbps: number;
  actualFps?: number;
  actualKbps?: number;
  encoders: string[];
  lastError: string | null;
}

export interface AudioStatus {
  enabled: boolean;
  available: boolean;
  running: boolean;
  listeners: number;
  sampleRate: number;
  channels: number;
  device: string | null;
  lastError: string | null;
}

export interface StreamStats {
  fps: number;
  kbps: number;
  pipeline: string;
}

export interface SlotSnapshot {
  slot: number;
  status: SlotStatus;
  controller_type: ControllerType;
  profile_id: string;
  color: string;
  reserved: boolean;
  client_id: string | null;
  client_label: string | null;
  driver_kind: DriverKind;
  active_buttons: ButtonName[];
  last_input_at: number | null;
}

export interface HostStateSnapshot {
  type: "host_state";
  version?: string;
  buildId?: string;
  port: number;
  scheme?: "http" | "https";
  lanIps: string[];
  pairUrl: string;
  deepLink?: string;
  roomCode?: string;
  pinEnabled: boolean;
  anticheatWarning?: string | null;
  driver: DriverStatus;
  stream: StreamStatus;
  audio: AudioStatus;
  activeProfile: ResolvedProfile;
  slots: SlotSnapshot[];
  profiles: ControllerProfile[];
  bindings: GameBinding[];
}

export type ControllerServerMessage =
  | {
      type: "joined";
      buildId?: string;
      slot: number;
      color?: string;
      clientId: string;
      controllerType: ControllerType;
      driverKind: DriverKind;
      profile: ControllerProfile;
      buttonHints?: ButtonHints;
      tips?: string[];
      combos?: MacroCombo[];
      activeGame: ActiveGameInfo;
      followAuto: boolean;
    }
  | {
      type: "profile_sync";
      buildId?: string;
      slot: number;
      color?: string;
      controllerType: ControllerType;
      profile: ControllerProfile;
      buttonHints?: ButtonHints;
      tips?: string[];
      combos?: MacroCombo[];
      activeGame: ActiveGameInfo;
    }
  | {
      type: "rumble";
      large: number;
      small: number;
    }
  | {
      type: "pong";
      ts: number;
    }
  | {
      type: "error";
      code: string;
      message: string;
    };

export type ControllerConnectionState =
  | { kind: "connecting" }
  | { kind: "active"; latencyMs: number | null }
  | { kind: "reconnecting"; attempt: number; reason: string }
  | { kind: "error"; message: string };

export type HostConnectionState =
  | { kind: "connecting" }
  | { kind: "live" }
  | { kind: "reconnecting"; attempt: number }
  | { kind: "error"; message: string };

export type StreamTransport = "fmp4" | "mjpeg";

export type StreamPlayerState =
  | { kind: "off" }
  | { kind: "connecting"; transport: StreamTransport }
  | { kind: "playing"; transport: StreamTransport; pipeline: string }
  | { kind: "error"; message: string };
