import { useEffect, useMemo, useState } from 'react'
import { supabase, useRows, fail } from '../lib/supabase'
import Icon from '../Icon.jsx'
import { TeamDot } from '../Team.jsx'

/* ---------- กรอกอันดับแต่ละเกม (ใช้ทั้งหน้ากรรมการและหน้าแอดมิน) ---------- */
export function GameRanks({ games, teams, results, reload, userId, disabled }) {
  const setRank = async (gameId, teamId, v) => {
    const { error } = v === ''
      ? await supabase.from('game_results').delete().match({ game_id: gameId, team_id: teamId })
      : await supabase.from('game_results').upsert({ game_id: gameId, team_id: teamId, rank: Number(v), updated_by: userId })
    if (!fail(error)) reload()
  }
  if (!games.length) return <p className="text-sm text-slate-500">ยังไม่มีเกมที่คุณมีสิทธิ์กรอก</p>
  return (
    <div className="space-y-3">
      {games.map((g) => (
        <div key={g.id} className="card p-5">
          <div className="font-bold">{g.name}</div>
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
        </div>
      ))}
    </div>
  )
}

/* ---------- ปุ่มตัวเลขให้คะแนน (กดง่าย ไม่ต้องพิมพ์) ---------- */
function ScorePicker({ max, value, onChange, disabled }) {
  const m = Number(max)
  if (m > 10) {
    return <input type="number" inputMode="decimal" step="0.5" min="0" max={m} disabled={disabled} className="input w-24 text-right"
      value={value} onChange={(e) => onChange(e.target.value)} />
  }
  const v = value === '' ? null : Number(value)
  const base = v === null ? null : Math.floor(v)
  const half = v !== null && v % 1 !== 0
  const nums = Array.from({ length: Math.floor(m) + 1 }, (_, i) => i)
  return (
    <div className="flex flex-wrap gap-2">
      {nums.map((n) => (
        <button key={n} type="button" disabled={disabled} onClick={() => onChange(String(n))}
          className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl text-base font-bold border transition disabled:opacity-50 ${
            base === n ? 'bg-orange-500 text-white border-orange-500 shadow-md shadow-orange-500/30' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 active:scale-95'}`}>
          {n}
        </button>
      ))}
      <button type="button" disabled={disabled || v === null || (!half && v >= m)}
        onClick={() => onChange(String(half ? v - 0.5 : v + 0.5))}
        className={`h-11 sm:h-12 px-3 rounded-2xl text-sm font-bold border transition disabled:opacity-30 ${half ? 'bg-orange-100 text-orange-600 border-orange-300' : 'bg-white border-slate-200 text-slate-500'}`}>
        +½
      </button>
    </div>
  )
}

/* ---------- ฟอร์มให้คะแนน 1 สี ---------- */
function TeamForm({ team, criteria, mine, userId, onSaved, onNext, disabled }) {
  const rowsOf = useMemo(() => mine.filter((m) => m.team_id === team.id), [mine, team.id])
  const initial = useMemo(() => {
    const o = {}
    criteria.forEach((c) => { const s = rowsOf.find((m) => m.criterion_id === c.id); o[c.id] = s ? String(s.score) : '' })
    return o
  }, [criteria, rowsOf])
  const initialNote = rowsOf.find((m) => m.note)?.note || ''
  const [vals, setVals] = useState(initial)
  const [note, setNote] = useState(initialNote)
  const [saved, setSaved] = useState(false)
  useEffect(() => { setVals(initial); setNote(initialNote); setSaved(false) }, [initial, initialNote, team.id])

  const max = criteria.reduce((s, c) => s + Number(c.max_score), 0)
  const total = criteria.reduce((s, c) => s + (Number(vals[c.id]) || 0), 0)
  const filled = criteria.filter((c) => vals[c.id] !== '').length

  const save = async () => {
    const rows = []
    for (const c of criteria) {
      if (vals[c.id] === '') continue
      const n = Number(vals[c.id])
      if (n < 0 || n > Number(c.max_score)) return alert(`"${c.name}" ต้องอยู่ระหว่าง 0 – ${c.max_score}`)
      rows.push({ judge_id: userId, team_id: team.id, criterion_id: c.id, score: n, note: note.trim() || null })
    }
    if (!rows.length) return alert('ยังไม่ได้เลือกคะแนน')
    const { error } = await supabase.from('scores').upsert(rows, { onConflict: 'judge_id,team_id,criterion_id' })
    if (fail(error)) return
    setSaved(true)
    await onSaved()
    if (filled === criteria.length) onNext?.()
  }

  return (
    <div className="card p-5 sm:p-6" style={{ borderTop: `5px solid ${team.color}` }}>
      <div className="flex items-center gap-3">
        <TeamDot team={team} size={14} />
        <div className="text-xl font-extrabold">{team.name}</div>
        <span className={`pill ml-auto ${filled === criteria.length ? 'pill-green' : 'pill-orange'}`}>{filled}/{criteria.length} หัวข้อ</span>
      </div>

      <div className="mt-5 space-y-6">
        {criteria.map((c) => (
          <div key={c.id}>
            <div className="flex items-baseline justify-between gap-3">
              <div className="font-bold">{c.name}</div>
              <div className="text-xs font-semibold text-slate-400 shrink-0">เต็ม {c.max_score}</div>
            </div>
            {c.description && <div className="text-sm text-slate-500 mt-0.5 mb-3">{c.description}</div>}
            <ScorePicker max={c.max_score} value={vals[c.id] ?? ''} disabled={disabled}
              onChange={(v) => { setVals({ ...vals, [c.id]: v }); setSaved(false) }} />
          </div>
        ))}
      </div>

      <label className="block mt-6">
        <span className="label">หมายเหตุ (ไม่บังคับ)</span>
        <textarea rows={2} disabled={disabled} className="input w-full mt-1.5" placeholder="เช่น จุดเด่น/ข้อสังเกตของสีนี้"
          value={note} onChange={(e) => { setNote(e.target.value); setSaved(false) }} />
      </label>

      <div className="mt-5 flex items-center justify-between gap-3">
        <div className="text-sm">รวม <b className="text-lg">{total}</b> / {max}</div>
        <button className="btn-dark px-6" disabled={disabled} onClick={save}>{saved ? '✓ บันทึกแล้ว' : 'บันทึกคะแนน'}</button>
      </div>
    </div>
  )
}

/* ---------- ใบให้คะแนน: แท็บสลับสี + ฟอร์ม ---------- */
function Sheet({ section, label, teams, criteria, mine, userId, onSaved, onBack, disabled }) {
  const [teamId, setTeamId] = useState(teams[0]?.id)
  const cs = criteria.filter((c) => c.section === section)
  const isDone = (t) => cs.length > 0 && cs.every((c) => mine.some((m) => m.team_id === t.id && m.criterion_id === c.id))
  const team = teams.find((t) => t.id === teamId) || teams[0]
  const idx = teams.findIndex((t) => t.id === team?.id)
  if (!team) return <p className="text-sm text-slate-500">ยังไม่มีสีในระบบ</p>

  return (
    <div>
      <button className="flex items-center gap-1 text-sm font-bold text-slate-500 hover:text-slate-900 mb-4" onClick={onBack}>
        ← กลับหน้าภารกิจ
      </button>
      <h2 className="text-2xl font-extrabold mb-4">{label}</h2>
      <div className="flex gap-2 overflow-x-auto pb-3 -mx-1 px-1">
        {teams.map((t) => (
          <button key={t.id} onClick={() => setTeamId(t.id)}
            className={`shrink-0 inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold border transition ${
              t.id === team.id ? 'bg-slate-900 text-white border-slate-900 shadow-md' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            <TeamDot team={t} />{t.name}
            {isDone(t) && <span className={`text-xs ${t.id === team.id ? 'text-emerald-300' : 'text-emerald-600'}`}>✓</span>}
          </button>
        ))}
      </div>
      <TeamForm key={team.id + section} team={team} criteria={cs} mine={mine} userId={userId} onSaved={onSaved} disabled={disabled}
        onNext={() => teams[idx + 1] && setTeamId(teams[idx + 1].id)} />
    </div>
  )
}

/* ---------- หน้าหลักกรรมการ ---------- */
export default function Judge({ profile }) {
  const isAdmin = profile.role === 'admin'
  const teams = useRows('teams', 'sort_order')
  const games = useRows('games', 'sort_order')
  const criteria = useRows('criteria', 'sort_order')
  const results = useRows('game_results', 'game_id')
  const settings = useRows('settings', 'id')
  const [access, setAccess] = useState([])
  const [mine, setMine] = useState([])
  const [view, setView] = useState(null)

  const loadMine = async () => {
    const { data } = await supabase.from('scores').select('*').eq('judge_id', profile.id)
    setMine(data || [])
  }
  useEffect(() => {
    loadMine()
    supabase.from('judge_access').select('scope').eq('judge_id', profile.id).then(({ data }) => setAccess((data || []).map((a) => a.scope)))
  }, [profile.id])

  const can = (scope) => isAdmin || access.includes(scope)
  const myGames = games.rows.filter((g) => can('game:' + g.id))
  const locked = settings.rows[0]?.locked
  const disabled = Boolean(locked && !isAdmin)

  const sectionDone = (sec) => {
    const cs = criteria.rows.filter((c) => c.section === sec)
    return teams.rows.filter((t) => cs.length && cs.every((c) => mine.some((m) => m.team_id === t.id && m.criterion_id === c.id))).length
  }
  const gamesDone = myGames.filter((g) => teams.rows.length && teams.rows.every((t) => results.rows.some((r) => r.game_id === g.id && r.team_id === t.id))).length

  const missions = [
    can('parade') && { key: 'parade', title: 'ประเมินขบวนพาเหรด', desc: 'ความสวยงาม ความคิดสร้างสรรค์ ความพร้อมเพรียง ธีม', done: sectionDone('parade'), total: teams.rows.length, unit: 'สี', icon: 'users' },
    can('stand') && { key: 'stand', title: 'ประเมินสแตนด์เชียร์', desc: 'ความสวยงาม ความสะอาด ความเรียบร้อยหลังจบกิจกรรม', done: sectionDone('stand'), total: teams.rows.length, unit: 'สี', icon: 'grid' },
    myGames.length > 0 && { key: 'games', title: 'บันทึกผลกีฬา', desc: 'กรอกอันดับของแต่ละสีในแต่ละเกม', done: gamesDone, total: myGames.length, unit: 'เกม', icon: 'trophy' },
  ].filter(Boolean)

  const lockBanner = locked && (
    <div className="mb-4 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm font-semibold text-red-600">
      🔒 แอดมินปิดรับคะแนนแล้ว {isAdmin ? '(แอดมินยังแก้ได้)' : 'แก้ไขไม่ได้'}
    </div>
  )

  if (!missions.length) {
    return <div className="card p-8 text-center text-slate-600">คุณอนุมัติแล้ว แต่ยังไม่ได้รับสิทธิ์ให้คะแนนส่วนใด กรุณาแจ้งแอดมิน</div>
  }

  if (view === 'parade' || view === 'stand') {
    return (
      <>
        {lockBanner}
        <Sheet section={view} label={view === 'parade' ? 'ประเมินขบวนพาเหรด' : 'ประเมินสแตนด์เชียร์'} teams={teams.rows} criteria={criteria.rows}
          mine={mine} userId={profile.id} onSaved={loadMine} onBack={() => setView(null)} disabled={disabled} />
      </>
    )
  }
  if (view === 'games') {
    return (
      <>
        {lockBanner}
        <button className="flex items-center gap-1 text-sm font-bold text-slate-500 hover:text-slate-900 mb-4" onClick={() => setView(null)}>← กลับหน้าภารกิจ</button>
        <h2 className="text-2xl font-extrabold mb-4">บันทึกผลกีฬา</h2>
        <GameRanks games={myGames} teams={teams.rows} results={results.rows} reload={results.reload} userId={profile.id} disabled={disabled} />
      </>
    )
  }

  return (
    <div>
      {lockBanner}
      <div className="mb-5">
        <div className="text-slate-500 text-sm">สวัสดี</div>
        <div className="text-2xl font-extrabold">{profile.display_name || profile.email}</div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {missions.map((m) => {
          const complete = m.total > 0 && m.done === m.total
          return (
            <button key={m.key} onClick={() => setView(m.key)} className="card p-5 text-left transition hover:shadow-md hover:border-orange-300 active:scale-[0.99]">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 grid place-items-center shrink-0"><Icon name={m.icon} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold text-lg leading-tight">{m.title}</div>
                  <div className="text-sm text-slate-500 mt-1">{m.desc}</div>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-between text-sm">
                <span className={`pill ${complete ? 'pill-green' : 'pill-orange'}`}>{complete ? 'ครบแล้ว' : 'ยังไม่ครบ'}</span>
                <span className="font-bold">ให้คะแนนแล้ว {m.done}/{m.total} {m.unit}</span>
              </div>
              <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${m.total ? (m.done / m.total) * 100 : 0}%` }} />
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
