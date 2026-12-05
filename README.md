# ระบบให้คะแนนกีฬาสี

React + Vite + Tailwind + Supabase (ฟอนต์ Inter + Kanit)

## เริ่มใช้งาน
1. สร้างโปรเจกต์ที่ supabase.com → **SQL Editor** → วางและรัน `supabase/schema.sql` ทั้งไฟล์
2. **Authentication → Providers → Google** เปิดใช้งาน (ใส่ Client ID/Secret จาก Google Cloud Console)
   และที่ **Authentication → URL Configuration** ใส่ Site URL / Redirect URL (เช่น `http://localhost:5173` และโดเมนจริง)
3. `cp .env.example .env` แล้วใส่ URL และ anon key (Settings → API)
4. `npm install && npm run dev`
5. **คนแรกที่ล็อกอินจะเป็นแอดมินอัตโนมัติ** → ให้เจ้าของระบบล็อกอินเป็นคนแรก
6. กรรมการล็อกอินด้วย Google ใดก็ได้ → ใส่ชื่อจริง → แอดมินอนุมัติและติ๊กสิทธิ์ที่แท็บ "กรรมการ"

## Deploy
Vercel: ตั้ง env 2 ตัวข้างบน แล้ว `npm run build` (output: `dist`)

## อัปเกรดฐานข้อมูลที่สร้างไว้แล้ว (รันใน SQL Editor ตามลำดับ ครั้งเดียว)
1. `supabase/migration-bonus.sql` (โบนัสติ๊กเลือก)
2. `supabase/migration-2.sql` (หมายเหตุ, โลโก้, ประวัติการแก้ไข)
3. `supabase/migration-3.sql` (แผนผังแข่ง/สุ่มจับคู่)
4. `supabase/migration-4.sql` (ส่วนที่เพิ่ม/ลบได้เอง, จับคู่เอง, realtime) — ย้ายข้อมูลเดิมให้อัตโนมัติ

ตั้งโปรเจกต์ใหม่: รัน `supabase/schema.sql` ไฟล์เดียวพอ (รวมทุก migration แล้ว)
