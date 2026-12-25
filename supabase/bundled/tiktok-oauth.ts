// NOVIRA Post — Edge Function: tiktok-oauth (standalone bundle)
// Single self-contained file for pasting into the Supabase Dashboard editor.
// Generated from supabase/functions/tiktok-oauth/index.ts + _shared/tiktok.ts — same logic/security.
// Secrets come ONLY from Supabase function env vars. Never hard-code keys.

// Shared helpers for TikTok Content Posting API Edge Functions.
// Secrets come ONLY from Supabase function env vars. Never hard-code keys,
// never send TIKTOK_CLIENT_SECRET or tokens to the browser.
// APP_ORIGIN is the app base URL and may include a path
// (e.g. https://demam26.github.io/novira-post) because it is also used for
// post-OAuth redirects. A CORS Allow-Origin value must be an origin only
// (scheme + host + port, no path), so derive it via new URL(...).origin.
// Missing/malformed values fail closed ("null" matches no real origin)
// instead of opening CORS to every site.
function corsOriginFrom(appOrigin: string | undefined): string {
  if (!appOrigin) return "null";
  if (appOrigin === "*") return "*"; // explicit opt-in only
  try {
    const origin = new URL(appOrigin).origin;
    return origin === "null" ? "null" : origin;
  } catch {
    return "null";
  }
}

const corsHeaders = {
  "Access-Control-Allow-Origin": corsOriginFrom(Deno.env.get("APP_ORIGIN")),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const TIKTOK_API = "https://open.tiktokapis.com";
const SCOPES = "user.info.basic,video.publish";

interface TikTokTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
  open_id: string;
  scope: string;
}

async function tokenRequest(params: Record<string, string>): Promise<TikTokTokens> {
  const res = await fetch(`${TIKTOK_API}/v2/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: requireEnv("TIKTOK_CLIENT_KEY"),
      client_secret: requireEnv("TIKTOK_CLIENT_SECRET"),
      ...params,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(`TikTok token error: ${data.error ?? res.status} ${data.error_description ?? ""}`);
  }
  return data as TikTokTokens;
}

function exchangeCode(code: string, redirectUri: string): Promise<TikTokTokens> {
  return tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri });
}

function refreshTokens(refreshToken: string): Promise<TikTokTokens> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

async function tiktokPost(path: string, accessToken: string, body: unknown): Promise<any> {
  const res = await fetch(`${TIKTOK_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || (data.error && data.error.code !== "ok")) {
    throw new Error(`TikTok API ${path} failed: ${JSON.stringify(data.error ?? data)}`);
  }
  return data.data;
}

// Supabase REST access with the service-role key (server-side only).
async function db(path: string, init: RequestInit = {}): Promise<any> {
  const url = `${requireEnv("SUPABASE_URL")}/rest/v1${path}`;
  const key = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(url, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`DB error ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

interface StoredAccount {
  user_id: string;
  open_id: string;
  access_token: string;
  refresh_token: string;
  access_expires_at: string;
  scope: string;
}

// Returns a valid access token for the user, refreshing + persisting if needed.
async function getValidAccessToken(userId: string): Promise<string> {
  const rows = await db(`/tiktok_accounts?user_id=eq.${userId}&select=*`);
  if (!rows?.length) throw new Error("No TikTok account connected for this user");
  const acct = rows[0] as StoredAccount;
  if (new Date(acct.access_expires_at).getTime() > Date.now() + 60_000) {
    return await decryptToken(acct.access_token);
  }
  const t = await refreshTokens(await decryptToken(acct.refresh_token));
  await db(`/tiktok_accounts?user_id=eq.${userId}`, {
    method: "PATCH",
    body: JSON.stringify({
      access_token: await encryptToken(t.access_token),
      // TikTok may rotate the refresh token; always store the newest one.
      refresh_token: await encryptToken(t.refresh_token),
      access_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  return t.access_token;
}

// Verify the caller's Supabase JWT and return their user id.
// SUPABASE_ANON_KEY may not be injected into Edge Functions, so fall back
// to SUPABASE_PUBLISHABLE_KEY, then SUPABASE_SERVICE_ROLE_KEY (server-side
// only; it is sent only to Supabase Auth as the apikey, never to clients).
async function requireUser(req: Request): Promise<string> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) throw new Error("Missing Authorization header");
  const apikey = Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
    requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${requireEnv("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey, Authorization: auth },
  });
  if (!res.ok) throw new Error("Invalid session");
  const user = await res.json();
  if (!user?.id) throw new Error("Invalid session");
  return user.id as string;
}

// ---------- Token encryption at rest (AES-GCM) ----------
// TOKEN_ENCRYPTION_KEY is OPTIONAL: when set (base64 of 32 random bytes) it
// takes priority; when absent/empty the AES-GCM key is derived as
// SHA-256(domain label + SUPABASE_SERVICE_ROLE_KEY), which Supabase injects
// automatically — so no manual secret is needed. Stored format:
// enc:v1:<iv>:<ciphertext> (base64url). Plaintext values (pre-encryption
// rows) still decrypt as-is so migration is gradual; every write encrypts.
// Rotating the service-role key (or the explicit key) makes stored tokens
// unreadable -> users must reconnect TikTok. Never log tokens.
function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function unb64url(text: string): Uint8Array {
  const b64 = text.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}
let tokenKeyPromise: Promise<CryptoKey> | undefined;
function tokenKey(): Promise<CryptoKey> {
  tokenKeyPromise ??= (async () => {
    const explicit = Deno.env.get("TOKEN_ENCRYPTION_KEY");
    let raw: Uint8Array;
    if (explicit) {
      raw = Uint8Array.from(atob(explicit), (c) => c.charCodeAt(0));
      if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be base64 of 32 bytes");
    } else {
      // Derived fallback: SHA-256 over a domain label + the service-role
      // key (auto-injected by Supabase) gives exactly 32 bytes for AES-256.
      const material = new TextEncoder().encode(
        "novira-post/token-encryption/v1\0" + requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
      raw = new Uint8Array(await crypto.subtle.digest("SHA-256", material));
    }
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  })();
  return tokenKeyPromise;
}
async function encryptToken(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, await tokenKey(), new TextEncoder().encode(plain));
  return `enc:v1:${b64url(iv)}:${b64url(new Uint8Array(cipher))}`;
}
async function decryptToken(stored: string): Promise<string> {
  if (!stored.startsWith("enc:v1:")) return stored; // legacy plaintext row
  const [, , iv, cipher] = stored.split(":");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64url(iv) }, await tokenKey(), unb64url(cipher));
  return new TextDecoder().decode(plain);
}

// ---------- Short-lived signed tickets (OAuth start) ----------
// Ticket = base64url(purpose.userId.expiry.nonce) + "." + HMAC-SHA256.
// The browser never sends a raw user id; /start only trusts a ticket minted
// for an authenticated Supabase user, valid 5 minutes, single purpose.
// STATE_SECRET is OPTIONAL: when set it takes priority; when absent/empty
// the signing key is derived via HKDF-SHA256 from SUPABASE_SERVICE_ROLE_KEY
// (auto-injected by Supabase), domain-separated from token encryption.
// Rotating the service-role key invalidates outstanding tickets (5-10 min).
let stateKeyPromise: Promise<CryptoKey> | undefined;
function stateKey(): Promise<CryptoKey> {
  stateKeyPromise ??= (async () => {
    const explicit = Deno.env.get("STATE_SECRET");
    if (explicit) {
      return crypto.subtle.importKey(
        "raw", new TextEncoder().encode(explicit),
        { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    }
    const base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(requireEnv("SUPABASE_SERVICE_ROLE_KEY")),
      "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      {
        name: "HKDF", hash: "SHA-256",
        salt: new TextEncoder().encode("novira-post-v1"),
        info: new TextEncoder().encode("novira-post/state-secret/v1"),
      },
      base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
  })();
  return stateKeyPromise;
}
async function hmac(payload: string): Promise<string> {
  const key = await stateKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return b64url(new Uint8Array(sig));
}
async function makeTicket(purpose: string, userId: string, ttlMs = 5 * 60_000): Promise<string> {
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(9)));
  const payload = `${purpose}.${userId}.${Date.now() + ttlMs}.${nonce}`;
  return b64url(new TextEncoder().encode(payload)) + "." + (await hmac(payload));
}
async function verifyTicket(ticket: string, purpose: string): Promise<string> {
  const [b64, sig] = ticket.split(".");
  if (!b64 || !sig) throw new Error("Bad ticket");
  const payload = new TextDecoder().decode(unb64url(b64));
  if ((await hmac(payload)) !== sig) throw new Error("Bad ticket signature");
  const [p, userId, expiry] = payload.split(".");
  if (p !== purpose) throw new Error("Wrong ticket purpose");
  if (Number(expiry) < Date.now()) throw new Error("Ticket expired");
  return userId;
}
async function makeState(userId: string): Promise<string> {
  return makeTicket("oauth-state", userId, 10 * 60_000);
}
async function verifyState(state: string): Promise<string> {
  return verifyTicket(state, "oauth-state");
}

// ===== tiktok-oauth =====
// TikTok OAuth: GET /start -> redirect to TikTok authorize page.
//               GET /callback?code=&state= -> exchange code, store tokens.
// Deploy: supabase functions deploy tiktok-oauth --no-verify-jwt
// (browser redirect flow; the signed state carries the Supabase user id).

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  try {
    if (url.pathname.endsWith("/ticket")) {
      // Authenticated page mints a 5-minute signed ticket; the browser
      // redirect to /start carries only that ticket, never a raw user id.
      const userId = await requireUser(req);
      return json({ ticket: await makeTicket("oauth-start", userId) });
    }
    if (url.pathname.endsWith("/start")) {
      const ticket = url.searchParams.get("ticket");
      if (!ticket) return json({ error: "ticket required" }, 400);
      const uid = await verifyTicket(ticket, "oauth-start");
      const authorize = new URL("https://www.tiktok.com/v2/auth/authorize/");
      authorize.searchParams.set("client_key", requireEnv("TIKTOK_CLIENT_KEY"));
      authorize.searchParams.set("scope", SCOPES);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("redirect_uri", requireEnv("TIKTOK_REDIRECT_URI"));
      authorize.searchParams.set("state", await makeState(uid));
      return Response.redirect(authorize.toString(), 302);
    }
    if (url.pathname.endsWith("/callback")) {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state) return json({ error: "code and state required" }, 400);
      const userId = await verifyState(state);
      const t = await exchangeCode(code, requireEnv("TIKTOK_REDIRECT_URI"));
      await db("/tiktok_accounts", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          user_id: userId,
          open_id: t.open_id,
          access_token: await encryptToken(t.access_token),
          refresh_token: await encryptToken(t.refresh_token),
          access_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
          scope: t.scope,
          updated_at: new Date().toISOString(),
        }),
      });
      // Back to the publish screen; tokens never reach the browser.
      return Response.redirect(requireEnv("APP_ORIGIN") + "/app.html?connected=1", 302);
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});
