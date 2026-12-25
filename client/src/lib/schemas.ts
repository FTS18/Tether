import { z } from "zod";

const buttonNameSchema = z.enum([
  "south",
  "east",
  "west",
  "north",
  "lb",
  "rb",
  "back",
  "start",
  "guide",
  "ls",
  "rs",
  "dpad_up",
  "dpad_down",
  "dpad_left",
  "dpad_right",
]);

const controllerTypeSchema = z.enum(["xbox360", "ds4"]);
const layoutKindSchema = z.enum(["standard", "fighting", "racing", "retro"]);
const driverKindSchema = z.enum(["vigem", "noop"]);
const hintSourceSchema = z.enum([
  "manual",
  "user_override",
  "scanned",
  "steam_input",
  "config_parser",
  "lookup_cache",
  "genre_auto",
  "preset",
  "fallback",
]);
const controlContextSchema = z.enum(["gameplay", "menu"]);

export const profileFeaturesSchema = z.object({
  leftStick: z.boolean(),
  rightStick: z.boolean(),
  dpad: z.boolean(),
  triggersAnalog: z.boolean(),
  shoulders: z.boolean(),
  faceButtons: z.enum(["quad", "six_button"]),
  systemButtons: z.boolean(),
  stickClicks: z.boolean(),
});

export const buttonLabelsSchema = z.object({
  south: z.string(),
  east: z.string(),
  west: z.string(),
  north: z.string(),
  lb: z.string(),
  rb: z.string(),
  lt: z.string(),
  rt: z.string(),
  back: z.string(),
  start: z.string(),
  guide: z.string(),
  ls: z.string(),
  rs: z.string(),
});

export const buttonHintsSchema = z.object({
  south: z.string().default(""),
  east: z.string().default(""),
  west: z.string().default(""),
  north: z.string().default(""),
  lb: z.string().default(""),
  rb: z.string().default(""),
  lt: z.string().default(""),
  rt: z.string().default(""),
  back: z.string().default(""),
  start: z.string().default(""),
  guide: z.string().default(""),
  ls: z.string().default(""),
  rs: z.string().default(""),
  dpad: z.string().default(""),
  leftStick: z.string().default(""),
  rightStick: z.string().default(""),
});

export const macroComboSchema = z.object({
  id: z.string(),
  label: z.string(),
  buttons: z.array(buttonNameSchema).default([]),
  lt: z.number().min(0).max(1).default(0),
  rt: z.number().min(0).max(1).default(0),
  rightStickY: z.number().min(-1).max(1).default(0),
  holdMs: z.number().int().min(60).max(1200).default(160),
});

export const controllerProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  controllerType: controllerTypeSchema,
  layoutKind: layoutKindSchema,
  matchPatterns: z.array(z.string()),
  features: profileFeaturesSchema,
  buttonLabels: buttonLabelsSchema,
  buttonHints: buttonHintsSchema,
  menuHints: buttonHintsSchema.nullable().optional(),
  tips: z.array(z.string()).default([]),
  combos: z.array(macroComboSchema).default([]),
  builtIn: z.boolean(),
});

export const gameBindingSchema = z.object({
  id: z.string(),
  pattern: z.string(),
  profileId: z.string(),
  controllerType: controllerTypeSchema.nullable(),
  label: z.string(),
  buttonHints: buttonHintsSchema.nullable().default(null),
  menuHints: buttonHintsSchema.nullable().optional(),
  tips: z.array(z.string()).nullable().default(null),
  combos: z.array(macroComboSchema).nullable().default(null),
  pendingMacros: z.array(macroComboSchema).default([]),
  source: hintSourceSchema.default("user_override"),
  confidence: z.number().min(0).max(1).default(1),
});

export const autoMetaSchema = z.object({
  source: hintSourceSchema.default("fallback"),
  sourceLabel: z.string().default("Standard"),
  confidence: z.number().min(0).max(1).default(0.25),
  contextMode: controlContextSchema.default("gameplay"),
  pendingMacros: z.array(macroComboSchema).default([]),
  watcherEnabled: z.boolean().default(false),
});

export const resolvedProfileSchema = z.object({
  profile: controllerProfileSchema,
  controllerType: controllerTypeSchema,
  matchedBy: z.string().nullable(),
  processName: z.string(),
  windowTitle: z.string(),
  autoMode: z.boolean(),
  source: hintSourceSchema.default("fallback"),
  sourceLabel: z.string().default("Standard"),
  confidence: z.number().min(0).max(1).default(0.25),
  contextMode: controlContextSchema.default("gameplay"),
  buttonHints: buttonHintsSchema,
  menuHints: buttonHintsSchema.nullable().optional(),
  tips: z.array(z.string()).default([]),
  combos: z.array(macroComboSchema).default([]),
  pendingMacros: z.array(macroComboSchema).default([]),
});

export const slotSnapshotSchema = z.object({
  slot: z.number().int().min(1).max(4),
  status: z.enum(["empty", "connected", "reconnecting"]),
  controller_type: controllerTypeSchema,
  profile_id: z.string(),
  color: z.string().default("#5ca9e6"),
  reserved: z.boolean().default(false),
  client_id: z.string().nullable(),
  client_label: z.string().nullable(),
  driver_kind: driverKindSchema,
  active_buttons: z.array(buttonNameSchema),
  last_input_at: z.number().nullable(),
});

export const streamStatusSchema = z.object({
  enabled: z.boolean(),
  available: z.boolean(),
  running: z.boolean(),
  viewers: z.number().int().min(0),
  pipeline: z.string().nullable(),
  codec: z.string(),
  width: z.number().int().positive(),
  fps: z.number().int().positive(),
  bitrateKbps: z.number().int().positive(),
  actualFps: z.number().optional(),
  actualKbps: z.number().optional(),
  encoders: z.array(z.string()),
  lastError: z.string().nullable(),
});

export const audioStatusSchema = z.object({
  enabled: z.boolean(),
  available: z.boolean(),
  running: z.boolean(),
  listeners: z.number().int().min(0),
  sampleRate: z.number().int().positive(),
  channels: z.number().int().positive(),
  device: z.string().nullable(),
  lastError: z.string().nullable(),
});

export const hostStateSchema = z.object({
  type: z.literal("host_state"),
  buildId: z.string().optional(),
  port: z.number(),
  scheme: z.enum(["http", "https"]).optional(),
  lanIps: z.array(z.string()),
  pairUrl: z.string(),
  deepLink: z.string().optional(),
  roomCode: z.string().optional(),
  remote: z
    .object({
      enabled: z.boolean(),
      connected: z.boolean(),
      signalingUrl: z.string(),
      roomCode: z.string(),
      playUrl: z.string(),
      hostUrl: z.string(),
      lastError: z.string().nullable(),
    })
    .optional(),
  pinEnabled: z.boolean().default(false),
  driver: z.object({
    kind: driverKindSchema,
    available: z.boolean(),
    reason: z.string(),
  }),
  stream: streamStatusSchema,
  audio: audioStatusSchema.default({
    enabled: false,
    available: false,
    running: false,
    listeners: 0,
    sampleRate: 24000,
    channels: 2,
    device: null,
    lastError: null,
  }),
  activeProfile: resolvedProfileSchema,
  slots: z.array(slotSnapshotSchema),
  profiles: z.array(controllerProfileSchema),
  bindings: z.array(gameBindingSchema),
});

export const activeGameInfoSchema = z.object({
  processName: z.string(),
  windowTitle: z.string(),
});

export const controllerServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("joined"),
    buildId: z.string().optional(),
    slot: z.number().int().min(1).max(4),
    color: z.string().optional(),
    clientId: z.string(),
    controllerType: controllerTypeSchema,
    driverKind: driverKindSchema,
    profile: controllerProfileSchema,
    buttonHints: buttonHintsSchema.optional(),
    tips: z.array(z.string()).optional(),
    combos: z.array(macroComboSchema).optional(),
    activeGame: activeGameInfoSchema,
    autoMeta: autoMetaSchema.optional(),
    followAuto: z.boolean(),
  }),
  z.object({
    type: z.literal("profile_sync"),
    buildId: z.string().optional(),
    slot: z.number().int().min(1).max(4),
    color: z.string().optional(),
    controllerType: controllerTypeSchema,
    profile: controllerProfileSchema,
    buttonHints: buttonHintsSchema.optional(),
    tips: z.array(z.string()).optional(),
    combos: z.array(macroComboSchema).optional(),
    activeGame: activeGameInfoSchema,
    autoMeta: autoMetaSchema.optional(),
  }),
  z.object({
    type: z.literal("prompt_pulse"),
    prompts: z.array(z.object({ key: z.string(), label: z.string() })).default([]),
  }),
  z.object({
    type: z.literal("rumble"),
    large: z.number().min(0).max(1),
    small: z.number().min(0).max(1),
  }),
  z.object({
    type: z.literal("pong"),
    ts: z.number(),
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
  }),
]);

export const profilesListResponseSchema = z.object({
  profiles: z.array(controllerProfileSchema),
  bindings: z.array(gameBindingSchema),
  active: resolvedProfileSchema,
});
