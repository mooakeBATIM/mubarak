-- Тайный Санта: жеребьёвка хранится только на сервере.
-- Таблица закрыта RLS без политик: ни anon, ни вошедший пользователь не читают её напрямую.
-- Каждый видит только своего подопечного через функцию santa_me().
create table if not exists public.santa_players (
  name     text primary key,
  grp      text not null check (grp in ('adults','teens','kids')),
  receiver text references public.santa_players(name),
  user_id  uuid unique references auth.users(id) on delete set null
);
alter table public.santa_players enable row level security;
revoke all on public.santa_players from anon, authenticated;

insert into public.santa_players (name, grp) values
  ('Арман','adults'),('Рустам','adults'),('Расул','adults'),('Фарида','adults'),
  ('Сауле','adults'),('Айгерим','adults'),('Алтыншаш','adults'),('Мубарак','adults'),
  ('Алдияр','teens'),('Амина','teens'),('Арайлым','teens'),('Айтуар','teens'),('Айым','teens'),
  ('Али','kids'),('Аруана','kids'),('Санжар','kids')
on conflict (name) do nothing;

-- Жеребьёвка: в каждой группе случайный порядок, каждый дарит следующему по кругу
-- (один большой цикл, поэтому себя вытянуть нельзя). Повторный вызов перетасовывает заново.
create or replace function public.santa_draw() returns void
language plpgsql security definer set search_path = public as $$
declare g text; names text[]; n int; i int;
begin
  for g in select distinct grp from santa_players loop
    select array_agg(name order by random()) into names from santa_players where grp = g;
    n := array_length(names, 1);
    for i in 1..n loop
      update santa_players set receiver = names[(i % n) + 1] where name = names[i];
    end loop;
  end loop;
end $$;
revoke all on function public.santa_draw() from public, anon, authenticated;

-- Кто я в игре и кому дарю (только своя строка).
create or replace function public.santa_me() returns table(name text, receiver text)
language sql stable security definer set search_path = public as $$
  select name, receiver from santa_players where user_id = auth.uid();
$$;
-- Имена, которые ещё никто не занял (без подопечных).
create or replace function public.santa_free_names() returns setof text
language sql stable security definer set search_path = public as $$
  select name from santa_players where user_id is null and auth.uid() is not null order by name;
$$;
-- Занять своё имя (один раз; поменять может только владелец сайта в Table Editor).
create or replace function public.santa_claim(p_name text) returns table(name text, receiver text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if exists (select 1 from santa_players s where s.user_id = auth.uid()) then raise exception 'already claimed'; end if;
  update santa_players s set user_id = auth.uid() where s.name = p_name and s.user_id is null;
  if not found then raise exception 'name taken'; end if;
  return query select s.name, s.receiver from santa_players s where s.user_id = auth.uid();
end $$;
revoke all on function public.santa_me(), public.santa_free_names(), public.santa_claim(text) from public, anon;
grant execute on function public.santa_me(), public.santa_free_names(), public.santa_claim(text) to authenticated;

-- Уже зарегистрированные члены семьи (по имени в аккаунте).
update public.santa_players p set user_id = u.id from auth.users u
where p.user_id is null and (u.raw_user_meta_data->>'display_name') = case p.name
  when 'Алдияр' then 'ALDIYAR MUBARAK' when 'Арайлым' then 'Arailym' when 'Арман' then 'Arman Zhakheyev'
  when 'Расул' then 'Расул' when 'Рустам' then 'Рустам' when 'Фарида' then 'Жахеева Фарида Пулатовна'
  when 'Сауле' then 'Сауле' end;

select public.santa_draw() where not exists (select 1 from public.santa_players where receiver is not null);
