
// Mode hors ligne : garde l'application, ses images et le fond de carte sur
// l'appareil. Porté de GreLines (public/sw.js).

const VERSION = 'v1';
const STATIC_CACHE = `grego-static-${VERSION}`;
const TILE_CACHE = `grego-tiles-${VERSION}`;

const SHELL_CACHE = 'grego-shell-v1';

const TILE_MAX_ENTRIES = 2000;
const TILE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// Images affichées dès le premier écran, et police : à garder même si la
// première visite s'est faite avant l'activation du service worker.
const STATIC_FILES = [
  '/logos/light_no_bg_banner.png',
  '/logos/dark_no_bg_banner.png',
  '/grelines_light_mode.png',
  '/grelines_dark_mode.png',
  '/bus_relai.svg',
  '/walk.svg',
  '/journey.svg',
];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400..700&display=swap';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(precacheApp());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('grego-')
            && name !== STATIC_CACHE && name !== TILE_CACHE && name !== SHELL_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

let lastPrecache = 0;
const PRECACHE_EVERY_MS = 60 * 60 * 1000;

async function precacheApp() {
  lastPrecache = Date.now();
  try {
    const shell = await caches.open(SHELL_CACHE);
    const page = await fetch('/', { cache: 'no-cache' });
    if (page.ok) await shell.put('/', await storable(page));
    const manifestResponse = await fetch('/asset-manifest.json', { cache: 'no-cache' });
    if (!manifestResponse.ok) return;
    let manifest;
    try {
      manifest = await manifestResponse.json();
    } catch {

      return;
    }

    const wanted = new Set(STATIC_FILES);
    for (const entry of Object.values(manifest)) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.file === 'string' && /\.(js|css)$/.test(entry.file)) wanted.add(`/${entry.file}`);
      for (const css of entry.css || []) wanted.add(`/${css}`);
    }

    const cache = await caches.open(STATIC_CACHE);
    const keys = await cache.keys();
    const present = new Set(keys.map((request) => new URL(request.url).pathname));

    await Promise.all(keys
      .filter((request) => {
        const path = new URL(request.url).pathname;
        return path.startsWith('/assets/') && /\.(js|css)$/.test(path) && !wanted.has(path);
      })
      .map((request) => cache.delete(request)));

    const missing = [...wanted].filter((path) => !present.has(path));
    for (let index = 0; index < missing.length; index += 4) {
      await Promise.all(missing.slice(index, index + 4).map(async (path) => {
        try {
          const response = await fetch(path);
          if (response.ok) await cache.put(path, response);
        } catch {
        }
      }));
    }
    await precacheFont(cache);
  } catch {
  }
}

async function precacheFont(cache) {
  if (await cache.match(FONT_CSS, { ignoreVary: true })) return;
  const response = await fetch(FONT_CSS);
  if (!response.ok) return;
  const css = await response.clone().text();
  // Le dernier bloc est l'alphabet latin, le seul utilisé ici.
  const file = [...css.matchAll(/url\((https:[^)]+)\)/g)].pop();
  if (file) await cache.add(file[1]);
  await cache.put(FONT_CSS, response);
}

async function storable(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

// Une page différente annonce une nouvelle version : ses fichiers sont gardés
// tout de suite, sinon les écrans pas encore ouverts manqueraient hors ligne.
async function updateShell(response) {
  const cache = await caches.open(SHELL_CACHE);
  const previous = await (await cache.match('/', { ignoreVary: true }))?.text();
  const page = await storable(response);
  const changed = previous !== (await page.clone().text());
  await cache.put('/', page);
  if (changed || Date.now() - lastPrecache > PRECACHE_EVERY_MS) await precacheApp();
}

const PAGE_TIMEOUT_MS = 4000;

async function networkFirstPage(request, waitUntil) {
  const cachedPage = () => caches.match('/', { cacheName: SHELL_CACHE, ignoreVary: true });

  const network = fetch(request).then((response) => {
    if (response.ok) {
      waitUntil(updateShell(response.clone()).catch(() => {}));
    }
    return response;
  });
  waitUntil(network.catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS, null));
  try {
    const winner = await Promise.race([network, timeout]);
    if (winner) return winner;
    const cached = await cachedPage();
    return cached || network;
  } catch (error) {
    const cached = await cachedPage();
    if (cached) return cached;
    throw error;
  }
}

function isTileRequest(url) {
  // La recherche d'adresses passe par le même domaine : elle reste en direct.
  return url.hostname === 'api.maptiler.com' && !url.pathname.startsWith('/geocoding/');
}

function isFont(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png')
  );
}

let putsSinceTrim = 0;
const TRIM_EVERY_N_PUTS = 100;

async function trimTileCache() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  if (keys.length <= TILE_MAX_ENTRIES) return;
  const excess = keys.length - TILE_MAX_ENTRIES;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

function maybeTrim() {
  putsSinceTrim += 1;
  if (putsSinceTrim < TRIM_EVERY_N_PUTS) return;
  putsSinceTrim = 0;
  void trimTileCache();
}

function isExpired(response) {
  const dateHeader = response.headers.get('date');
  if (!dateHeader) return false;
  const age = Date.now() - new Date(dateHeader).getTime();
  return Number.isFinite(age) && age > TILE_MAX_AGE_MS;
}

function storeInBackground(cacheName, request, response, options) {
  if (!response.ok || response.type === 'opaque') return;
  if (isPageInsteadOfFile(request, response)) return;
  const copy = response.clone();
  const write = caches
    .open(cacheName)
    .then((cache) => cache.put(request, copy))
    .then(() => { if (options && options.trim) options.trim(); })
    .catch(() => {});
  if (options && options.waitUntil) options.waitUntil(write);
}

function isPageInsteadOfFile(request, response) {
  const path = new URL(request.url).pathname;
  if (!/\.[a-z0-9]+$/i.test(path) || /\.html?$/i.test(path)) return false;
  return (response.headers.get('content-type') || '').includes('text/html');
}

// `ignoreVary` : certains serveurs répondent « Vary: Origin », et un fichier
// préchargé sans cet en-tête ne serait alors jamais retrouvé.
async function cacheFirst(request, cacheName, options = {}) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreVary: true });

  if (cached && isPageInsteadOfFile(request, cached)) {
    await cache.delete(request);
  } else if (cached) {
    if (!(options.checkExpiry && isExpired(cached))) return cached;

    const refresh = fetch(request)
      .then((response) => {
        storeInBackground(cacheName, request, response, options);
        return response;
      })
      .catch(() => null);
    if (options.waitUntil) options.waitUntil(refresh);
    return cached;
  }

  const response = await fetch(request);
  storeInBackground(cacheName, request, response, options);
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // media needs range requests to seek, which cached responses cannot answer
  if (request.destination === 'audio' || request.destination === 'video' || request.headers.has('range')) return;

  const waitUntil = (promise) => event.waitUntil(promise);

  if (request.mode === 'navigate' && url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirstPage(request, waitUntil));
    return;
  }

  if (isTileRequest(url)) {
    event.respondWith(cacheFirst(request, TILE_CACHE, {
      checkExpiry: true,
      trim: maybeTrim,
      waitUntil,
    }));
    return;
  }

  if (isFont(url)) {
    // La feuille de style est demandée sans CORS : sa réponse serait opaque,
    // donc impossible à garder. On la redemande avec.
    event.respondWith(cacheFirst(new Request(url.href, { mode: 'cors', credentials: 'omit' }), STATIC_CACHE, { waitUntil }));
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE, { waitUntil }));
  }
});
