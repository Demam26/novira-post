// NOVIRA Post publish screen logic.
// Publishing is NOT live: it needs TikTok app approval + Content Posting API
// audit + server keys (Supabase Edge Function secrets). This screen enforces
// TikTok's UX rules and refuses to "publish" until a backend is configured.
(function () {
  "use strict";
  // Set after deploying Supabase functions, e.g.
  // "https://<project-ref>.supabase.co/functions/v1". Empty = not configured.
  var API_BASE = "";

  var $ = function (id) { return document.getElementById(id); };
  var videoFile = $("videoFile"), preview = $("preview"), videoInfo = $("videoInfo");
  var caption = $("caption"), captionCount = $("captionCount");
  var privacy = $("privacy"), publishBtn = $("publishBtn"), status = $("status");
  var commercial = $("commercial"), commercialOptions = $("commercialOptions");
  var brandOrganic = $("brandOrganic"), brandContent = $("brandContent");
  var objectUrl = null;

  function isAr() { return document.documentElement.lang !== "en"; }
  function say(msg, cls) { status.textContent = msg; status.className = cls || ""; }

  function validate() {
    var hasVideo = videoFile.files && videoFile.files.length > 0;
    var hasPrivacy = privacy.value !== "";
    var commercialOk = !commercial.checked || brandOrganic.checked || brandContent.checked;
    // TikTok rule: Branded Content cannot be SELF_ONLY.
    var brandedPrivate = commercial.checked && brandContent.checked && privacy.value === "SELF_ONLY";
    publishBtn.disabled = !(hasVideo && hasPrivacy && commercialOk && !brandedPrivate);
    if (brandedPrivate) {
      say(isAr() ? "المحتوى المدعوم لا يمكن نشره بخصوصية «أنا فقط». غيّر الخصوصية أو نوع الإفصاح."
                 : "Branded Content cannot be posted as Only me. Change the privacy or disclosure type.", "err");
    } else if (status.className === "err") { say(""); }
  }

  videoFile.addEventListener("change", function () {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (videoFile.files.length) {
      var f = videoFile.files[0];
      objectUrl = URL.createObjectURL(f);
      preview.src = objectUrl; preview.style.display = "block";
      videoInfo.textContent = f.name + " · " + (f.size / 1048576).toFixed(1) + " MB";
    } else {
      preview.removeAttribute("src"); preview.style.display = "none"; videoInfo.textContent = "";
    }
    validate();
  });
  caption.addEventListener("input", function () { captionCount.textContent = String(caption.value.length); });
  [privacy, commercial, brandOrganic, brandContent].forEach(function (el) {
    el.addEventListener("change", validate);
  });
  commercial.addEventListener("change", function () {
    commercialOptions.hidden = !commercial.checked;
    if (!commercial.checked) { brandOrganic.checked = false; brandContent.checked = false; }
    validate();
  });

  $("connectBtn").addEventListener("click", function () {
    if (!API_BASE) {
      say(isAr() ? "ربط TikTok غير مفعّل بعد: بانتظار موافقة TikTok على التطبيق. لن يتم تسجيل دخول أو نشر أي شيء الآن."
                 : "TikTok connection is not enabled yet: pending TikTok app approval. No sign-in or posting will happen now.", "err");
      return;
    }
    window.location.href = API_BASE + "/tiktok-oauth/start";
  });

  $("publishForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (publishBtn.disabled) return;
    if (!API_BASE) {
      say(isAr() ? "النشر غير مفعّل بعد: بانتظار موافقة TikTok وتدقيق Content Posting API. لم يُنشر شيء."
                 : "Publishing is not enabled yet: pending TikTok approval and the Content Posting API audit. Nothing was posted.", "err");
      return;
    }
    // Live path (after approval + audit + keys): ask the backend to init
    // Direct Post, upload chunks to the returned upload_url, then poll status.
    // Implemented server-side in supabase/functions/publish-init and
    // publish-status; wired here once API_BASE and user auth exist.
    say(isAr() ? "الخادم غير مهيأ بعد." : "Backend is not configured yet.", "err");
  });

  validate();
})();
