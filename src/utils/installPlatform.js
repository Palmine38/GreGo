function detectPlatform() {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent || "";

  // iOS classique + iPadOS 13+ qui se fait passer pour macOS (Safari desktop UA)
  // mais qui garde le support tactile.
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);

  if (isIOS) return "ios";
  if (/Android/i.test(ua)) return "android";
  return null;
}

function isRunningStandalone() {
  if (typeof window === "undefined") return false;
  const mql =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches;
  const iosStandalone = window.navigator?.standalone === true;
  return Boolean(mql || iosStandalone);
}

/**
 * Indique si le tutoriel d'installation a un sens sur cet appareil.
 *
 * Règles :
 * - iOS ou Android uniquement (tutoriel manuel dans les deux cas)
 * - PWA pas déjà installée (standalone)
 */
export function getInstallPlatform() {
  return isRunningStandalone() ? null : detectPlatform();
}
