// NOVIRA Post public configuration — placeholders only.
// Fill these two values after creating the Supabase project. The publishable
// (anon) key is designed to be public and is protected by Row Level Security;
// it is NOT a secret. NEVER put the service-role key or TikTok client secret
// in this file or anywhere in the frontend.
window.NOVIRA_POST_CONFIG = {
  // e.g. "https://<project-ref>.supabase.co"
  SUPABASE_URL: "",
  // Supabase publishable/anon key (public, RLS-protected).
  SUPABASE_PUBLISHABLE_KEY: "",
  // Edge Functions base. Leave empty to derive: SUPABASE_URL + "/functions/v1".
  API_BASE: ""
};
