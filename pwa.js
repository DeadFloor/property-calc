/* PWA glue: service-worker registration, reload on new version, version label. */
(function () {
  var v = self.APP_VERSION || "?";
  function setVer() { var el = document.getElementById("app-version"); if (el) el.textContent = "v" + v; }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setVer); else setVer();
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  // Reload once when a NEW worker takes over (not on the very first install).
  var hadController = !!navigator.serviceWorker.controller, reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (!hadController) { hadController = true; return; }
    if (!reloading) { reloading = true; location.reload(); }
  });
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(function (reg) {
      document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") reg.update(); });
    }).catch(function (e) { console.warn("SW registration failed", e); });
  });
})();
