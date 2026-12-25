import { ControllerView } from "@/components/controller/ControllerView";
import { HostedPreviewView } from "@/components/controller/HostedPreviewView";
import { RemotePlayView } from "@/components/controller/RemotePlayView";
import { HostDashboard } from "@/components/host/HostDashboard";
import { RemoteHostView } from "@/components/host/RemoteHostView";
import { useAppRoute } from "@/routes/router";

function getRemoteJoinParams(): { room: string; token: string } | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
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
