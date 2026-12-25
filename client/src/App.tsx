import { ControllerView } from "@/components/controller/ControllerView";
import { HostedPreviewView } from "@/components/controller/HostedPreviewView";
import { HostDashboard } from "@/components/host/HostDashboard";
import { useAppRoute } from "@/routes/router";

function isHostedWebPreview(): boolean {
  if (import.meta.env.VITE_HOSTED_WEB === "1") return true;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

export function App() {
  const [route, navigate] = useAppRoute();

  if (isHostedWebPreview()) {
    return <HostedPreviewView />;
  }

  if (route === "play") {
    return <ControllerView onOpenHost={() => navigate("host")} />;
  }

  return <HostDashboard onOpenPad={() => navigate("play")} />;
}
