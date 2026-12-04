-- Instagram linking for site accounts. Run once in Supabase → SQL Editor.
-- Tokens are stored here; RLS is on with NO policies, so the site (anon / logged-in
-- visitors) cannot read them. Only the Edge Function "instagram" (service role) can.
create table if not exists public.instagram_links (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  ig_user_id  text not null,
  username    text,
  access_token text not null,
  expires_at  timestamptz,
  updated_at  timestamptz not null default now()
);
alter table public.instagram_links enable row level security;
revoke all on public.instagram_links from anon, authenticated;

-- Video posts from Instagram: the function copies videos into wall-videos/insta/…;
-- Instagram videos are bigger than circles, so allow up to 50 MB (the free-plan maximum).
update storage.buckets set file_size_limit = 52428800 where id = 'wall-videos';

-- Photo posts from Instagram (stored as insta/<uuid>.jpg)
update storage.buckets set allowed_mime_types = array['video/mp4','video/webm','image/jpeg'] where id = 'wall-videos';
