-- AI News Studio: finished videos shown on mubarak.christmas/news.html
create table if not exists public.news_videos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  headline text not null,
  script text,
  video_path text not null,          -- file name inside bucket news-videos
  published boolean not null default true
);
alter table public.news_videos enable row level security;
-- anyone can read published videos; only n8n (secret key, bypasses RLS) can add or change them
drop policy if exists "news_videos public read" on public.news_videos;
create policy "news_videos public read" on public.news_videos for select using (published);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('news-videos', 'news-videos', true, 52428800, array['video/mp4'])
on conflict (id) do nothing;
