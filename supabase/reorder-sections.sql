-- เรียงลำดับส่วนใหม่: ขบวน → สแตนด์ → กีฬา (มีผลทุกหน้า: Dashboard, กรอกคะแนน, เกณฑ์, สรุปพิธีกร)
update sections set sort_order = 1 where name = 'ขบวน';
update sections set sort_order = 2 where name = 'สแตนด์';
update sections set sort_order = 3 where name = 'กีฬา';
notify pgrst, 'reload schema';
