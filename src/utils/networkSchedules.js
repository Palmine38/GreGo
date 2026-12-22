// Téléchargement, en tâche de fond, des horaires théoriques et des tracés de
// tout le réseau urbain. Porté de GreLines (services/networkSchedules.ts).

import { getAllLines } from "./allLines.js";
import { getStopsServedByLine, resolveLineGeometry } from "./lineShapes.js";
import { isOffline } from "./offline.js";
import {
  dayKindOf,
  mergeLineSchedule,
  upcomingDayKinds,
} from "./offlineSchedule.js";

const ENDPOINT = "https://data.mobilites-m.fr/api/ficheHoraires/json";
const REGISTRY_KEY = "grego_offlineLines_v1";
const FRESH_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const PAUSE_MS = 400;
const TRIPS_PER_DIRECTION = 400;

// Les plus utiles d'abord, au cas où le téléchargement serait interrompu.
// Les lignes scolaires ne sont pas téléchargées.
const TYPE_ORDER = ["TRAM", "CHRONO", "CHRONO_PERI", "PROXIMO", "FLEXO"];

// Date du dernier téléchargement réussi de chaque élément.
function readRegistry() {
  try {
    return JSON.parse(localStorage.getItem(REGISTRY_KEY)) || {};
  } catch {
    return {};
  }
}

const isFresh = (key) =>
  Date.now() - (readRegistry()[key] ?? 0) < FRESH_FOR_MS;

function markDone(key) {
  try {
    localStorage.setItem(
      REGISTRY_KEY,
      JSON.stringify({ ...readRegistry(), [key]: Date.now() }),
    );
  } catch {
    // Stockage plein : l'élément sera simplement retéléchargé.
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stationName = (stop) =>
  stop.stopName || stop.name || stop.parentStation?.name || "";

/** Répartit la fiche horaire d'une ligne arrêt par arrêt. */
function splitByStop(line, payload) {
  const byStop = new Map();

  for (const direction of Object.values(payload)) {
    const stops = Array.isArray(direction?.arrets) ? direction.arrets : [];
    const tripCount = Math.max(
      0,
      ...stops.map((stop) => stop.trips?.length ?? 0),
    );

    for (let trip = 0; trip < tripCount; trip += 1) {
      const served = stops.filter(
        (stop) => typeof stop.trips?.[trip] === "number",
      );
      const last = served.pop(); // terminus de la course : pas un départ
      if (!last) continue;
      const destination = stationName(last);

      for (const stop of served) {
        const clusterId = stop.parentStation?.code;
        if (!clusterId) continue;
        if (!byStop.has(clusterId)) byStop.set(clusterId, new Map());
        const patterns = byStop.get(clusterId);
        if (!patterns.has(destination)) patterns.set(destination, new Set());
        patterns.get(destination).add(stop.trips[trip]);
      }
    }
  }

  return [...byStop].map(([clusterId, patterns]) => [
    clusterId,
    [...patterns].map(([destination, times]) => ({
      line,
      destination,
      times: [...times].sort((a, b) => a - b),
    })),
  ]);
}

async function downloadLine(route, day) {
  const start = new Date(day);
  start.setHours(4, 0, 0, 0);
  const params = new URLSearchParams({
    route: route.id,
    time: String(start.getTime()),
    nbTrips: String(TRIPS_PER_DIRECTION),
  });
  try {
    const response = await fetch(`${ENDPOINT}?${params}`);
    if (response.status === 204) return true; // la ligne ne roule pas ce jour-là
    if (!response.ok) return false;
    const line = route.shortName.toUpperCase();
    for (const [clusterId, patterns] of splitByStop(
      line,
      await response.json(),
    )) {
      await mergeLineSchedule(clusterId, day, line, patterns);
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadShape(route) {
  const [geometry, stops] = await Promise.all([
    resolveLineGeometry(route.shortName).catch(() => null),
    getStopsServedByLine(route.shortName).catch(() => null),
  ]);
  return Boolean(geometry && stops?.length);
}

let running = false;

export async function downloadNetworkSchedules() {
  if (running) return;
  running = true;
  try {
    const rank = (line) => TYPE_ORDER.indexOf(line.type.toUpperCase());
    const lines = (await getAllLines())
      .filter((line) => line.id.startsWith("SEM:") && rank(line) !== -1)
      .sort((a, b) => rank(a) - rank(b));

    for (const day of upcomingDayKinds()) {
      for (const line of lines) {
        const tasks = [
          [`${line.id}_${dayKindOf(day)}`, () => downloadLine(line, day)],
          [`${line.id}_shape`, () => downloadShape(line)],
        ];
        for (const [key, download] of tasks) {
          if (isFresh(key)) continue;
          if (isOffline()) return; // reprendra au retour du réseau
          if (await download()) markDone(key);
          await sleep(PAUSE_MS);
        }
      }
    }
  } finally {
    running = false;
  }
}
