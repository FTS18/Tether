import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import "@/styles/app.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root container element #root is missing.");
}

// Apply saved theme attributes before first paint so B&W + pixel defaults never flash.
try {
  const savedScheme = window.localStorage.getItem("tether.color_scheme");
  const scheme = savedScheme === "light" ? "light" : "dark";
  document.documentElement.dataset.colorScheme = scheme;
  const savedPrompt = window.localStorage.getItem("tether.prompt_theme");
  const prompt = savedPrompt === "pixel" || savedPrompt === "minimal" ? savedPrompt : "modern";
  document.documentElement.dataset.promptTheme = prompt;
} catch {
  document.documentElement.dataset.colorScheme = "dark";
  document.documentElement.dataset.promptTheme = "modern";
}

if ("serviceWorker" in navigator && window.isSecureContext) {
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
