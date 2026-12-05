/** จุดสี หรือโลโก้ของสี (ถ้าแอดมินใส่ลิงก์โลโก้ไว้) */
export function TeamDot({ team, size = 12 }) {
  if (team.logo_url) {
    return <img src={team.logo_url} alt="" referrerPolicy="no-referrer" style={{ width: size * 2, height: size * 2 }}
      className="rounded-full object-cover bg-slate-100 shrink-0" onError={(e) => { e.currentTarget.style.display = 'none' }} />
  }
  return <i className="inline-block rounded-full shrink-0" style={{ width: size, height: size, background: team.color }} />
}

/** สีตัวอักษรบนพื้นสีทีม (เข้ม/ขาว ตามความสว่างของสี) */
export function inkOn(hex) {
  const h = String(hex || '').replace('#', '')
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  if (!/^[0-9a-fA-F]{6}$/.test(f)) return '#fff'
  const n = parseInt(f, 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#0b0c15' : '#fff'
}

/** สีโปร่งจากสีทีม */
export function tint(hex, a) {
  const h = String(hex || '').replace('#', '')
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  if (!/^[0-9a-fA-F]{6}$/.test(f)) return `rgba(148,163,184,${a})`
  const n = parseInt(f, 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}
