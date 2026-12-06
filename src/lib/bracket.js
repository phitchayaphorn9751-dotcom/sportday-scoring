// ระบบจับคู่แบบแพ้คัดออก (single elimination) ต่อ 1 เกม — สุ่ม หรือ จับคู่เอง
// 4 สี: รอบ 1 (รองชนะเลิศ) 2 คู่ → รอบ 2 (ชิงชนะเลิศ)
// จำนวนสีที่ไม่ใช่ 2/4/8 จะมี "บาย" (ผ่านเข้ารอบถัดไปทันที) ไว้ที่ช่องแรกๆ ของรอบ 1 (is_bye)
//
// หลักคิด: ข้อมูลที่เป็นต้นทางมีแค่ (1) สีที่วางในรอบ 1 และ (2) ผู้ชนะที่กดเลือก
// ส่วนที่เหลือ (สีที่ขึ้นรอบถัดไป, บาย, ล้างผลที่ใช้ไม่ได้) คำนวณใหม่ด้วย normalize() เสมอ

/** สุ่มเลขจำนวนเต็ม 0..n-1 อย่างเที่ยงตรง (ไม่เอนเอียง) */
function randInt(n) {
  const x = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / n) * n
  do { crypto.getRandomValues(x) } while (x[0] >= limit)
  return x[0] % n
}

export function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export const roundCount = (n) => Math.max(1, Math.ceil(Math.log2(n)))

export function roundName(round, R) {
  if (round === R) return 'ชิงชนะเลิศ'
  if (round === R - 1) return 'รองชนะเลิศ'
  return `รอบ ${round}`
}

/** แผนผังเปล่า (ยังไม่ได้วางสี) สำหรับ n สี */
export function emptyBracket(gameId, n) {
  const R = roundCount(n)
  const size = 2 ** R
  const byes = size - n
  const list = []
  for (let r = 1; r <= R; r++) {
    for (let s = 0; s < size / 2 ** r; s++) {
      list.push({ id: crypto.randomUUID(), game_id: gameId, round: r, slot: s, team_a: null, team_b: null, winner: null, is_bye: r === 1 && s < byes })
    }
  }
  return list
}

/** คำนวณสถานะที่เหลือทั้งหมดใหม่จากสีในรอบ 1 + ผู้ชนะที่เลือกไว้ */
export function normalize(list) {
  const ms = list.map((m) => ({ ...m }))
  if (!ms.length) return ms
  const R = Math.max(...ms.map((m) => m.round))
  const get = (r, s) => ms.find((m) => m.round === r && m.slot === s)
  for (let r = 1; r <= R; r++) {
    for (const m of ms.filter((x) => x.round === r)) {
      if (r > 1) {
        m.team_a = get(r - 1, 2 * m.slot)?.winner || null
        m.team_b = get(r - 1, 2 * m.slot + 1)?.winner || null
      } else if (m.is_bye) {
        m.team_b = null
      }
      if (m.is_bye) m.winner = m.team_a || null // บาย: ผ่านเข้ารอบทันที
      else if (m.winner && m.winner !== m.team_a && m.winner !== m.team_b) m.winner = null
    }
  }
  return ms
}

/** วางสีลงช่องของรอบ 1 (จับคู่เอง) — ถ้าสีนั้นอยู่ช่องอื่นอยู่แล้วจะย้ายออกมา */
export function placeTeam(list, matchId, key, teamId) {
  const ms = list.map((m) => ({ ...m }))
  if (teamId) {
    for (const m of ms) {
      if (m.round !== 1) continue
      if (m.team_a === teamId) m.team_a = null
      if (m.team_b === teamId) m.team_b = null
    }
  }
  const target = ms.find((m) => m.id === matchId)
  if (!target || target.round !== 1 || (key === 'team_b' && target.is_bye)) return normalize(list)
  target[key] = teamId || null
  return normalize(ms)
}

/** สุ่มเติมเฉพาะช่องรอบ 1 ที่ยังว่าง ด้วยสีที่ยังไม่ได้ลง (สีที่ลงไว้แล้วไม่ถูกแตะ) */
export function fillRandom(list, teamIds) {
  const ms = list.map((m) => ({ ...m }))
  const r1 = ms.filter((m) => m.round === 1).sort((a, b) => a.slot - b.slot)
  const placed = new Set(r1.flatMap((m) => [m.team_a, m.team_b]).filter(Boolean))
  const pool = shuffle(teamIds.filter((id) => !placed.has(id)))
  for (const m of r1) {
    if (!m.team_a && pool.length) m.team_a = pool.pop()
    if (!m.is_bye && !m.team_b && pool.length) m.team_b = pool.pop()
  }
  return normalize(ms)
}

/** สุ่มจับคู่ใหม่ทั้งหมด */
export function buildBracket(gameId, teamIds) {
  return fillRandom(emptyBracket(gameId, teamIds.length), teamIds)
}

/** กำหนด/ยกเลิกผู้ชนะของคู่หนึ่ง (ต้องมีสีครบทั้งสองฝั่ง) */
export function applyWinner(list, matchId, teamId) {
  const ms = list.map((m) => ({ ...m }))
  const m = ms.find((x) => x.id === matchId)
  if (!m || m.is_bye || !m.team_a || !m.team_b) return normalize(list)
  if (teamId && teamId !== m.team_a && teamId !== m.team_b) return normalize(list)
  m.winner = teamId || null
  return normalize(ms)
}

/** แต้มรวมของทีมฝั่ง a/b ในคู่หนึ่ง (รวมทุกยก) */
export const matchTotals = (m) => {
  const st = m.sets || []
  return [st.reduce((n, x) => n + (Number(x[0]) || 0), 0), st.reduce((n, x) => n + (Number(x[1]) || 0), 0)]
}

/** อันดับที่ได้จากแผนผัง: ชนะเลิศ=1, แพ้ชิง=2, แพ้รอบรอง=3 และ 4 (เรียงตามแต้มที่ทำได้ในคู่รองฯ
 *  เท่ากันดูแต้มรวมทุกคู่ ถ้ายังเท่ากันอีกเป็นที่ 3 ร่วม), แพ้ก่อนหน้า=5 */
export function ranksFrom(list) {
  const out = new Map()
  if (!list.length) return out
  const R = Math.max(...list.map((m) => m.round))
  const semiLosers = [] // { team, pts } ผู้แพ้รอบรองชนะเลิศ
  for (const m of list) {
    if (!m.winner || !m.team_a || !m.team_b) continue // ยังไม่แข่ง หรือเป็นบาย
    const loser = m.winner === m.team_a ? m.team_b : m.team_a
    out.set(loser, m.round === R ? 2 : m.round === R - 1 ? 3 : 5)
    if (m.round === R) out.set(m.winner, 1)
    if (m.round === R - 1 && R > 1) {
      const [pa, pb] = matchTotals(m)
      semiLosers.push({ team: loser, pts: loser === m.team_a ? pa : pb })
    }
  }
  if (semiLosers.length === 2) {
    const total = (tid) => list.reduce((n, m) => {
      const [pa, pb] = matchTotals(m)
      return n + (m.team_a === tid ? pa : m.team_b === tid ? pb : 0)
    }, 0)
    const [x, y] = semiLosers
    let d = x.pts - y.pts
    if (d === 0) d = total(x.team) - total(y.team)
    if (d !== 0) { out.set(d > 0 ? x.team : y.team, 3); out.set(d > 0 ? y.team : x.team, 4) }
  }
  return out
}
