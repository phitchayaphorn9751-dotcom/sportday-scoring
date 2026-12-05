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
