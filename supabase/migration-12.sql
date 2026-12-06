-- Migration 12: จำนวนยกต่อคู่เป็นเลขใดก็ได้ 1-9 (ตัดสินด้วยคะแนนรวมทุกยก) — รันซ้ำได้
alter table games drop constraint if exists games_best_of_check;
alter table games add constraint games_best_of_check check (best_of >= 1 and best_of <= 9);
notify pgrst, 'reload schema';
