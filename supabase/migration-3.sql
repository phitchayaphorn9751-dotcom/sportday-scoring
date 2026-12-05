-- =====================================================================
-- Migration 3: ระบบสุ่มจับคู่ / แผนผังการแข่งขันต่อเกม (รันซ้ำได้ ไม่พัง)
-- =====================================================================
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
