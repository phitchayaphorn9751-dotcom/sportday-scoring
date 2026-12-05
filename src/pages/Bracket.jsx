import { useMemo, useState } from 'react'
import { supabase, useRows, fail, notify } from '../lib/supabase'
import { TeamDot } from '../Team.jsx'
import { buildBracket, emptyBracket, fillRandom, placeTeam, applyWinner, ranksFrom, roundName } from '../lib/bracket.js'

/* ---------- แผนผังแข่ง: สุ่มจับคู่ / จับคู่เอง / กดเลือกผู้ชนะ ---------- */
export function Bracket({ game, teams, matches, reloadMatches, reloadResults, userId, canDraw, disabled }) {
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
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
    const changed = next.filter((n) => {
      const o = ms.find((x) => x.id === n.id)
      return !o || o.winner !== n.winner || o.team_a !== n.team_a || o.team_b !== n.team_b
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

  const drawAll = () => {
    if (teams.length < 2) return notify('ต้องมีอย่างน้อย 2 สีถึงจะจับคู่ได้', 'err')
    if (ms.length && !confirm(`สุ่มใหม่จะล้างแผนผังและอันดับของ "${game.name}" ต้องการสุ่มใหม่หรือไม่?`)) return
    run(() => replaceAll(buildBracket(game.id, teamIds)), `สุ่มจับคู่ "${game.name}" ใหม่ทั้งหมดแล้ว`)
  }
  const drawEmpty = () => {
    if (teams.length < 2) return notify('ต้องมีอย่างน้อย 2 สีถึงจะจับคู่ได้', 'err')
    if (ms.length && !confirm(`ล้างแผนผังและอันดับของ "${game.name}" เพื่อจับคู่เองใหม่หรือไม่?`)) return
    run(async () => { const ok = await replaceAll(emptyBracket(game.id, teams.length)); if (ok) setEditing(true); return ok },
      'สร้างแผนผังเปล่าแล้ว เลือกสีใส่แต่ละช่องได้เลย')
  }
  const fillEmpty = () => run(() => persist(fillRandom(ms, teamIds)), 'สุ่มเติมเฉพาะช่องที่ว่างแล้ว')
  const clear = () => {
    if (!confirm(`ล้างแผนผังและอันดับของ "${game.name}" ?`)) return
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

  const byRank = (k) => teams.filter((t) => ranks.get(t.id) === k).map((t) => t.name)
  const emptySlots = ms.filter((m) => m.round === 1).reduce((n, m) => n + (m.team_a ? 0 : 1) + (!m.is_bye && !m.team_b ? 1 : 0), 0)
  const stale = ms.length > 0 && slotCount !== teams.length

  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        <div className="font-bold text-lg">{game.name}</div>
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

      {stale && <div className="mt-3 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-sm font-semibold text-amber-700">จำนวนสีเปลี่ยนไปจากตอนสร้างแผนผัง ควรสุ่มหรือสร้างแผนผังใหม่</div>}

      {!ms.length ? (
        <p className="text-sm text-slate-500 mt-3">
          {canDraw ? 'ยังไม่ได้จับคู่ กด "สุ่มจับคู่" เพื่อจับสลาก หรือ "จับคู่เอง" เพื่อเลือกสีใส่แต่ละช่อง' : 'แอดมินยังไม่ได้จับคู่ของเกมนี้'}
        </p>
      ) : (
        <>
          <div className="mt-4 flex gap-5 overflow-x-auto pb-2">
            {Array.from({ length: R }, (_, i) => i + 1).map((r) => (
              <div key={r} className="min-w-60 flex flex-col">
                <div className="label mb-2">{roundName(r, R)}</div>
                <div className="flex-1 flex flex-col justify-around gap-3">
                  {ms.filter((m) => m.round === r).map((m) => (
                    <div key={m.id} className="rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 bg-white">
                      {['team_a', 'team_b'].map((key) => {
                        const tid = m[key]
                        const t = teamOf(tid)
                        // โหมดจับคู่เอง: รอบ 1 เลือกสีด้วย dropdown (ช่องบายไม่ต้องมีคู่)
                        if (editing && r === 1 && canDraw) {
                          if (key === 'team_b' && m.is_bye) return <div key={key} className="px-3 py-2.5 text-sm font-semibold text-slate-300">บาย (ผ่านเข้ารอบ)</div>
                          return (
                            <select key={key} disabled={busy} className="w-full px-3 py-2.5 text-sm font-bold bg-white outline-none" value={tid || ''}
                              onChange={(e) => place(m, key, e.target.value)}>
                              <option value="">— เลือกสี —</option>
                              {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                            </select>
                          )
                        }
                        // รอบถัดไปที่ยังว่าง: เลือกผู้ชนะของคู่ก่อนหน้าได้จากช่องนี้เลย (ตัวเลือก = สองสีที่แข่งกัน)
        if (r > 1 && !tid && !disabled) {
          const feed = ms.find((x) => x.round === r - 1 && x.slot === 2 * m.slot + (key === 'team_b' ? 1 : 0))
          if (feed && !feed.is_bye && feed.team_a && feed.team_b) {
            return (
              <select key={key} disabled={busy} className="w-full px-3 py-2.5 text-sm font-bold bg-orange-50 text-orange-700 outline-none cursor-pointer" value=""
                onChange={(e) => e.target.value && pick(feed, e.target.value)}>
                <option value="">เลือกผู้ชนะ…</option>
                <option value={feed.team_a}>{teamOf(feed.team_a)?.name}</option>
                <option value={feed.team_b}>{teamOf(feed.team_b)?.name}</option>
              </select>
            )
          }
        }
        const won = m.winner && m.winner === tid
                        const lost = m.winner && m.winner !== tid && !m.is_bye
                        const can = !disabled && !m.is_bye && m.team_a && m.team_b
                        return (
                          <button key={key} type="button" disabled={!can || busy} onClick={() => tid && pick(m, tid)}
                            className={`w-full flex items-center gap-2 px-3 py-2.5 text-sm font-bold text-left transition ${
                              won ? 'bg-orange-500 text-white' : lost ? 'text-slate-300' : 'text-slate-700'} ${can && !won ? 'hover:bg-orange-50' : ''}`}>
                            {t
                              ? <><TeamDot team={t} /><span className="flex-1 truncate">{t.name}</span>{won && <span>✓</span>}</>
                              : <span className="text-slate-300 font-semibold">{key === 'team_b' && m.is_bye ? 'บาย (ผ่านเข้ารอบ)' : r === 1 ? 'ยังไม่ได้เลือกสี' : 'รอผลรอบก่อนหน้า'}</span>}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {editing ? 'เลือกสีใส่แต่ละช่อง (เลือกสีที่อยู่ช่องอื่นแล้วจะย้ายมาให้) แล้วกด "เสร็จสิ้นการจับคู่"' : `${disabled ? '' : 'กดที่ชื่อสีของผู้ชนะในแต่ละคู่ (กดซ้ำเพื่อยกเลิก) · '}อันดับจะถูกบันทึกลงผลกีฬาอัตโนมัติ`}
          </p>
          {ranks.size > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {byRank(1).length > 0 && <span className="pill pill-orange">🏆 ที่ 1: {byRank(1).join(', ')}</span>}
              {byRank(2).length > 0 && <span className="pill pill-blue">ที่ 2: {byRank(2).join(', ')}</span>}
              {byRank(3).length > 0 && <span className="pill pill-green">ที่ 3–4: {byRank(3).join(', ')}</span>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/* ---------- เกมของส่วนแบบจัดอันดับ: แผนผัง + กรอกอันดับเอง ---------- */
export function GameRanks({ games, teams, results, reload, userId, disabled, canDraw = false }) {
  const matches = useRows('matches', 'round')
  const setRank = async (gameId, teamId, v) => {
    const { error } = v === ''
      ? await supabase.from('game_results').delete().match({ game_id: gameId, team_id: teamId })
      : await supabase.from('game_results').upsert({ game_id: gameId, team_id: teamId, rank: Number(v), updated_by: userId })
    if (!fail(error)) { notify(v === '' ? 'ล้างอันดับแล้ว' : `บันทึกอันดับ ที่ ${v} แล้ว`); reload() }
  }
  if (!games.length) return <p className="text-sm text-slate-500">ยังไม่มีเกมในส่วนนี้ (เพิ่มได้ที่เมนู เกณฑ์การให้คะแนน)</p>
  return (
    <div className="space-y-4">
      {games.map((g) => (
        <div key={g.id} className="card p-5">
          <Bracket game={g} teams={teams} matches={matches.rows} reloadMatches={matches.reload} reloadResults={reload}
            userId={userId} canDraw={canDraw} disabled={disabled} />
          <details className="mt-4">
            <summary className="text-sm font-bold text-slate-500 cursor-pointer select-none">กรอกอันดับเอง (ไม่ใช้แผนผัง)</summary>
            <p className="text-xs text-slate-400 mt-1">ถ้าเกมนี้มีแผนผัง การกดผู้ชนะในแผนผังครั้งถัดไปจะเขียนทับอันดับที่กรอกเอง</p>
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {teams.map((t) => {
                const r = results.find((x) => x.game_id === g.id && x.team_id === t.id)
                return (
                  <label key={t.id} className="block">
                    <span className="flex items-center gap-2 text-sm font-semibold"><TeamDot team={t} />{t.name}</span>
                    <select disabled={disabled} className="input w-full mt-1" value={r?.rank ?? ''} onChange={(e) => setRank(g.id, t.id, e.target.value)}>
                      <option value="">— ยังไม่มี —</option>
                      {[1, 2, 3, 4].map((n) => <option key={n} value={n}>ที่ {n}</option>)}
                    </select>
                  </label>
                )
              })}
            </div>
          </details>
        </div>
      ))}
    </div>
  )
}
