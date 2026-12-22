// Passages à un arrêt : lecture des réponses /stoptimes et horaires théoriques,
// avec repli sur ceux enregistrés sur l'appareil quand le réseau manque.

import { isOffline } from "./offline.js";
import {
  fromScheduleDate,
  readDaySchedule,
  readStoredStoptimes,
  saveDaySchedule,
  toScheduleDate,
  upcomingDayKinds,
} from "./offlineSchedule.js";

export const lineKey = (value) =>
  String(value || "")
    .trim()
    .replace(/^[A-Z0-9]+:/i, "")
    .trim()
    .toUpperCase();

export const stopNameKey = (name) =>
  String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export const sameStopName = (first, second) => {
  const a = stopNameKey(first);
  const b = stopNameKey(second);
  return Boolean(a && b && (a === b || a.endsWith(b) || b.endsWith(a)));
};

// Fonction générique : extrait les passages d'un payload OTP (temps réel OU
// horaires théoriques via /stoptimes/:date, même format de réponse), filtrés
// sur une fenêtre [minMinutes, maxMinutes] par rapport à "maintenant".
// - targetLine absent : retourne tous les passages, avec la ligne (`route`)
// - targetLine présent : ne garde que cette ligne, direction seule
export function extractPassages(
  payload,
  { targetLine, minMinutes = 0, maxMinutes = 90, allTimes = false } = {},
) {
  if (!Array.isArray(payload)) return [];
  const now = Date.now() / 1000;
  const flat = [];
  const wantedLine = targetLine ? lineKey(targetLine) : null;

  payload.forEach((item) => {
    const route = lineKey(
      item.pattern?.route?.shortName || item.pattern?.id?.split(":")?.[1],
    );
    if (!route) return;
    if (wantedLine && route !== wantedLine) return;

    // Fallback direction : headsign du pattern ou lastStopName
    const patternDirection =
      item.pattern?.headsign || item.pattern?.lastStopName || "—";

    const times = Array.isArray(item.times) ? item.times : [];
    times.forEach((st) => {
      // Course qui termine à cet arrêt : ce n'est pas un départ.
      if (
        String(st.pickupType ?? "") === "1" ||
        sameStopName(item.pattern?.lastStopName, st.stopName)
      ) {
        return;
      }
      const serviceDay = st.serviceDay ?? 0;
      // Heure de départ (et non d'arrivée) : c'est elle qui compte pour
      // l'usager qui attend à l'arrêt.
      const departure =
        st.realtimeDeparture ??
        st.scheduledDeparture ??
        st.realtimeArrival ??
        st.scheduledArrival ??
        0;
      const ts = serviceDay + departure;
      const minutes = Math.round((ts - now) / 60);
      if (!allTimes && (minutes < minMinutes || minutes > maxMinutes)) return;

      // La direction réelle est sur chaque stoptime
      const direction =
        st.headsign || st.tripHeadsign || patternDirection || "—";

      flat.push(
        wantedLine
          ? {
              route,
              direction,
              min: minutes,
              ts: ts * 1000,
              tripId: st.tripId || st.trip?.id || st.trip?.gtfsId,
              stopId: st.stopId || st.stop?.id || item.stopId,
              pattern: item.pattern,
            }
          : {
              route,
              direction,
              min: minutes,
              ts: ts * 1000,
              tripId: st.tripId || st.trip?.id || st.trip?.gtfsId,
              stopId: st.stopId || st.stop?.id || item.stopId,
              pattern: item.pattern,
            },
      );
    });
  });

  return flat.sort((a, b) => a.ts - b.ts);
}

// Cache mémoire (hors composant) des horaires théoriques déjà chargés,
// pour éviter de re-fetch le même jour en naviguant d'une heure à l'autre,
// et pour partager la requête entre la vue "tous les passages" et la vue
// "détail d'une ligne" qui utilisent le même cluster.
const theoreticalCache = new Map();

/** Regroupe les passages d'une journée par ligne et destination. */
function toPatterns(payload, date) {
  const midnight = date.getTime() / 1000;
  const patterns = new Map();
  for (const { route, direction, ts } of extractPassages(payload, {
    allTimes: true,
  })) {
    const key = `${route}|${direction}`;
    if (!patterns.has(key)) {
      patterns.set(key, { line: route, destination: direction, times: [] });
    }
    patterns.get(key).times.push(ts / 1000 - midnight);
  }
  return [...patterns.values()];
}

/** @param {string} dateStr Date au format AAAAMMJJ. */
export async function fetchTheoreticalStoptimes(clusterId, dateStr) {
  const cacheKey = `${clusterId}::${dateStr}`;
  if (theoreticalCache.has(cacheKey)) return theoreticalCache.get(cacheKey);
  const date = fromScheduleDate(dateStr);

  try {
    if (isOffline()) throw new Error("Hors ligne");
    const res = await fetch(
      `https://data.mobilites-m.fr/api/routers/default/index/clusters/${clusterId}/stoptimes/${dateStr}`,
    );
    if (!res.ok) throw new Error("Échec du chargement des horaires théoriques");
    const data = await res.json();
    theoreticalCache.set(cacheKey, data);
    void saveDaySchedule(clusterId, date, toPatterns(data, date));
    return data;
  } catch (error) {
    const stored = await readStoredStoptimes(clusterId, date);
    if (stored) return stored;
    throw error;
  }
}

/** Enregistre un jour de semaine, un samedi et un dimanche pour ces arrêts. */
export async function prefetchStopSchedules(clusterIds) {
  for (const clusterId of clusterIds) {
    for (const day of upcomingDayKinds()) {
      const date = toScheduleDate(day);
      const stored = await readDaySchedule(clusterId, day);
      if (stored?.date === date && !stored.partial) continue;
      await fetchTheoreticalStoptimes(clusterId, date).catch(() => {});
    }
  }
}
