import { z } from "zod";
import { requestJson } from "@/lib/apiClient";
import {
  buttonHintsSchema,
  gameBindingSchema,
  macroComboSchema,
  resolvedProfileSchema,
  slotSnapshotSchema,
  streamStatusSchema,
} from "@/lib/schemas";
import type { ControllerType } from "@/types/controller";
import type { ButtonHints, ControlContext } from "@/types/profile";
import type { StreamQualityPreset } from "@/types/session";

const activeResponseSchema = z.object({ active: resolvedProfileSchema });
const bindingResponseSchema = z.object({ binding: gameBindingSchema });
const deleteResponseSchema = z.object({ deleted: z.boolean(), id: z.string() });
const slotResponseSchema = z.object({ slot: slotSnapshotSchema });
const slotsResponseSchema = z.object({ slots: z.array(slotSnapshotSchema) });
const streamConfigResponseSchema = z.object({ stream: streamStatusSchema });
const reserveResponseSchema = z.object({
  reserved: z.boolean(),
  slots: z.array(slotSnapshotSchema),
});
const pinResponseSchema = z.object({ pinEnabled: z.boolean() });

export async function setActiveProfileOverride(payload: {
  autoMode: boolean;
  profileId?: string;
  controllerType?: ControllerType;
}): Promise<void> {
  await requestJson("/api/profiles/active", activeResponseSchema, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createGameBinding(payload: {
  pattern: string;
  profileId: string;
  controllerType: ControllerType | null;
  label: string;
  buttonHints?: ButtonHints | null;
  tips?: string[] | null;
}): Promise<void> {
  await requestJson("/api/bindings", bindingResponseSchema, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteGameBinding(bindingId: string): Promise<void> {
  await requestJson(`/api/bindings/${encodeURIComponent(bindingId)}`, deleteResponseSchema, {
    method: "DELETE",
  });
}

export async function updateSlotConfig(
  slot: number,
  payload: {
    profileId?: string;
    controllerType?: ControllerType;
    followAuto?: boolean;
    color?: string;
  },
): Promise<void> {
  await requestJson(`/api/slots/${slot}`, slotResponseSchema, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function swapPlayerSlots(slotA: number, slotB: number): Promise<void> {
  await requestJson("/api/slots/swap", slotsResponseSchema, {
    method: "POST",
    body: JSON.stringify({ slotA, slotB }),
  });
}

export async function releasePlayerSlot(slot: number): Promise<void> {
  await requestJson(`/api/slots/${slot}`, slotResponseSchema, {
    method: "DELETE",
  });
}

export async function setStreamQuality(preset: StreamQualityPreset): Promise<void> {
  await requestJson("/api/stream/config", streamConfigResponseSchema, {
    method: "POST",
    body: JSON.stringify({ preset }),
  });
}

export async function setReserveP1(enabled: boolean): Promise<void> {
  await requestJson("/api/slots/reserve-p1", reserveResponseSchema, {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export async function setRoomPin(pin: string): Promise<void> {
  await requestJson("/api/security/pin", pinResponseSchema, {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

const remoteToggleResponseSchema = z.object({ enabled: z.boolean() });

export async function setRemoteRelayEnabled(enabled: boolean): Promise<void> {
  await requestJson("/api/remote/toggle", remoteToggleResponseSchema, {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export const scanResponseSchema = z.object({
  scanned: z.boolean(),
  provider: z.string(),
  processName: z.string(),
  matchedCount: z.number(),
  rawLineCount: z.number(),
  hints: buttonHintsSchema.optional(),
  tips: z.array(z.string()).optional(),
  pendingMacros: z.array(macroComboSchema).optional(),
  sampleLines: z.array(z.string()).optional(),
  message: z.string().optional(),
  active: resolvedProfileSchema,
});

const contextResponseSchema = z.object({
  contextMode: z.enum(["gameplay", "menu"]),
  active: resolvedProfileSchema,
});

const watcherResponseSchema = z.object({
  watcherEnabled: z.boolean(),
});

const lookupResponseSchema = z.object({
  found: z.boolean(),
  active: resolvedProfileSchema,
});

export type ScanControlsResponse = z.infer<typeof scanResponseSchema>;

export async function scanControlsScreen(
  merge: boolean,
  processName?: string,
): Promise<ScanControlsResponse> {
  return requestJson("/api/auto-controls/scan", scanResponseSchema, {
    method: "POST",
    body: JSON.stringify({ merge, processName }),
  });
}

export async function overrideButtonHint(
  processName: string,
  key: string,
  value: string,
): Promise<void> {
  await requestJson("/api/auto-controls/override-hint", activeResponseSchema, {
    method: "POST",
    body: JSON.stringify({ processName, key, value }),
  });
}

export async function approvePendingMacros(
  processName: string,
  macroIds: string[],
): Promise<void> {
  await requestJson("/api/auto-controls/approve-macros", activeResponseSchema, {
    method: "POST",
    body: JSON.stringify({ processName, macroIds }),
  });
}

export async function setControlContext(mode: ControlContext): Promise<void> {
  await requestJson("/api/auto-controls/context", contextResponseSchema, {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
}

export async function togglePromptWatcher(enabled: boolean): Promise<boolean> {
  const res = await requestJson("/api/auto-controls/watcher", watcherResponseSchema, {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
  return res.watcherEnabled;
}

export async function triggerOnlineLookup(
  processName: string,
  windowTitle: string,
): Promise<boolean> {
  const res = await requestJson("/api/auto-controls/lookup", lookupResponseSchema, {
    method: "POST",
    body: JSON.stringify({ processName, windowTitle }),
  });
  return res.found;
}
