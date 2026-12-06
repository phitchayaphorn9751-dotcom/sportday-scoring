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
