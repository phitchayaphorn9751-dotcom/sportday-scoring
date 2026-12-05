import { useEffect, useMemo, useState } from 'react'
import { supabase, useRows, fail } from '../lib/supabase'
import { computeStandings, fmt } from '../lib/scoring'
import { GameRanks } from './Judge.jsx'
import Icon from '../Icon.jsx'
import { TeamDot } from '../Team.jsx'

/* ---------- ตารางแก้ไขได้ในตัว (เพิ่ม/แก้/ลบ) ---------- */
function EditableTable({ table, rows, reload, columns, defaults, empty = 'ยังไม่มีข้อมูล' }) {
  const patch = async (id, p) => { if (!fail((await supabase.from(table).update(p).eq('id', id)).error)) reload() }
  const add = async () => { if (!fail((await supabase.from(table).insert({ ...defaults, sort_order: rows.length + 1 })).error)) reload() }
  const del = async (r) => {
    if (!confirm(`ลบ "${r.name}" ?\nข้อมูลคะแนนที่เกี่ยวข้องจะถูกลบด้วย`)) return
    if (!fail((await supabase.from(table).delete().eq('id', r.id)).error)) reload()
  }
  const commit = (r, c, raw) => {
    const v = c.type === 'number' ? Number(raw) : raw
    if (v !== r[c.key]) patch(r.id, { [c.key]: v })
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left border-b border-slate-200">
            {columns.map((c) => <th key={c.key} className={`label p-3 ${c.w || ''}`}>{c.label}</th>)}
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
                      onChange={(e) => patch(r.id, { [c.key]: e.target.checked })} />
                  ) : c.type === 'select' ? (
                    <select className="input w-full" value={r[c.key]} onChange={(e) => commit(r, c, e.target.value)}>
                      {c.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  ) : c.type === 'color' ? (
                    <input type="color" className="w-12 h-9 rounded cursor-pointer" defaultValue={r[c.key]} onBlur={(e) => commit(r, c, e.target.value)} />
                  ) : (
                    <input key={r.id + String(r[c.key])} type={c.type || 'text'} step={c.type === 'number' ? 'any' : undefined}
                      className="input w-full" defaultValue={r[c.key]} onBlur={(e) => commit(r, c, e.target.value)} />
                  )}
                </td>
              ))}
              <td className="p-2 text-right"><button className="btn-danger" onClick={() => del(r)}>ลบ</button></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={columns.length + 1} className="p-6 text-center text-slate-400">{empty}</td></tr>}
        </tbody>
      </table>
      <div className="p-3 border-t border-slate-100"><button className="btn-dark" onClick={add}>+ เพิ่ม</button></div>
    </div>
  )
}

const H = ({ children, sub }) => (
  <div className="mb-4"><h2 className="text-xl font-extrabold">{children}</h2>{sub && <p className="text-sm text-slate-500 mt-0.5">{sub}</p>}</div>
)

/* ---------- สรุปคะแนน (เฉพาะแอดมิน) ---------- */
function Dashboard() {
  const teams = useRows('teams', 'sort_order')
  const games = useRows('games', 'sort_order')
  const results = useRows('game_results', 'game_id')
  const criteria = useRows('criteria', 'sort_order')
  const scores = useRows('scores', 'updated_at')
  const settings = useRows('settings', 'id')
  const judges = useRows('profiles', 'created_at')
  const refresh = () => [teams, games, results, criteria, scores, settings, judges].forEach((x) => x.reload())

  const s = settings.rows[0]
  const standings = useMemo(
    () => computeStandings({ teams: teams.rows, games: games.rows, results: results.rows, criteria: criteria.rows, scores: scores.rows, settings: s }),
    [teams.rows, games.rows, results.rows, criteria.rows, scores.rows, s],
  )
  const top = Math.max(1, ...standings.map((r) => r.total))
  const judgeRows = judges.rows.filter((j) => j.role !== 'pending')
  const expected = (sec) => teams.rows.length * criteria.rows.filter((c) => c.section === sec).length

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button className="btn-light" onClick={refresh}><Icon name="refresh" size={16} /> รีเฟรช</button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left border-b border-slate-200">
              <th className="label p-4">อันดับ</th><th className="label p-4">สี</th>
              <th className="label p-4 text-right">กีฬา ({s?.sport_weight}%)</th>
              <th className="label p-4 text-right">ขบวน ({s?.parade_weight}%)</th>
              <th className="label p-4 text-right">สแตนด์ ({s?.stand_weight}%)</th>
              <th className="label p-4 text-right">โบนัส</th>
              <th className="label p-4 text-right">รวม</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((r) => (
              <tr key={r.team.id} className="border-b border-slate-100 last:border-0">
                <td className="p-4"><span className={`inline-grid place-items-center w-9 h-9 rounded-full font-extrabold ${r.rank === 1 ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600'}`}>{r.rank}</span></td>
                <td className="p-3">
                  <div className="flex items-center gap-2 font-semibold"><TeamDot team={r.team} />{r.team.name}</div>
                  <div className="mt-1 h-1.5 rounded bg-slate-100 w-40"><div className="h-full rounded" style={{ width: `${(r.total / top) * 100}%`, background: r.team.color }} /></div>
                </td>
                <td className="p-3 text-right">{fmt(r.sport)} <span className="text-xs text-slate-400">({r.sportRaw}/{r.sportMax})</span></td>
                <td className="p-3 text-right">{fmt(r.parade.pct)} <span className="text-xs text-slate-400">({fmt(r.parade.raw)}/{r.parade.max})</span></td>
                <td className="p-3 text-right">{fmt(r.stand.pct)} <span className="text-xs text-slate-400">({fmt(r.stand.raw)}/{r.stand.max})</span></td>
                <td className="p-3 text-right">{r.bonus ? <span className="pill pill-green">+{fmt(r.bonus)}</span> : '–'} <span className="text-xs text-slate-400">({r.team.member_count} คน)</span></td>
                <td className="p-4 text-right font-black text-xl text-orange-600">{fmt(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <H sub="ดูว่ากรรมการแต่ละคนให้คะแนนครบหรือยัง">ความคืบหน้ากรรมการ</H>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left border-b border-slate-200"><th className="label p-4">กรรมการ</th><th className="label p-4">ขบวน</th><th className="label p-4">สแตนด์</th></tr></thead>
            <tbody>
              {judgeRows.map((j) => {
                const n = (sec) => scores.rows.filter((x) => x.judge_id === j.id && criteria.rows.find((c) => c.id === x.criterion_id)?.section === sec).length
                return (
                  <tr key={j.id} className="border-b border-slate-100 last:border-0">
                    <td className="p-3 font-semibold">{j.display_name || j.email}</td>
                    <td className="p-3">{n('parade')} / {expected('parade')}</td>
                    <td className="p-3">{n('stand')} / {expected('stand')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ---------- สี/ทีม ---------- */
function Teams() {
  const t = useRows('teams', 'sort_order')
  const s = useRows('settings', 'id')
  const mode = s.rows[0]?.bonus_mode || 'auto'
  const setMode = async (m) => { if (!fail((await supabase.from('settings').update({ bonus_mode: m }).eq('id', 1)).error)) s.reload() }
  const maxM = Math.max(0, ...t.rows.map((x) => Number(x.member_count)))
  const winners = t.rows.filter((x) => (mode === 'manual' ? x.bonus_manual : maxM > 0 && Number(x.member_count) === maxM))
  return (
    <div className="space-y-5">
      <div className="card p-5">
        <div className="font-bold">โบนัสพิเศษ (+{s.rows[0]?.bonus_points ?? 3} คะแนน)</div>
        <div className="seg mt-3 max-w-xl">
          <button className={`seg-item ${mode === 'auto' ? 'seg-item-on' : ''}`} onClick={() => setMode('auto')}>อัตโนมัติ · ตามจำนวนสมาชิก</button>
          <button className={`seg-item ${mode === 'manual' ? 'seg-item-on' : ''}`} onClick={() => setMode('manual')}>กำหนดเอง · ติ๊กเลือก</button>
        </div>
        <p className="text-sm text-slate-500 mt-3">
          {mode === 'auto' ? 'กรอกจำนวนสมาชิกด้านล่าง สีที่มีมากสุดได้โบนัส (เสมอได้ทั้งคู่)' : 'ติ๊กช่อง "ได้โบนัส" ที่สีที่ต้องการ (ไม่สนจำนวนสมาชิก)'}
          {' '}ตอนนี้ผู้ได้รับ: <b>{winners.length ? winners.map((x) => x.name).join(', ') : 'ยังไม่มี'}</b>
        </p>
      </div>
      <EditableTable table="teams" rows={t.rows} reload={t.reload} defaults={{ name: 'สีใหม่', color: '#64748b' }}
        columns={[
          { key: 'name', label: 'ชื่อสี' },
          { key: 'color', label: 'โค้ดสี', type: 'color', w: 'w-24' },
          { key: 'logo_url', label: 'โลโก้ (ลิงก์รูป)' },
          { key: 'member_count', label: 'จำนวนสมาชิก', type: 'number', w: 'w-40' },
          { key: 'bonus_manual', label: 'ได้โบนัส (โหมดกำหนดเอง)', type: 'bool', w: 'w-48', disabled: mode !== 'manual' },
        ]} />
    </div>
  )
}

/* ---------- เกมกีฬา ---------- */
function Games({ userId }) {
  const g = useRows('games', 'sort_order')
  const t = useRows('teams', 'sort_order')
  const r = useRows('game_results', 'game_id')
  return (
    <div className="space-y-6">
      <div>
        <EditableTable table="games" rows={g.rows} reload={g.reload} defaults={{ name: 'เกมใหม่' }} columns={[{ key: 'name', label: 'ชื่อเกม' }]} />
      </div>
      <div>
        <H sub="สุ่มจับคู่ → กดผู้ชนะแต่ละคู่ ระบบสรุปอันดับและแปลงเป็นคะแนนให้เอง (หรือกรอกอันดับเองก็ได้)">แผนผังและผลการแข่งขัน</H>
        <GameRanks games={g.rows} teams={t.rows} results={r.rows} reload={r.reload} userId={userId} canDraw />
      </div>
    </div>
  )
}

/* ---------- หัวข้อประเมิน ---------- */
function Criteria() {
  const c = useRows('criteria', 'sort_order')
  return (
    <>
      <EditableTable table="criteria" rows={c.rows} reload={c.reload} defaults={{ section: 'parade', name: 'หัวข้อใหม่', max_score: 5 }}
        columns={[
          { key: 'section', label: 'ส่วน', type: 'select', w: 'w-32', options: [['parade', 'ขบวน'], ['stand', 'สแตนด์']] },
          { key: 'name', label: 'หัวข้อ' },
          { key: 'description', label: 'คำอธิบาย' },
          { key: 'max_score', label: 'คะแนนเต็ม', type: 'number', w: 'w-28' },
        ]} />
    </>
  )
}

/* ---------- กรรมการ ---------- */
function Judges({ me }) {
  const p = useRows('profiles', 'created_at')
  const g = useRows('games', 'sort_order')
  const a = useRows('judge_access', 'judge_id')
  const has = (id, scope) => a.rows.some((x) => x.judge_id === id && x.scope === scope)
  const toggle = async (id, scope) => {
    const q = supabase.from('judge_access')
    const { error } = has(id, scope) ? await q.delete().match({ judge_id: id, scope }) : await q.insert({ judge_id: id, scope })
    if (!fail(error)) a.reload()
  }
  const upd = async (id, patch) => { if (!fail((await supabase.from('profiles').update(patch).eq('id', id)).error)) p.reload() }
  const remove = async (j) => {
    if (!confirm(`ลบ ${j.display_name || j.email} ออกจากระบบ?\nคะแนนที่เขาเคยให้จะถูกลบด้วย`)) return
    if (!fail((await supabase.from('profiles').delete().eq('id', j.id)).error)) p.reload()
  }
  const scopes = [['parade', 'ขบวน'], ['stand', 'สแตนด์'], ...g.rows.map((x) => ['game:' + x.id, 'เกม: ' + x.name])]
  const pending = p.rows.filter((x) => x.role === 'pending')
  const others = p.rows.filter((x) => x.role !== 'pending')

  return (
    <div className="space-y-6">
      {pending.length > 0 && (
        <div>
          <H sub="ผู้ที่ล็อกอินด้วย Google แล้วรอการอนุมัติ ดูชื่อ/อีเมล/รูปแล้วกดอนุมัติ">รออนุมัติ ({pending.length})</H>
          <div className="space-y-2">
            {pending.map((j) => (
              <div key={j.id} className="card p-4 flex items-center gap-3 !border-orange-300 bg-orange-50/40">
                {j.avatar_url && <img src={j.avatar_url} className="w-10 h-10 rounded-full" alt="" referrerPolicy="no-referrer" />}
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{j.display_name}</div>
                  <div className="text-xs text-slate-500 truncate">{j.email}</div>
                </div>
                <button className="btn-dark" onClick={() => upd(j.id, { role: 'judge' })}>อนุมัติเป็นกรรมการ</button>
                <button className="btn-danger" onClick={() => remove(j)}>ปฏิเสธ</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <H sub="แอดมิน = ทำได้ทุกอย่าง · กรรมการ = กรอกได้เฉพาะส่วนที่ติ๊กสิทธิ์ไว้">กรรมการและแอดมิน</H>
        <div className="space-y-3">
          {others.map((j) => (
            <div key={j.id} className="card p-4">
              <div className="flex items-center gap-3 flex-wrap">
                {j.avatar_url && <img src={j.avatar_url} className="w-10 h-10 rounded-full" alt="" referrerPolicy="no-referrer" />}
                <div className="flex-1 min-w-48">
                  <input key={j.display_name} className="input w-full font-semibold" defaultValue={j.display_name || ''} placeholder="ชื่อที่แสดง"
                    onBlur={(e) => e.target.value !== j.display_name && upd(j.id, { display_name: e.target.value })} />
                  <div className="text-xs text-slate-500 mt-1">{j.email}</div>
                </div>
                <span className={`pill ${j.role === 'admin' ? 'pill-blue' : 'pill-green'}`}>{j.role === 'admin' ? 'ADMIN' : 'JUDGE'}</span>
                <select className="input" value={j.role} disabled={j.id === me} onChange={(e) => upd(j.id, { role: e.target.value })}>
                  <option value="admin">แอดมิน</option><option value="judge">กรรมการ</option><option value="pending">ระงับสิทธิ์</option>
                </select>
                {j.id !== me && <button className="btn-danger" onClick={() => remove(j)}>ลบ</button>}
              </div>
              {j.role === 'judge' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {scopes.map(([sc, label]) => (
                    <label key={sc} className={`text-sm px-3 py-1 rounded-full border cursor-pointer select-none ${has(j.id, sc) ? 'bg-orange-500 text-white border-orange-500' : 'bg-white border-slate-200 text-slate-600'}`}>
                      <input type="checkbox" className="hidden" checked={has(j.id, sc)} onChange={() => toggle(j.id, sc)} />{label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ---------- ตั้งค่า ---------- */
function Settings() {
  const s = useRows('settings', 'id')
  const [f, setF] = useState(null)
  useEffect(() => { if (s.rows[0]) setF({ ...s.rows[0] }) }, [s.rows])
  if (!f) return null
  const set = (k, v) => setF({ ...f, [k]: v })
  const rp = (k, v) => setF({ ...f, rank_points: { ...f.rank_points, [k]: Number(v) } })
  const sumW = Number(f.sport_weight) + Number(f.parade_weight) + Number(f.stand_weight)
  const save = async () => {
    const { id, ...rest } = f
    if (!fail((await supabase.from('settings').update(rest).eq('id', 1)).error)) { s.reload(); alert('บันทึกแล้ว') }
  }
  const Num = ({ k, label, hint }) => (
    <label className="block"><span className="label">{label}</span>
      <input type="number" step="any" className="input w-full mt-1" value={f[k]} onChange={(e) => set(k, e.target.value)} />
      {hint && <span className="text-xs text-slate-400">{hint}</span>}</label>
  )
  return (
    <div className="space-y-4 max-w-2xl">
      <div className="card p-5 space-y-4">
        <label className="block"><span className="label">ชื่องาน</span><input className="input w-full mt-1" value={f.event_name} onChange={(e) => set('event_name', e.target.value)} /></label>
        <div className="grid grid-cols-3 gap-3">
          <Num k="sport_weight" label="น้ำหนักกีฬา (%)" /><Num k="parade_weight" label="น้ำหนักขบวน (%)" /><Num k="stand_weight" label="น้ำหนักสแตนด์ (%)" />
        </div>
        <p className={`text-xs ${sumW === 100 ? 'text-slate-400' : 'text-amber-600'}`}>รวมน้ำหนัก = {sumW}% {sumW !== 100 && '(ปกติควรเป็น 100)'}</p>
        <div>
          <span className="label">คะแนนกีฬาต่ออันดับ</span>
          <div className="grid grid-cols-4 gap-3 mt-1">
            {[1, 2, 3, 4].map((n) => (
              <label key={n} className="block text-xs text-slate-500">ที่ {n}
                <input type="number" step="any" className="input w-full" value={f.rank_points[n] ?? 0} onChange={(e) => rp(String(n), e.target.value)} /></label>
            ))}
          </div>
        </div>
        <Num k="bonus_points" label="โบนัสสีที่มีสมาชิกมากสุด (คะแนน)" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.trim_extremes} onChange={(e) => set('trim_extremes', e.target.checked)} />
          ตัดคะแนนสูงสุดและต่ำสุดก่อนเฉลี่ย (ใช้เมื่อมีกรรมการ ≥ 5 คนต่อหัวข้อ)</label>
        <label className="flex items-center gap-2 text-sm font-semibold text-red-600"><input type="checkbox" checked={f.locked} onChange={(e) => set('locked', e.target.checked)} />
          🔒 ล็อกผล (กรรมการแก้คะแนนไม่ได้ แอดมินยังแก้ได้)</label>
        <button className="btn-dark" onClick={save}>บันทึกการตั้งค่า</button>
      </div>
    </div>
  )
}

/* ---------- ประวัติการแก้ไข (Audit Log) ---------- */
const ACTION = { INSERT: ['ให้คะแนน', 'pill-green'], UPDATE: ['แก้ไข', 'pill-orange'], DELETE: ['ลบ', 'pill-slate'] }
const ENTITY = { score: 'คะแนน', game: 'ผลกีฬา', settings: 'ตั้งค่า' }

function Audit() {
  const people = useRows('profiles', 'created_at')
  const [who, setWho] = useState('')
  const [rows, setRows] = useState(null)
  const load = async () => {
    let q = supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300)
    if (who) q = q.eq('actor_id', who)
    const { data, error } = await q
    if (error) { alert(error.message); return }
    setRows(data || [])
  }
  useEffect(() => { load() }, [who])
  const name = (id) => { const p = people.rows.find((x) => x.id === id); return p ? (p.display_name || p.email) : '(ผู้ใช้ที่ถูกลบ)' }
  return (
    <div className="space-y-4">
      <div className="flex gap-3 items-center flex-wrap">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">ทุกคน</option>
          {people.rows.filter((p) => p.role !== 'pending').map((p) => <option key={p.id} value={p.id}>{p.display_name || p.email}</option>)}
        </select>
        <button className="btn-light" onClick={load}><Icon name="refresh" size={16} /> รีเฟรช</button>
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

export default function Admin({ tab }) {
  const [me, setMe] = useState(null)
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setMe(data.user?.id)) }, [])
  return (
    <div>
      {tab === 'dash' && <Dashboard />}
      {tab === 'teams' && <Teams />}
      {tab === 'games' && <Games userId={me} />}
      {tab === 'criteria' && <Criteria />}
      {tab === 'judges' && <Judges me={me} />}
      {tab === 'audit' && <Audit />}
      {tab === 'settings' && <Settings />}
    </div>
  )
}
