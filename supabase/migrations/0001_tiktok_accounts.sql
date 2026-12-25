-- TikTok tokens: server-side only. RLS enabled with NO client policies,
-- so anon/authenticated roles cannot read or write this table at all.
-- Only Edge Functions using the service-role key can access it.
create table if not exists public.tiktok_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  open_id text not null,
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  scope text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tiktok_accounts enable row level security;
-- Intentionally no policies. access_token/refresh_token are stored
-- AES-GCM-encrypted by the Edge Functions (enc:v1:... format,
-- TOKEN_ENCRYPTION_KEY secret); see _shared/tiktok.ts. Deletion/revocation:
-- supabase/functions/delete-data.
