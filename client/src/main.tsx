import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import "@/styles/app.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root container element #root is missing.");
}

if (
  "serviceWorker" in navigator &&
  window.isSecureContext &&
  import.meta.env.VITE_HOSTED_WEB !== "1"
) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => undefined);
  });
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
