/* Pages and plan: newest copy, falling back to the saved one after 3.5 s or when offline.
   Photos, fonts and the map library: saved copy first. "Save everything" on the page fills the same cache. */
const C = "vietnam-files", V = "vietnam-app-3";
const CORE = ["./", "css/app.css", "js/app.js", "js/trip.js", "data.json", "feed.json", "photos.json", "manifest.webmanifest", "icon-192.png", "vendor/leaflet.js", "vendor/leaflet.css", "fonts/space-grotesk-latin-wght-normal.woff2", "fonts/space-grotesk-vietnamese-wght-normal.woff2", "fonts/inter-latin-wght-normal.woff2", "fonts/inter-vietnamese-wght-normal.woff2", "fonts/jetbrains-mono-latin-wght-normal.woff2"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => Promise.allSettled(CORE.map(u => c.add(new Request(u, { cache: "no-cache" })))))); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== C && k !== "vietnam-tiles") await caches.delete(k);
  await self.clients.claim();
})()));
const still = p => /\.(webp|jpg|png|woff2)$/.test(p) || p.includes("/vendor/");
async function tile(req) { const c = await caches.open("vietnam-tiles"), hit = await c.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok || r.type === "opaque") { c.put(req, r.clone()); c.keys().then(k => { if (k.length > 500) k.slice(0, 80).forEach(x => c.delete(x)); }); } return r; }
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET") return;
  if (u.hostname === "tile.openstreetmap.org") { e.respondWith(tile(e.request)); return; }
  if (u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(C), nav = e.request.mode === "navigate", key = nav ? "./" : u.origin + u.pathname;
    const hit = await c.match(key);
    if (still(u.pathname) && hit) return hit;
    const net = fetch(e.request).then(r => { if (r.ok && r.status === 200) c.put(key, r.clone()); return r; });
    if (!hit) return net;
    net.catch(() => {});
    return Promise.race([net.then(r => r.ok ? r : hit).catch(() => hit), new Promise(ok => setTimeout(() => ok(hit), 3500))]);
  })());
});
