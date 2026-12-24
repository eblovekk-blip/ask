/* 쪽지함·대화방 PWA 공용 서비스워커 — /ask/ 스코프 전용 (/ask/memo/ 는 제외)
 * 네트워크 우선, 오프라인일 때만 캐시 셸로 응답한다.
 * Apps Script API(script.google.com 등 외부 요청)와 /ask/memo/ 는 절대 가로채거나 캐시하지 않는다. */
const CACHE = "ask-shell-v3";
const SCOPE = new URL("./", self.location.href).pathname;   // "/ask/"
const EXCLUDE = SCOPE + "memo/";
const SHELL = [
  "./", "./index.html",
  "./talk/", "./remi/", "./luna/", "./box/", "./draw/", "./news/",
  "./manifest.json?v=5", "./pwa.js", "./icon.svg?v=5",
  "./icon-192.png?v=5", "./icon-512.png?v=5", "./icon-maskable-512.png?v=5",
  "./apple-touch-icon.png?v=5", "./favicon.png?v=5",
  "./pitja-face.svg?v=1", "./pitja-face.png?v=1"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.indexOf("ask-shell-") === 0 && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;              // Apps Script API·외부 → 브라우저 기본 처리
  if (url.pathname.indexOf(SCOPE) !== 0) return;                // /ask/ 밖 요청은 건드리지 않는다
  if (url.pathname.indexOf(EXCLUDE) === 0) return;              // /ask/memo/ 는 메모장 전용 SW 몫
  if (url.pathname === SCOPE + "sw.js" || url.pathname === SCOPE + "pwa.js") return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok && fresh.type === "basic") cache.put(req, fresh.clone()).catch(() => {});
      return fresh;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") {
        const shell = (await cache.match(SCOPE + "index.html")) || (await cache.match(SCOPE));
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
