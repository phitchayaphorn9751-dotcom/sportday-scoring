-- =====================================================================
-- ระบบให้คะแนนกีฬาสี — รันไฟล์นี้ทั้งไฟล์ใน Supabase > SQL Editor
-- =====================================================================

-- ---------- โปรไฟล์ผู้ใช้ (ผูกกับ Google login) ----------
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  display_name text,                       -- ชื่อที่แสดงในระบบ (แอดมินแก้ได้)
  role text not null default 'pending' check (role in ('pending','judge','admin')),
  created_at timestamptz not null default now()
);

-- คนแรกที่ล็อกอินจะเป็นแอดมินอัตโนมัติ คนถัดไปเป็น 'pending' รอแอดมินอนุมัติ
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name, avatar_url, display_name, role)
  values (
    new.id, new.email,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url',
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    case when exists (select 1 from profiles where role = 'admin') then 'pending' else 'admin' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ---------- ตารางหลัก ----------
create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#64748b',
  member_count int not null default 0,
  bonus_manual boolean not null default false,   -- ติ๊กให้โบนัสเอง (ใช้ในโหมด manual)
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists games (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- อันดับของแต่ละสีในแต่ละเกม (1-4, ว่าง = ยังไม่แข่ง)
create table if not exists game_results (
  game_id uuid not null references games on delete cascade,
  team_id uuid not null references teams on delete cascade,
  rank int not null check (rank between 1 and 99),
  updated_by uuid references profiles,
  primary key (game_id, team_id)
);

-- หัวข้อประเมินของขบวน (parade) และสแตนด์ (stand)
create table if not exists criteria (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('parade','stand')),
  name text not null,
  description text default '',
  max_score numeric not null default 5 check (max_score > 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- คะแนนของกรรมการแต่ละคน (1 กรรมการ x 1 สี x 1 หัวข้อ = 1 แถว)
create table if not exists scores (
  id uuid primary key default gen_random_uuid(),
  judge_id uuid not null references profiles on delete cascade,
  team_id uuid not null references teams on delete cascade,
  criterion_id uuid not null references criteria on delete cascade,
  score numeric not null check (score >= 0),
  updated_at timestamptz not null default now(),
  unique (judge_id, team_id, criterion_id)
);

-- สิทธิ์ของกรรมการ: 'parade' | 'stand' | 'game:<game_id>'
create table if not exists judge_access (
  judge_id uuid not null references profiles on delete cascade,
  scope text not null,
  primary key (judge_id, scope)
);

-- ตั้งค่ากลาง (มีแถวเดียว)
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  event_name text not null default 'กีฬาสี',
  sport_weight numeric not null default 60,
  parade_weight numeric not null default 20,
  stand_weight numeric not null default 20,
  rank_points jsonb not null default '{"1":15,"2":10,"3":5,"4":5}',
  bonus_points numeric not null default 3,
  bonus_mode text not null default 'auto' check (bonus_mode in ('auto','manual')), -- auto = ตามจำนวนสมาชิก
  trim_extremes boolean not null default false,  -- ตัดคะแนนสูงสุด/ต่ำสุด (ต้องมีกรรมการ >= 5 คน)
  locked boolean not null default false           -- ล็อกผล: กรรมการแก้ไม่ได้
);
insert into settings (id) values (1) on conflict do nothing;

-- ตรวจว่าคะแนนไม่เกินคะแนนเต็มของหัวข้อ
create or replace function check_score_max() returns trigger language plpgsql as $$
begin
  if new.score > (select max_score from criteria where id = new.criterion_id) then
    raise exception 'คะแนนเกินคะแนนเต็มของหัวข้อนี้';
  end if;
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists scores_check on scores;
create trigger scores_check before insert or update on scores
  for each row execute function check_score_max();

-- ---------- ฟังก์ชันช่วยตรวจสิทธิ์ ----------
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;

create or replace function is_judge() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('judge','admin')) $$;

create or replace function has_scope(s text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or (is_judge() and exists (
    select 1 from judge_access where judge_id = auth.uid() and scope = s)) $$;

create or replace function is_locked() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select locked from settings where id = 1), false) $$;

-- ผู้ใช้ที่ 'pending' ตั้งชื่อของตัวเองได้ (ให้แอดมินรู้ว่าเป็นใคร)
create or replace function set_my_name(n text) returns void
language sql security definer set search_path = public as $$
  update profiles set display_name = left(n, 80) where id = auth.uid() $$;

-- ---------- Row Level Security ----------
alter table profiles     enable row level security;
alter table teams        enable row level security;
alter table games        enable row level security;
alter table game_results enable row level security;
alter table criteria     enable row level security;
alter table scores       enable row level security;
alter table judge_access enable row level security;
alter table settings     enable row level security;

-- profiles: เห็นของตัวเอง / แอดมินเห็นและแก้ได้ทั้งหมด
create policy profiles_read  on profiles for select using (id = auth.uid() or is_admin());
create policy profiles_admin on profiles for update using (is_admin()) with check (is_admin());
create policy profiles_del   on profiles for delete using (is_admin());

-- ตารางข้อมูลอ้างอิง: กรรมการอ่านได้ แอดมินแก้ได้
do $$
declare t text;
begin
  foreach t in array array['teams','games','criteria','settings'] loop
    execute format('create policy %I_read on %I for select using (is_judge())', t, t);
    execute format('create policy %I_admin on %I for all using (is_admin()) with check (is_admin())', t, t);
  end loop;
end $$;

-- judge_access: เห็นของตัวเอง แอดมินจัดการได้
create policy access_read  on judge_access for select using (judge_id = auth.uid() or is_admin());
create policy access_admin on judge_access for all using (is_admin()) with check (is_admin());

-- scores: กรรมการเห็น/แก้เฉพาะของตัวเอง (ตามสิทธิ์ และเมื่อยังไม่ล็อก) แอดมินเห็นทั้งหมด
create policy scores_read on scores for select using (judge_id = auth.uid() or is_admin());
create policy scores_admin on scores for all using (is_admin()) with check (is_admin());
create policy scores_ins on scores for insert with check (
  judge_id = auth.uid() and not is_locked()
  and has_scope((select section from criteria where id = criterion_id)));
create policy scores_upd on scores for update
  using (judge_id = auth.uid() and not is_locked())
  with check (judge_id = auth.uid() and not is_locked()
  and has_scope((select section from criteria where id = criterion_id)));

-- game_results: กรรมการที่ได้สิทธิ์เกมนั้นกรอกอันดับได้
create policy gr_read  on game_results for select using (is_judge());
create policy gr_admin on game_results for all using (is_admin()) with check (is_admin());
create policy gr_write on game_results for all
  using (has_scope('game:' || game_id::text) and not is_locked())
  with check (has_scope('game:' || game_id::text) and not is_locked());

-- ---------- ข้อมูลเริ่มต้น (แอดมินแก้/ลบได้ในหลังบ้าน) ----------
insert into criteria (section, name, description, max_score, sort_order) values
 ('parade','ความสวยงาม','การแต่งกาย สีสัน องค์ประกอบ และความโดดเด่นของขบวน',5,1),
 ('parade','ความคิดสร้างสรรค์','แนวคิด การออกแบบ และความแปลกใหม่ของขบวน',5,2),
 ('parade','ความพร้อมเพรียง','การเดินขบวน ความเป็นระเบียบ และการประสานงานของสมาชิก',5,3),
 ('parade','ความสอดคล้องกับธีม','การนำเสนอขบวนให้สอดคล้องกับธีมที่กำหนด',5,4),
 ('stand','ความสวยงาม','สวยงาม',10,1),
 ('stand','ความสะอาด','พื้นที่สแตนด์สะอาด ไม่มีขยะ การจัดวางสิ่งของ อุปกรณ์ และสัมภาระเป็นระเบียบ',5,2),
 ('stand','ความเรียบร้อยหลังจบกิจกรรม','เก็บอุปกรณ์ ทำความสะอาด และคืนพื้นที่ให้อยู่ในสภาพเรียบร้อย',5,3);

insert into teams (name, color, sort_order) values
 ('สีแดง','#dc2626',1), ('สีน้ำเงิน','#2563eb',2), ('สีเขียว','#16a34a',3), ('สีเหลือง','#eab308',4);

-- ---------- สิทธิ์ระดับตาราง (โปรเจกต์ Supabase ใหม่ไม่ให้อัตโนมัติ) ----------
-- แถวข้อมูลยังถูกคุมด้วย RLS ด้านบน ให้เฉพาะผู้ที่ล็อกอินแล้ว (authenticated)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;

-- ===== Migration 2 (รวมไว้ให้ schema ครบในไฟล์เดียว) =====
alter table scores add column if not exists note text;
alter table teams  add column if not exists logo_url text;

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid references profiles on delete set null,
  action text not null,            -- INSERT | UPDATE | DELETE
  entity text not null,            -- score | game | settings
  team_name text,
  label text,                      -- หัวข้อ/เกมที่แก้
  old_value text,
  new_value text
);
create index if not exists audit_log_created_idx on audit_log (created_at desc);
alter table audit_log enable row level security;
drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select using (is_admin());   -- แอดมินอ่านได้อย่างเดียว ไม่มีใครแก้/ลบได้
grant select on audit_log to authenticated;

-- บันทึกการเพิ่ม/แก้/ลบ คะแนนขบวน-สแตนด์
create or replace function log_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare r scores; t text; c text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' and old.score = new.score and old.note is not distinct from new.note then return r; end if;
  select name into t from teams where id = r.team_id;
  select (case section when 'parade' then 'ขบวน' else 'สแตนด์' end) || ' · ' || name into c from criteria where id = r.criterion_id;
  insert into audit_log (actor_id, action, entity, team_name, label, old_value, new_value)
  values (auth.uid(), tg_op, 'score', t, c,
          case when tg_op <> 'INSERT' then old.score::text end,
          case when tg_op <> 'DELETE' then new.score::text end);
  return r;
end $$;
drop trigger if exists scores_audit on scores;
create trigger scores_audit after insert or update or delete on scores
  for each row execute function log_score();

-- บันทึกการแก้อันดับกีฬา
create or replace function log_game_result() returns trigger
language plpgsql security definer set search_path = public as $$
declare r game_results; t text; g text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' and old.rank = new.rank then return r; end if;
  select name into t from teams where id = r.team_id;
  select name into g from games where id = r.game_id;
  insert into audit_log (actor_id, action, entity, team_name, label, old_value, new_value)
  values (auth.uid(), tg_op, 'game', t, g,
          case when tg_op <> 'INSERT' then 'ที่ ' || old.rank end,
          case when tg_op <> 'DELETE' then 'ที่ ' || new.rank end);
  return r;
end $$;
drop trigger if exists game_results_audit on game_results;
create trigger game_results_audit after insert or update or delete on game_results
  for each row execute function log_game_result();

-- บันทึกการล็อกผล / แก้ตั้งค่า
create or replace function log_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.locked is distinct from new.locked then
    insert into audit_log (actor_id, action, entity, label, old_value, new_value)
    values (auth.uid(), 'UPDATE', 'settings', 'ล็อกผล', case when old.locked then 'ล็อก' else 'เปิด' end, case when new.locked then 'ล็อก' else 'เปิด' end);
  elsif to_jsonb(old) <> to_jsonb(new) then
    insert into audit_log (actor_id, action, entity, label) values (auth.uid(), 'UPDATE', 'settings', 'แก้ไขการตั้งค่า');
  end if;
  return new;
end $$;
drop trigger if exists settings_audit on settings;
create trigger settings_audit after update on settings
  for each row execute function log_settings();

-- ===== Migration 3 (ระบบสุ่มจับคู่) =====
create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games on delete cascade,
  round int not null,                 -- 1 = รอบแรก ... รอบสุดท้าย = ชิงชนะเลิศ
  slot int not null,
  team_a uuid references teams on delete set null,
  team_b uuid references teams on delete set null,
  winner uuid references teams on delete set null,
  unique (game_id, round, slot)
);
alter table matches enable row level security;

drop policy if exists matches_read  on matches;
drop policy if exists matches_admin on matches;
drop policy if exists matches_write on matches;
create policy matches_read  on matches for select using (is_judge());
create policy matches_admin on matches for all using (is_admin()) with check (is_admin());
create policy matches_write on matches for all
  using (has_scope('game:' || game_id::text) and not is_locked())
  with check (has_scope('game:' || game_id::text) and not is_locked());

grant select, insert, update, delete on matches to authenticated;

-- บันทึกประวัติ: การสุ่มใหม่ และการเปลี่ยนผู้ชนะ
create or replace function log_match() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text; t text;
begin
  select name into g from games where id = new.game_id;
  if tg_op = 'INSERT' then
    if new.round = 1 and new.slot = 0 then
      insert into audit_log (actor_id, action, entity, label, new_value)
      values (auth.uid(), 'INSERT', 'game', g, 'สุ่มจับคู่ใหม่');
    end if;
  elsif old.winner is distinct from new.winner then
    select name into t from teams where id = coalesce(new.winner, old.winner);
    insert into audit_log (actor_id, action, entity, team_name, label, old_value, new_value)
    values (auth.uid(), 'UPDATE', 'game', t, g || ' · ' || case when new.round = (select max(round) from matches where game_id = new.game_id) then 'ชิงชนะเลิศ' else 'รอบ ' || new.round end,
            (select name from teams where id = old.winner), (select name from teams where id = new.winner));
  end if;
  return new;
end $$;
drop trigger if exists matches_audit on matches;
create trigger matches_audit after insert or update on matches
  for each row execute function log_match();

-- ===== Migration 4 (ส่วนที่เพิ่ม/ลบได้เอง, จับคู่เอง, realtime) =====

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
-- =====================================================================
-- Migration 5: "โบนัส" เป็นส่วน (section) ชนิดหนึ่ง แอดมินสร้าง/แก้/ลบได้จากหน้าเกณฑ์การให้คะแนน
-- (ตั้งชื่อ, คะแนนที่ได้, วิธีให้: ใส่จำนวน/ติ๊กเลือก) สร้างกี่โบนัสก็ได้
-- รันซ้ำได้ ข้อมูลโบนัสเดิม (จำนวนสมาชิก/ติ๊ก) ถูกย้ายมาเป็นส่วน "โบนัส" ให้อัตโนมัติ
-- =====================================================================

alter table sections drop constraint if exists sections_kind_check;
alter table sections add constraint sections_kind_check check (kind in ('rank','criteria','bonus'));
alter table sections add column if not exists points numeric not null default 0;          -- คะแนนที่สีที่ได้โบนัสจะได้รับ
alter table sections add column if not exists bonus_mode text not null default 'count'
  check (bonus_mode in ('count','tick'));                                                   -- count = ใส่จำนวน สีมากสุดได้ · tick = ติ๊กเลือกเอง

create table if not exists bonus_values (
  section_id uuid not null references sections on delete cascade,
  team_id    uuid not null references teams on delete cascade,
  amount     numeric not null default 0,       -- ใช้เมื่อโหมด count
  ticked     boolean not null default false,   -- ใช้เมื่อโหมด tick
  updated_at timestamptz not null default now(),
  primary key (section_id, team_id)
);

alter table bonus_values enable row level security;
drop policy if exists bonus_read  on bonus_values;
drop policy if exists bonus_admin on bonus_values;
create policy bonus_read  on bonus_values for select using (is_judge());
create policy bonus_admin on bonus_values for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on bonus_values to authenticated;

-- ย้ายโบนัสเดิม (settings.bonus_* + teams.member_count/bonus_manual) มาเป็นส่วน "โบนัส" ครั้งเดียว
do $$
declare s settings%rowtype; sid uuid;
begin
  if not exists (select 1 from sections where kind = 'bonus')
     and exists (select 1 from teams where member_count > 0 or bonus_manual) then
    select * into s from settings where id = 1;
    insert into sections (name, kind, weight, rank_points, points, bonus_mode, sort_order)
    values ('โบนัส', 'bonus', 0, '{}', coalesce(s.bonus_points, 3),
            case when s.bonus_mode = 'manual' then 'tick' else 'count' end,
            coalesce((select max(sort_order) from sections), 0) + 1)
    returning id into sid;
    insert into bonus_values (section_id, team_id, amount, ticked)
    select sid, id, member_count, bonus_manual from teams;
  end if;
end $$;

-- Realtime
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table bonus_values';
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;

notify pgrst, 'reload schema';

-- ===== migration 6 =====
-- Migration 6: ให้แอดมินลบประวัติการแก้ไข (audit_log) ได้ — รันซ้ำได้
drop policy if exists audit_delete on audit_log;
create policy audit_delete on audit_log for delete using (is_admin());
grant delete on audit_log to authenticated;
grant select, insert, update, delete on scores, game_results, matches, bonus_values to authenticated;
notify pgrst, 'reload schema';

-- ===== migration 7 =====
-- Migration 7: ปรับคะแนนเอง (+/−) พร้อมเหตุผล — รันซ้ำได้
create table if not exists score_adjustments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams on delete cascade,
  section_id uuid references sections on delete set null,
  game_id uuid references games on delete set null,
  points numeric not null,
  reason text not null default '',
  created_by uuid references profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table score_adjustments enable row level security;
drop policy if exists adj_admin on score_adjustments;
create policy adj_admin on score_adjustments for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on score_adjustments to authenticated;

create or replace function log_adjust() returns trigger
language plpgsql security definer set search_path = public as $$
declare r score_adjustments; t text; l text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  select name into t from teams where id = r.team_id;
  select coalesce((select name from games where id = r.game_id), (select name from sections where id = r.section_id), 'ทั่วไป') || ' · ' || r.reason into l;
  insert into audit_log (actor_id, action, entity, team_name, label, old_value, new_value)
  values (auth.uid(), tg_op, 'adjust', t, l,
          case when tg_op <> 'INSERT' then old.points::text end,
          case when tg_op <> 'DELETE' then new.points::text end);
  return r;
end $$;
drop trigger if exists adjust_audit on score_adjustments;
create trigger adjust_audit after insert or update or delete on score_adjustments
  for each row execute function log_adjust();

do $$ begin
  begin execute 'alter publication supabase_realtime add table score_adjustments'; exception when others then null; end;
end $$;
notify pgrst, 'reload schema';

-- ===== migration 8 =====
-- Migration 8: เกมแบบ "เล่นพร้อมกันทุกสี" (กรอกอันดับ 1-4 ตรงๆ) — รันซ้ำได้
alter table games add column if not exists format text not null default 'bracket';
alter table games drop constraint if exists games_format_check;
alter table games add constraint games_format_check check (format in ('bracket','ranking'));
notify pgrst, 'reload schema';

-- ===== migration 9 =====
-- Migration 9: เกมที่แข่งหลายรอบ (เล่นพร้อมกันทุกสี) — คะแนนเกม = เฉลี่ยคะแนนอันดับของทุกรอบ — รันซ้ำได้
alter table games add column if not exists rounds int not null default 1;
alter table games drop constraint if exists games_rounds_check;
alter table games add constraint games_rounds_check check (rounds >= 1 and rounds <= 20);
alter table game_results add column if not exists points numeric;   -- ใช้เมื่อเกมมีหลายรอบ = คะแนนเฉลี่ย

create table if not exists game_round_ranks (
  game_id uuid not null references games on delete cascade,
  round int not null check (round >= 1),
  team_id uuid not null references teams on delete cascade,
  rank int not null check (rank between 1 and 99),
  updated_by uuid references profiles,
  primary key (game_id, round, team_id)
);
alter table game_round_ranks enable row level security;
drop policy if exists grr_read on game_round_ranks;
drop policy if exists grr_admin on game_round_ranks;
drop policy if exists grr_write on game_round_ranks;
create policy grr_read  on game_round_ranks for select using (is_judge());
create policy grr_admin on game_round_ranks for all using (is_admin()) with check (is_admin());
create policy grr_write on game_round_ranks for all
  using (can_game(game_id) and not is_locked())
  with check (can_game(game_id) and not is_locked());
grant select, insert, update, delete on game_round_ranks to authenticated;
do $$ begin
  begin execute 'alter publication supabase_realtime add table game_round_ranks'; exception when others then null; end;
end $$;
notify pgrst, 'reload schema';

-- ===== migration 10 =====
-- Migration 10: เกมแบบนับแต้ม (ใครแต้มมากสุดชนะ) — รันซ้ำได้
alter table games drop constraint if exists games_format_check;
alter table games add constraint games_format_check check (format in ('bracket','ranking','points'));

create table if not exists game_scores (
  game_id uuid not null references games on delete cascade,
  team_id uuid not null references teams on delete cascade,
  score numeric not null,
  updated_by uuid references profiles,
  primary key (game_id, team_id)
);
alter table game_scores enable row level security;
drop policy if exists gs_read on game_scores;
drop policy if exists gs_admin on game_scores;
drop policy if exists gs_write on game_scores;
create policy gs_read  on game_scores for select using (is_judge());
create policy gs_admin on game_scores for all using (is_admin()) with check (is_admin());
create policy gs_write on game_scores for all
  using (can_game(game_id) and not is_locked())
  with check (can_game(game_id) and not is_locked());
grant select, insert, update, delete on game_scores to authenticated;
do $$ begin
  begin execute 'alter publication supabase_realtime add table game_scores'; exception when others then null; end;
end $$;
notify pgrst, 'reload schema';
