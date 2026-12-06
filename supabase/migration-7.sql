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
