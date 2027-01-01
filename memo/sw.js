/* 메모 전용 경량 서비스워커 — /ask/memo/ 스코프 전용
 * 네트워크 우선, 오프라인일 때만 캐시 셸로 응답한다.
 * Apps Script API(script.google.com 등 외부 요청)는 절대 가로채거나 캐시하지 않는다.
 * v19: HTML 문서(index.html) 요청은 HTTP 캐시를 건너뛰고 항상 서버에 다시 물어 최신 버전을 받는다.
 * v20: 개별 메모 공유 링크(#share=…) 추가에 맞춰 캐시를 올리고 manifest 쿼리스트링을 v4 로 바꿨다.
 * v21: 메모를 끌어내거나 ⧉ 로 띄우는 참고 창(분할·팝업·모바일 시트) 추가에 맞춰 캐시를 올렸다. */
const CACHE = "ask-memo-shell-v21";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.json?v=4",
  "./icon-192.png?v=3",
  "./icon-512.png?v=3",
  "./icon-maskable-512.png?v=3",
  "./apple-touch-icon.png?v=3"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf("ask-memo-") === 0 && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // 외부 출처 = Apps Script API·폰트 CDN 등 → 브라우저 기본 처리(캐시 없음)
  if (url.origin !== self.location.origin) return;
  // /ask/memo/ 스코프 밖 요청은 건드리지 않는다
  const scopePath = new URL("./", self.location.href).pathname;
  if (url.pathname.indexOf(scopePath) !== 0) return;

  const isDoc = req.mode === "navigate" || url.pathname === scopePath ||
    /\/index\.html$/.test(url.pathname) || /\/sw\.js$/.test(url.pathname);

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      let fresh;
      if (isDoc) {
        // GitHub Pages HTTP 캐시(최대 10분)에 구버전 HTML 이 남지 않게 다시 확인한다
        try { fresh = await fetch(req.url, { cache: "no-cache", credentials: "same-origin" }); }
        catch (e1) { fresh = await fetch(req); }
      } else {
        fresh = await fetch(req);
      }
      if (fresh && fresh.ok && fresh.type === "basic") {
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") {
        const shell = await cache.match("./index.html");
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
