// Horaires théoriques gardés sur l'appareil, par arrêt et par type de jour.
// Porté de GreLines (services/offlineSchedule.ts).
//
// Une journée stockée est une liste de { line, destination, times }, les heures
// étant en secondes depuis minuit (au-delà de 86 400 pour les courses d'après
// minuit). On garde un jour de semaine, un samedi et un dimanche : hors ligne,
// n'importe quelle date se lit dans le jour type qui lui correspond.

import { idbCountPrefix, idbGet, idbSet } from "./persistentCache.js";

const KEY_PREFIX = "offsched_v1_";
const SCHEDULE_TTL_MS = 45 * 24 * 60 * 60 * 1000;

const memory = new Map();

export function dayKindOf(date) {
  const day = date.getDay();
  if (day === 0) return "sun";
  return day === 6 ? "sat" : "wd";
}

/** Format AAAAMMJJ de l'API. */
export function toScheduleDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}${month}${day}`;
}

export function fromScheduleDate(value) {
  return new Date(
    Number(value.slice(0, 4)),
    Number(value.slice(4, 6)) - 1,
    Number(value.slice(6, 8)),
  );
}

/** Prochaine date de chaque type de jour, aujourd'hui compris. */
export function upcomingDayKinds() {
  const days = new Map();
  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    if (!days.has(dayKindOf(day))) days.set(dayKindOf(day), day);
  }
  return [...days.values()];
}

const keyOf = (clusterId, date) =>
  `${KEY_PREFIX}${clusterId}_${dayKindOf(date)}`;

export async function readDaySchedule(clusterId, date) {
  const key = keyOf(clusterId, date);
  if (memory.has(key)) return memory.get(key);
  const stored = await idbGet(key, { allowStale: true });
  const value = stored?.value ?? null;
  memory.set(key, value);
  return value;
}

async function writeDaySchedule(clusterId, date, schedule) {
  const key = keyOf(clusterId, date);
  memory.set(key, schedule);
  await idbSet(key, schedule, SCHEDULE_TTL_MS);
}

/** Enregistre la journée complète d'un arrêt, toutes lignes confondues. */
export async function saveDaySchedule(clusterId, date, patterns) {
  if (!patterns.length) return;
  await writeDaySchedule(clusterId, date, {
    date: toScheduleDate(date),
    partial: false,
    patterns,
  });
}

/** Remplace une seule ligne dans la journée d'un arrêt. */
export async function mergeLineSchedule(clusterId, date, line, patterns) {
  const existing = await readDaySchedule(clusterId, date);
  const kept = (existing?.patterns ?? []).filter((item) => item.line !== line);
  const merged = [...kept, ...patterns];
  if (!merged.length) return;
  await writeDaySchedule(clusterId, date, {
    date: existing?.date ?? toScheduleDate(date),
    partial: existing?.partial ?? true,
    patterns: merged,
  });
}

/**
 * Journée enregistrée, au format de l'API /stoptimes : les écrans la lisent
 * sans savoir qu'elle vient de l'appareil. `null` si rien n'est enregistré.
 */
export async function readStoredStoptimes(clusterId, date) {
  const schedule = await readDaySchedule(clusterId, date);
  if (!schedule) return null;
  const midnight = new Date(date);
  midnight.setHours(0, 0, 0, 0);
  const serviceDay = midnight.getTime() / 1000;
  return schedule.patterns.map(({ line, destination, times }) => ({
    pattern: { route: { shortName: line }, headsign: destination },
    times: times.map((scheduledDeparture) => ({
      serviceDay,
      scheduledDeparture,
    })),
  }));
}

export async function hasOfflineSchedules() {
  return (await idbCountPrefix(KEY_PREFIX)) > 0;
}
