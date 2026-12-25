import { ControllerView } from "@/components/controller/ControllerView";
import { HostedPreviewView } from "@/components/controller/HostedPreviewView";
import { RemotePlayView } from "@/components/controller/RemotePlayView";
import { HostDashboard } from "@/components/host/HostDashboard";
import { RemoteHostView } from "@/components/host/RemoteHostView";
import { useAppRoute } from "@/routes/router";

function parseParams(): URLSearchParams {
  const merged = new URLSearchParams(window.location.search);
  const hash = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  if (hash) {
    const hashParams = new URLSearchParams(hash);
    hashParams.forEach((v, k) => {
      if (!merged.has(k)) merged.set(k, v);
    });
  }
  return merged;
}

function getRemoteJoinParams(): { room: string; token: string } | null {
  if (typeof window === "undefined") return null;
  const q = parseParams();
  const room = (q.get("room") ?? "").trim().toUpperCase();
  const token = (q.get("t") ?? q.get("token") ?? "").trim();
  if (room && token) return { room, token };
  return null;
}

function isHostedWebPreview(): boolean {
  if (import.meta.env.VITE_HOSTED_WEB === "1") return true;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

export function App() {
  const [route, navigate] = useAppRoute();

  if (import.meta.env.VITE_HOSTED_MODE === "host") {
    return <RemoteHostView />;
  }

  if (isHostedWebPreview()) {
    const remoteJoin = getRemoteJoinParams();
    if (remoteJoin) {
      return <RemotePlayView roomCode={remoteJoin.room} token={remoteJoin.token} />;
    }
    return <HostedPreviewView />;
  }

  if (route === "play") {
    return <ControllerView onOpenHost={() => navigate("host")} />;
  }

  return <HostDashboard onOpenPad={() => navigate("play")} />;
}
