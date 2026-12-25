(() => {
  const params = new URLSearchParams(window.location.search);
  const room = params.get("room");
  if (!room) return;
  const notice = document.createElement("p");
  notice.className = "eyebrow";
  notice.textContent = `Room ${room.toUpperCase()} ready — open Tether APK or host pairing view to connect via WebRTC.`;
  const hero = document.querySelector(".hero");
  if (hero) hero.appendChild(notice);
})();
