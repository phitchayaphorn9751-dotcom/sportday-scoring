-- =====================================================================
-- Migration 2: หมายเหตุคะแนน, โลโก้สี, ประวัติการแก้ไข (Audit Log)
-- รันครั้งเดียวใน Supabase > SQL Editor (รันซ้ำได้ ไม่พัง)
-- =====================================================================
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
