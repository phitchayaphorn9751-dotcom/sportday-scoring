-- Migration 6: ให้แอดมินลบประวัติการแก้ไข (audit_log) ได้ — รันซ้ำได้
drop policy if exists audit_delete on audit_log;
create policy audit_delete on audit_log for delete using (is_admin());
grant delete on audit_log to authenticated;
grant select, insert, update, delete on scores, game_results, matches, bonus_values to authenticated;
notify pgrst, 'reload schema';
