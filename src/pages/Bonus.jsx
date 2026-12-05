import { supabase, useRows, fail, notify } from '../lib/supabase'
import { TeamDot } from '../Team.jsx'

/* ส่วน "โบนัส" ในหน้ากรอกคะแนน (แอดมินเท่านั้น): คะแนน · โหมด ใส่จำนวน/ติ๊ก · จำนวนสมาชิกและช่องติ๊กของแต่ละสี */
export default function Bonus({ onChanged }) {
  const s = useRows('settings', 'id')
  const t = useRows('teams', 'sort_order')
  const st = s.rows[0]
  const mode = st?.bonus_mode || 'auto'
  const setMode = async (m) => {
    if (m === mode) return
    if (fail((await supabase.from('settings').update({ bonus_mode: m }).eq('id', 1)).error)) return
    notify(m === 'auto' ? 'โบนัส: ใช้โหมดใส่จำนวนสมาชิก' : 'โบนัส: ใช้โหมดติ๊กเลือกเอง'); s.reload(); onChanged?.()
  }
  const savePoints = async (v) => {
    if (fail((await supabase.from('settings').update({ bonus_points: Number(v) }).eq('id', 1)).error)) return
    notify(`ตั้งคะแนนโบนัสเป็น ${v} แล้ว`); s.reload(); onChanged?.()
  }
  const patchTeam = async (team, p, msg) => {
    if (!fail((await supabase.from('teams').update(p).eq('id', team.id)).error)) notify(msg)
    t.reload(); onChanged?.()
  }
  const maxM = Math.max(0, ...t.rows.map((x) => Number(x.member_count)))
  const gets = (x) => (mode === 'manual' ? Boolean(x.bonus_manual) : maxM > 0 && Number(x.member_count) === maxM)
  const winners = t.rows.filter(gets)
  return (
    <div>
      <div className="mb-3">
        <div className="font-extrabold text-lg">โบนัสพิเศษ</div>
        <div className="text-sm text-slate-500">บวกเข้าคะแนนรวมของสีที่ได้รับ · เลือกว่าจะใส่จำนวนสมาชิกหรือติ๊กเลือกเอง</div>
      </div>
      <div className="card p-5 space-y-5">
        <div className="flex items-end gap-4 flex-wrap">
          <label className="block"><span className="label">คะแนนโบนัส</span>
            <input key={st?.bonus_points} type="number" step="any" className="input w-40 mt-1" defaultValue={st?.bonus_points ?? 3}
              onBlur={(e) => Number(e.target.value) !== Number(st?.bonus_points) && savePoints(e.target.value)} /></label>
          <div className="seg max-w-xl flex-1 min-w-72">
            <button className={`seg-item ${mode === 'auto' ? 'seg-item-on' : ''}`} onClick={() => setMode('auto')}>ใส่จำนวน · สีที่มีสมาชิกมากสุดได้</button>
            <button className={`seg-item ${mode === 'manual' ? 'seg-item-on' : ''}`} onClick={() => setMode('manual')}>ติ๊กเลือก · เลือกสีที่ได้เอง</button>
          </div>
        </div>
        <p className="text-sm text-slate-500">
          {mode === 'auto' ? 'กรอกจำนวนสมาชิกของแต่ละสี สีที่มีมากสุดได้โบนัส (เสมอได้ทั้งคู่)' : 'ติ๊กช่อง "ได้โบนัส" ให้สีที่ต้องการ'}
          {' '}ตอนนี้ผู้ได้รับ: <b>{winners.length ? winners.map((x) => x.name).join(', ') : 'ยังไม่มี'}</b>
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left border-b border-slate-200">
              <th className="label py-2 pr-4">สี</th><th className="label py-2 pr-4">จำนวนสมาชิก</th><th className="label py-2">ได้โบนัส</th>
            </tr></thead>
            <tbody>
              {t.rows.map((x) => (
                <tr key={x.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2.5 pr-4 font-semibold"><div className="flex items-center gap-2"><TeamDot team={x} />{x.name}</div></td>
                  <td className="py-2.5 pr-4">
                    <input key={x.member_count} type="number" min="0" className="input w-32" defaultValue={x.member_count} disabled={mode !== 'auto'}
                      onBlur={(e) => Number(e.target.value) !== Number(x.member_count) && patchTeam(x, { member_count: Number(e.target.value) || 0 }, `ตั้งจำนวนสมาชิก ${x.name} เป็น ${Number(e.target.value) || 0} แล้ว`)} />
                  </td>
                  <td className="py-2.5">
                    {mode === 'manual'
                      ? <input type="checkbox" className="w-5 h-5 accent-orange-500" checked={Boolean(x.bonus_manual)}
                          onChange={(e) => patchTeam(x, { bonus_manual: e.target.checked }, `${e.target.checked ? 'ให้' : 'ยกเลิก'}โบนัส ${x.name} แล้ว`)} />
                      : gets(x) ? <span className="pill pill-green">ได้โบนัส</span> : <span className="text-slate-300">–</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

