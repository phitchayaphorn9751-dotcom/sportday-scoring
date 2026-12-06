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

/** เกมเล่นพร้อมกันหลายรอบ → คะแนนเกม = เฉลี่ยคะแนนอันดับของทุกรอบ */
export const isMultiRound = (g) => g?.format === 'ranking' && Number(g.rounds) > 1

function rankPart(team, sec, games, results) {
  const rp = sec.rank_points || {}
  const gs = games.filter((g) => g.section_id === sec.id)
  const ids = new Set(gs.map((g) => g.id))
  const max = gs.length * Number(rp['1'] || 0)
  const multi = new Set(gs.filter(isMultiRound).map((g) => g.id))
  const raw = sum(results.filter((r) => r.team_id === team.id && ids.has(r.game_id)).map((r) => (multi.has(r.game_id) && r.points != null ? Number(r.points) : Number(rp[String(r.rank)] || 0))))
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

/** สีที่ได้รับโบนัสของส่วนชนิดโบนัส: โหมด tick = ที่ติ๊ก · โหมด count = สีที่มีจำนวนมากสุด (>0, เสมอได้ทั้งคู่) */
export function bonusWinners(sec, teams, bonusValues) {
  const mine = (bonusValues || []).filter((r) => r.section_id === sec.id)
  const val = (t) => mine.find((r) => r.team_id === t.id)
  if (sec.bonus_mode === 'tick') return teams.filter((t) => Boolean(val(t)?.ticked))
  const amount = (t) => Number(val(t)?.amount || 0)
  const max = Math.max(0, ...teams.map(amount))
  return max > 0 ? teams.filter((t) => amount(t) === max) : []
}

export function computeStandings({ teams, sections, games, results, criteria, scores, settings, bonusValues = [], adjustments = [] }) {
  if (!settings) return []
  const scored = sections.filter((x) => x.kind !== 'bonus')
  const bonusSecs = sections.filter((x) => x.kind === 'bonus')
  const winnersOf = new Map(bonusSecs.map((sec) => [sec.id, new Set(bonusWinners(sec, teams, bonusValues).map((t) => t.id))]))

  const rows = teams.map((t) => {
    const parts = scored.map((sec) => ({
      section: sec,
      ...(sec.kind === 'rank' ? rankPart(t, sec, games, results) : criteriaPart(t, sec, criteria, scores, settings.trim_extremes)),
    }))
    const bonuses = bonusSecs.map((sec) => {
      const got = winnersOf.get(sec.id).has(t.id)
      return { section: sec, got, pct: got ? Number(sec.points) : 0 }
    })
    const bonus = sum(bonuses.map((x) => x.pct))
    const adjs = adjustments.filter((a) => a.team_id === t.id)
    const adj = sum(adjs.map((a) => Number(a.points)))
    const total = sum(parts.map((p) => p.pct)) + bonus + adj
    return { team: t, parts, bonuses, bonus, adjs, adj, total }
  })

  const sorted = [...rows].sort((a, b) => b.total - a.total)
  sorted.forEach((r, i) => {
    r.rank = i > 0 && Math.abs(sorted[i - 1].total - r.total) < 1e-9 ? sorted[i - 1].rank : i + 1
  })
  return sorted
}

export const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
