// สูตรคำนวณคะแนนทั้งหมด (ทำงานฝั่งหน้าเว็บ แอดมินเท่านั้นที่ดึงคะแนนครบทุกคนได้)

const sum = (a) => a.reduce((s, x) => s + x, 0)

/** เฉลี่ยคะแนนของกรรมการหลายคนต่อ 1 หัวข้อ (ตัดสูงสุด/ต่ำสุดถ้าเปิดและมี >= 5 คน) */
export function averageScore(values, trim) {
  let v = [...values].sort((a, b) => a - b)
  if (trim && v.length >= 5) v = v.slice(1, -1)
  return v.length ? sum(v) / v.length : 0
}

/** คะแนนส่วนขบวน/สแตนด์ของ 1 สี → ปรับเป็นสัดส่วนตามน้ำหนัก (เช่น 20%) */
function sectionScore(teamId, section, criteria, scores, settings) {
  const cs = criteria.filter((c) => c.section === section)
  const max = sum(cs.map((c) => Number(c.max_score)))
  let raw = 0
  for (const c of cs) {
    const vals = scores
      .filter((s) => s.team_id === teamId && s.criterion_id === c.id)
      .map((s) => Number(s.score))
    raw += averageScore(vals, settings.trim_extremes)
  }
  const weight = Number(settings[`${section}_weight`])
  return { raw, max, pct: max ? (raw / max) * weight : 0 }
}

export function computeStandings({ teams, games, results, criteria, scores, settings }) {
  if (!settings) return []
  const rp = settings.rank_points || {}
  const sportMax = games.length * Number(rp['1'] || 0)
  const maxMembers = Math.max(0, ...teams.map((t) => Number(t.member_count)))

  const rows = teams.map((t) => {
    const sportRaw = sum(
      results.filter((r) => r.team_id === t.id).map((r) => Number(rp[String(r.rank)] || 0)),
    )
    const sport = sportMax ? (sportRaw / sportMax) * Number(settings.sport_weight) : 0
    const parade = sectionScore(t.id, 'parade', criteria, scores, settings)
    const stand = sectionScore(t.id, 'stand', criteria, scores, settings)
    const gets = settings.bonus_mode === 'manual'
      ? Boolean(t.bonus_manual)
      : maxMembers > 0 && Number(t.member_count) === maxMembers
    const bonus = gets ? Number(settings.bonus_points) : 0
    const total = sport + parade.pct + stand.pct + bonus
    return { team: t, sportRaw, sportMax, sport, parade, stand, bonus, total }
  })

  const sorted = [...rows].sort((a, b) => b.total - a.total)
  sorted.forEach((r, i) => {
    r.rank = i > 0 && Math.abs(sorted[i - 1].total - r.total) < 1e-9 ? sorted[i - 1].rank : i + 1
  })
  return sorted
}

export const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
