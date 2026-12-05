-- =====================================================================
-- Migration 4: "ส่วน" (sections) เพิ่ม/ลบ/แก้ได้เอง + จับคู่เอง + realtime
-- รันครั้งเดียวใน Supabase > SQL Editor (รันซ้ำได้ ไม่พัง) ข้อมูลเดิมถูกย้ายให้อัตโนมัติ
-- =====================================================================

create table if not exists sections (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('rank','criteria')),   -- rank = จัดอันดับ (กีฬา) · criteria = ประเมินตามหัวข้อ (ขบวน/สแตนด์)
  weight numeric not null default 0,                         -- สัดส่วน % ของส่วนนี้
  rank_points jsonb not null default '{"1":15,"2":10,"3":5,"4":5}',  -- ใช้เมื่อ kind = rank
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table games    add column if not exists section_id uuid references sections on delete cascade;
alter table criteria add column if not exists section_id uuid references sections on delete cascade;
alter table matches  add column if not exists is_bye boolean not null default false;
alter table settings add column if not exists event_detail text not null default '';

alter table criteria drop constraint if exists criteria_section_check;
alter table criteria alter column section drop not null;

-- ย้ายข้อมูลเดิม (ทำครั้งเดียวตอนยังไม่มี sections)
do $$
declare sp uuid; pa uuid; st uuid; s settings%rowtype;
begin
  if not exists (select 1 from sections) then
    select * into s from settings where id = 1;
    insert into sections (name, kind, weight, rank_points, sort_order) values ('กีฬา', 'rank', s.sport_weight, s.rank_points, 3) returning id into sp;
    insert into sections (name, kind, weight, rank_points, sort_order) values ('ขบวน', 'criteria', s.parade_weight, '{}', 1) returning id into pa;
    insert into sections (name, kind, weight, rank_points, sort_order) values ('สแตนด์', 'criteria', s.stand_weight, '{}', 2) returning id into st;
    update games    set section_id = sp where section_id is null;
    update criteria set section_id = case section when 'parade' then pa else st end where section_id is null;
    update judge_access set scope = 'section:' || pa where scope = 'parade';
    update judge_access set scope = 'section:' || st where scope = 'stand';
  end if;
  if not exists (select 1 from games where section_id is null) then
    alter table games alter column section_id set not null;
  end if;
  if not exists (select 1 from criteria where section_id is null) then
    alter table criteria alter column section_id set not null;
  end if;
end $$;

update matches set is_bye = true where round = 1 and team_b is null and team_a is not null and winner = team_a and not is_bye;

-- ---------- สิทธิ์ ----------
grant select, insert, update, delete on sections to authenticated;
alter table sections enable row level security;
drop policy if exists sections_read  on sections;
drop policy if exists sections_admin on sections;
create policy sections_read  on sections for select using (is_judge());
create policy sections_admin on sections for all using (is_admin()) with check (is_admin());

-- กรรมการกรอกอันดับ/แผนผังได้ ถ้ามีสิทธิ์ทั้งส่วน หรือเฉพาะเกมนั้น
create or replace function can_game(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
      or has_scope('game:' || gid::text)
      or has_scope('section:' || (select section_id::text from games where id = gid)) $$;
grant execute on function can_game(uuid) to authenticated;

drop policy if exists gr_write on game_results;
create policy gr_write on game_results for all
  using (can_game(game_id) and not is_locked())
  with check (can_game(game_id) and not is_locked());

drop policy if exists matches_write on matches;
create policy matches_write on matches for all
  using (can_game(game_id) and not is_locked())
  with check (can_game(game_id) and not is_locked());

-- คะแนนขบวน/สแตนด์/ส่วนใหม่: สิทธิ์ผูกกับ section:<id>
drop policy if exists scores_ins on scores;
drop policy if exists scores_upd on scores;
create policy scores_ins on scores for insert with check (
  judge_id = auth.uid() and not is_locked()
  and has_scope('section:' || (select section_id::text from criteria where id = criterion_id)));
create policy scores_upd on scores for update
  using (judge_id = auth.uid() and not is_locked())
  with check (judge_id = auth.uid() and not is_locked()
  and has_scope('section:' || (select section_id::text from criteria where id = criterion_id)));

-- ประวัติการแก้ไข: ใช้ชื่อส่วนแทน parade/stand
create or replace function log_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare r scores; t text; c text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' and old.score = new.score and old.note is not distinct from new.note then return r; end if;
  select name into t from teams where id = r.team_id;
  select coalesce((select name from sections where id = cr.section_id), '?') || ' · ' || cr.name into c from criteria cr where cr.id = r.criterion_id;
  insert into audit_log (actor_id, action, entity, team_name, label, old_value, new_value)
  values (auth.uid(), tg_op, 'score', t, c,
          case when tg_op <> 'INSERT' then old.score::text end,
          case when tg_op <> 'DELETE' then new.score::text end);
  return r;
end $$;

-- ---------- Realtime (Dashboard อัปเดตสด) ----------
do $$
declare t text;
begin
  foreach t in array array['scores','game_results','matches','teams','games','criteria','sections','settings','profiles'] loop
    begin
      execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null; when undefined_object then null;
    end;
  end loop;
end $$;
