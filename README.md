# NOVIRA Post

أداة نشر مجانية للمبدعين: ربط حساب TikTok الخاص بالمبدع ونشر فيديوهاته على
حسابه عبر TikTok Content Posting API (Direct Post)، بموافقة صريحة في كل مرة.

**الحالة: محلي فقط، غير منشور، وغير مقدّم لـTikTok بعد.** النشر الفعلي لا يعمل
حتى: (١) نشر الموقع، (٢) إنشاء تطبيق TikTok for Developers، (٣) موافقة App Review،
(٤) اجتياز تدقيق Content Posting API (قبل التدقيق النشر خاص SELF_ONLY فقط).

## البنية (كلها مجانية)

- موقع ثابت عربي/إنجليزي على GitHub Pages: `index.html` (شرح الخدمة)،
  `app.html` (شاشة النشر)، `privacy.html`، `terms.html`.
- Backend: Supabase Edge Functions (free tier) في `supabase/functions/`:
  - `tiktok-oauth` — بدء OAuth وcallback (state موقّع ضد CSRF).
  - `creator-info` — nickname/avatar/privacy options من TikTok.
  - `publish-init` — تحقق خادمي + Direct Post init (FILE_UPLOAD).
  - `publish-status` — حالة النشر.
- جدول `tiktok_accounts` (migration) مع RLS بدون أي policy للعميل؛ الرموز
  خادمية فقط ولا تصل للمتصفح أبداً.

## الأسرار

من env vars فقط (انظر `.env.example`): `TIKTOK_CLIENT_KEY`،
`TIKTOK_CLIENT_SECRET`، `TIKTOK_REDIRECT_URI`، `APP_ORIGIN`، `STATE_SECRET`.
لا قيم حقيقية في هذا المشروع، ولا تستخدم بريداً شخصياً لأي حساب خدمة.

## شاشة النشر (مطابقة إرشادات TikTok)

- إظهار nickname الحساب المرتبط قبل النشر.
- Privacy selector **بدون اختيار افتراضي**؛ زر النشر معطّل حتى اختيار
  الخصوصية والفيديو.
- Toggles التعليقات/Duet/Stitch **مطفأة افتراضياً** (opt-in).
- إفصاح تجاري مطفأ افتراضياً، مع Your Brand / Branded Content، ومنع
  Branded Content مع SELF_ONLY.
- نص موافقة (شروط TikTok + Music Usage Confirmation) فوق زر النشر.

## قبل الإطلاق (TODO)

1. نشر الموقع (GitHub Pages) والتحقق من ملكية الروابط في TikTok for Developers.
2. إنشاء تطبيق TikTok وطلب scopes: `user.info.basic` + `video.publish`.
3. تسجيل demo video (النص في `review-pack.md`) والتقديم للمراجعة ثم التدقيق.
4. ربط Supabase Auth في `app.html` (تسجيل دخول المستخدم) وضبط `API_BASE`
   في `assets/app.js`، واستبدال `uid` في OAuth بتذكرة موقّعة قصيرة العمر.
5. تشفير أعمدة الرموز (Vault/pgsodium) + endpoint حذف البيانات/إلغاء الوصول.
6. رفع الفيديو chunks إلى `upload_url` من المتصفح + polling للحالة.
