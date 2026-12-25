// NOVIRA Post publish screen logic.
// Flow: Supabase Auth (email/password) -> signed OAuth ticket -> TikTok
// connect -> creator_info -> publish-init -> chunk upload to upload_url ->
// poll publish-status. Nothing works until assets/config.js is filled and
// the Supabase functions + TikTok app approval are in place; the screen
// says so plainly instead of pretending.
(function () {
  "use strict";
  var cfg = window.NOVIRA_POST_CONFIG || {};
  var SUPABASE_URL = (cfg.SUPABASE_URL || "").replace(/\/$/, "");
  var PUBLISHABLE_KEY = cfg.SUPABASE_PUBLISHABLE_KEY || cfg.SUPABASE_ANON_KEY || "";
  var API_BASE = (cfg.API_BASE || (SUPABASE_URL ? SUPABASE_URL + "/functions/v1" : "")).replace(/\/$/, "");
  var CONFIGURED = Boolean(SUPABASE_URL && PUBLISHABLE_KEY && API_BASE);
  var SESSION_KEY = "novira-post-session";
  var CHUNK_SIZE = 10 * 1024 * 1024; // 10MB (TikTok allows 5MB-64MB chunks)

  var $ = function (id) { return document.getElementById(id); };
  var videoFile = $("videoFile"), preview = $("preview"), videoInfo = $("videoInfo");
  var caption = $("caption"), captionCount = $("captionCount");
  var privacy = $("privacy"), publishBtn = $("publishBtn"), status = $("status");
  var commercial = $("commercial"), commercialOptions = $("commercialOptions");
  var brandOrganic = $("brandOrganic"), brandContent = $("brandContent");
  var allowComment = $("allowComment"), allowDuet = $("allowDuet"), allowStitch = $("allowStitch");
  var objectUrl = null, publishing = false;

  function isAr() { return document.documentElement.lang !== "en"; }
  function say(msg, cls) { status.textContent = msg; status.className = cls || ""; }
  function t(ar, en) { return isAr() ? ar : en; }
  function notConfigured() {
    return t("الخادم غير مهيأ بعد: بانتظار نشر Supabase وموافقة TikTok. لم يتم تسجيل دخول أو نشر أي شيء.",
             "Backend is not configured yet: pending Supabase deployment and TikTok approval. No sign-in or posting happened.");
  }

  // ---------- Supabase Auth (REST, no SDK dependency) ----------
  function getSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { return null; }
  }
  function setSession(s) {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
    renderAuth();
  }
  function authFetch(path, body) {
    return fetch(SUPABASE_URL + "/auth/v1" + path, {
      method: "POST",
      headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + PUBLISHABLE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data.msg || data.error_description || data.message || ("HTTP " + r.status));
        return data;
      });
    });
  }
  function signIn(email, password) {
    return authFetch("/token?grant_type=password", { email: email, password: password })
      .then(function (s) { setSession(s); return s; });
  }
  function signUp(email, password) {
    return authFetch("/signup", { email: email, password: password }).then(function (data) {
      if (data.access_token) { setSession(data); return data; }
      say(t("تم إنشاء الحساب. أكّد بريدك من الرسالة اللي وصلتك، بعدين سجّل دخول.",
            "Account created. Confirm your email from the message we sent, then sign in."), "ok");
      return null;
    });
  }
  function signOut() {
    var s = getSession();
    setSession(null);
    if (s && CONFIGURED) {
      fetch(SUPABASE_URL + "/auth/v1/logout", {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + s.access_token }
      }).catch(function () {});
    }
  }
  function renderAuth() {
    var s = getSession();
    $("authLoggedOut").hidden = Boolean(s);
    $("authLoggedIn").hidden = !s;
    if (s && s.user) $("authEmail").textContent = s.user.email || "";
    $("deleteDataBtn").hidden = !s;
  }

  // ---------- Backend API ----------
  function api(path, body) {
    var s = getSession();
    if (!s) return Promise.reject(new Error(t("سجّل دخول أولاً.", "Sign in first.")));
    return fetch(API_BASE + path, {
      method: "POST",
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: "Bearer " + s.access_token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
        return data;
      });
    });
  }

  var PRIVACY_LABELS = {
    PUBLIC_TO_EVERYONE: ["الجميع (عام)", "Everyone (public)"],
    MUTUAL_FOLLOW_FRIENDS: ["الأصدقاء (متابعة متبادلة)", "Friends (mutual followers)"],
    FOLLOWER_OF_CREATOR: ["المتابعون", "Followers"],
    SELF_ONLY: ["أنا فقط (خاص)", "Only me (private)"]
  };
  function refreshSession() {     var session = getSession();     if (!session || !session.refresh_token) return Promise.resolve(session);     var expiresAt = session.expires_at ? session.expires_at * 1000 : 0;     if (expiresAt > Date.now() + 120000) return Promise.resolve(session);     return fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {       method: "POST",       headers: { "Content-Type": "application/json", apikey: PUBLISHABLE_KEY },       body: JSON.stringify({ refresh_token: session.refresh_token })     }).then(function (res) {       return res.json().then(function (data) { return { ok: res.ok, data: data }; });     }).then(function (r) {       if (!r.ok || !r.data.access_token) return session;       var next = Object.assign({}, session, r.data);       saveSession(next);       return next;     }).catch(function () { return session; });   }   function loadCreatorInfo() {
    if (!CONFIGURED || !getSession()) return;
    refreshSession().then(function () { return api("/creator-info", {}); }).then(function (info) {
      $("nickname").textContent = info.creator_nickname || "";
      $("nickname").removeAttribute("data-ar"); $("nickname").removeAttribute("data-en");
      $("accountHint").textContent = t("هذا هو الحساب اللي رح يننشر عليه الفيديو.",
                                       "This is the account the video will be posted to.");
      if (info.creator_avatar_url) {
        $("avatar").innerHTML = "";
        var img = document.createElement("img");
        img.src = info.creator_avatar_url; img.alt = "";
        img.style.cssText = "width:100%;height:100%;border-radius:50%;object-fit:cover";
        $("avatar").appendChild(img);
      }
      privacy.innerHTML = "";
      var ph = document.createElement("option");
      ph.value = ""; ph.selected = true; ph.disabled = true;
      ph.textContent = t("اختر مستوى الخصوصية", "Select privacy level");
      privacy.appendChild(ph);
      (info.privacy_level_options || []).forEach(function (v) {
        var o = document.createElement("option");
        o.value = v;
        o.textContent = PRIVACY_LABELS[v] ? t(PRIVACY_LABELS[v][0], PRIVACY_LABELS[v][1]) : v;
        privacy.appendChild(o);
      });
      [[allowComment, info.comment_disabled], [allowDuet, info.duet_disabled],
       [allowStitch, info.stitch_disabled]].forEach(function (pair) {
        pair[0].disabled = Boolean(pair[1]);
        if (pair[1]) pair[0].checked = false;
      });
      validate();
    }).catch(function () {});
  }

  // ---------- Validation (TikTok UX rules) ----------
  function validate() {
    var hasVideo = videoFile.files && videoFile.files.length > 0;
    var hasPrivacy = privacy.value !== "";
    var commercialOk = !commercial.checked || brandOrganic.checked || brandContent.checked;
    var brandedPrivate = commercial.checked && brandContent.checked && privacy.value === "SELF_ONLY";
    publishBtn.disabled = publishing || !(hasVideo && hasPrivacy && commercialOk && !brandedPrivate);
    if (brandedPrivate) {
      say(t("المحتوى المدعوم لا يمكن نشره بخصوصية «أنا فقط». غيّر الخصوصية أو نوع الإفصاح.",
            "Branded Content cannot be posted as Only me. Change the privacy or disclosure type."), "err");
    } else if (status.className === "err" && !publishing) { say(""); }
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

  // ---------- Auth UI ----------
  $("signInBtn").addEventListener("click", function () {
    if (!CONFIGURED) return say(notConfigured(), "err");
    signIn($("authEmailInput").value.trim(), $("authPasswordInput").value)
      .then(function () { say(t("تم تسجيل الدخول.", "Signed in."), "ok"); loadCreatorInfo(); })
      .catch(function (e) { say(e.message, "err"); });
  });
  $("signUpBtn").addEventListener("click", function () {
    if (!CONFIGURED) return say(notConfigured(), "err");
    signUp($("authEmailInput").value.trim(), $("authPasswordInput").value)
      .then(function (s) { if (s) { say(t("تم إنشاء الحساب وتسجيل الدخول.", "Account created and signed in."), "ok"); loadCreatorInfo(); } })
      .catch(function (e) { say(e.message, "err"); });
  });
  $("signOutBtn").addEventListener("click", function () { signOut(); say(""); });

  // ---------- Connect TikTok (signed ticket, never a raw uid) ----------
  $("connectBtn").addEventListener("click", function () {
    if (!CONFIGURED) return say(notConfigured(), "err");
    if (!getSession()) return say(t("سجّل دخول بحساب NOVIRA Post أولاً، بعدين اربط TikTok.",
                                     "Sign in to NOVIRA Post first, then connect TikTok."), "err");
    window.location.href = API_BASE + "/tiktok-oauth?jwt=" + encodeURIComponent(getSession().access_token);
  });

  // ---------- Delete my data / revoke access ----------
  $("deleteDataBtn").addEventListener("click", function () {
    if (!CONFIGURED) return say(notConfigured(), "err");
    if (!window.confirm(t("سيتم إلغاء وصول NOVIRA Post إلى TikTok وحذف بيانات الربط. متأكد؟",
                          "This revokes NOVIRA Post's TikTok access and deletes the connection data. Sure?"))) return;
    api("/delete-data", {}).then(function () {
      say(t("تم إلغاء الوصول وحذف بيانات ربط TikTok.", "TikTok access revoked and connection data deleted."), "ok");
      $("nickname").textContent = t("لا يوجد حساب مرتبط", "No account connected");
    }).catch(function (e) { say(e.message, "err"); });
  });

  // ---------- Publish: init -> chunk upload -> poll ----------
  function uploadChunks(file, uploadUrl) {
    var total = file.size;
    var chunkSize = total <= CHUNK_SIZE ? total : CHUNK_SIZE;
    var count = Math.ceil(total / chunkSize);
    var chain = Promise.resolve();
    var send = function (i) {
      var start = i * chunkSize;
      var end = Math.min(start + chunkSize, total) - 1;
      return fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "video/mp4",
          "Content-Range": "bytes " + start + "-" + end + "/" + total
        },
        body: file.slice(start, end + 1)
      }).then(function (r) {
        if (!r.ok && r.status !== 201) throw new Error("Upload chunk " + (i + 1) + " failed: HTTP " + r.status);
        say(t("عم يرفع الفيديو… ", "Uploading video… ") + (i + 1) + "/" + count);
      });
    };
    for (var i = 0; i < count; i++) {
      (function (idx) { chain = chain.then(function () { return send(idx); }); })(i);
    }
    return chain;
  }

  function pollStatus(publishId, tries) {
    return api("/publish-status", { publish_id: publishId }).then(function (data) {
      if (data.status === "PUBLISH_COMPLETE") {
        say(t("تم النشر على TikTok بنجاح.", "Published to TikTok successfully."), "ok");
        return;
      }
      if (data.status === "FAILED") {
        throw new Error(t("فشل النشر: ", "Publishing failed: ") + (data.fail_reason || data.status));
      }
      if (tries >= 60) {
        say(t("الفيديو قيد المعالجة عند TikTok. تحقق من حسابك بعد شوي.",
              "TikTok is still processing the video. Check your account shortly."), "ok");
        return;
      }
      say(t("قيد المعالجة عند TikTok… (", "Processing on TikTok… (") + data.status + ")");
      return new Promise(function (res) { setTimeout(res, 5000); })
        .then(function () { return pollStatus(publishId, tries + 1); });
    });
  }

  $("publishForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (publishBtn.disabled || publishing) return;
    if (!CONFIGURED) return say(notConfigured(), "err");
    if (!getSession()) return say(t("سجّل دخول أولاً.", "Sign in first."), "err");
    var file = videoFile.files[0];
    var chunkSize = file.size <= CHUNK_SIZE ? file.size : CHUNK_SIZE;
    publishing = true; validate();
    say(t("عم يجهز النشر…", "Preparing publish…"));
    api("/publish-init", {
      title: caption.value,
      privacy_level: privacy.value,
      disable_comment: !allowComment.checked,
      disable_duet: !allowDuet.checked,
      disable_stitch: !allowStitch.checked,
      brand_organic_toggle: commercial.checked && brandOrganic.checked,
      brand_content_toggle: commercial.checked && brandContent.checked,
      video_size: file.size,
      chunk_size: chunkSize,
      total_chunk_count: Math.ceil(file.size / chunkSize)
    }).then(function (init) {
      return uploadChunks(file, init.upload_url).then(function () { return init.publish_id; });
    }).then(function (publishId) {
      return pollStatus(publishId, 0);
    }).catch(function (e) {
      say(e.message, "err");
    }).then(function () {
      publishing = false; validate();
    });
  });

  renderAuth();
  if (new URLSearchParams(window.location.search).get("connected") === "1" || new URLSearchParams(window.location.search).get("tiktok") === "connected") {
    say(t("تم ربط حساب TikTok.", "TikTok account connected."), "ok");
  }
  loadCreatorInfo();
  validate();
})();
