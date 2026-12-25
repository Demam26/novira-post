// Simple AR/EN toggle. Elements carry data-ar / data-en text.
(function () {
  function setLang(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.querySelectorAll("[data-ar]").forEach(function (el) {
      el.textContent = lang === "ar" ? el.dataset.ar : el.dataset.en;
    });
    document.querySelectorAll("[data-ph-ar]").forEach(function (el) {
      el.placeholder = lang === "ar" ? el.dataset.phAr : el.dataset.phEn;
    });
    document.querySelectorAll(".lang button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
    });
    try { localStorage.setItem("novira-post-lang", lang); } catch (e) {}
  }
  document.querySelectorAll(".lang button").forEach(function (b) {
    b.addEventListener("click", function () { setLang(b.dataset.lang); });
  });
  var saved = "ar";
  try { saved = localStorage.getItem("novira-post-lang") || "ar"; } catch (e) {}
  setLang(saved === "en" ? "en" : "ar");
})();
