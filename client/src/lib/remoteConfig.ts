export const DEFAULT_SIGNALING_HTTP = "https://tether-signaling.dubeyananay.workers.dev";

export function getSignalingHttpUrl(): string {
  const raw = (import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim();
  return (raw || DEFAULT_SIGNALING_HTTP).replace(/\/+$/, "");
}

export function buildRemoteWsUrl(
  roomCode: string,
  role: "player" | "admin",
  token: string,
  peerId?: string,
): string {
  const base = getSignalingHttpUrl()
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://");
  const params = new URLSearchParams({
    room: roomCode.trim().toUpperCase(),
    role,
    token: token.trim(),
  });
  if (peerId) params.set("peer", peerId);
  return `${base}/ws?${params.toString()}`;
}
