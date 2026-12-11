// Service worker de Ulti Throws: la app abre al instante y funciona sin internet.
// - Cada versión guarda una copia COMPLETA de la app. Al publicar cambios hay que subir CACHE:
//   el iPhone baja la versión nueva por detrás y la usa en la siguiente apertura.
// - Cachés con nombre propio ("ulti-throws-…"): en juandag7.github.io viven otras apps (Ulti Coach,
//   etc.) con sus cachés, y solo se borran las versiones viejas de esta.
// - MediaPipe (CDN): caché aparte que sobrevive entre versiones, porque pesa.
const CACHE = "ulti-throws-v2";
const CDN_CACHE = "ulti-throws-cdn";
const SHELL = [
  "./", "./index.html", "./style.css", "./app.js", "./store.js", "./session.js", "./skeleton.js", "./throws.js", "./metrics.js", "./tags.js",
  "./db.js", "./stats.js", "./progress.js", "./backup.js",
  "./pose.js", "./icons.js", "./manifest.json",
  "./icons/mark.svg", "./icons/logo.svg", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  // "reload" salta la caché HTTP: la copia de esta versión se arma con archivos frescos del servidor.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ulti-throws-") && k !== CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || !req.url.startsWith("http")) return;
  const url = new URL(req.url);
  if (url.origin === location.origin) e.respondWith(fromShell(req));
  else e.respondWith(cdnFirst(req));
});

async function fromShell(req) {
  const cache = await caches.open(CACHE);
  // Navegación (abrir la app): siempre la página de esta versión.
  const hit = req.mode === "navigate" ? await cache.match("./") : await cache.match(req, { ignoreSearch: true });
  return hit ?? fetch(req);
}

async function cdnFirst(req) {
  const cache = await caches.open(CDN_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
