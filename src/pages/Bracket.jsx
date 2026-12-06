import { useEffect, useMemo, useState } from 'react'
import { supabase, useRows, useRealtime, fail, notify, confirmBox, adjustBox } from '../lib/supabase'
import { TeamDot } from '../Team.jsx'
import { buildBracket, emptyBracket, fillRandom, placeTeam, applyWinner, ranksFrom, roundName, matchTotals } from '../lib/bracket.js'

/* ปรับคะแนนเอง (+/−) ของสีในเกมนี้ ผ่านป๊อปอัป (แอดมินเท่านั้น) */
function useAdjust(game, canDraw) {
  const adjs = useRows('score_adjustments', 'created_at')
  useRealtime(['score_adjustments'], () => adjs.reload())
  const adjOf = (tid) => (canDraw ? adjs.rows.filter((a) => a.game_id === game.id && a.team_id === tid) : [])
  const adjust = async (t) => {
    const cur = adjOf(t.id)
    const r = await adjustBox(`${t.name} · ${game.name}`, cur)
    if (!r) return
    if (r.del) {
      if (!(await confirmBox('ลบรายการปรับคะแนนนี้?', 'ลบ'))) return
      if (fail((await supabase.from('score_adjustments').delete().eq('id', r.del)).error)) return
      notify('ลบการปรับคะแนนแล้ว'); adjs.reload(); return
    }
    const { error } = await supabase.from('score_adjustments').insert({ team_id: t.id, game_id: game.id, section_id: game.section_id, points: r.points, reason: r.reason })
    if (fail(error)) return
    notify(`ปรับคะแนน ${t.name} ${r.points > 0 ? '+' : ''}${r.points} แล้ว`)
    adjs.reload()
  }
  return { adjOf, adjust }
}

/* ---------- เกมเล่นพร้อมกันทุกสี: เลือกสีที่ได้อันดับ 1-4 ตรงๆ (หลายรอบ → คะแนนเกมเฉลี่ยตามจำนวนรอบ) ---------- */
function RankEntry({ game, index = 0, teams, results, reloadResults, userId, canDraw, disabled }) {
  const { adjOf, adjust } = useAdjust(game, canDraw)
  const sections = useRows('sections', 'sort_order')
  const rr = useRows('game_round_ranks', 'round')
  useRealtime(['game_round_ranks'], () => rr.reload())
  const N = Math.max(1, Number(game.rounds) || 1)
  const multi = N > 1
  const mine = results.filter((r) => r.game_id === game.id)
  const myRounds = rr.rows.filter((r) => r.game_id === game.id)
  const places = Math.min(4, teams.length)
  const rp = sections.rows.find((x) => x.id === game.section_id)?.rank_points || {}
  const pts = (rank) => Number(rp[String(rank)] || 0)
  const at = (round, n) => (multi ? myRounds.find((r) => r.round === round && r.rank === n) : mine.find((r) => r.rank === n))?.team_id || ''
  const done = teams.length > 0 && teams.every((t) => mine.some((r) => r.team_id === t.id))
  const MED = ['🥇', '🥈', '🥉', '🏅']
  const nameOf = (id) => teams.find((t) => t.id === id)?.name

  // รวมทุกรอบ → ถ้ากรอกครบทุกรอบทุกสี เขียนอันดับสุดท้าย + คะแนนเฉลี่ยลงผลเกม ไม่ครบ = ยังไม่นับ
  const sync = async () => {
    const { data, error } = await supabase.from('game_round_ranks').select('*').eq('game_id', game.id)
    if (fail(error)) return false
    const per = new Map(teams.map((t) => [t.id, []]))
    data.forEach((r) => per.get(r.team_id)?.push(r))
    const full = teams.length > 0 && [...per.values()].every((l) => new Set(l.map((x) => x.round)).size >= N && l.filter((x) => x.round <= N).length === N)
    if (!full) return !fail((await supabase.from('game_results').delete().eq('game_id', game.id)).error)
    const avg = new Map([...per].map(([id, l]) => [id, l.filter((x) => x.round <= N).reduce((a, x) => a + pts(x.rank), 0) / N]))
    const rows = teams.map((t) => ({ game_id: game.id, team_id: t.id, rank: 1 + teams.filter((o) => avg.get(o.id) > avg.get(t.id) + 1e-9).length, points: avg.get(t.id), updated_by: userId }))
    return !fail((await supabase.from('game_results').upsert(rows)).error)
  }

  const pick = async (round, n, teamId) => {
    if (at(round, n) === teamId) return
    if (!multi) {
      let q = await supabase.from('game_results').delete().eq('game_id', game.id).eq('rank', n)
      if (fail(q.error)) return
      if (teamId) {
        q = await supabase.from('game_results').delete().eq('game_id', game.id).eq('team_id', teamId)
        if (fail(q.error)) return
        q = await supabase.from('game_results').insert({ game_id: game.id, team_id: teamId, rank: n, updated_by: userId })
        if (fail(q.error)) return
        notify(`${game.name}: ${nameOf(teamId)} ได้อันดับ ${n} แล้ว`)
      } else notify(`ล้างอันดับ ${n} ของ ${game.name} แล้ว`)
      reloadResults(); return
    }
    let q = await supabase.from('game_round_ranks').delete().eq('game_id', game.id).eq('round', round).eq('rank', n)
    if (fail(q.error)) return
    if (teamId) {
      q = await supabase.from('game_round_ranks').delete().eq('game_id', game.id).eq('round', round).eq('team_id', teamId)
      if (fail(q.error)) return
      q = await supabase.from('game_round_ranks').insert({ game_id: game.id, round, team_id: teamId, rank: n, updated_by: userId })
      if (fail(q.error)) return
      notify(`${game.name} รอบ ${round}: ${nameOf(teamId)} ได้อันดับ ${n} แล้ว`)
    } else notify(`ล้างอันดับ ${n} รอบ ${round} ของ ${game.name} แล้ว`)
    await sync(); rr.reload(); reloadResults()
  }
  const clearAll = async () => {
    if (!(await confirmBox(`ล้างอันดับทั้งหมดของ "${game.name}"${multi ? ' (ทุกรอบ)' : ''}?`, 'ล้าง'))) return
    if (fail((await supabase.from('game_results').delete().eq('game_id', game.id)).error)) return
    if (fail((await supabase.from('game_round_ranks').delete().eq('game_id', game.id)).error)) return
    notify(`ล้างอันดับ ${game.name} แล้ว`); rr.reload(); reloadResults()
  }

  const Block = ({ round }) => (
    <div className="space-y-2.5">
      {multi && <div className="label">รอบที่ {round} / {N}</div>}
      {Array.from({ length: places }, (_, i) => i + 1).map((n) => {
        const t = teams.find((x) => x.id === at(round, n))
        return (
          <div key={n} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${t ? '' : 'border border-dashed border-slate-200'}`}
            style={t ? { background: `${t.color}38`, borderLeft: `5px solid ${t.color}` } : undefined}>
            <span className="text-2xl w-9 text-center">{MED[n - 1]}</span>
            <span className="font-bold w-14">อันดับ {n}</span>
            <select className="input flex-1 min-w-0" value={at(round, n)} disabled={disabled} onChange={(e) => pick(round, n, e.target.value)}>
              <option value="">— ยังไม่เลือก —</option>
              {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            {!multi && t && adjOf(t.id).length > 0 && (() => { const sum = adjOf(t.id).reduce((a, x) => a + Number(x.points), 0); return <span className={`pill ${sum >= 0 ? 'pill-green' : 'pill-red'}`}>{sum > 0 ? '+' : ''}{sum}</span> })()}
            {!multi && t && canDraw && <button type="button" className="btn-light !py-1 !px-2.5 text-xs" onClick={() => adjust(t)}>± ปรับคะแนน</button>}
          </div>
        )
      })}
    </div>
  )

  const roundsDone = multi ? Array.from({ length: N }, (_, i) => i + 1).filter((r) => teams.every((t) => myRounds.some((x) => x.round === r && x.team_id === t.id))).length : 0
  const started = mine.length > 0 || myRounds.length > 0
  return (
    <div id={`game-${game.id}`} className="rounded-3xl border-2 border-slate-200 bg-white overflow-hidden shadow-sm scroll-mt-4">
      <div className="flex items-center gap-3 flex-wrap bg-orange-50 border-b-2 border-orange-100 px-5 py-4">
        <span className="w-9 h-9 shrink-0 rounded-full bg-orange-500 text-white font-extrabold grid place-items-center shadow-md shadow-orange-500/30">{index + 1}</span>
        <div className="font-extrabold text-xl">{game.name}</div>
        <span className={`pill ${done ? 'pill-green' : started ? 'pill-orange' : 'pill-slate'}`}>{done ? '✓ จบแล้ว' : started ? (multi ? `กรอกแล้ว ${roundsDone}/${N} รอบ` : 'กำลังกรอก') : 'ยังไม่มีผล'}</span>
        <span className="pill pill-slate">เล่นพร้อมกันทุกสี{multi ? ` · ${N} รอบ` : ''}</span>
        {started && !disabled && <button className="btn-danger ml-auto" onClick={clearAll}>ล้าง</button>}
      </div>
      <div className="p-5 space-y-5">
        <p className="text-sm text-slate-500">
          เลือกสีที่ได้แต่ละอันดับ (เลือกสีที่อยู่อันดับอื่นแล้วจะย้ายมาให้)
          {multi && ` · คะแนนเกม = เฉลี่ยคะแนนอันดับของ ${N} รอบ (นับเมื่อกรอกครบทุกรอบ)`}
        </p>
        {Array.from({ length: N }, (_, i) => <div key={i}>{Block({ round: i + 1 })}</div>)}
        {multi && done && (
          <div className="rounded-2xl border border-slate-200 p-4">
            <div className="label mb-2">สรุปเกมนี้ (เฉลี่ย {N} รอบ)</div>
            <div className="space-y-2">
              {[...mine].sort((a, b) => a.rank - b.rank).map((r) => {
                const t = teams.find((x) => x.id === r.team_id)
                if (!t) return null
                const sum = adjOf(t.id).reduce((a, x) => a + Number(x.points), 0)
                return (
                  <div key={r.team_id} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: `${t.color}38`, borderLeft: `5px solid ${t.color}` }}>
                    <span className="text-2xl w-9 text-center">{MED[Math.min(r.rank, 4) - 1]}</span>
                    <span className="font-bold flex-1">{t.name}</span>
                    <span className="font-extrabold tabular-nums">เฉลี่ย {Math.round(Number(r.points) * 100) / 100} แต้ม</span>
                    {sum !== 0 && <span className={`pill ${sum >= 0 ? 'pill-green' : 'pill-red'}`}>{sum > 0 ? '+' : ''}{sum}</span>}
                    {canDraw && <button type="button" className="btn-light !py-1 !px-2.5 text-xs" onClick={() => adjust(t)}>± ปรับคะแนน</button>}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- แผนผังแข่ง: สุ่มจับคู่ / จับคู่เอง / กดเลือกผู้ชนะ ---------- */
export function Bracket({ game, index = 0, teams, matches, reloadMatches, reloadResults, userId, canDraw, disabled }) {
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const { adjOf, adjust } = useAdjust(game, canDraw)
  const sections = useRows('sections', 'sort_order')
  const rp = sections.rows.find((x) => x.id === game.section_id)?.rank_points || {}
  const ms = useMemo(() => matches.filter((m) => m.game_id === game.id).sort((a, b) => a.round - b.round || a.slot - b.slot), [matches, game.id])
  const R = ms.length ? Math.max(...ms.map((m) => m.round)) : 0
  const teamOf = (id) => teams.find((t) => t.id === id)
  const ranks = useMemo(() => ranksFrom(ms), [ms])
  const teamIds = teams.map((t) => t.id)
  const slotCount = ms.filter((m) => m.round === 1).reduce((n, m) => n + (m.is_bye ? 1 : 2), 0)

  // เขียนอันดับที่ได้จากแผนผังลงตารางผลกีฬา (แผนผังเป็นต้นทางของเกมนี้)
  const syncRanks = async (list) => {
    const r = ranksFrom(list)
    if (r.size) {
      const rows = [...r].map(([team_id, rank]) => ({ game_id: game.id, team_id, rank, updated_by: userId }))
      if (fail((await supabase.from('game_results').upsert(rows)).error)) return false
    }
    let q = supabase.from('game_results').delete().eq('game_id', game.id)
    if (r.size) q = q.not('team_id', 'in', `(${[...r.keys()].join(',')})`)
    return !fail((await q).error)
  }

  // บันทึกเฉพาะแถวที่เปลี่ยน + ซิงค์อันดับ
  const persist = async (next) => {
    // คู่ที่ทีมเปลี่ยนไป → แต้มเดิมใช้ไม่ได้แล้ว
    next.forEach((n) => {
      const o = ms.find((x) => x.id === n.id)
      if (o && (o.team_a !== n.team_a || o.team_b !== n.team_b)) { n.sets = [] }
    })
    const changed = next.filter((n) => {
      const o = ms.find((x) => x.id === n.id)
      return !o || o.winner !== n.winner || o.team_a !== n.team_a || o.team_b !== n.team_b || JSON.stringify(o.sets || []) !== JSON.stringify(n.sets || [])
    })
    if (changed.length && fail((await supabase.from('matches').upsert(changed)).error)) return false
    return syncRanks(next)
  }

  const run = async (fn, okMsg) => {
    setBusy(true)
    try { const ok = await fn(); if (ok !== false && okMsg) notify(okMsg) }
    finally { setBusy(false); reloadMatches(); reloadResults() }
  }

  const replaceAll = async (fresh) => {
    if (fail((await supabase.from('matches').delete().eq('game_id', game.id)).error)) return false
    if (fail((await supabase.from('matches').insert(fresh)).error)) return false
    return syncRanks(fresh)
  }

  const drawAll = async () => {
    if (teams.length < 2) return notify('ต้องมีอย่างน้อย 2 สีถึงจะจับคู่ได้', 'err')
    if (ms.length && !(await confirmBox(`สุ่มใหม่จะล้างแผนผังและอันดับของ "${game.name}" ต้องการสุ่มใหม่หรือไม่?`))) return
    run(() => replaceAll(buildBracket(game.id, teamIds)), `สุ่มจับคู่ "${game.name}" ใหม่ทั้งหมดแล้ว`)
  }
  const drawEmpty = async () => {
    if (teams.length < 2) return notify('ต้องมีอย่างน้อย 2 สีถึงจะจับคู่ได้', 'err')
    if (ms.length && !(await confirmBox(`ล้างแผนผังและอันดับของ "${game.name}" เพื่อจับคู่เองใหม่หรือไม่?`))) return
    run(async () => { const ok = await replaceAll(emptyBracket(game.id, teams.length)); if (ok) setEditing(true); return ok },
      'สร้างแผนผังเปล่าแล้ว เลือกสีใส่แต่ละช่องได้เลย')
  }
  const fillEmpty = () => run(() => persist(fillRandom(ms, teamIds)), 'สุ่มเติมเฉพาะช่องที่ว่างแล้ว')
  const clear = async () => {
    if (!(await confirmBox(`ล้างแผนผังและอันดับของ "${game.name}" ?`))) return
    run(async () => {
      if (fail((await supabase.from('matches').delete().eq('game_id', game.id)).error)) return false
      setEditing(false)
      return !fail((await supabase.from('game_results').delete().eq('game_id', game.id)).error)
    }, `ล้างแผนผัง "${game.name}" แล้ว`)
  }
  const place = (m, key, teamId) => run(() => persist(placeTeam(ms, m.id, key, teamId || null)),
    teamId ? `วาง ${teamOf(teamId)?.name} ลงในช่องแล้ว` : 'เอาสีออกจากช่องแล้ว')
  const pick = (m, teamId) => {
    if (disabled || busy || m.is_bye || !m.team_a || !m.team_b) return
    const cancel = m.winner === teamId
    run(() => persist(applyWinner(ms, m.id, cancel ? null : teamId)), cancel ? 'ยกเลิกผลคู่นี้แล้ว' : `${teamOf(teamId)?.name} ชนะ`)
  }

  // แต่ละคู่แข่งหลายยก (best_of) นับแต้มต่อยกด้วย + / − แล้วรวมแต้มทุกยก ใครรวมมากกว่าชนะ แล้วกด "จบเกม" เพื่อสรุปผู้ชนะ
  const bestOf = Math.max(1, Number(game.best_of) || 1)
  const [pend, setPend] = useState({})
  const setsOf = (m) => pend[m.id] ?? m.sets ?? []
  const tally = (m) => {
    const st = setsOf(m)
    return { a: st.reduce((n, x) => n + (x[0] || 0), 0), b: st.reduce((n, x) => n + (x[1] || 0), 0) }
  }
  const bump = async (m, key, i, delta) => {
    if (disabled || m.is_bye || !m.team_a || !m.team_b) return
    const arr = setsOf(m).map((x) => [...x])
    while (arr.length <= i) arr.push([0, 0])
    const idx = key === 'team_a' ? 0 : 1
    const before = arr[i][idx]
    arr[i][idx] = Math.max(0, before + delta)
    if (arr[i][idx] === before) return
    // คู่ที่จบแล้วแต่กดแต้มผิด → แก้แต้มได้เลย ผู้ชนะคำนวณใหม่ตามคะแนนรวม (เสมอ = ยกเลิกผลคู่นี้)
    if (m.winner) {
      const ta = arr.reduce((n, x) => n + (x[0] || 0), 0), tb = arr.reduce((n, x) => n + (x[1] || 0), 0)
      const newW = ta === tb ? null : ta > tb ? m.team_a : m.team_b
      if (newW !== m.winner) {
        const nx = ms.find((x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2))
        const affected = nx && (nx.winner || (nx.sets || []).some((x) => (x[0] || 0) + (x[1] || 0) > 0))
        const msg = newW ? `แต้มใหม่ทำให้ผู้ชนะเปลี่ยนเป็น ${teamOf(newW)?.name}` : 'แต้มรวมเสมอกัน ผลของคู่นี้จะถูกยกเลิก'
        if (affected && !(await confirmBox(`${msg}\nผลของรอบถัดไปที่เกี่ยวข้องจะถูกล้าง ต้องการแก้ไขหรือไม่?`, 'แก้ไข'))) return
        setPend((x) => ({ ...x, [m.id]: arr }))
        await run(() => persist(applyWinner(ms.map((x) => (x.id === m.id ? { ...x, sets: arr } : x)), m.id, newW)), newW ? `${msg} (${ta} - ${tb})` : `แต้มรวมเสมอกัน ${ta} - ${tb} ยกเลิกผลคู่นี้แล้ว กด "จบเกม" ใหม่เมื่อมีผู้ชนะ`)
        setPend((x) => { const n = { ...x }; delete n[m.id]; return n })
        return
      }
    }
    setPend((x) => ({ ...x, [m.id]: arr }))
    const { error } = await supabase.from('matches').update({ sets: arr }).eq('id', m.id)
    if (fail(error)) { setPend((x) => { const n = { ...x }; delete n[m.id]; return n }); return }
    await reloadMatches()
    setPend((x) => { if (JSON.stringify(x[m.id]) !== JSON.stringify(arr)) return x; const n = { ...x }; delete n[m.id]; return n })
  }
  const finish = (m) => {
    if (disabled || busy || m.is_bye || m.winner || !m.team_a || !m.team_b) return
    const t = tally(m)
    if (t.a === t.b) return notify(`คะแนนรวมเสมอกัน ${t.a} - ${t.b} ยังจบเกมไม่ได้ นับแต้มต่อ หรือกดชื่อสีเพื่อเลือกผู้ชนะเอง`, 'info')
    const w = t.a > t.b ? m.team_a : m.team_b
    run(() => persist(applyWinner(ms.map((x) => (x.id === m.id ? { ...x, sets: setsOf(m) } : x)), m.id, w)),
      `จบเกม ${teamOf(m.team_a)?.name} ${t.a} - ${t.b} ${teamOf(m.team_b)?.name} · ${teamOf(w)?.name} ชนะ`)
  }
  const reopen = async (m) => {
    if (disabled || busy) return
    if (!(await confirmBox(`ยกเลิกผลจบเกมของคู่นี้?\nแต้มยังอยู่ แต่ผู้ชนะและผลรอบถัดไปที่เกี่ยวข้องจะถูกล้าง`, 'ยกเลิกผล'))) return
    run(() => persist(applyWinner(ms, m.id, null)), 'ยกเลิกผลจบเกมของคู่นี้แล้ว')
  }

  // ---------- กระดานคะแนนเต็มจอ (เปิดจากปุ่มใต้แต่ละคู่) ----------
  const [board, setBoard] = useState(null)
  const [editDone, setEditDone] = useState(false) // เปิดแก้แต้มรายยกของคู่ที่จบแล้ว
  const [viewOnly, setViewOnly] = useState(false) // โหมดดูอย่างเดียว (ฉายจอ): กดแต้มไม่ได้ และตามยกล่าสุดอัตโนมัติ
  const [curSet, setCurSet] = useState(0)
  const shownSets = (m) => {
    return bestOf
  }
  const openBoard = (m) => {
    const st = setsOf(m)
    const first = Array.from({ length: bestOf }, (_, i) => i).find((i) => ((st[i]?.[0] || 0) + (st[i]?.[1] || 0)) === 0)
    setCurSet(m.winner ? 0 : first ?? bestOf - 1); setEditDone(false); setBoard(m.id)
  }
  useEffect(() => {
    if (!board) return
    const onKey = (e) => { if (e.key === 'Escape') { setBoard(null); setViewOnly(false); setEditDone(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [board])

  // สีตัวอักษรบนพื้นสีทีม (เข้ม/ขาว ตามความสว่าง)
  const ink = (hex) => {
    const h = String(hex || '').replace('#', '')
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
    if (!/^[0-9a-fA-F]{6}$/.test(f)) return '#fff'
    const n = parseInt(f, 16)
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
    return lum > 0.62 ? '#0b0c15' : '#fff'
  }
  // เลขอันดับของทีม (1 ชนะเลิศ · 2 รองชนะเลิศ · 3/4 แพ้รอบรอง) ใช้ติดมุมกรอบสี
  const rankNo = (tid) => {
    const r = ranks.get(tid)
    if (r === 1 || r === 2 || r === 4) return r
    if (r === 3) return 3 + Math.max(0, teams.filter((t) => ranks.get(t.id) === 3).findIndex((t) => t.id === tid))
    return null
  }
  const Badge = ({ n }) => n ? (
    <span className="absolute -top-2.5 -left-2.5 z-10 w-6 h-6 rounded-full grid place-items-center text-xs font-black shadow-md border-2 border-[#0b0c15]"
      style={{ background: ['#fbbf24', '#cbd5e1', '#f59e0b', '#d97706'][n - 1], color: '#0b0c15' }}>{n}</span>
  ) : null
  const teamsAt = (k) => teams.filter((t) => ranks.get(t.id) === k)
  // สีโปร่งจากสีของทีม (รองรับ #rrggbb / #rgb)
  const tint = (hex, a) => {
    const h = String(hex || '').replace('#', '')
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
    if (!/^[0-9a-fA-F]{6}$/.test(f)) return `rgba(148,163,184,${a})`
    const n = parseInt(f, 16)
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
  }
  const emptySlots = ms.filter((m) => m.round === 1).reduce((n, m) => n + (m.team_a ? 0 : 1) + (!m.is_bye && !m.team_b ? 1 : 0), 0)
  const stale = ms.length > 0 && slotCount !== teams.length

  const done = ms.length > 0 && Boolean(ms.find((m) => m.round === R && m.slot === 0)?.winner)
  const status = done ? ['pill-green', '✓ จบแล้ว'] : ms.length ? ['pill-orange', 'กำลังแข่ง'] : ['pill-slate', 'ยังไม่จับคู่']

  return (
    <div id={`game-${game.id}`} className="rounded-3xl border-2 border-slate-200 bg-white overflow-hidden shadow-sm scroll-mt-4">
      {(() => {
        const bm = board && ms.find((x) => x.id === board)
        if (!bm || !bm.team_a || !bm.team_b) return null
        const st = setsOf(bm), tl = tally(bm), shown = shownSets(bm)
        const lastScored = st.reduce((n, x, i) => ((x?.[0] || 0) + (x?.[1] || 0) > 0 ? i : n), 0)
        const cs = viewOnly ? Math.min(lastScored, shown - 1) : Math.min(curSet, shown - 1)
        const locked = disabled || viewOnly
        const winner = teamOf(bm.winner)
        const Side = ({ k }) => {
          const t = teamOf(bm[k])
          const idx = k === 'team_a' ? 0 : 1
          const done = Boolean(bm.winner) && !editDone // จบเกมแล้ว → แสดงคะแนนรวมตัวใหญ่แทนแต้มของยก
          const v = done ? (idx === 0 ? tl.a : tl.b) : (st[cs]?.[idx] ?? 0)
          const isW = bm.winner && bm.winner === bm[k]
          const minus = (cls) => <button type="button" className={`${cls} rounded-full bg-black/25 hover:bg-black/35 font-black leading-none shrink-0`} onClick={() => bump(bm, k, cs, -1)}>−</button>
          const plus = (cls) => <button type="button" className={`${cls} rounded-full bg-black/35 hover:bg-black/45 font-black leading-none shadow-xl shrink-0`} onClick={() => bump(bm, k, cs, 1)}>+</button>
          return (
            <div className={`flex-none wide:flex-1 wide:min-h-0 flex flex-col items-center justify-center gap-2 sm:gap-3 px-4 py-5 sm:p-6 relative transition ${bm.winner && !isW ? 'opacity-45' : ''}`}
              style={{ background: t?.color || '#334155', color: ink(t?.color) }}>
              <div className="text-2xl sm:text-4xl wide:text-5xl font-black text-center break-words max-w-full">{isW && '🏆 '}{t?.name}</div>
              {/* จอแคบ/แนวตั้ง: − แต้ม + อยู่แถวเดียวกัน เพื่อไม่กินความสูง */}
              {done && <div className="text-sm sm:text-lg font-extrabold tracking-widest opacity-90">คะแนนรวม</div>}
              <div className="wide:hidden flex items-center justify-center gap-3 sm:gap-6 w-full">
                {!locked && !done && minus('w-14 h-14 sm:w-20 sm:h-20 text-4xl sm:text-5xl')}
                <div className="text-[5.5rem] sm:text-[8rem] leading-none font-black tabular-nums min-w-[1.2em] text-center">{v}</div>
                {!locked && !done && plus('w-20 h-20 sm:w-28 sm:h-28 text-5xl sm:text-6xl')}
              </div>
              {/* จอกว้าง/มือถือแนวนอน: แต้มด้านบน ปุ่มด้านล่าง ขนาดตามความสูงจอ */}
              <div className="hidden wide:flex flex-col items-center gap-3 min-h-0">
                <div className="text-[clamp(5rem,20vh,13rem)] leading-none font-black tabular-nums">{v}</div>
                {!locked && !done && (
                  <div className="flex items-center gap-5">
                    {minus('w-[clamp(3rem,9vh,5rem)] h-[clamp(3rem,9vh,5rem)] text-4xl')}
                    {plus('w-[clamp(4.5rem,16vh,10rem)] h-[clamp(4.5rem,16vh,10rem)] text-6xl')}
                  </div>
                )}
              </div>
            </div>
          )
        }
        return (
          <div className="fixed inset-0 z-[60] flex flex-col bg-[#07080f] text-white overflow-y-auto">
            <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-white/10 flex-wrap sticky top-0 z-10 bg-[#07080f]">
              <div className="font-extrabold text-lg">{game.name}</div>
              <span className="pill pill-slate">{roundName(bm.round, R)}</span>
              <span className="rounded-full bg-purple-500 text-white font-black px-4 py-1 text-base sm:text-lg">{bm.winner && !editDone ? 'จบเกม' : bestOf > 1 ? `ยก ${cs + 1} / ${bestOf}` : 'ยก 1'}</span>
              <div className="ml-auto flex gap-2">
                <button type="button" className={viewOnly ? 'btn-dark' : 'btn-light'} onClick={() => setViewOnly(!viewOnly)}>{viewOnly ? '✎ กลับไปกรอกคะแนน' : '👁 ดูอย่างเดียว'}</button>
                <button type="button" className="btn-light" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()}>⛶ เต็มจอ</button>
                <button type="button" className="btn-dark" onClick={() => { setBoard(null); setViewOnly(false); setEditDone(false) }}>✕ ปิด</button>
              </div>
            </div>
            <div className="flex-1 flex flex-col wide:flex-row min-h-0">
              <Side k="team_a" />
              <div className="wide:w-48 xl:w-56 shrink-0 flex wide:flex-col items-center justify-center gap-3 p-3 sm:p-4 bg-[#0b0c15] flex-wrap overflow-y-auto">
                <div className="text-center">
                  <div className="label">คะแนนรวม</div>
                  <div className="text-5xl font-black tabular-nums">{tl.a} - {tl.b}</div>
                </div>
                <div className="flex wide:flex-col gap-2 flex-wrap justify-center">
                  {Array.from({ length: shown }, (_, i) => (
                    <button key={i} type="button" disabled={viewOnly} onClick={() => setCurSet(i)}
                      className={`rounded-xl px-3 py-2 text-sm font-extrabold border-2 ${i === cs ? 'border-purple-400 bg-purple-500/20' : 'border-white/10 bg-white/5'}`}>
                      ยก {i + 1}<span className="ml-2 tabular-nums text-slate-300">{st[i]?.[0] ?? 0} - {st[i]?.[1] ?? 0}</span>
                    </button>
                  ))}
                </div>
                {winner ? (
                  <div className="text-center">
                    <div className="text-xl font-black">🏆 {winner.name} ชนะ</div>
                    {!disabled && !viewOnly && (
                      <div className="mt-2 flex flex-col gap-2">
                        <button type="button" className="btn-light" onClick={() => setEditDone(!editDone)}>{editDone ? '↩ ดูคะแนนรวม' : '✎ แก้แต้มรายยก'}</button>
                        <button type="button" className="btn-light" onClick={() => { reopen(bm) }}>ยกเลิกผลจบเกม</button>
                      </div>
                    )}
                  </div>
                ) : !locked && (
                  <div className="flex wide:flex-col gap-2 w-full">
                    {cs < bestOf - 1 && (
                      <button type="button" className="btn-light w-full" onClick={() => setCurSet(cs + 1)}>จบยกนี้ ▶ ยกต่อไป</button>
                    )}
                    <button type="button" className="btn-dark w-full" disabled={busy} onClick={() => finish(bm)}>🏁 จบเกม</button>
                  </div>
                )}
              </div>
              <Side k="team_b" />
            </div>
          </div>
        )
      })()}
      <div className="flex items-center gap-3 flex-wrap bg-orange-50 border-b-2 border-orange-100 px-5 py-4">
        <span className="w-9 h-9 shrink-0 rounded-full bg-orange-500 text-white font-extrabold grid place-items-center shadow-md shadow-orange-500/30">{index + 1}</span>
        <div className="font-extrabold text-xl">{game.name}</div>
        <span className={`pill ${status[0]}`}>{status[1]}</span>
        {ms.length > 0 && <span className="pill pill-slate">{teams.length} สี · {R} รอบ</span>}
        {canDraw && (
          <div className="ml-auto flex gap-2 flex-wrap">
            {ms.length > 0 && <button className="btn-light" disabled={busy} onClick={() => setEditing(!editing)}>{editing ? '✓ เสร็จสิ้นการจับคู่' : '✎ จับคู่เอง'}</button>}
            {ms.length > 0 && editing && emptySlots > 0 && <button className="btn-light" disabled={busy || disabled} onClick={fillEmpty}>🎲 สุ่มเฉพาะช่องว่าง</button>}
            <button className="btn-dark" disabled={busy || disabled} onClick={drawAll}>🎲 {ms.length ? 'สุ่มใหม่ทั้งหมด' : 'สุ่มจับคู่'}</button>
            {!ms.length && <button className="btn-light" disabled={busy || disabled} onClick={drawEmpty}>✎ จับคู่เอง</button>}
            {ms.length > 0 && <button className="btn-danger" disabled={busy} onClick={clear}>ล้าง</button>}
          </div>
        )}
      </div>

      <div className="p-5">
      {stale && <div className="mt-3 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-sm font-semibold text-amber-700">จำนวนสีเปลี่ยนไปจากตอนสร้างแผนผัง ควรสุ่มหรือสร้างแผนผังใหม่</div>}

      {!ms.length ? (
        <p className="text-sm text-slate-500 mt-3">
          {canDraw ? 'ยังไม่ได้จับคู่ กด "สุ่มจับคู่" เพื่อจับสลาก หรือ "จับคู่เอง" เพื่อเลือกสีใส่แต่ละช่อง' : 'แอดมินยังไม่ได้จับคู่ของเกมนี้'}
        </p>
      ) : (
        <div className="mt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-6 lg:items-start">
          <div className="min-w-0">
          {/* แผนผังแนวต้นไม้: ผู้ชนะอยู่บนสุด ลงมาเป็นคู่ชิง และสีรอบแรกอยู่ล่างสุด กดชื่อสีเพื่อเลือกให้ชนะ/ขึ้นไปรอบถัดไป */}
          <div className="overflow-x-auto pb-2">
            <div className="[min-width:calc(var(--n)*6.25rem)] sm:[min-width:calc(var(--n)*8.5rem)]" style={{ '--n': 2 ** R }}>
              {(() => {
                const N = 2 ** R
                const final = ms.find((m) => m.round === R && m.slot === 0)
                const champ = teamOf(final?.winner)
                // แต่ละทีมมี "สีเข้ม" แค่จุดเดียว = ตำแหน่งไกลที่สุดที่ทีมนั้นไปถึง (แชมป์ = กรอบผู้ชนะเลิศ)
                const far = new Map()
                ms.forEach((m) => ['team_a', 'team_b'].forEach((k) => { if (m[k]) far.set(m[k], Math.max(far.get(m[k]) || 0, m.round)) }))
                if (champ) far.set(champ.id, R + 1)
                const Oval = ({ m, key2 }) => {
                  const tid = m[key2]
                  const t = teamOf(tid)
                  if (m.round === 1 && editing && canDraw) {
                    if (key2 === 'team_b' && m.is_bye) return <div className="text-xs font-semibold text-slate-300 text-center py-2">บาย</div>
                    return (
                      <select disabled={busy} className="w-full rounded-full border border-slate-300 px-3 py-2 text-sm font-bold bg-white outline-none" value={tid || ''}
                        onChange={(e) => place(m, key2, e.target.value)}>
                        <option value="">— เลือกสี —</option>
                        {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    )
                  }
                  const won = m.winner && m.winner === tid
                  const lost = m.winner && m.winner !== tid && !m.is_bye
                  const can = !disabled && !m.is_bye && m.team_a && m.team_b
                  // สีเข้มเต็มช่องเฉพาะจุดไกลที่สุดของทีม · จุดอื่นเป็นพื้นโปร่ง + ขอบสีทีม
                  const solid = t && far.get(tid) === m.round
                  const style = t && solid
                    ? { background: t.color, borderColor: t.color, color: ink(t.color), boxShadow: `0 6px 16px ${tint(t.color, 0.4)}` }
                    : undefined
                  return (<>
                    <button type="button" disabled={!can || busy} onClick={() => tid && pick(m, tid)} style={style}
                      className={`relative w-full flex items-center justify-center gap-2 rounded-full border-2 px-3 py-2 text-sm font-bold transition ${
                        t ? (solid ? '' : `bg-[#0b0c15] border-slate-200 ${lost ? 'text-slate-400 opacity-70' : 'text-slate-600'} ${can ? 'hover:border-slate-300' : ''}`) : 'border-dashed border-slate-200 text-slate-300 bg-white'}`}>
                      {solid && <Badge n={rankNo(tid)} />}
                      {t ? <>{!solid && <TeamDot team={t} size={8} />}<span className="truncate">{t.name}</span>{won && <span>✓</span>}</> : <span className="font-semibold text-xs">{key2 === 'team_b' && m.is_bye ? 'บาย' : m.round === 1 ? 'ยังไม่ได้เลือก' : 'รอผล'}</span>}
                    </button>
                    {m.team_a && m.team_b && !m.is_bye && !editing && (() => {
                      const st = setsOf(m)
                      const t = tally(m)
                      const show = bestOf
                      const idx = key2 === 'team_a' ? 0 : 1
                      return (
                        <div className="mt-1.5 space-y-1">
                          <div className="hidden sm:block space-y-1">
                          {Array.from({ length: show }, (_, i) => {
                            const v = st[i]?.[idx] ?? 0
                            const wonSet = st[i] && st[i][idx] > st[i][1 - idx]
                            return (
                              <div key={i} className="flex items-center justify-center gap-1">
                                <span className="text-[10px] font-bold text-slate-400 w-5 text-right">ยก{i + 1}</span>
                                {!disabled && <button type="button" className="btn-light !w-6 !h-6 !p-0 grid place-items-center text-sm leading-none" onClick={() => bump(m, key2, i, -1)}>−</button>}
                                <span className={`min-w-6 text-center font-black tabular-nums ${wonSet ? 'text-emerald-400' : ''}`}>{v}</span>
                                {!disabled && <button type="button" className="btn-dark !w-6 !h-6 !p-0 grid place-items-center text-sm leading-none" onClick={() => bump(m, key2, i, 1)}>+</button>}
                              </div>
                            )
                          })}
                          </div>
                          <div className="text-center text-xs font-extrabold text-slate-500">รวม {key2 === 'team_a' ? t.a : t.b} แต้ม</div>
                        </div>
                      )
                    })()}
                  </>)
                }
                const Cell = ({ span, children }) => (
                  <div style={{ gridColumn: `span ${span}` }} className="flex justify-center px-1.5"><div className="w-full max-w-40">{children}</div></div>
                )
                // เส้นเชื่อมจากช่องแม่ลงไปหาสองช่องลูก
                const Link = ({ span }) => (
                  <div style={{ gridColumn: `span ${span}` }} className="relative h-6">
                    <div className="absolute left-1/2 top-0 h-1/2 border-l-2 border-slate-300" />
                    <div className="absolute left-1/4 right-1/4 top-1/2 border-t-2 border-slate-300" />
                    <div className="absolute left-1/4 top-1/2 bottom-0 border-l-2 border-slate-300" />
                    <div className="absolute left-3/4 top-1/2 bottom-0 border-l-2 border-slate-300" />
                  </div>
                )
                const grid = { gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }
                return (
                  <>
                    <div className="label mb-1.5 text-center">ผู้ชนะเลิศ</div>
                    <div className="grid" style={grid}>
                      <Cell span={N}>
                        <div className={`relative w-full flex items-center justify-center gap-2 rounded-full border-2 px-3 py-2.5 text-sm font-extrabold ${champ ? '' : 'border-dashed border-slate-200 text-slate-300'}`}
                          style={champ ? { background: champ.color, borderColor: champ.color, color: ink(champ.color), boxShadow: `0 8px 22px ${tint(champ.color, 0.45)}` } : undefined}>
                          {champ ? <><Badge n={1} />🏆<span className="truncate">{champ.name}</span></> : <span className="text-xs font-semibold">รอผลชิงชนะเลิศ</span>}
                        </div>
                      </Cell>
                    </div>
                    {Array.from({ length: R }, (_, i) => R - i).map((r) => {
                      const level = ms.filter((m) => m.round === r)
                      const span = N / 2 ** (R - r + 1)
                      return (
                        <div key={r}>
                          <div className="grid" style={grid}>
                            {level.map((m) => <Link key={m.id} span={span * 2} />)}
                          </div>
                          <div className="label my-1.5 text-center">{roundName(r, R)}</div>
                          <div className="grid" style={grid}>
                            {level.flatMap((m) => ['team_a', 'team_b'].map((k) => (
                              <Cell key={m.id + k} span={span}><Oval m={m} key2={k} /></Cell>
                            )))}
                          </div>
                          {!editing && !disabled && level.some((m) => m.team_a && m.team_b && !m.is_bye) && (
                            <div className="grid mt-2" style={grid}>
                              {level.map((m) => (
                                <Cell key={m.id} span={span * 2}>
                                  {m.is_bye || !m.team_a || !m.team_b ? null : (
                                    <div className="space-y-1.5">
                                      <button type="button" className="btn-light w-full text-xs" onClick={() => openBoard(m)}>📺 กระดานคะแนน</button>
                                      {m.winner
                                        ? <button type="button" className="btn-light w-full text-xs" disabled={busy} onClick={() => reopen(m)}>✓ จบเกมแล้ว · ยกเลิกผล</button>
                                        : <button type="button" className="btn-dark w-full text-xs" disabled={busy} onClick={() => finish(m)}>🏁 จบเกม</button>}
                                    </div>
                                  )}
                                </Cell>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </>
                )
              })()}
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {editing ? 'เลือกสีใส่แต่ละช่อง (เลือกสีที่อยู่ช่องอื่นแล้วจะย้ายมาให้) แล้วกด "เสร็จสิ้นการจับคู่"' : `${disabled ? '' : `นับแต้มแต่ละยกด้วย + / − ใต้ชื่อสี (กดผิดแก้ได้ทุกเมื่อ แม้จบเกมแล้ว) (${bestOf > 1 ? `${bestOf} ยก รวมคะแนนทุกยก ใครมากกว่าชนะ` : 'ยกเดียว'}) แล้วกด "จบเกม" หรือกดชื่อสีเพื่อเลือกผู้ชนะเอง · `}อันดับจะถูกบันทึกลงผลกีฬาอัตโนมัติ`}
          </p>
          </div>
          {/* โซนอันดับ: จอใหญ่อยู่ด้านขวา จอเล็กอยู่ใต้แผนผัง */}
          <aside className="mt-4 lg:mt-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="label mb-3">อันดับ</div>
            <div className="flex flex-col gap-2 text-sm">
              {[
                ['🥇', 1, teamsAt(1)[0]],
                ['🥈', 2, teamsAt(2)[0]],
                ['🥉', 3, teamsAt(3)[0]],
                ['🏅', 4, teamsAt(4)[0] || teamsAt(3)[1]],
              ].map(([medal, n, t]) => {
                const pts = t ? ms.reduce((x, m) => { const [pa, pb] = matchTotals(m); return x + (m.team_a === t.id ? pa : m.team_b === t.id ? pb : 0) }, 0) : 0
                const got = t ? Number(rp[String(ranks.get(t.id))] || 0) : 0
                const adjSum = t ? adjOf(t.id).reduce((x, a) => x + Number(a.points), 0) : 0
                return (
                  <div key={n} className={`rounded-xl px-3 py-2.5 font-bold min-w-0 ${t ? 'flex flex-col gap-1.5' : 'flex items-center gap-2 bg-white text-slate-300 border border-dashed border-slate-200'}`}
                    style={t ? { background: tint(t.color, 0.22), borderLeft: `5px solid ${t.color}`, boxShadow: `inset 0 0 0 1px ${tint(t.color, 0.35)}` } : undefined}>
                    {/* บรรทัดบน: เหรียญ · อันดับ · ชื่อสี */}
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-lg leading-none shrink-0">{medal}</span>
                      <span className="text-xs opacity-70 shrink-0">{n}</span>
                      {t && <TeamDot team={t} />}
                      <span className="truncate min-w-0 flex-1">{t?.name || 'ยังไม่มี'}</span>
                    </div>
                    {/* บรรทัดล่าง: แต้ม · คะแนนที่ได้ · ปุ่มปรับคะแนน */}
                    {t && (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="leading-tight">
                          <div className="font-extrabold tabular-nums">{pts} แต้ม</div>
                          <div className="text-[11px] opacity-70 font-semibold">
                            {got > 0 ? `ได้ +${got} คะแนน` : 'ยังไม่ได้คะแนน'}
                            {adjSum !== 0 && <span className={adjSum > 0 ? ' text-emerald-400' : ' text-red-400'}> · ปรับ {adjSum > 0 ? '+' : ''}{adjSum}</span>}
                          </div>
                        </div>
                        {canDraw && <button type="button" className="btn-light !py-1 !px-2.5 text-xs whitespace-nowrap shrink-0" onClick={() => adjust(t)}>± ปรับคะแนน</button>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </aside>
        </div>
      )}
      </div>
    </div>
  )
}

/* ---------- เกมของส่วนแบบจัดอันดับ: แผนผัง ---------- */
export function GameRanks({ games, teams, results, reload, userId, disabled, canDraw = false }) {
  const matches = useRows('matches', 'round')
  const [sel, setSel] = useState(null)
  // แอดมิน/กรรมการหลายคนแก้แผนผังพร้อมกัน → เห็นการเปลี่ยนแปลงของกันและกันทันที
  useRealtime(['matches', 'game_results'], () => { matches.reload(); reload() })
  if (!games.length) return <p className="text-sm text-slate-500">ยังไม่มีเกมในส่วนนี้ (เพิ่มได้ที่เมนู เกณฑ์การให้คะแนน)</p>
  // เกมที่จบ = ทุกสีมีอันดับแล้ว
  const isDone = (g) => teams.length > 0 && teams.every((t) => results.some((r) => r.game_id === g.id && r.team_id === t.id))
  const index = Math.max(0, games.findIndex((g) => g.id === sel))
  const g = games[index]
  return (
    <div>
      <div className="seg mb-5 overflow-x-auto">
        {games.map((x, i) => {
          const done = isDone(x)
          return (
            <button key={x.id} type="button" onClick={() => setSel(x.id)}
              className={`seg-item shrink-0 ${i === index ? 'seg-item-on' : ''} ${done ? '!text-emerald-500' : ''}`}>
              {x.name}
              <span className={`count ${done ? '!bg-emerald-500 !text-white' : ''}`}>{done ? '✓' : i + 1}</span>
            </button>
          )
        })}
      </div>
      {g.format === 'ranking' ? (
        <RankEntry key={g.id} game={g} index={index} teams={teams} results={results} reloadResults={reload} userId={userId} canDraw={canDraw} disabled={disabled} />
      ) : <Bracket key={g.id} game={g} index={index} teams={teams} matches={matches.rows} reloadMatches={matches.reload} reloadResults={reload}
        userId={userId} canDraw={canDraw} disabled={disabled} />}
    </div>
  )
}
