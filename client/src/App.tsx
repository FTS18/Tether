import { ControllerView } from "@/components/controller/ControllerView";
import { PairScreen } from "@/components/controller/PairScreen";
import { HostDashboard } from "@/components/host/HostDashboard";
import { isBundledLocalOrigin } from "@/lib/pairing";
import { useAppRoute } from "@/routes/router";

export function App() {
  const [route, navigate] = useAppRoute();

  if (isBundledLocalOrigin()) {
    return <PairScreen />;
  }

  if (route === "play") {
    return <ControllerView onOpenHost={() => navigate("host")} />;
  }

  return <HostDashboard onOpenPad={() => navigate("play")} />;
}
