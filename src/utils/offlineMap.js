// Pré-chargement du fond de carte de l'agglomération, une fois par mois. Les
// réponses sont gardées par le service worker (public/sw.js).
// Porté de GreLines (services/offlineMap.ts).

import {
  MAPTILER_STYLE_URL_DARK,
  MAPTILER_STYLE_URL_DARK_BLUE,
  MAPTILER_STYLE_URL_LIGHT,
} from "./mapStyles.js";
import { isOffline } from "./offline.js";

const LAST_RUN_KEY = "grego_offlineMapMonth";
const AREA = [5.55, 45.08, 5.95, 45.3];
const CENTER = [5.68, 45.15, 5.78, 45.21];
const PAUSE_MS = 150;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const thisMonth = () => new Date().toISOString().slice(0, 7);

const tileX = (lon, zoom) => Math.floor(((lon + 180) / 360) * 2 ** zoom);
function tileY(lat, zoom) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      2 ** zoom,
  );
}

function tilesIn([west, south, east, north], zoom) {
  const tiles = [];
  for (let x = tileX(west, zoom); x <= tileX(east, zoom); x += 1) {
    for (let y = tileY(north, zoom); y <= tileY(south, zoom); y += 1) {
      tiles.push([zoom, x, y]);
    }
  }
  return tiles;
}

async function getJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function warm(url) {
  try {
    const response = await fetch(url);
    await response.arrayBuffer();
    return response.ok;
  } catch {
    return false;
  }
}

let running = false;

export async function precacheOfflineMap() {
  // Sans service worker actif, rien ne garderait les réponses.
  if (running || isOffline() || !navigator.serviceWorker?.controller) return;
  running = true;
  try {
    await precache();
  } finally {
    running = false;
  }
}

async function precache() {
  if (localStorage.getItem(LAST_RUN_KEY) === thisMonth()) return;

  // Les trois thèmes partagent les mêmes tuiles : seul le style change.
  const templates = new Set();
  for (const styleUrl of [
    MAPTILER_STYLE_URL_LIGHT,
    MAPTILER_STYLE_URL_DARK,
    MAPTILER_STYLE_URL_DARK_BLUE,
  ]) {
    const style = await getJson(styleUrl);
    if (!style) return;
    if (typeof style.sprite === "string") {
      for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
        await warm(`${style.sprite}${suffix}`);
      }
    }
    for (const source of Object.values(style.sources ?? {})) {
      if (source?.type !== "vector") continue;
      const tiles =
        source.tiles ??
        (source.url ? (await getJson(source.url))?.tiles : null) ??
        [];
      tiles.forEach((template) => templates.add(template));
    }
  }

  const coordinates = [
    ...[8, 9, 10, 11, 12, 13, 14].flatMap((zoom) => tilesIn(AREA, zoom)),
    ...tilesIn(CENTER, 15),
  ];

  let failures = 0;
  for (const template of templates) {
    for (const [z, x, y] of coordinates) {
      if (isOffline()) return;
      const url = template
        .replace("{z}", z)
        .replace("{x}", x)
        .replace("{y}", y);
      if (!(await warm(url))) failures += 1;
      await sleep(PAUSE_MS);
    }
  }

  if (failures < coordinates.length / 10) {
    localStorage.setItem(LAST_RUN_KEY, thisMonth());
  }
}
