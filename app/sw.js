// Service worker : réseau d'abord (mises à jour immédiates), cache en secours (hors-ligne).
const CACHE = "ficherpg-v28";
const ASSETS = ["./", "index.html", "style.css", "app.js", "model.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "templates/anthese-v1.json", "templates/anthese-v2.json", "templates/nef-v1.json", "systems/index.js", "systems/anthese-v1.js", "systems/anthese-v2.js", "systems/nef-v1.js", "share.js", "ai.js", "extras.js", "html.js", "foundry.js", "link.js", "store.js", "ai-context.js", "vendor/qrcode.js", "vendor/jsQR.js", "vendor/cinzel-decorative-700.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // no-cache : toujours revalider auprès du serveur (sinon Chrome sert d'anciennes versions)
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
