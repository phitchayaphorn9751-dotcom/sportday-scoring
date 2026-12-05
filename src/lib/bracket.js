// ระบบสุ่มจับคู่แบบแพ้คัดออก (single elimination) ต่อ 1 เกมกีฬา
// 4 สี: รอบ 1 (รองชนะเลิศ) 2 คู่ → รอบ 2 (ชิงชนะเลิศ)
// ถ้าจำนวนสีไม่ใช่ 2/4/8 จะมีสีที่ได้ "บาย" (ผ่านเข้ารอบถัดไปเลย)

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

/** ผลักผู้ชนะ/ทีมขึ้นรอบถัดไป (แก้ list ในที่) */
function propagate(list, R, m, team) {
  m.winner = team
  if (m.round >= R) return
  const nx = list.find((x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2))
  const key = m.slot % 2 === 0 ? 'team_a' : 'team_b'
  const old = nx[key]
  if (old === team) return
  nx[key] = team
  // ถ้าทีมเก่าที่เคยเข้ารอบถัดไปชนะไปแล้ว → ผลนั้นเป็นโมฆะ ต้องล้างต่อเนื่อง
  if (nx.winner && nx.winner === old) propagate(list, R, nx, null)
}

/** สร้างแผนผังใหม่จากรายชื่อสี (สุ่มลำดับ) คืนค่าเป็น rows พร้อม id สำหรับ insert */
export function buildBracket(gameId, teamIds) {
  const n = teamIds.length
  const R = roundCount(n)
  const size = 2 ** R
  const byes = size - n
  const t = shuffle(teamIds)
  const list = []
  for (let r = 1; r <= R; r++) {
    for (let s = 0; s < size / 2 ** r; s++) {
      list.push({ id: crypto.randomUUID(), game_id: gameId, round: r, slot: s, team_a: null, team_b: null, winner: null })
    }
  }
  const get = (r, s) => list.find((m) => m.round === r && m.slot === s)
  let i = 0
  for (let s = 0; s < size / 2; s++) {
    const m = get(1, s)
    m.team_a = t[i++]
    m.team_b = s < byes ? null : t[i++]
  }
  for (let s = 0; s < byes; s++) { const m = get(1, s); propagate(list, R, m, m.team_a) } // บายผ่านเข้ารอบทันที
  return list
}

/** กำหนด/ยกเลิกผู้ชนะของคู่หนึ่ง คืน list ใหม่ (ล้างผลที่ขึ้นกับคู่นี้ให้อัตโนมัติ) */
export function applyWinner(list, matchId, teamId) {
  const ms = list.map((m) => ({ ...m }))
  const R = Math.max(...ms.map((m) => m.round))
  propagate(ms, R, ms.find((m) => m.id === matchId), teamId)
  return ms
}

/** อันดับที่ได้จากแผนผัง: ชนะเลิศ=1, แพ้ชิง=2, แพ้รอบรอง=3 (ที่ 3-4 ร่วมกัน), แพ้ก่อนหน้า=5 */
export function ranksFrom(list) {
  const out = new Map()
  if (!list.length) return out
  const R = Math.max(...list.map((m) => m.round))
  for (const m of list) {
    if (!m.winner || !m.team_a || !m.team_b) continue // ยังไม่แข่ง หรือเป็นบาย
    const loser = m.winner === m.team_a ? m.team_b : m.team_a
    out.set(loser, m.round === R ? 2 : m.round === R - 1 ? 3 : 5)
    if (m.round === R) out.set(m.winner, 1)
  }
  return out
}
