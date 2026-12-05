
-- ===== เพิ่มส่วน + เกม =====
insert into sections (name, kind, weight, sort_order)
select v.name, v.kind, v.weight, v.ord
from (values ('ขบวน','criteria',20,1), ('สแตนด์','criteria',20,2), ('กีฬา','rank',60,3)) as v(name,kind,weight,ord)
where not exists (select 1 from sections s where s.name = v.name);

update sections set weight = 60 where name = 'กีฬา';
update sections set weight = 20 where name in ('ขบวน','สแตนด์');

insert into games (name, sort_order, section_id)
select g.name, g.ord, (select id from sections where name = 'กีฬา' limit 1)
from (values ('Hyrox',1), ('แชร์บอล',2), ('วอลเล่ยักษ์',3), ('ชักเย่อ',4)) as g(name,ord)
where not exists (select 1 from games x where x.name = g.name);

notify pgrst, 'reload schema';
