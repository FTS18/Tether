(() => {
  const params = new URLSearchParams(window.location.search);
  const room = params.get("room");
  if (!room) return;
  const notice = document.createElement("p");
  notice.className = "eyebrow";
  notice.textContent = "Cloud room links were removed in v0.3.0 — pair over local Wi-Fi using Tether.exe QR or Find Host PCs in the Android APK.";
  const target = document.querySelector(".hero-content");
  if (target) target.prepend(notice);
})();
