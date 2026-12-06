-- Migration 8: เกมแบบ "เล่นพร้อมกันทุกสี" (กรอกอันดับ 1-4 ตรงๆ) — รันซ้ำได้
alter table games add column if not exists format text not null default 'bracket';
alter table games drop constraint if exists games_format_check;
alter table games add constraint games_format_check check (format in ('bracket','ranking'));
notify pgrst, 'reload schema';
