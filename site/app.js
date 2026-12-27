(() => {
  const CACHE_KEY = "tether.latest_release";
  const CACHE_TTL_MS = 10 * 60 * 1000;
  const RELEASE_API = "https://api.github.com/repos/FTS18/Tether/releases/latest";

  const params = new URLSearchParams(window.location.search);
  const room = params.get("room");
  if (room) {
    const notice = document.createElement("p");
    notice.className = "eyebrow";
    notice.textContent =
      "Cloud room links were removed in v0.3.0 — pair over local Wi-Fi using Tether Host QR or Find PCs in the Android APK.";
    const target = document.querySelector(".hero-content");
    if (target) target.prepend(notice);
  }

  const applyRelease = (data) => {
    if (!data || !Array.isArray(data.assets)) return;
    const tag = typeof data.tag_name === "string" ? data.tag_name : "";
    const assets = data.assets;
    const apk = assets.find((a) => typeof a.name === "string" && /\.apk$/i.test(a.name));
    const setup = assets.find((a) => typeof a.name === "string" && /x64-setup\.exe$/i.test(a.name));
    const portable = assets.find((a) => typeof a.name === "string" && /^Tether\.exe$/i.test(a.name));

    const map = {
      apk: apk?.browser_download_url,
      setup: setup?.browser_download_url,
      portable: portable?.browser_download_url,
    };

    document.querySelectorAll("[data-release-asset]").forEach((el) => {
      const key = el.getAttribute("data-release-asset");
      const url = key ? map[key] : undefined;
      if (url && el instanceof HTMLAnchorElement) {
        el.href = url;
      }
    });

    if (tag) {
      const apkMeta = document.querySelector('[data-release-meta="apk"]');
      if (apkMeta) apkMeta.textContent = `${tag} · No Root CA`;
      const setupMeta = document.querySelector('[data-release-meta="setup"]');
      if (setupMeta) setupMeta.textContent = `${tag} · Portable / NSIS`;
    }
  };

  const loadLatest = async () => {
    try {
      const cachedRaw = window.sessionStorage.getItem(CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - cached.ts < CACHE_TTL_MS && cached.data) {
          applyRelease(cached.data);
          return;
        }
      }
    } catch {
      // Ignore storage access errors.
    }

    try {
      const resp = await fetch(RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!resp.ok) return;
      const data = await resp.json();
      applyRelease(data);
      try {
        window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
      } catch {
        // Ignore storage quota errors.
      }
    } catch {
      // Keep direct fallback download URLs when offline or rate-limited.
    }
  };

  void loadLatest();
})();
