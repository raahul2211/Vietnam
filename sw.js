/* Newest version when online, last saved copy when offline. */
const C = "vn-1", CORE = ["./", "data.json", "manifest.webmanifest", "icon-192.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(CORE))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x.startsWith("vn-")).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith("http")) return;
  e.respondWith((async () => {
    const c = await caches.open(C), still = /\.(jpg|png|woff2)$/.test(new URL(e.request.url).pathname);
    if (still) { const hit = await c.match(e.request); if (hit) return hit; }
    try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch (x) { return (await c.match(e.request, {ignoreSearch: true})) || Response.error(); }
  })());
});
