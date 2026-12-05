-- รันครั้งเดียวในฐานข้อมูลที่สร้างไว้แล้ว (สำหรับโบนัสแบบติ๊กเลือก)
alter table teams    add column if not exists bonus_manual boolean not null default false;
alter table settings add column if not exists bonus_mode text not null default 'auto'
  check (bonus_mode in ('auto','manual'));
