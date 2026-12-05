// สูตรคำนวณคะแนนทั้งหมด (ทำงานฝั่งหน้าเว็บ แอดมินเท่านั้นที่ดึงคะแนนครบทุกคนได้)
// แต่ละ "ส่วน" (section) มีสัดส่วน % ของตัวเอง:
//   kind = rank     → รวมคะแนนจากอันดับในทุกเกมของส่วนนั้น ÷ (จำนวนเกม × คะแนนที่ 1) × สัดส่วน
//   kind = criteria → เฉลี่ยคะแนนกรรมการต่อหัวข้อ รวมกัน ÷ คะแนนเต็ม × สัดส่วน

const sum = (a) => a.reduce((s, x) => s + x, 0)

/** เฉลี่ยคะแนนของกรรมการหลายคนต่อ 1 หัวข้อ (ตัดสูงสุด/ต่ำสุดถ้าเปิดและมี >= 5 คน) */
export function averageScore(values, trim) {
  let v = [...values].sort((a, b) => a - b)
  if (trim && v.length >= 5) v = v.slice(1, -1)
  return v.length ? sum(v) / v.length : 0
}

function rankPart(team, sec, games, results) {
  const rp = sec.rank_points || {}
  const gs = games.filter((g) => g.section_id === sec.id)
  const ids = new Set(gs.map((g) => g.id))
  const max = gs.length * Number(rp['1'] || 0)
  const raw = sum(results.filter((r) => r.team_id === team.id && ids.has(r.game_id)).map((r) => Number(rp[String(r.rank)] || 0)))
  return { raw, max, pct: max ? (raw / max) * Number(sec.weight) : 0 }
}

function criteriaPart(team, sec, criteria, scores, trim) {
  const cs = criteria.filter((c) => c.section_id === sec.id)
  const max = sum(cs.map((c) => Number(c.max_score)))
  let raw = 0
  for (const c of cs) {
    const vals = scores.filter((s) => s.team_id === team.id && s.criterion_id === c.id).map((s) => Number(s.score))
    raw += averageScore(vals, trim)
  }
  return { raw, max, pct: max ? (raw / max) * Number(sec.weight) : 0 }
}

export function computeStandings({ teams, sections, games, results, criteria, scores, settings }) {
  if (!settings) return []
  const maxMembers = Math.max(0, ...teams.map((t) => Number(t.member_count)))

  const rows = teams.map((t) => {
    const parts = sections.map((sec) => ({
      section: sec,
      ...(sec.kind === 'rank' ? rankPart(t, sec, games, results) : criteriaPart(t, sec, criteria, scores, settings.trim_extremes)),
    }))
    const gets = settings.bonus_mode === 'manual'
      ? Boolean(t.bonus_manual)
      : maxMembers > 0 && Number(t.member_count) === maxMembers
    const bonus = gets ? Number(settings.bonus_points) : 0
    const total = sum(parts.map((p) => p.pct)) + bonus
    return { team: t, parts, bonus, total }
  })

  const sorted = [...rows].sort((a, b) => b.total - a.total)
  sorted.forEach((r, i) => {
    r.rank = i > 0 && Math.abs(sorted[i - 1].total - r.total) < 1e-9 ? sorted[i - 1].rank : i + 1
  })
  return sorted
}

export const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
