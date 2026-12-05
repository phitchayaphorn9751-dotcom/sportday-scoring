/** จุดสี หรือโลโก้ของสี (ถ้าแอดมินใส่ลิงก์โลโก้ไว้) */
export function TeamDot({ team, size = 12 }) {
  if (team.logo_url) {
    return <img src={team.logo_url} alt="" referrerPolicy="no-referrer" style={{ width: size * 2, height: size * 2 }}
      className="rounded-full object-cover bg-slate-100 shrink-0" onError={(e) => { e.currentTarget.style.display = 'none' }} />
  }
  return <i className="inline-block rounded-full shrink-0" style={{ width: size, height: size, background: team.color }} />
}
