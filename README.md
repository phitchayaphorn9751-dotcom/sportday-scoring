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
