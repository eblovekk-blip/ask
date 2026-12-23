/* /ask/ PWA — 쪽지함·대화방 공용 서비스워커 등록 (/ask/ 스코프, /ask/memo/ 제외) */
(function () {
  if (!("serviceWorker" in navigator)) return;
  var s = document.currentScript;
  var sw = (s && s.src) ? new URL("sw.js", s.src).href : "/ask/sw.js";
  window.addEventListener("load", function () {
    try {
      navigator.serviceWorker.register(sw, { scope: new URL("./", sw).href }).catch(function () {});
    } catch (e) {}
  });
})();
