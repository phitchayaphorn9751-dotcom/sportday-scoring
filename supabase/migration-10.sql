-- Migration 10: นับแต้มในแต่ละคู่ของแผนผังแพ้คัดออก (แต้มมากกว่าชนะ แล้วเข้ารอบต่อ) — รันซ้ำได้
alter table matches add column if not exists score_a numeric;
alter table matches add column if not exists score_b numeric;
notify pgrst, 'reload schema';
