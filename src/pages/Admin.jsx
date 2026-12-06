import { useEffect, useMemo, useState } from 'react'
import { supabase, useRows, useRealtime, fail, notify, confirmBox } from '../lib/supabase'
import { computeStandings, bonusWinners, fmt } from '../lib/scoring'
import Icon from '../Icon.jsx'
import { TeamDot } from '../Team.jsx'
import McSummary from './MC.jsx'

/* ---------- ตารางแก้ไขได้ในตัว (เพิ่ม/แก้/ลบ + แจ้งเตือนทุกครั้ง) ---------- */
function EditableTable({ table, rows, reload, columns, defaults, noun = 'รายการ', empty = 'ยังไม่มีข้อมูล' }) {
  const patch = async (r, p) => {
    if (fail((await supabase.from(table).update(p).eq('id', r.id)).error)) return reload()
    notify(`แก้ไข${noun} "${p.name ?? r.name ?? ''}" แล้ว`)
    reload()
  }
  const add = async () => {
    if (fail((await supabase.from(table).insert({ ...defaults, sort_order: rows.length + 1 })).error)) return
    notify(`เพิ่ม${noun}ใหม่แล้ว (แก้ชื่อในตารางได้เลย)`)
    reload()
  }
  const del = async (r) => {
    if (!(await confirmBox(`ลบ${noun} "${r.name}" ?\nข้อมูลคะแนนที่เกี่ยวข้องจะถูกลบด้วย`))) return
    if (fail((await supabase.from(table).delete().eq('id', r.id)).error)) return
    notify(`ลบ${noun} "${r.name}" แล้ว`)
    reload()
  }
  const commit = (r, c, raw) => {
    const v = c.type === 'number' ? Number(raw) : raw
    if (v !== r[c.key]) patch(r, { [c.key]: v })
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left border-b border-slate-200">
            {columns.map((c) => <th key={c.key} className={`label p-4 ${c.w || ''}`}>{c.label}</th>)}
            <th className="p-3 w-20" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-100 last:border-0">
              {columns.map((c) => (
                <td key={c.key} className="p-2">
                  {c.type === 'bool' ? (
                    <input type="checkbox" className="w-5 h-5 accent-orange-500" checked={Boolean(r[c.key])} disabled={c.disabled}
                      onChange={(e) => patch(r, { [c.key]: e.target.checked })} />
                  ) : c.type === 'color' ? (
                    <input type="color" className="w-12 h-9 rounded cursor-pointer" defaultValue={r[c.key]} onBlur={(e) => commit(r, c, e.target.value)} />
                  ) : (
                    <input key={r.id + String(r[c.key])} type={c.type || 'text'} step={c.type === 'number' ? 'any' : undefined}
                      className="input w-full" defaultValue={r[c.key] ?? ''} onBlur={(e) => commit(r, c, e.target.value)} />
                  )}
                </td>
              ))}
              <td className="p-2 text-right"><button className="btn-danger" onClick={() => del(r)}>ลบ</button></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={columns.length + 1} className="p-6 text-center text-slate-400">{empty}</td></tr>}
        </tbody>
      </table>
      <div className="p-3 border-t border-slate-100"><button className="btn-dark" onClick={add}>+ เพิ่ม{noun}</button></div>
    </div>
  )
}

const H = ({ children, sub }) => (
  <div className="mb-4"><h2 className="text-xl font-extrabold">{children}</h2>{sub && <p className="text-sm text-slate-500 mt-0.5">{sub}</p>}</div>
)

/* ====================================================================
   1) DASHBOARD
   ==================================================================== */
// สีตัวอักษรบนพื้นสีทีม (เข้ม/ขาว ตามความสว่าง)
const inkOn = (hex) => {
  const h = String(hex || '').replace('#', '')
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  if (!/^[0-9a-fA-F]{6}$/.test(f)) return '#fff'
  const n = parseInt(f, 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#0b0c15' : '#fff'
}

export function Dashboard() {
  const teams = useRows('teams', 'sort_order')
  const sections = useRows('sections', 'sort_order')
  const games = useRows('games', 'sort_order')
  const results = useRows('game_results', 'game_id')
  const criteria = useRows('criteria', 'sort_order')
  const scores = useRows('scores', 'updated_at')
  const settings = useRows('settings', 'id')
  const judges = useRows('profiles', 'created_at')
  const access = useRows('judge_access', 'judge_id')
  const matches = useRows('matches', 'round')
  const bonusVals = useRows('bonus_values', 'section_id')
  const adjRows = useRows('score_adjustments', 'created_at')
  const [show, setShow] = useState(false) // ซ่อนผู้ชนะ/แท่งอันดับไว้ก่อน กดปุ่มเพื่อดู
  const [live, setLive] = useState(false)
  const [view, setView] = useState('overview') // overview | mc
  const all = [teams, sections, games, results, criteria, scores, settings, judges, access, matches, bonusVals, adjRows]
  const refresh = () => all.forEach((x) => x.reload())
  useRealtime(['scores', 'game_results', 'matches', 'bonus_values', 'score_adjustments', 'teams', 'games', 'criteria', 'sections', 'settings', 'profiles'], () => { refresh(); setLive(true) })
  useEffect(() => { const t = setTimeout(() => setLive(true), 1200); return () => clearTimeout(t) }, [])

  const s = settings.rows[0]
  const standings = useMemo(
    () => computeStandings({ teams: teams.rows, sections: sections.rows, games: games.rows, results: results.rows, criteria: criteria.rows, scores: scores.rows, settings: s, bonusValues: bonusVals.rows, adjustments: adjRows.rows }),
    [teams.rows, sections.rows, games.rows, results.rows, criteria.rows, scores.rows, s, bonusVals.rows, adjRows.rows],
  )
  const top = Math.max(1, ...standings.map((r) => r.total))
  const hasAdj = adjRows.rows.length > 0
  const judgeRows = judges.rows.filter((j) => j.role !== 'pending')
  const critSections = sections.rows.filter((x) => x.kind === 'criteria')
  // ความคืบหน้าของแต่ละส่วน: [หัวข้อสถานะ, โทนสี, รายละเอียด, รายการย่อย]
  const progressOf = (x) => {
    if (x.kind === 'bonus') {
      const w = bonusWinners(x, teams.rows, bonusVals.rows)
      return [w.length ? 'กำหนดแล้ว' : 'ยังไม่กำหนด', w.length ? 'green' : 'slate', w.length ? `ได้ +${fmt(x.points)}: ${w.map((t) => t.name).join(', ')}` : 'ยังไม่มีสีที่ได้โบนัส', null]
    }
    if (x.kind === 'criteria') {
      const cs = criteria.rows.filter((c) => c.section_id === x.id)
      const J = new Set(access.rows.filter((a) => a.scope === `section:${x.id}`).map((a) => a.judge_id))
      scores.rows.forEach((sc) => { if (cs.some((c) => c.id === sc.criterion_id)) J.add(sc.judge_id) })
      const any = scores.rows.some((sc) => cs.some((c) => c.id === sc.criterion_id))
      const teamDone = teams.rows.filter((t) => J.size > 0 && cs.length > 0 && [...J].every((j) => cs.every((c) => scores.rows.some((sc) => sc.judge_id === j && sc.team_id === t.id && sc.criterion_id === c.id)))).length
      const full = any && teams.rows.length > 0 && teamDone === teams.rows.length
      return [full ? 'ให้คะแนนแล้ว' : any ? 'กำลังให้คะแนน' : 'ยังไม่เริ่ม', full ? 'green' : any ? 'orange' : 'slate',
        any ? `กรรมการ ${J.size} คน · ครบ ${teamDone}/${teams.rows.length} ทีม` : 'ยังไม่มีคะแนน', null]
    }
    const gs = games.rows.filter((g) => g.section_id === x.id)
    const doneIds = gs.filter((g) => teams.rows.length > 0 && teams.rows.every((t) => results.rows.some((r) => r.game_id === g.id && r.team_id === t.id))).map((g) => g.id)
    const started = gs.some((g) => matches.rows.some((m) => m.game_id === g.id) || results.rows.some((r) => r.game_id === g.id))
    const curIdx = gs.findIndex((g) => !doneIds.includes(g.id))
    const full = gs.length > 0 && curIdx === -1
    return [full ? 'จบทุกเกมแล้ว' : started && curIdx >= 0 ? `กำลังเล่นเกมที่ ${curIdx + 1}` : 'ยังไม่เริ่ม', full ? 'green' : started ? 'orange' : 'slate',
      gs.length ? (full ? `ครบ ${gs.length} เกม` : `${gs[curIdx]?.name || ''} · จบแล้ว ${doneIds.length}/${gs.length} เกม`) : 'ยังไม่มีเกม',
      gs.map((g, i) => ({ id: g.id, name: g.name, done: doneIds.includes(g.id), cur: i === curIdx && started }))]
  }
  const weightSum = sections.rows.filter((x) => x.kind !== 'bonus').reduce((a, x) => a + Number(x.weight), 0)
  const scoredSections = sections.rows.filter((x) => x.kind !== 'bonus')
  const bonusSections = sections.rows.filter((x) => x.kind === 'bonus')

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`pill ${live ? 'pill-green' : 'pill-slate'}`}><i className={`w-2 h-2 rounded-full mr-2 ${live ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />LIVE · อัปเดตอัตโนมัติ</span>
        {s?.locked && <span className="pill bg-red-100 text-red-600">🔒 ปิดรับคะแนนแล้ว</span>}
        {weightSum !== 100 && sections.rows.length > 0 && <span className="pill pill-orange">สัดส่วนรวม {fmt(weightSum)}% (ปกติควร 100)</span>}
        <div className="ml-auto flex gap-2">
          <button className="btn-light" onClick={refresh}><Icon name="refresh" size={16} /> รีเฟรช</button>
          <button className={show ? 'btn-light' : 'btn-dark'} onClick={() => setShow(!show)}>{show ? '🙈 ซ่อนอันดับ' : '👁 แสดงอันดับและผู้ชนะ'}</button>
        </div>
      </div>

      <div className="seg">
        <button className={`seg-item ${view === 'overview' ? 'seg-item-on' : ''}`} onClick={() => setView('overview')}>📊 ภาพรวม</button>
        <button className={`seg-item ${view === 'mc' ? 'seg-item-on' : ''}`} onClick={() => setView('mc')}>🎤 สรุปสำหรับพิธีกร</button>
      </div>

      {view === 'mc' ? (
        <McSummary standings={standings} teams={teams.rows} sections={sections.rows} games={games.rows} results={results.rows}
          settings={s} bonusValues={bonusVals.rows} adjustments={adjRows.rows} progressOf={progressOf} show={show} onReveal={() => setShow(true)} />
      ) : (
      <>
      {/* แท่งอันดับ — ซ่อนไว้จนกว่าจะกดปุ่ม */}
      <div className="card p-6">
        {!show ? (
          <div className="py-10 text-center">
            <div className="text-4xl">🙈</div>
            <div className="font-extrabold text-lg mt-2">ซ่อนผลอันดับไว้</div>
            <p className="text-sm text-slate-500 mt-1">กด "แสดงอันดับและผู้ชนะ" เพื่อดูว่าสีไหนได้ที่ 1 (คะแนนแต่ละส่วนด้านล่างยังอัปเดตสดอยู่)</p>
          </div>
        ) : !standings.length ? (
          <p className="text-slate-400 text-center py-8">ยังไม่มีสี/คะแนน</p>
        ) : (
          <div className="flex items-end justify-center gap-4 sm:gap-8 h-72 pt-6">
            {standings.map((r) => (
              <div key={r.team.id} className="flex-1 max-w-32 h-full flex flex-col justify-end items-center">
                <div className="text-sm font-extrabold mb-1">{fmt(r.total)}</div>
                <div className="w-full rounded-t-2xl transition-all duration-700" style={{ height: `${Math.max(3, (r.total / top) * 80)}%`, background: r.team.color }} />
                <div className="mt-2 flex items-center gap-1.5 font-bold text-sm text-center">
                  {r.rank === 1 && <span>🥇</span>}{r.rank === 2 && <span>🥈</span>}{r.rank === 3 && <span>🥉</span>}
                  <TeamDot team={r.team} size={10} /><span className="truncate">{r.team.name}</span>
                </div>
                <div className="text-xs text-slate-400">อันดับ {r.rank}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* คะแนนแยกตามส่วน — realtime */}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left border-b border-slate-200">
              <th className="label p-4">สี</th>
              {scoredSections.map((x) => <th key={x.id} className="label p-4 text-right">{x.name} ({fmt(x.weight)}%)</th>)}
              {bonusSections.map((x) => <th key={x.id} className="label p-4 text-right">{x.name} (+{fmt(x.points)})</th>)}
              {hasAdj && <th className="label p-4 text-right">ปรับคะแนน</th>}
              {show && <th className="label p-4 text-right">รวม</th>}
              {show && <th className="label p-4 text-right">อันดับ</th>}
            </tr>
          </thead>
          <tbody>
            {[...standings].sort((a, b) => (show ? a.rank - b.rank : teams.rows.findIndex((t) => t.id === a.team.id) - teams.rows.findIndex((t) => t.id === b.team.id))).map((r) => (
              <tr key={r.team.id} className="border-b border-slate-100 last:border-0">
                <td className="p-4 font-semibold"><div className="flex items-center gap-2"><TeamDot team={r.team} />{r.team.name}</div></td>
                {r.parts.map((p) => (
                  <td key={p.section.id} className="p-4 text-right font-semibold">{fmt(p.pct)}</td>
                ))}
                {r.bonuses.map((b) => (
                  <td key={b.section.id} className="p-4 text-right">{b.got ? <span className="pill pill-green">+{fmt(b.pct)}</span> : <span className="text-slate-300">–</span>}</td>
                ))}
                {hasAdj && <td className="p-4 text-right">{r.adj ? <span className={`pill ${r.adj > 0 ? 'pill-green' : 'pill-red'}`}>{r.adj > 0 ? '+' : ''}{fmt(r.adj)}</span> : <span className="text-slate-300">–</span>}</td>}
                {show && <td className="p-4 text-right font-black text-xl text-orange-600">{fmt(r.total)}</td>}
                {show && <td className="p-4 text-right"><span className={`inline-grid place-items-center w-9 h-9 rounded-full font-extrabold ${r.rank === 1 ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600'}`}>{r.rank}</span></td>}
              </tr>
            ))}
            {!standings.length && <tr><td colSpan={sections.rows.length + 4} className="p-8 text-center text-slate-400">ยังไม่มีข้อมูล</td></tr>}
          </tbody>
        </table>
      </div>

      {sections.rows.length > 0 && (
        <div>
          <H sub="สถานะการให้คะแนนของแต่ละส่วน อัปเดตอัตโนมัติ">ความคืบหน้าการให้คะแนน</H>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sections.rows.map((x) => {
              const [label, tone, detail, items] = progressOf(x)
              const ring = tone === 'green' ? 'border-emerald-500/60' : tone === 'orange' ? 'border-orange-400/60' : 'border-slate-200'
              return (
                <div key={x.id} className={`card p-5 border-2 ${ring}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-extrabold text-lg">{x.name}</div>
                    <span className="text-xs font-bold text-slate-400">{x.kind === 'bonus' ? `+${fmt(x.points)}` : `${fmt(x.weight)}%`}</span>
                  </div>
                  <div className="mt-3"><span className={`pill ${tone === 'green' ? 'pill-green' : tone === 'orange' ? 'pill-orange' : 'pill-slate'}`}>{tone === 'green' ? '✓ ' : ''}{label}</span></div>
                  <div className="mt-2 text-sm text-slate-500">{detail}</div>
                  {items && items.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {items.map((g, i) => (
                        <span key={g.id} className={`rounded-full border px-2.5 py-1 text-xs font-bold ${g.done ? 'bg-emerald-500 border-emerald-500 text-white' : g.cur ? 'border-orange-400 text-orange-600' : 'border-slate-200 text-slate-400'}`}>
                          {i + 1}. {g.name}{g.done ? ' ✓' : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {critSections.length > 0 && (
        <div>
          <H sub="รายละเอียดรายกรรมการ: ตัวเลขต่อทีม = หัวข้อที่ให้แล้ว/ทั้งหมด (สีเต็ม = ครบ · ขอบสี = บางหัวข้อ · ขอบเทา = ยังไม่ให้ · ชี้เมาส์ดูชื่อทีม)">ความคืบหน้ารายกรรมการ</H>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b border-slate-200"><th className="label p-4">กรรมการ</th>{critSections.map((x) => <th key={x.id} className="label p-4">{x.name}</th>)}</tr></thead>
              <tbody>
                {judgeRows.map((j) => (
                  <tr key={j.id} className="border-b border-slate-100 last:border-0">
                    <td className="p-4 font-semibold">{j.display_name || j.email}</td>
                    {critSections.map((x) => {
                      const cs = criteria.rows.filter((c) => c.section_id === x.id)
                      const per = teams.rows.map((t) => {
                        const n = scores.rows.filter((sc) => sc.judge_id === j.id && sc.team_id === t.id && cs.some((c) => c.id === sc.criterion_id)).length
                        return { t, n, done: cs.length > 0 && n >= cs.length }
                      })
                      const doneN = per.filter((q) => q.done).length
                      const all = per.length > 0 && doneN === per.length
                      return (
                        <td key={x.id} className="p-4 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {per.map(({ t, n, done }) => (
                              <span key={t.id} title={`${t.name}: ${n}/${cs.length} หัวข้อ`}
                                className={`inline-flex items-center justify-center rounded-full border-2 min-w-12 px-2.5 py-1 text-xs font-extrabold tabular-nums ${!done && n === 0 ? 'border-slate-200 text-slate-400' : !done ? 'text-slate-700' : ''}`}
                                style={done ? { background: t.color, borderColor: t.color, color: inkOn(t.color) } : n > 0 ? { borderColor: t.color } : undefined}>
                                {n}/{cs.length}
                              </span>
                            ))}
                          </div>
                          <span className={`pill mt-2 ${all ? 'pill-green' : doneN > 0 ? 'pill-orange' : 'pill-slate'}`}>{all ? '✓ ครบทุกทีม' : `ครบ ${doneN}/${per.length} ทีม`}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  )
}

/* ====================================================================
   3) เกณฑ์การให้คะแนน — แบ่งตามส่วน (เพิ่ม/ลบ/แก้ได้ทุกอย่าง)
   ==================================================================== */
const KIND = { rank: 'จัดอันดับ (เช่น กีฬา)', criteria: 'ประเมินตามหัวข้อ (เช่น ขบวน/สแตนด์)', bonus: 'โบนัส (ได้คะแนนเพิ่มตามเงื่อนไข)' }
const MODE = { count: 'ใส่จำนวน · สีที่มีมากสุดได้', tick: 'ติ๊กเลือกเอง' }

export function CriteriaPage() {
  const sec = useRows('sections', 'sort_order')
  const games = useRows('games', 'sort_order')
  const crit = useRows('criteria', 'sort_order')
  const [sel, setSel] = useState(null)
  const [adding, setAdding] = useState(false)
  const blank = { name: '', kind: 'criteria', weight: 10, points: 3, bonus_mode: 'count' }
  const [nf, setNf] = useState(blank)

  const current = sec.rows.find((x) => x.id === sel) || sec.rows[0]
  const weightSum = sec.rows.filter((x) => x.kind !== 'bonus').reduce((a, x) => a + Number(x.weight), 0)

  const addSection = async () => {
    if (!nf.name.trim()) return notify('กรุณาใส่ชื่อส่วน', 'err')
    const isBonus = nf.kind === 'bonus'
    const row = { name: nf.name.trim(), kind: nf.kind, weight: isBonus ? 0 : Number(nf.weight) || 0, sort_order: sec.rows.length + 1,
      ...(isBonus ? { points: Number(nf.points) || 0, bonus_mode: nf.bonus_mode } : {}) }
    const { data, error } = await supabase.from('sections').insert(row).select().single()
    if (fail(error)) return
    notify(`เพิ่มส่วน "${data.name}" แล้ว (${isBonus ? `โบนัส +${fmt(data.points)}` : `${KIND[data.kind]} · ${fmt(data.weight)}%`})`)
    setAdding(false); setNf(blank); setSel(data.id); sec.reload()
  }
  const patchSection = async (p, what) => {
    if (fail((await supabase.from('sections').update(p).eq('id', current.id)).error)) return sec.reload()
    notify(`แก้ไข${what}ของส่วน "${p.name ?? current.name}" แล้ว`)
    sec.reload()
  }
  const delSection = async () => {
    if (!(await confirmBox(`ลบส่วน "${current.name}" ?\nเกม หัวข้อประเมิน และคะแนนทั้งหมดในส่วนนี้จะถูกลบด้วย ย้อนกลับไม่ได้`))) return
    if (fail((await supabase.from('sections').delete().eq('id', current.id)).error)) return
    notify(`ลบส่วน "${current.name}" แล้ว`)
    setSel(null); sec.reload(); games.reload(); crit.reload()
  }
  const patchRank = (k, v) => patchSection({ rank_points: { ...current.rank_points, [k]: Number(v) } }, `คะแนนที่ ${k} `)

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`pill ${weightSum === 100 ? 'pill-green' : 'pill-orange'}`}>สัดส่วนรวมทุกส่วน {fmt(weightSum)}% {weightSum !== 100 && '(ปกติควรเป็น 100)'}</span>
      </div>

      <div className="seg overflow-x-auto">
        {sec.rows.map((x) => (
          <button key={x.id} onClick={() => setSel(x.id)} className={`seg-item shrink-0 ${current?.id === x.id ? 'seg-item-on' : ''}`}>
            {x.name}<span className="count">{x.kind === 'bonus' ? `+${fmt(x.points)}` : `${fmt(x.weight)}%`}</span>
          </button>
        ))}
        <button onClick={() => setAdding(!adding)} className="seg-item shrink-0 !flex-none !text-orange-600">＋ เพิ่มส่วน</button>
      </div>

      {adding && (
        <div className="card p-5 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto_auto] items-end">
          <label className="block"><span className="label">ชื่อส่วน</span><input className="input w-full mt-1" placeholder="เช่น การแสดง, เชียร์ลีดเดอร์" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></label>
          <label className="block"><span className="label">รูปแบบ</span>
            <select className="input w-full mt-1" value={nf.kind} onChange={(e) => setNf({ ...nf, kind: e.target.value })}>
              <option value="criteria">{KIND.criteria}</option><option value="rank">{KIND.rank}</option><option value="bonus">{KIND.bonus}</option>
            </select></label>
          {nf.kind === 'bonus' ? (
            <>
              <label className="block"><span className="label">คะแนนที่ได้</span><input type="number" step="any" className="input w-28 mt-1" value={nf.points} onChange={(e) => setNf({ ...nf, points: e.target.value })} /></label>
              <label className="block"><span className="label">วิธีให้โบนัส</span>
                <select className="input w-full mt-1" value={nf.bonus_mode} onChange={(e) => setNf({ ...nf, bonus_mode: e.target.value })}>
                  <option value="count">{MODE.count}</option><option value="tick">{MODE.tick}</option>
                </select></label>
            </>
          ) : (
            <label className="block"><span className="label">สัดส่วน (%)</span><input type="number" className="input w-28 mt-1" value={nf.weight} onChange={(e) => setNf({ ...nf, weight: e.target.value })} /></label>
          )}
          <button className="btn-dark" onClick={addSection}>เพิ่มส่วน</button>
        </div>
      )}

      {!current ? (
        <div className="card p-10 text-center text-slate-500">ยังไม่มีส่วนการให้คะแนน กด "＋ เพิ่มส่วน" เพื่อเริ่มต้น</div>
      ) : (
        <div className="space-y-5" key={current.id}>
          <div className="card p-5 grid gap-4 sm:grid-cols-[1fr_auto_auto] items-end">
            <label className="block"><span className="label">ชื่อส่วน</span>
              <input className="input w-full mt-1 font-bold" defaultValue={current.name} onBlur={(e) => e.target.value.trim() && e.target.value !== current.name && patchSection({ name: e.target.value.trim() }, 'ชื่อ')} /></label>
            {current.kind === 'bonus' ? (
              <label className="block"><span className="label">คะแนนโบนัสที่ได้</span>
                <input type="number" step="any" className="input w-40 mt-1" defaultValue={current.points} onBlur={(e) => Number(e.target.value) !== Number(current.points) && patchSection({ points: Number(e.target.value) || 0 }, 'คะแนนโบนัส')} /></label>
            ) : (
              <label className="block"><span className="label">สัดส่วน (% ของคะแนนรวม)</span>
                <input type="number" step="any" className="input w-40 mt-1" defaultValue={current.weight} onBlur={(e) => Number(e.target.value) !== Number(current.weight) && patchSection({ weight: Number(e.target.value) || 0 }, 'สัดส่วน')} /></label>
            )}
            <button className="btn-danger" onClick={delSection}>ลบส่วนนี้</button>
            <div className="sm:col-span-3 flex items-center gap-2 text-sm text-slate-500">
              <span className="pill pill-blue">{KIND[current.kind]}</span>
              {current.kind === 'rank' ? 'ผู้ชนะได้คะแนนตามอันดับ รวมทุกเกมแล้วปรับเป็นสัดส่วน'
                : current.kind === 'bonus' ? 'สีที่ได้รับโบนัสจะได้คะแนนบวกเข้าคะแนนรวมโดยตรง (ไม่นับเป็น % ของส่วนอื่น)'
                : 'กรรมการให้คะแนนตามหัวข้อ เฉลี่ยหลายคนแล้วปรับเป็นสัดส่วน'}
            </div>
          </div>

          {current.kind === 'bonus' ? (
            <div>
              <H sub="เลือกว่าจะตัดสินโบนัสอย่างไร แล้วกรอกค่าของแต่ละสีที่เมนู กรอกคะแนน → แท็บของโบนัสนี้ (แอดมินเท่านั้น)">วิธีให้โบนัส</H>
              <div className="card p-5">
                <div className="seg max-w-xl">
                  {['count', 'tick'].map((m) => (
                    <button key={m} className={`seg-item ${(current.bonus_mode || 'count') === m ? 'seg-item-on' : ''}`}
                      onClick={() => m !== current.bonus_mode && patchSection({ bonus_mode: m }, 'วิธีให้โบนัส')}>{MODE[m]}</button>
                  ))}
                </div>
                <p className="text-sm text-slate-500 mt-3">
                  {(current.bonus_mode || 'count') === 'count'
                    ? 'ใส่ตัวเลขของแต่ละสี (เช่น จำนวนสมาชิก) สีที่ได้ค่ามากที่สุดจะได้โบนัส ถ้าเท่ากันได้ทั้งคู่'
                    : 'ติ๊กเลือกสีที่ได้โบนัสเอง จะติ๊กกี่สีก็ได้'}
                </p>
              </div>
            </div>
          ) : current.kind === 'rank' ? (
            <>
              <div>
                <H sub="คะแนนที่ได้ตามอันดับในแต่ละเกมของส่วนนี้ (ที่ 3 และ 4 ตั้งแต้มเท่ากันได้ ถ้าแพ้รอบรองจะได้ที่ 3 ทั้งคู่)">คะแนนต่ออันดับ</H>
                <div className="card p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
                  {['1', '2', '3', '4'].map((k) => (
                    <label key={k} className="block"><span className="label">ที่ {k}</span>
                      <input type="number" step="any" className="input w-full mt-1" defaultValue={current.rank_points?.[k] ?? 0}
                        onBlur={(e) => Number(e.target.value) !== Number(current.rank_points?.[k] ?? 0) && patchRank(k, e.target.value)} /></label>
                  ))}
                </div>
              </div>
              <div>
                <H sub="การสุ่มจับคู่และบันทึกผลแต่ละเกมอยู่ที่เมนู กรอกคะแนน">เกมในส่วนนี้</H>
                <EditableTable table="games" noun="เกม" rows={games.rows.filter((g) => g.section_id === current.id)} reload={games.reload}
                  defaults={{ name: 'เกมใหม่', section_id: current.id }} columns={[{ key: 'name', label: 'ชื่อเกม' }]} />
              </div>
            </>
          ) : (
            <div>
              <H sub={`คะแนนเต็มรวมของส่วนนี้ ${fmt(crit.rows.filter((c) => c.section_id === current.id).reduce((a, c) => a + Number(c.max_score), 0))} คะแนน`}>หัวข้อประเมิน</H>
              <EditableTable table="criteria" noun="หัวข้อ" rows={crit.rows.filter((c) => c.section_id === current.id)} reload={crit.reload}
                defaults={{ name: 'หัวข้อใหม่', section_id: current.id, max_score: 5 }}
                columns={[
                  { key: 'name', label: 'หัวข้อ' },
                  { key: 'description', label: 'คำอธิบาย' },
                  { key: 'max_score', label: 'คะแนนเต็ม', type: 'number', w: 'w-28' },
                ]} />
            </div>
          )}
        </div>
      )}

    </div>
  )
}

/* ====================================================================
   ทีม / สี
   ==================================================================== */
export function TeamsPage() {
  const t = useRows('teams', 'sort_order')
  return (
    <div className="space-y-5">
      <EditableTable table="teams" noun="สี" rows={t.rows} reload={t.reload} defaults={{ name: 'สีใหม่', color: '#64748b' }}
        columns={[
          { key: 'name', label: 'ชื่อสี' },
          { key: 'color', label: 'โค้ดสี', type: 'color', w: 'w-24' },
          { key: 'logo_url', label: 'โลโก้ (ลิงก์รูป)' },
        ]} />
    </div>
  )
}

/* ====================================================================
   4) SETTING — ทั่วไป / ผู้ใช้และสิทธิ์ / ประวัติการแก้ไข
   ==================================================================== */
function General() {
  const s = useRows('settings', 'id')
  const [f, setF] = useState(null)
  useEffect(() => { if (s.rows[0]) setF({ ...s.rows[0] }) }, [s.rows])
  if (!f) return null
  const set = (k, v) => setF({ ...f, [k]: v })
  const save = async () => {
    const { event_name, event_detail, trim_extremes } = f
    if (fail((await supabase.from('settings').update({ event_name, event_detail, trim_extremes }).eq('id', 1)).error)) return
    notify('บันทึกการตั้งค่าทั่วไปแล้ว'); s.reload()
  }
  const toggleLock = async () => {
    const next = !s.rows[0].locked
    if (next && !(await confirmBox('ปิดรับคะแนน? กรรมการจะแก้ไขหรือบันทึกคะแนนไม่ได้อีก (แอดมินยังแก้ได้)'))) return
    if (fail((await supabase.from('settings').update({ locked: next }).eq('id', 1)).error)) return
    notify(next ? '🔒 ปิดรับคะแนนแล้ว กรรมการแก้ไขไม่ได้' : '🔓 เปิดรับคะแนนอีกครั้งแล้ว', next ? 'info' : 'ok'); s.reload()
  }
  const locked = s.rows[0]?.locked
  return (
    <div className="space-y-5 max-w-2xl">
      <div className="card p-5 space-y-4">
        <label className="block"><span className="label">ชื่องาน</span><input className="input w-full mt-1" value={f.event_name} onChange={(e) => set('event_name', e.target.value)} /></label>
        <label className="block"><span className="label">รายละเอียดงาน</span><textarea rows={3} className="input w-full mt-1" placeholder="วันที่ สถานที่ ธีมงาน ฯลฯ" value={f.event_detail || ''} onChange={(e) => set('event_detail', e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-5 h-5 accent-orange-500" checked={f.trim_extremes} onChange={(e) => set('trim_extremes', e.target.checked)} />
          ตัดคะแนนสูงสุดและต่ำสุดก่อนเฉลี่ย (ใช้เมื่อมีกรรมการ ≥ 5 คนต่อหัวข้อ)</label>
        <button className="btn-dark" onClick={save}>บันทึก</button>
      </div>
      <div className={`card p-5 flex items-center gap-4 ${locked ? '!border-red-200 bg-red-50/40' : ''}`}>
        <div className="flex-1">
          <div className="font-bold">{locked ? '🔒 ปิดรับคะแนนอยู่' : 'เปิดรับคะแนน'}</div>
          <div className="text-sm text-slate-500">ปิดเมื่อหมดเวลา เพื่อไม่ให้กรรมการแก้คะแนนย้อนหลัง (แอดมินยังแก้ได้)</div>
        </div>
        <button className={locked ? 'btn-dark' : 'btn-danger'} onClick={toggleLock}>{locked ? 'เปิดรับคะแนน' : 'ปิดรับคะแนน'}</button>
      </div>
    </div>
  )
}

function Users({ me }) {
  const p = useRows('profiles', 'created_at')
  const sec = useRows('sections', 'sort_order')
  const g = useRows('games', 'sort_order')
  const a = useRows('judge_access', 'judge_id')
  const has = (id, scope) => a.rows.some((x) => x.judge_id === id && x.scope === scope)
  const nameOf = (j) => j.display_name || j.email
  const toggle = async (j, scope, label) => {
    const on = has(j.id, scope)
    const q = supabase.from('judge_access')
    const { error } = on ? await q.delete().match({ judge_id: j.id, scope }) : await q.insert({ judge_id: j.id, scope })
    if (fail(error)) return
    notify(on ? `ถอนสิทธิ์ "${label}" ของ ${nameOf(j)} แล้ว` : `ให้สิทธิ์ "${label}" แก่ ${nameOf(j)} แล้ว`)
    a.reload()
  }
  const upd = async (j, patch, msg) => { if (!fail((await supabase.from('profiles').update(patch).eq('id', j.id)).error)) { notify(msg); p.reload() } }
  const remove = async (j, msg) => {
    if (!(await confirmBox(`ลบ ${nameOf(j)} ออกจากระบบ?\nคะแนนที่เขาเคยให้จะถูกลบด้วย`))) return
    if (!fail((await supabase.from('profiles').delete().eq('id', j.id)).error)) { notify(msg); p.reload() }
  }
  const scopes = [
    ...sec.rows.filter((x) => x.kind !== 'bonus').map((x) => [`section:${x.id}`, x.kind === 'rank' ? `${x.name} (ทุกเกม)` : x.name]),
    ...sec.rows.filter((x) => x.kind === 'rank').flatMap((x) => g.rows.filter((gm) => gm.section_id === x.id).map((gm) => [`game:${gm.id}`, `เกม: ${gm.name}`])),
  ]
  const pending = p.rows.filter((x) => x.role === 'pending')
  const others = p.rows.filter((x) => x.role !== 'pending')

  return (
    <div className="space-y-6">
      {pending.length > 0 && (
        <div>
          <H sub="ผู้ที่ล็อกอินด้วย Google แล้วรอการอนุมัติ ดูชื่อ/อีเมล/รูปแล้วกดอนุมัติ">รออนุมัติ ({pending.length})</H>
          <div className="space-y-2">
            {pending.map((j) => (
              <div key={j.id} className="card p-4 flex items-center gap-3 !border-orange-300 bg-orange-50/40 flex-wrap">
                {j.avatar_url && <img src={j.avatar_url} className="w-10 h-10 rounded-full" alt="" referrerPolicy="no-referrer" />}
                <div className="flex-1 min-w-0"><div className="font-semibold">{j.display_name}</div><div className="text-xs text-slate-500 truncate">{j.email}</div></div>
                <button className="btn-dark" onClick={() => upd(j, { role: 'judge' }, `อนุมัติ ${nameOf(j)} เป็นกรรมการแล้ว (อย่าลืมติ๊กสิทธิ์)`)}>อนุมัติเป็นกรรมการ</button>
                <button className="btn-danger" onClick={() => remove(j, `ปฏิเสธและลบ ${nameOf(j)} แล้ว`)}>ปฏิเสธ</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <H sub="แอดมิน = ทำได้ทุกอย่าง · กรรมการ = กรอกได้เฉพาะส่วน/เกมที่ติ๊กสิทธิ์ไว้">กรรมการและแอดมิน</H>
        <div className="space-y-3">
          {others.map((j) => (
            <div key={j.id} className="card p-4">
              <div className="flex items-center gap-3 flex-wrap">
                {j.avatar_url && <img src={j.avatar_url} className="w-10 h-10 rounded-full" alt="" referrerPolicy="no-referrer" />}
                <div className="flex-1 min-w-48">
                  <input key={j.display_name} className="input w-full font-semibold" defaultValue={j.display_name || ''} placeholder="ชื่อที่แสดง"
                    onBlur={(e) => e.target.value !== j.display_name && upd(j, { display_name: e.target.value }, `เปลี่ยนชื่อเป็น "${e.target.value}" แล้ว`)} />
                  <div className="text-xs text-slate-500 mt-1">{j.email}</div>
                </div>
                <span className={`pill ${j.role === 'admin' ? 'pill-blue' : 'pill-green'}`}>{j.role === 'admin' ? 'ADMIN' : 'JUDGE'}</span>
                <select className="input" value={j.role} disabled={j.id === me}
                  onChange={(e) => upd(j, { role: e.target.value }, `เปลี่ยนบทบาทของ ${nameOf(j)} เป็น ${e.target.value === 'admin' ? 'แอดมิน' : e.target.value === 'judge' ? 'กรรมการ' : 'ระงับสิทธิ์'} แล้ว`)}>
                  <option value="admin">แอดมิน</option><option value="judge">กรรมการ</option><option value="pending">ระงับสิทธิ์</option>
                </select>
                {j.id !== me && <button className="btn-danger" onClick={() => remove(j, `ลบ ${nameOf(j)} ออกจากระบบแล้ว`)}>ลบ</button>}
              </div>
              {j.role === 'judge' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {scopes.map(([sc, label]) => (
                    <label key={sc} className={`text-sm px-3 py-1 rounded-full border cursor-pointer select-none ${has(j.id, sc) ? 'bg-orange-500 text-white border-orange-500' : 'bg-white border-slate-200 text-slate-600'}`}>
                      <input type="checkbox" className="hidden" checked={has(j.id, sc)} onChange={() => toggle(j, sc, label)} />{label}
                    </label>
                  ))}
                  {!scopes.length && <span className="text-sm text-slate-400">ยังไม่มีส่วนให้กำหนดสิทธิ์</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const ACTION = { INSERT: ['ให้คะแนน', 'pill-green'], UPDATE: ['แก้ไข', 'pill-orange'], DELETE: ['ลบ', 'pill-slate'] }
const ENTITY = { adjust: 'ปรับคะแนน', score: 'คะแนน', game: 'ผลกีฬา', settings: 'ตั้งค่า' }

function Audit() {
  const people = useRows('profiles', 'created_at')
  const [who, setWho] = useState('')
  const [rows, setRows] = useState(null)
  const load = async () => {
    let q = supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300)
    if (who) q = q.eq('actor_id', who)
    const { data, error } = await q
    if (fail(error)) return
    setRows(data || [])
  }
  useEffect(() => { load() }, [who])
  useRealtime(['audit_log'], load)
  const name = (id) => { const p = people.rows.find((x) => x.id === id); return p ? (p.display_name || p.email) : '(ผู้ใช้ที่ถูกลบ)' }
  const clear = async (days) => {
    const msg = days ? `ลบประวัติที่เก่ากว่า ${days} วัน?` : 'ลบประวัติการแก้ไขทั้งหมด? (กู้คืนไม่ได้)'
    if (!(await confirmBox(msg, 'ลบประวัติ'))) return
    let q = supabase.from('audit_log').delete()
    q = days ? q.lt('created_at', new Date(Date.now() - days * 864e5).toISOString()) : q.gte('id', 0)
    const { error } = await q
    if (fail(error)) return
    notify(days ? `ลบประวัติที่เก่ากว่า ${days} วันแล้ว` : 'ลบประวัติทั้งหมดแล้ว')
    load()
  }
  return (
    <div className="space-y-4">
      <div className="flex gap-3 items-center flex-wrap">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">ทุกคน</option>
          {people.rows.filter((p) => p.role !== 'pending').map((p) => <option key={p.id} value={p.id}>{p.display_name || p.email}</option>)}
        </select>
        <button className="btn-light" onClick={load}><Icon name="refresh" size={16} /> รีเฟรช</button>
        <button className="btn-danger" onClick={() => clear(7)}>ลบที่เก่ากว่า 7 วัน</button>
        <button className="btn-danger" onClick={() => clear(0)}>ลบทั้งหมด</button>
        <span className="text-sm text-slate-500 ml-auto">แสดงล่าสุด {rows?.length ?? 0} รายการ</span>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left border-b border-slate-200">
            <th className="label p-4">เวลา</th><th className="label p-4">ผู้ทำ</th><th className="label p-4">การกระทำ</th>
            <th className="label p-4">สี</th><th className="label p-4">รายการ</th><th className="label p-4">ก่อน → หลัง</th>
          </tr></thead>
          <tbody>
            {(rows || []).map((r) => {
              const [al, ac] = ACTION[r.action] || [r.action, 'pill-slate']
              return (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-4 whitespace-nowrap text-slate-500">{new Date(r.created_at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'medium' })}</td>
                  <td className="p-4 font-semibold">{r.actor_id ? name(r.actor_id) : 'ระบบ'}</td>
                  <td className="p-4"><span className={`pill ${ac}`}>{al}</span> <span className="text-xs text-slate-400">{ENTITY[r.entity]}</span></td>
                  <td className="p-4">{r.team_name || '–'}</td>
                  <td className="p-4">{r.label || '–'}</td>
                  <td className="p-4 whitespace-nowrap">{r.old_value ?? '–'} <span className="text-slate-400">→</span> <b>{r.new_value ?? '–'}</b></td>
                </tr>
              )
            })}
            {rows && !rows.length && <tr><td colSpan={6} className="p-8 text-center text-slate-400">ยังไม่มีประวัติ</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ---------- ปรับคะแนนเอง (+/−) พร้อมเหตุผล ---------- */
function AdjustPage() {
  const teams = useRows('teams', 'sort_order')
  const sections = useRows('sections', 'sort_order')
  const games = useRows('games', 'sort_order')
  const adjs = useRows('score_adjustments', 'created_at')
  useRealtime(['score_adjustments'], () => adjs.reload())
  const [f, setF] = useState({ team_id: '', where: '', points: '', reason: '' })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const nameOf = (list, id) => list.rows.find((x) => x.id === id)?.name
  const add = async () => {
    const points = Number(f.points)
    if (!f.team_id || !points || !f.reason.trim()) return notify('เลือกสี ใส่คะแนน (+/−) และเหตุผลให้ครบ', 'err')
    const [kind, id] = f.where.split(':')
    const row = { team_id: f.team_id, points, reason: f.reason.trim(), section_id: kind === 'section' ? id : kind === 'game' ? games.rows.find((g) => g.id === id)?.section_id : null, game_id: kind === 'game' ? id : null }
    if (fail((await supabase.from('score_adjustments').insert(row)).error)) return
    notify(`ปรับคะแนน ${nameOf(teams, f.team_id)} ${points > 0 ? '+' : ''}${points} แล้ว`)
    setF({ team_id: f.team_id, where: f.where, points: '', reason: '' })
    adjs.reload()
  }
  const del = async (a) => {
    if (!(await confirmBox(`ลบการปรับคะแนน ${nameOf(teams, a.team_id)} ${a.points > 0 ? '+' : ''}${a.points} (${a.reason})?`, 'ลบ'))) return
    if (fail((await supabase.from('score_adjustments').delete().eq('id', a.id)).error)) return
    notify('ลบการปรับคะแนนแล้ว'); adjs.reload()
  }
  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-slate-500">ใช้เมื่อต้องการให้/หักคะแนนนอกเหนือจากที่ตั้งค่าไว้ (เช่น โดนหักฟาวล์ ได้คะแนนพิเศษ) คะแนนจะบวกเข้าคะแนนรวมของสีนั้นโดยตรง และลงประวัติการแก้ไข</p>
      <div className="card p-5 grid gap-3 sm:grid-cols-2">
        <label><div className="label mb-1">สี</div>
          <select className="input w-full" value={f.team_id} onChange={(e) => set('team_id', e.target.value)}>
            <option value="">เลือกสี…</option>{teams.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>
        <label><div className="label mb-1">เกี่ยวกับ</div>
          <select className="input w-full" value={f.where} onChange={(e) => set('where', e.target.value)}>
            <option value="">ทั่วไป</option>
            {sections.rows.map((x) => <option key={x.id} value={`section:${x.id}`}>ส่วน {x.name}</option>)}
            {games.rows.map((g) => <option key={g.id} value={`game:${g.id}`}>เกม {g.name}</option>)}
          </select></label>
        <label><div className="label mb-1">คะแนน (+ เพิ่ม / − หัก)</div>
          <input type="number" step="any" className="input w-full" placeholder="เช่น 2 หรือ -1.5" value={f.points} onChange={(e) => set('points', e.target.value)} /></label>
        <label><div className="label mb-1">เหตุผล</div>
          <input className="input w-full" placeholder="เช่น ฟาวล์ซ้ำ / ร่วมกิจกรรมพิเศษ" value={f.reason} onChange={(e) => set('reason', e.target.value)} /></label>
        <div className="sm:col-span-2"><button className="btn" onClick={add}>บันทึกการปรับคะแนน</button></div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left border-b border-slate-200">
            <th className="label p-4">สี</th><th className="label p-4">เกี่ยวกับ</th><th className="label p-4 text-right">คะแนน</th><th className="label p-4">เหตุผล</th><th className="p-4" />
          </tr></thead>
          <tbody>
            {[...adjs.rows].reverse().map((a) => (
              <tr key={a.id} className="border-b border-slate-100 last:border-0">
                <td className="p-4 font-semibold">{nameOf(teams, a.team_id) || '–'}</td>
                <td className="p-4">{nameOf(games, a.game_id) || nameOf(sections, a.section_id) || 'ทั่วไป'}</td>
                <td className="p-4 text-right"><span className={`pill ${a.points > 0 ? 'pill-green' : 'pill-red'}`}>{a.points > 0 ? '+' : ''}{fmt(Number(a.points))}</span></td>
                <td className="p-4">{a.reason}</td>
                <td className="p-4 text-right"><button className="btn-danger" onClick={() => del(a)}>ลบ</button></td>
              </tr>
            ))}
            {!adjs.rows.length && <tr><td colSpan={5} className="p-8 text-center text-slate-400">ยังไม่มีการปรับคะแนน</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ---------- รีเซ็ตคะแนนรายส่วน / รายเกม / รายสี / รายกรรมการ ---------- */
function ResetPage() {
  const sections = useRows('sections', 'sort_order')
  const games = useRows('games', 'sort_order')
  const teams = useRows('teams', 'sort_order')
  const criteria = useRows('criteria', 'sort_order')
  const people = useRows('profiles', 'created_at')
  const [teamId, setTeamId] = useState('')
  const [judgeId, setJudgeId] = useState('')
  const judges = people.rows.filter((p) => p.role && p.role !== 'pending')

  const run = async (msg, jobs, done) => {
    if (!(await confirmBox(`${msg}\n(กู้คืนไม่ได้)`, 'รีเซ็ต'))) return
    for (const j of jobs) { if (fail((await j).error)) return }
    notify(done)
  }
  const ids = (sec) => criteria.rows.filter((c) => c.section_id === sec.id).map((c) => c.id)
  const gamesOf = (sec) => games.rows.filter((g) => g.section_id === sec.id)

  const resetGame = (g) => run(`รีเซ็ตผลของเกม "${g.name}" (สายแข่ง + อันดับ)?`, [
    supabase.from('matches').delete().eq('game_id', g.id),
    supabase.from('game_results').delete().eq('game_id', g.id),
  ], `รีเซ็ตเกม ${g.name} แล้ว`)

  const resetCriteria = (sec, extra) => {
    const cid = ids(sec)
    if (!cid.length) return notify('ส่วนนี้ยังไม่มีหัวข้อให้คะแนน', 'info')
    let q = supabase.from('scores').delete().in('criterion_id', cid)
    if (extra?.team) q = q.eq('team_id', extra.team.id)
    if (extra?.judge) q = q.eq('judge_id', extra.judge.id)
    const who = extra?.team ? ` ของสี ${extra.team.name}` : extra?.judge ? ` ของ ${extra.judge.display_name || extra.judge.email}` : ''
    return run(`รีเซ็ตคะแนน "${sec.name}"${who}?`, [q], `รีเซ็ตคะแนน ${sec.name}${who} แล้ว`)
  }
  const resetBonus = (sec) => run(`รีเซ็ตโบนัส "${sec.name}"?`, [supabase.from('bonus_values').delete().eq('section_id', sec.id)], `รีเซ็ต ${sec.name} แล้ว`)
  const resetAll = () => run('รีเซ็ตคะแนนทั้งหมดทุกส่วน?', [
    supabase.from('scores').delete().not('id', 'is', null),
    supabase.from('matches').delete().not('id', 'is', null),
    supabase.from('game_results').delete().not('game_id', 'is', null),
    supabase.from('bonus_values').delete().not('section_id', 'is', null),
    supabase.from('score_adjustments').delete().not('id', 'is', null),
  ], 'รีเซ็ตคะแนนทั้งหมดแล้ว')

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-slate-500">ลบเฉพาะคะแนน/ผลแข่ง — ทีม หัวข้อ และการตั้งค่าไม่หาย ทุกปุ่มมีให้ยืนยันก่อน</p>
      {sections.rows.map((sec) => (
        <div key={sec.id} className="card p-5 space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="font-extrabold text-lg">{sec.name}</div>
            <span className="pill pill-slate">{sec.kind === 'rank' ? 'จัดอันดับ' : sec.kind === 'bonus' ? 'โบนัส' : 'ตามเกณฑ์'}</span>
            {sec.kind === 'criteria' && <button className="btn-danger ml-auto" onClick={() => resetCriteria(sec)}>รีเซ็ตทั้งส่วน</button>}
            {sec.kind === 'bonus' && <button className="btn-danger ml-auto" onClick={() => resetBonus(sec)}>รีเซ็ตทั้งส่วน</button>}
          </div>
          {sec.kind === 'rank' && (
            <div className="flex flex-wrap gap-2">
              {gamesOf(sec).map((g) => <button key={g.id} className="btn-danger" onClick={() => resetGame(g)}>รีเซ็ต {g.name}</button>)}
              {!gamesOf(sec).length && <span className="text-sm text-slate-400">ยังไม่มีเกม</span>}
            </div>
          )}
          {sec.kind === 'criteria' && (
            <div className="flex flex-wrap gap-2 items-center">
              <select className="input" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                <option value="">เลือกสี…</option>
                {teams.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button className="btn-danger" disabled={!teamId} onClick={() => resetCriteria(sec, { team: teams.rows.find((t) => t.id === teamId) })}>รีเซ็ตเฉพาะสีนี้</button>
              <select className="input" value={judgeId} onChange={(e) => setJudgeId(e.target.value)}>
                <option value="">เลือกกรรมการ…</option>
                {judges.map((p) => <option key={p.id} value={p.id}>{p.display_name || p.email}</option>)}
              </select>
              <button className="btn-danger" disabled={!judgeId} onClick={() => resetCriteria(sec, { judge: judges.find((p) => p.id === judgeId) })}>รีเซ็ตเฉพาะกรรมการนี้</button>
            </div>
          )}
        </div>
      ))}
      <button className="btn-danger" onClick={resetAll}>รีเซ็ตคะแนนทั้งหมด</button>
    </div>
  )
}

export function SettingsPage({ sub, me }) {
  const tabs = [['general', 'ทั่วไป'], ['teams', 'ทีม / สี'], ['users', 'ผู้ใช้และสิทธิ์'], ['adjust', 'ปรับคะแนน'], ['reset', 'รีเซ็ตคะแนน'], ['audit', 'ประวัติการแก้ไข']]
  const active = tabs.some((t) => t[0] === sub) ? sub : 'general'
  const [pending, setPending] = useState(0)
  useEffect(() => { supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'pending').then(({ count }) => setPending(count || 0)) }, [active])
  return (
    <div className="space-y-5">
      <div className="seg max-w-2xl overflow-x-auto">
        {tabs.map(([k, l]) => (
          <a key={k} href={`#/settings/${k}`} className={`seg-item ${active === k ? 'seg-item-on' : ''}`}>
            {l}{k === 'users' && pending > 0 && <span className="count">{pending}</span>}
          </a>
        ))}
      </div>
      {active === 'general' && <General />}
      {active === 'teams' && <TeamsPage />}
      {active === 'users' && <Users me={me} />}
      {active === 'adjust' && <AdjustPage />}
      {active === 'reset' && <ResetPage />}
      {active === 'audit' && <Audit />}
    </div>
  )
}
