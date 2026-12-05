import { useEffect, useMemo, useState } from 'react'
import { supabase, useRows, fail, notify } from '../lib/supabase'
import { TeamDot, inkOn, tint } from '../Team.jsx'
import { GameRanks } from './Bracket.jsx'
import Bonus from './Bonus.jsx'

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
      if (n < 0 || n > Number(c.max_score)) return notify(`"${c.name}" ต้องอยู่ระหว่าง 0 – ${c.max_score}`, 'err')
      rows.push({ judge_id: userId, team_id: team.id, criterion_id: c.id, score: n, note: note.trim() || null })
    }
    if (!rows.length) return notify('ยังไม่ได้เลือกคะแนน', 'err')
    const { error } = await supabase.from('scores').upsert(rows, { onConflict: 'judge_id,team_id,criterion_id' })
    if (fail(error)) return
    setSaved(true)
    notify(`บันทึกคะแนน ${team.name} แล้ว (${rows.length} หัวข้อ รวม ${total}/${max})`)
    await onSaved()
    if (filled === criteria.length) onNext?.()
  }

  return (
    <div className="card overflow-hidden" style={{ border: `2px solid ${team.color}` }}>
      <div className="flex items-center gap-3 px-5 sm:px-6 py-4" style={{ background: team.color, color: inkOn(team.color) }}>
        {team.logo_url && <TeamDot team={team} size={16} />}
        <div className="text-2xl font-extrabold tracking-tight">{team.name}</div>
        <span className="ml-auto rounded-full px-3 py-1 text-xs font-extrabold" style={{ background: inkOn(team.color) === '#fff' ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.14)' }}>
          {filled === criteria.length ? '✓ ครบ ' : ''}{filled}/{criteria.length} หัวข้อ
        </span>
      </div>
      <div className="p-5 sm:p-6">

      <div className="space-y-6">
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
    </div>
  )
}

/* ---------- ส่วนแบบประเมินหัวข้อ: แท็บสลับสี + ฟอร์ม ---------- */
function CriteriaSheet({ section, teams, criteria, mine, userId, onSaved, disabled }) {
  const [teamId, setTeamId] = useState(teams[0]?.id)
  const cs = criteria.filter((c) => c.section_id === section.id)
  const isDone = (t) => cs.length > 0 && cs.every((c) => mine.some((m) => m.team_id === t.id && m.criterion_id === c.id))
  const team = teams.find((t) => t.id === teamId) || teams[0]
  const idx = teams.findIndex((t) => t.id === team?.id)
  if (!team) return <p className="text-sm text-slate-500">ยังไม่มีสีในระบบ</p>
  if (!cs.length) return <p className="text-sm text-slate-500">ส่วนนี้ยังไม่มีหัวข้อประเมิน (แอดมินเพิ่มได้ที่เมนู เกณฑ์การให้คะแนน)</p>
  return (
    <div>
      <div className="flex gap-2 overflow-x-auto pb-3 -mx-1 px-1">
        {teams.map((t) => (
          <button key={t.id} onClick={() => setTeamId(t.id)}
            style={t.id === team.id
              ? { background: t.color, borderColor: t.color, color: inkOn(t.color), boxShadow: `0 6px 16px ${tint(t.color, 0.4)}` }
              : { borderColor: tint(t.color, 0.6) }}
            className={`shrink-0 inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold border-2 transition ${
              t.id === team.id ? '' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
            {t.id !== team.id && <TeamDot team={t} />}{t.name}
            {isDone(t) && <span className="text-xs">✓</span>}
          </button>
        ))}
      </div>
      <TeamForm key={team.id + section.id} team={team} criteria={cs} mine={mine} userId={userId} onSaved={onSaved} disabled={disabled}
        onNext={() => teams[idx + 1] && setTeamId(teams[idx + 1].id)} />
    </div>
  )
}

/* ---------- หน้ากรอกคะแนน: แท็บด้านบน = ส่วนที่แอดมินตั้งไว้ ---------- */
export default function Judge({ profile }) {
  const isAdmin = profile.role === 'admin'
  const teams = useRows('teams', 'sort_order')
  const sections = useRows('sections', 'sort_order')
  const games = useRows('games', 'sort_order')
  const criteria = useRows('criteria', 'sort_order')
  const results = useRows('game_results', 'game_id')
  const settings = useRows('settings', 'id')
  const [access, setAccess] = useState([])
  const [mine, setMine] = useState([])
  const [tab, setTab] = useState(null)

  const loadMine = async () => {
    const { data } = await supabase.from('scores').select('*').eq('judge_id', profile.id)
    setMine(data || [])
  }
  useEffect(() => {
    loadMine()
    supabase.from('judge_access').select('scope').eq('judge_id', profile.id).then(({ data }) => setAccess((data || []).map((a) => a.scope)))
  }, [profile.id])

  const can = (scope) => isAdmin || access.includes(scope)
  // เกมที่กรอกได้ในส่วนแบบจัดอันดับ (มีสิทธิ์ทั้งส่วน หรือเฉพาะเกม)
  const gamesOf = (sec) => games.rows.filter((g) => g.section_id === sec.id && (can('section:' + sec.id) || can('game:' + g.id)))
  const mySections = sections.rows.filter((sec) => (sec.kind === 'criteria' ? can('section:' + sec.id) : gamesOf(sec).length > 0 || can('section:' + sec.id)))

  const progress = (sec) => {
    if (sec.kind === 'criteria') {
      const cs = criteria.rows.filter((c) => c.section_id === sec.id)
      const done = teams.rows.filter((t) => cs.length && cs.every((c) => mine.some((m) => m.team_id === t.id && m.criterion_id === c.id))).length
      return [done, teams.rows.length]
    }
    const gs = gamesOf(sec)
    return [gs.filter((g) => teams.rows.length && teams.rows.every((t) => results.rows.some((r) => r.game_id === g.id && r.team_id === t.id))).length, gs.length]
  }

  const locked = settings.rows[0]?.locked
  const disabled = Boolean(locked && !isAdmin)
  const onBonus = isAdmin && tab === 'bonus'
  const active = onBonus ? null : (mySections.find((s) => s.id === tab) || mySections[0])
  // โบนัส: สีที่ได้รับตอนนี้ (ใช้โชว์สถานะบนแท็บ)
  const bonusMode = settings.rows[0]?.bonus_mode || 'auto'
  const maxM = Math.max(0, ...teams.rows.map((x) => Number(x.member_count)))
  const bonusCount = teams.rows.filter((x) => (bonusMode === 'manual' ? x.bonus_manual : maxM > 0 && Number(x.member_count) === maxM)).length

  if (!mySections.length) {
    return (
      <div className="card p-8 text-center text-slate-600">
        {sections.loading ? 'กำลังโหลด…'
          : isAdmin && sections.rows.length === 0 ? <>ยังไม่มี "ส่วน" การให้คะแนนในระบบ ไปสร้างที่เมนู <a className="font-bold text-orange-600" href="#/criteria">เกณฑ์การให้คะแนน</a> (ถ้าเพิ่งอัปเกรด ให้รัน migration-4.sql ใน Supabase ก่อน)</>
          : isAdmin ? 'ส่วนที่มีอยู่ยังไม่มีเกมหรือหัวข้อให้กรอก เพิ่มได้ที่เมนู เกณฑ์การให้คะแนน'
          : 'ยังไม่ได้รับสิทธิ์ให้คะแนนส่วนใด กรุณาแจ้งแอดมินให้กำหนดสิทธิ์'}
      </div>
    )
  }

  return (
    <div>
      {locked && (
        <div className="mb-4 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm font-semibold text-red-600">
          🔒 แอดมินปิดรับคะแนนแล้ว {isAdmin ? '(แอดมินยังแก้ได้)' : 'แก้ไขไม่ได้'}
        </div>
      )}
      <div className="seg mb-5 overflow-x-auto">
        {mySections.map((s) => {
          const [d, t] = progress(s)
          return (
            <button key={s.id} onClick={() => setTab(s.id)} className={`seg-item shrink-0 ${active?.id === s.id ? 'seg-item-on' : ''}`}>
              {s.name}
              <span className={`count ${t > 0 && d === t ? '!bg-emerald-500' : ''}`}>{d}/{t}</span>
            </button>
          )
        })}
        {isAdmin && (
          <button onClick={() => setTab('bonus')} className={`seg-item shrink-0 ${onBonus ? 'seg-item-on' : ''}`}>
            ⭐ โบนัส
            <span className={`count ${bonusCount > 0 ? '!bg-emerald-500 !text-white' : ''}`}>{bonusCount > 0 ? '✓' : '–'}</span>
          </button>
        )}
      </div>

      {onBonus && <Bonus onChanged={() => { teams.reload(); settings.reload() }} />}
      {active?.kind === 'criteria' && (
        <CriteriaSheet key={active.id} section={active} teams={teams.rows} criteria={criteria.rows} mine={mine}
          userId={profile.id} onSaved={loadMine} disabled={disabled} />
      )}
      {active?.kind === 'rank' && (
        <GameRanks games={gamesOf(active)} teams={teams.rows} results={results.rows} reload={results.reload}
          userId={profile.id} disabled={disabled} canDraw={isAdmin} />
      )}
    </div>
  )
}
