import { supabase, fail, notify } from '../lib/supabase'
import { TeamDot } from '../Team.jsx'
import { bonusWinners } from '../lib/scoring'

/* ส่วนชนิด "โบนัส" ในหน้ากรอกคะแนน (แอดมินเท่านั้น)
   ชื่อ/คะแนน/วิธีให้ (ใส่จำนวน หรือ ติ๊กเลือก) ตั้งที่หน้าเกณฑ์การให้คะแนน — ที่นี่กรอกค่าของแต่ละสี */
export default function Bonus({ section, teams, values, reload, disabled }) {
  const mode = section.bonus_mode === 'tick' ? 'tick' : 'count'
  const rowOf = (t) => values.find((v) => v.section_id === section.id && v.team_id === t.id)
  const winners = bonusWinners(section, teams, values)
  const gets = (t) => winners.some((w) => w.id === t.id)

  const save = async (t, patch, msg) => {
    const cur = rowOf(t)
    const row = { section_id: section.id, team_id: t.id, amount: cur?.amount ?? 0, ticked: cur?.ticked ?? false, ...patch, updated_at: new Date().toISOString() }
    if (!fail((await supabase.from('bonus_values').upsert(row, { onConflict: 'section_id,team_id' })).error)) notify(msg)
    reload()
  }

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div>
          <div className="font-extrabold text-lg">{section.name}</div>
          <div className="text-sm text-slate-500">
            {mode === 'count' ? 'ใส่จำนวนของแต่ละสี สีที่มีมากสุดได้โบนัส (เสมอได้ทั้งคู่)' : 'ติ๊กเลือกสีที่ได้โบนัส'}
          </div>
        </div>
        <span className="pill pill-green ml-auto">+{section.points} คะแนน</span>
      </div>

      <p className="text-sm text-slate-500">
        ตอนนี้ผู้ได้รับ: <b>{winners.length ? winners.map((x) => x.name).join(', ') : 'ยังไม่มี'}</b>
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left border-b border-slate-200">
            <th className="label py-2 pr-4">สี</th>
            <th className="label py-2 pr-4">{mode === 'count' ? 'จำนวน' : 'ได้โบนัส'}</th>
            <th className="label py-2">สถานะ</th>
          </tr></thead>
          <tbody>
            {teams.map((t) => {
              const row = rowOf(t)
              return (
                <tr key={t.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2.5 pr-4 font-semibold"><div className="flex items-center gap-2"><TeamDot team={t} />{t.name}</div></td>
                  <td className="py-2.5 pr-4">
                    {mode === 'count' ? (
                      <input key={row?.amount} type="number" min="0" step="any" className="input w-32" defaultValue={row?.amount ?? 0} disabled={disabled}
                        onBlur={(e) => Number(e.target.value) !== Number(row?.amount ?? 0) && save(t, { amount: Number(e.target.value) || 0 }, `บันทึก ${section.name} ของ ${t.name} = ${Number(e.target.value) || 0} แล้ว`)} />
                    ) : (
                      <input type="checkbox" className="w-5 h-5 accent-orange-500" checked={Boolean(row?.ticked)} disabled={disabled}
                        onChange={(e) => save(t, { ticked: e.target.checked }, `${e.target.checked ? 'ให้' : 'ยกเลิก'}${section.name} ${t.name} แล้ว`)} />
                    )}
                  </td>
                  <td className="py-2.5">{gets(t) ? <span className="pill pill-green">ได้ +{section.points}</span> : <span className="text-slate-300">–</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
