import { ControllerView } from "@/components/controller/ControllerView";
import { HostDashboard } from "@/components/host/HostDashboard";
import { useAppRoute } from "@/routes/router";

export function App() {
  const [route, navigate] = useAppRoute();

  if (route === "play") {
    return <ControllerView onOpenHost={() => navigate("host")} />;
  }

  return <HostDashboard onOpenPad={() => navigate("play")} />;
}
