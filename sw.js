/* Service worker — Property sale calculator. Cache name comes from version.js. */
importScripts("./version.js");
const CACHE = "propcalc-" + self.APP_VERSION;
const ASSETS = [
  "./", "./index.html", "./styles.css", "./version.js", "./pwa.js", "./manifest.webmanifest",
  "./ui.js", "./text.js", "./budget.js", "./model.js", "./rates.js", "./dates.js", "./loan.js", "./cpf.js", "./returns.js", "./charts.js",
  "./fonts/IBMPlexSans-Variable.ttf", "./fonts/IBMPlexMono-Regular.ttf", "./fonts/IBMPlexMono-SemiBold.ttf",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting(); // activate immediately: phones never run stale code
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("propcalc-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const path = new URL(req.url).pathname;
  if (req.mode === "navigate" || /\/(index\.html)?$/.test(path)) {
    // network-first for the page, cached copy offline
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("./index.html", copy)); }
      return res;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  // cache-first for versioned static assets
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
