import { useState } from "react";
import { ControllerView } from "@/components/controller/ControllerView";
import { PairScreen } from "@/components/controller/PairScreen";
import { HostDashboard } from "@/components/host/HostDashboard";
import { setApiBaseUrl } from "@/lib/apiClient";
import { extractApiBase, isBundledLocalOrigin, parseHostTarget, saveLastHost } from "@/lib/pairing";
import { useAppRoute } from "@/routes/router";

function consumeInitialPairParam(): string | null {
  if (typeof window === "undefined" || !isBundledLocalOrigin()) return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("pair");
  if (!raw) return null;
  const parsed = parseHostTarget(raw, true);
  const base = parsed ? extractApiBase(parsed) : null;
  params.delete("pair");
  const nextSearch = params.toString();
  const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
  window.history.replaceState({}, "", cleanUrl);
  if (base) {
    saveLastHost(base);
    setApiBaseUrl(base);
  }
  return base;
}

export function App() {
  const [route, navigate] = useAppRoute();
  const [nativeBase, setNativeBase] = useState<string | null>(() => consumeInitialPairParam());

  if (isBundledLocalOrigin()) {
    if (!nativeBase) {
      return <PairScreen onPaired={(apiBase) => setNativeBase(apiBase)} />;
    }
    return (
      <ControllerView
        key={nativeBase}
        onOpenHost={() => {
          setApiBaseUrl(null);
          setNativeBase(null);
        }}
        onPairedHost={(apiBase) => setNativeBase(apiBase)}
      />
    );
  }

  if (route === "play") {
    return <ControllerView onOpenHost={() => navigate("host")} />;
  }

  return <HostDashboard onOpenPad={() => navigate("play")} />;
}
