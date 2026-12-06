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
