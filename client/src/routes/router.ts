import { useEffect, useState } from "react";
import { isBundledLocalOrigin } from "@/lib/pairing";

export type AppRoute = "host" | "play";

function resolveRoute(pathname: string): AppRoute {
  if (isBundledLocalOrigin()) {
    return "play";
  }
  if (pathname.startsWith("/play")) {
    return "play";
  }
  if (pathname.startsWith("/host")) {
    return "host";
  }
  return typeof window !== "undefined" && window.innerWidth < 820 ? "play" : "host";
}

export function useAppRoute(): [AppRoute, (route: AppRoute) => void] {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== "undefined" ? resolveRoute(window.location.pathname) : "host",
  );

  useEffect(() => {
    const onPopState = () => setRoute(resolveRoute(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = (next: AppRoute) => {
    const target = next === "play" ? "/play" : "/host";
    if (window.location.pathname !== target) {
      window.history.pushState({}, "", target);
    }
    setRoute(next);
  };

  return [route, navigate];
}
