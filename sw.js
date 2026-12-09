// Vélo GPS — service hors ligne
// - l'application s'ouvre même sans réseau
// - les morceaux de carte déjà affichés sont gardés (jusqu'à environ 8000)
const APP = "velo-app-v1";
const TILES = "velo-tiles-v1";
const MAX_TILES = 8000;
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest",
  "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"
];
const TILE_HOSTS = ["tile.openstreetmap.org", "tile-cyclosm.openstreetmap.fr", "tile.opentopomap.org", "server.arcgisonline.com", "data.geopf.fr"];
const NEVER_CACHE = ["brouter.de", "nominatim.openstreetmap.org"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(APP).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let puts = 0;
async function trimTiles() {
  const c = await caches.open(TILES), keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req.url);
  if (hit) return hit;
  try {
    // requête CORS pour pouvoir garder la tuile ; sinon réponse normale non gardée
    const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
    if (res.ok) { c.put(req.url, res.clone()); if (++puts % 100 === 0) trimTiles(); }
    return res;
  } catch (e) {
    try { return await fetch(req); } catch (e2) { return new Response("", { status: 504 }); }
  }
}

async function networkFirst(req) {
  const c = await caches.open(APP);
  try {
    const res = await fetch(req);
    if (res.ok && (res.type === "basic" || res.type === "cors")) c.put(req, res.clone());
    return res;
  } catch (e) {
    return (await c.match(req)) || (req.mode === "navigate" ? await c.match("./index.html") || await c.match("./") : undefined) || new Response("Hors ligne", { status: 503 });
  }
}

async function cacheFirst(req) {
  const c = await caches.open(APP);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === "opaque") c.put(req, res.clone());
    return res;
  } catch (e) { return new Response("", { status: 504 }); }
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (NEVER_CACHE.some(h => u.hostname.endsWith(h))) return;
  if (TILE_HOSTS.some(h => u.hostname.endsWith(h))) { e.respondWith(tile(req)); return; }
  if (u.origin === self.location.origin) { e.respondWith(networkFirst(req)); return; }
  if (/(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname)) { e.respondWith(cacheFirst(req)); return; }
});
