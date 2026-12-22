// Prépare le mode hors ligne en arrière-plan, une fois l'application lancée :
// les arrêts des trajets enregistrés d'abord, puis tout le réseau, puis la
// carte. Chaque étape sait ce qu'elle a déjà fait et ne retélécharge rien
// inutilement.

import { loadStops } from "../hooks/useStops.js";
import { isLightMode } from "./lightMode.js";
import { downloadNetworkSchedules } from "./networkSchedules.js";
import { isOffline } from "./offline.js";
import { precacheOfflineMap } from "./offlineMap.js";
import { prefetchStopSchedules } from "./stopSchedules.js";

const START_DELAY_MS = 8_000;
const RECONNECT_DELAY_MS = 2_000;

async function savedTripClusters() {
  const trips = Object.values(
    JSON.parse(localStorage.getItem("tag-express-trajets")) || {},
  );
  const { stopsMap } = await loadStops();
  const positions = Object.values(stopsMap).flat();

  const clusters = trips
    .flatMap((trip) => [
      [trip?.depId, trip?.depName],
      [trip?.arrId, trip?.arrName],
    ])
    .map(
      ([id, name]) =>
        // Un arrêt choisi sur la carte est enregistré par son nom.
        positions.find(
          (stop) => stop.id === id || stop.stopId === id || stop.name === name,
        )?.stopTimesClusterId,
    )
    .filter(Boolean);
  return [...new Set(clusters)];
}

async function run() {
  if (isOffline()) return;
  await savedTripClusters()
    .then(prefetchStopSchedules)
    .catch(() => {});
  // Mode léger ou économiseur de données : on s'en tient aux trajets.
  if (isLightMode() || navigator.connection?.saveData) return;
  await downloadNetworkSchedules().catch(() => {});
  await precacheOfflineMap().catch(() => {});
}

let scheduled = false;

export function scheduleOfflinePrefetch() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(run, START_DELAY_MS);
  window.addEventListener("online", () => setTimeout(run, RECONNECT_DELAY_MS));
}
