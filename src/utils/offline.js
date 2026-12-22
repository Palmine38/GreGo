/** @returns {boolean} Vrai si le navigateur se sait sans connexion. */
export function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
