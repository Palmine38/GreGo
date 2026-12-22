import { useSyncExternalStore } from "react";
import { isOffline } from "../utils/offline.js";

// L'événement « online » précède de peu une connexion vraiment utilisable :
// sans ce délai, les requêtes relancées aussitôt échouent.
const SETTLE_DELAY_MS = 1000;

let reconnects = 0;
const reconnectListeners = new Set();
if (typeof window !== "undefined") {
  let timer;
  window.addEventListener("online", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (isOffline()) return;
      reconnects += 1;
      reconnectListeners.forEach((listener) => listener());
    }, SETTLE_DELAY_MS);
  });
}

function subscribe(onChange) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useIsOffline() {
  return useSyncExternalStore(subscribe, isOffline, () => false);
}

/** Prévient à chaque retour du réseau. Renvoie de quoi se désabonner. */
export function onReconnect(listener) {
  reconnectListeners.add(listener);
  return () => reconnectListeners.delete(listener);
}

/** Nombre de retours du réseau : à mettre en dépendance pour tout recharger. */
export function useReconnectCount() {
  return useSyncExternalStore(
    onReconnect,
    () => reconnects,
    () => 0,
  );
}
