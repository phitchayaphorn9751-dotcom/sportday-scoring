-- Migration 11: แต่ละคู่แข่งหลายยก นับแต้มต่อยก ชนะเกินครึ่ง (เช่น 3 ยก ชนะ 2) จึงชนะคู่ — รันซ้ำได้
alter table matches add column if not exists sets jsonb not null default '[]';
alter table games add column if not exists best_of int not null default 3;
alter table games drop constraint if exists games_best_of_check;
alter table games add constraint games_best_of_check check (best_of >= 1 and best_of <= 9 and best_of % 2 = 1);
notify pgrst, 'reload schema';
