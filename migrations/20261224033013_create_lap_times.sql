-- lap_times テーブルを作成する
--
-- アクセス制御:
--   * lap_times: サインイン中のプレイヤーは、自分の行だけ読み取り・追加・更新・削除できる。
--   * top_laps(): 未サインインを含む誰でも、コースごとの各プレイヤーのベストラップを読み取れる。
--     ゴーストの描画に使う走行軌跡も含む。このテーブルを公開する唯一の経路。

create table public.lap_times (
  id          bigint generated always as identity primary key,
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 24),
  circuit     text not null check (circuit in ('amplify', 'lambda', 's3')),
  lap_ms      integer not null check (lap_ms between 1000 and 600000),
  -- 走行軌跡: [[経過ms, x, y, 角度], ...]。1行が際限なく大きくならないよう、要素数に上限を設ける。
  path        jsonb not null check (jsonb_typeof(path) = 'array' and jsonb_array_length(path) <= 3000),
  created_at  timestamptz not null default now()
);

create index lap_times_owner_idx on public.lap_times (owner_id);
create index lap_times_circuit_lap_idx on public.lap_times (circuit, lap_ms);

alter table public.lap_times enable row level security;

create policy "lap_times_select_own" on public.lap_times for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "lap_times_insert_own" on public.lap_times for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "lap_times_update_own" on public.lap_times for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "lap_times_delete_own" on public.lap_times for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.lap_times to authenticated;

-- 公開ランキング: コースごとに各プレイヤーのベストラップを、速い順に返す。
-- 未サインインの訪問者にも読ませるため SECURITY DEFINER にしている。返すのは下記の列だけで、
-- 他のプレイヤーのベスト以外の周回は返さない。ゴースト用の走行軌跡は上位3件にだけ付ける。
create function public.top_laps(p_circuit text, p_limit integer default 10)
returns table (
  id bigint,
  player_name text,
  lap_ms integer,
  created_at timestamptz,
  is_mine boolean,
  path jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.player_name, r.lap_ms, r.created_at, r.is_mine,
         case when r.rank <= 3 then r.path end as path
  from (
    select b.*, row_number() over (order by b.lap_ms asc, b.created_at asc) as rank
    from (
      select distinct on (l.owner_id)
             l.id, l.player_name, l.lap_ms, l.path, l.created_at,
             coalesce(l.owner_id = (select auth.uid()), false) as is_mine
      from public.lap_times l
      where l.circuit = p_circuit
      order by l.owner_id, l.lap_ms asc, l.created_at asc
    ) b
  ) r
  order by r.rank
  limit least(greatest(coalesce(p_limit, 10), 1), 20)
$$;

revoke execute on function public.top_laps(text, integer) from public;
grant execute on function public.top_laps(text, integer) to anon, authenticated;
