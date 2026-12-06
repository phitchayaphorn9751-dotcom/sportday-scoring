import { useState } from 'react'
import { fmt, bonusWinners, isMultiRound } from '../lib/scoring'
import { roundName, matchTotals } from '../lib/bracket.js'
import { TeamDot, inkOn, tint } from '../Team.jsx'
import { notify } from '../lib/supabase'

const MEDAL = ['🥇', '🥈', '🥉', '🏅']

/** จัดอันดับตามคะแนนมาก→น้อย (คะแนนเท่ากัน = อันดับเดียวกัน) */
function placed(items, key) {
  const s = [...items].sort((a, b) => b[key] - a[key])
  let r = 0
  return s.map((x, i) => {
    if (i === 0 || Math.abs(s[i - 1][key] - x[key]) > 1e-9) r = i + 1
    return { ...x, place: r }
  })
}

const names = (list) => list.map((t) => t.name).join(' และ ')

/** สรุปหน้าเดียวสำหรับพิธีกร: ใครชนะ ชนะอะไร ได้คะแนนเท่าไหร่ + สคริปต์พร้อมอ่าน */
/* แต้มแต่ละเกม แต่ละคู่ แต่ละยก — อยู่ในสรุปสำหรับพิธีกร */
export function GameScores({ sections, games, matches, teams, results }) {
  const teamOf = (id) => teams.find((t) => t.id === id)
  const list = games.filter((g) => sections.some((x) => x.id === g.section_id && x.kind === 'rank'))
  if (!list.length) return null
  const Team = ({ id, win }) => {
    const t = teamOf(id)
    return t ? <span className={`inline-flex items-center gap-1.5 ${win ? 'font-extrabold' : 'text-slate-500'}`}><TeamDot team={t} size={10} />{t.name}{win && ' ✓'}</span> : <span className="text-slate-300">รอผล</span>
  }
  return (
    <div>
      <div className="label mb-2">แต้มแต่ละเกม (แต่ละคู่ แต่ละยก และคะแนนรวม)</div>
      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((g) => {
          const ms = matches.filter((m) => m.game_id === g.id && !m.is_bye).sort((a, b) => b.round - a.round || a.slot - b.slot)
          const R = Math.max(0, ...matches.filter((m) => m.game_id === g.id).map((m) => m.round))
          const ranked = results.filter((r) => r.game_id === g.id).sort((a, b) => a.rank - b.rank)
          return (
            <div key={g.id} className="card p-5">
              <div className="font-extrabold text-lg mb-3">{g.name}</div>
              {g.format === 'ranking' ? (
                ranked.length ? (
                  <div className="space-y-1.5 text-sm">
                    {ranked.map((r) => (
                      <div key={r.team_id} className="flex items-center gap-2">
                        <span className="w-6 text-center font-bold">{r.rank}</span><Team id={r.team_id} win={r.rank === 1} />
                        {r.points != null && <span className="ml-auto tabular-nums font-extrabold">เฉลี่ย {fmt(Number(r.points))}</span>}
                      </div>
                    ))}
                  </div>
                ) : <p className="text-sm text-slate-400">ยังไม่มีผล</p>
              ) : ms.length ? (
                <div className="space-y-3">
                  {ms.map((m) => {
                    const [ta, tb] = matchTotals(m)
                    const st = m.sets || []
                    return (
                      <div key={m.id} className="rounded-2xl border border-slate-200 p-3">
                        <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">{roundName(m.round, R)}</div>
                        <div className="flex items-center gap-2 flex-wrap text-sm">
                          <Team id={m.team_a} win={m.winner && m.winner === m.team_a} />
                          <span className="font-black tabular-nums text-lg mx-1">{ta} - {tb}</span>
                          <Team id={m.team_b} win={m.winner && m.winner === m.team_b} />
                        </div>
                        {st.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {st.map((x, i) => (
                              <span key={i} className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-500">ยก {i + 1}: <span className="text-slate-800 tabular-nums">{x[0]} - {x[1]}</span></span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : <p className="text-sm text-slate-400">ยังไม่มีผลการแข่ง</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function McSummary({ standings, teams, sections, games, results, settings, bonusValues = [], adjustments = [], matches = [], progressOf, show, onReveal }) {
  const [open, setOpen] = useState(null) // ทีมที่กางรายละเอียดอยู่
  if (!show) {
    return (
      <div className="card p-10 text-center">
        <div className="text-5xl">🎤</div>
        <div className="font-extrabold text-xl mt-3">สรุปสำหรับพิธีกร</div>
        <p className="text-sm text-slate-500 mt-1.5">ผลถูกซ่อนไว้ก่อน เพื่อไม่ให้ใครเห็นก่อนประกาศ กดปุ่มเมื่อพร้อมแล้ว</p>
        <button className="btn-dark mt-5" onClick={onReveal}>👁 แสดงผลทั้งหมด</button>
      </div>
    )
  }
  if (!standings.length) return <div className="card p-10 text-center text-slate-400">ยังไม่มีสี/คะแนน</div>

  const teamById = (id) => teams.find((t) => t.id === id)
  const hasScore = standings.some((r) => r.total > 0)
  const winners = standings.filter((r) => r.rank === 1)
  const second = standings.find((r) => r.rank > 1)
  const gap = second ? winners[0].total - second.total : 0
  const incomplete = sections.map((x) => ({ x, p: progressOf(x) })).filter(({ p }) => p[1] !== 'green')

  // ชนะกี่เกม (อันดับ 1 ในเกมของส่วนแบบจัดอันดับ)
  const gameWins = (t) => results.filter((r) => r.team_id === t.id && r.rank === 1 && games.some((g) => g.id === r.game_id)).length

  // สรุปรายส่วน
  const perSection = sections.map((sec) => {
    if (sec.kind === 'bonus') return { sec, kind: 'bonus', winners: bonusWinners(sec, teams, bonusValues) }
    if (sec.kind === 'rank') {
      const gs = games.filter((g) => g.section_id === sec.id).map((g) => {
        const at = (k) => teams.filter((t) => results.some((r) => r.game_id === g.id && r.team_id === t.id && r.rank === k))
        const done = teams.length > 0 && teams.every((t) => results.some((r) => r.game_id === g.id && r.team_id === t.id))
        return { g, done, first: at(1), second: at(2), third: at(3), fourth: at(4) }
      })
      return { sec, kind: 'rank', games: gs }
    }
    const idx = standings[0]?.parts.findIndex((p) => p.section.id === sec.id)
    const items = standings.map((r) => ({ team: r.team, pct: r.parts[idx]?.pct || 0, raw: r.parts[idx]?.raw || 0, max: r.parts[idx]?.max || 0 }))
    return { sec, kind: 'criteria', ranking: placed(items, 'pct'), any: items.some((i) => i.pct > 0) }
  })

  // รายละเอียดต่อทีม: ชนะอะไร + ได้คะแนนจากอะไรเท่าไหร่
  const teamDetail = (r) => {
    const wins = []
    const sections = []
    r.parts.forEach((p) => {
      const sec = p.section
      const ps = perSection.find((x) => x.sec.id === sec.id)
      if (sec.kind === 'rank') {
        const rp = sec.rank_points || {}
        const lines = (ps?.games || []).map((x) => {
          const res = results.find((q) => q.game_id === x.g.id && q.team_id === r.team.id)
          if (!res) return { icon: '⏳', label: `${x.g.name} · ยังไม่มีผล`, value: '–', win: false }
          const pts = isMultiRound(x.g) && res.points != null ? Number(res.points) : Number(rp[String(res.rank)] || 0)
          if (res.rank === 1) wins.push(`ชนะเลิศเกม ${x.g.name}`)
          const label = res.rank === 1 ? 'ชนะเลิศ' : res.rank === 2 ? 'รองชนะเลิศ' : res.rank === 3 ? (results.some((q) => q.game_id === x.g.id && q.rank === 4) ? 'อันดับ 3' : 'อันดับ 3 (ร่วม)') : `อันดับ ${res.rank}`
          return { icon: MEDAL[Math.min(res.rank, 4) - 1], label: `${x.g.name} · ${label}${isMultiRound(x.g) ? ` (เฉลี่ย ${x.g.rounds} รอบ)` : ''}`, value: `+${fmt(pts)} แต้ม`, win: res.rank === 1 }
        })
        sections.push({ id: sec.id, name: sec.name, note: `รวม ${fmt(p.raw)}/${fmt(p.max)} แต้ม → ${fmt(sec.weight)}%`, points: p.pct, lines })
      } else {
        const place = ps?.ranking?.find((q) => q.team.id === r.team.id)
        if (place && place.place === 1 && place.pct > 0) wins.push(`ที่ 1 ส่วน${sec.name}`)
        sections.push({ id: sec.id, name: sec.name, note: ps?.any ? `คะแนนดิบ ${fmt(p.raw)}/${fmt(p.max)} → ${fmt(sec.weight)}%` : 'ยังไม่มีคะแนน', points: p.pct,
          lines: place && place.pct > 0 ? [{ icon: MEDAL[Math.min(place.place, 4) - 1], label: `อันดับ ${place.place} ในส่วนนี้`, value: `จาก ${fmt(sec.weight)} คะแนน`, win: place.place === 1 }] : [] })
      }
    })
    r.bonuses.forEach((b) => {
      if (b.got) wins.push(`${b.section.name} +${fmt(b.pct)}`)
      sections.push({ id: b.section.id, name: b.section.name, bonus: true, note: b.got ? 'ได้รับ' : 'ไม่ได้รับ', points: b.pct, lines: [] })
    })
    if (r.adjs?.length) {
      sections.push({ id: 'adj', name: 'ปรับคะแนนพิเศษ', bonus: true, note: '', points: r.adj,
        lines: r.adjs.map((a) => ({ icon: Number(a.points) > 0 ? '➕' : '➖', label: `${a.reason}${a.game_id ? ` · ${games.find((g) => g.id === a.game_id)?.name || ''}` : ''}`, value: `${Number(a.points) > 0 ? '+' : ''}${fmt(Number(a.points))}`, win: false })) })
    }
    return { wins, sections }
  }

  // สคริปต์พร้อมอ่าน: ไล่จากอันดับท้ายขึ้นไปหาที่ 1
  const lines = []
  lines.push(`สรุปผลการแข่งขัน ${settings?.event_name || ''}`.trim())
  perSection.forEach((p) => {
    if (p.kind === 'bonus') {
      lines.push(`\n${p.sec.name} (+${fmt(p.sec.points)} คะแนน): ${p.winners.length ? `ทีม ${names(p.winners)}` : 'ยังไม่มีทีมที่ได้รับ'}`)
    } else if (p.kind === 'rank') {
      lines.push(`\nส่วน${p.sec.name} (${fmt(p.sec.weight)}%)`)
      p.games.forEach((x) => {
        lines.push(x.done
          ? `- เกม ${x.g.name}: ชนะเลิศคือทีม ${names(x.first)} รองชนะเลิศทีม ${names(x.second)} ${x.fourth.length ? `อันดับ 3 ทีม ${names(x.third)} และอันดับ 4 ทีม ${names(x.fourth)}` : `และอันดับ 3 ร่วมทีม ${names(x.third)}`}`
          : `- เกม ${x.g.name}: ยังไม่มีผลสรุป`)
      })
    } else if (p.any) {
      const top = p.ranking.filter((i) => i.place === 1)
      lines.push(`\nส่วน${p.sec.name} (${fmt(p.sec.weight)}%): ที่ 1 คือทีม ${names(top.map((i) => i.team))} ได้ ${fmt(top[0].pct)} คะแนน`)
    } else {
      lines.push(`\nส่วน${p.sec.name}: ยังไม่มีคะแนน`)
    }
  })
  lines.push('\nคะแนนรวมและอันดับ (ประกาศจากท้ายขึ้นไป)')
  ;[...standings].reverse().forEach((r) => {
    lines.push(`- อันดับ ${r.rank}: ทีม ${r.team.name} รวม ${fmt(r.total)} คะแนน`)
  })
  if (hasScore) lines.push(`\nขอแสดงความยินดีกับทีม ${names(winners.map((w) => w.team))} ผู้ชนะเลิศรวม ด้วยคะแนน ${fmt(winners[0].total)} คะแนน`)
  const script = lines.join('\n')
  const copy = async () => {
    try { await navigator.clipboard.writeText(script); notify('คัดลอกสคริปต์พิธีกรแล้ว') } catch { notify('คัดลอกไม่สำเร็จ ลองเลือกข้อความแล้วคัดลอกเอง', 'err') }
  }

  return (
    <div className="space-y-6">
      {incomplete.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm font-semibold text-amber-700">
          ⚠ ผลยังไม่ครบ คะแนนอาจเปลี่ยนได้: {incomplete.map(({ x, p }) => `${x.name} (${p[0]})`).join(' · ')}
        </div>
      )}

      {/* ผู้ชนะรวม */}
      {hasScore ? (
        <div className="rounded-3xl p-7 sm:p-10 text-center shadow-xl"
          style={{ background: winners.length === 1 ? winners[0].team.color : 'var(--color-orange-500)', color: winners.length === 1 ? inkOn(winners[0].team.color) : '#fff', boxShadow: `0 20px 50px ${tint(winners[0].team.color, 0.35)}` }}>
          <div className="text-sm font-extrabold tracking-widest opacity-80">🏆 ชนะเลิศรวม</div>
          <div className="mt-2 text-4xl sm:text-6xl font-black tracking-tight">{names(winners.map((w) => w.team))}</div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold">{fmt(winners[0].total)} คะแนน</div>
          <div className="mt-2 text-sm sm:text-base font-semibold opacity-90">
            {winners.length > 1 ? 'คะแนนเท่ากัน' : second ? `นำที่ 2 (${second.team.name}) อยู่ ${fmt(gap)} คะแนน` : ''}
            {winners.length === 1 && gameWins(winners[0].team) > 0 && ` · ชนะเลิศ ${gameWins(winners[0].team)} เกม`}
          </div>
        </div>
      ) : (
        <div className="card p-8 text-center text-slate-400">ยังไม่มีคะแนนให้สรุป</div>
      )}

      {/* อันดับรวม */}
      <div>
        <div className="label mb-2">อันดับรวม</div>
        <div className="space-y-2">
          {standings.map((r) => {
            const isOpen = open === r.team.id
            const d = teamDetail(r)
            return (
              <div key={r.team.id} className="card overflow-hidden" style={{ borderLeft: `6px solid ${r.team.color}` }}>
                <button type="button" onClick={() => setOpen(isOpen ? null : r.team.id)} className="w-full px-4 py-3.5 flex items-center gap-3 flex-wrap text-left">
                  <span className="text-2xl w-9 text-center">{MEDAL[Math.min(r.rank, 4) - 1]}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-extrabold text-lg"><TeamDot team={r.team} size={12} />{r.team.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3">
                      {r.parts.map((p) => <span key={p.section.id}>{p.section.name} {fmt(p.pct)}</span>)}
                      {r.bonuses.filter((b) => b.got).map((b) => <span key={b.section.id}>{b.section.name} +{fmt(b.pct)}</span>)}
                      {r.adj ? <span>ปรับ {r.adj > 0 ? '+' : ''}{fmt(r.adj)}</span> : null}
                    </div>
                  </div>
                  <div className="ml-auto flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-2xl font-black tabular-nums">{fmt(r.total)}</div>
                      <div className="text-[11px] font-bold text-slate-400">คะแนนรวม</div>
                    </div>
                    <span className={`text-slate-400 transition ${isOpen ? 'rotate-180' : ''}`}>▾</span>
                  </div>
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-4">
                    <div>
                      <div className="label mb-1.5 mt-3">ชนะอะไรบ้าง</div>
                      {d.wins.length ? (
                        <div className="flex flex-wrap gap-2">
                          {d.wins.map((w, i) => <span key={i} className="pill pill-green">🏆 {w}</span>)}
                        </div>
                      ) : <div className="text-sm text-slate-400">ยังไม่มีรายการที่ชนะ</div>}
                    </div>

                    <div>
                      <div className="label mb-1.5">ได้คะแนนอะไรเท่าไหร่</div>
                      <div className="space-y-3">
                        {d.sections.map((x) => (
                          <div key={x.id} className="rounded-2xl border border-slate-200 p-3">
                            <div className="flex items-center gap-2 font-bold">
                              {x.name}
                              <span className="text-xs font-semibold text-slate-400">{x.note}</span>
                              <span className="ml-auto tabular-nums font-extrabold">{x.points >= 0 && x.bonus ? '+' : ''}{fmt(x.points)}</span>
                            </div>
                            {x.lines.length > 0 && (
                              <div className="mt-2 space-y-1 text-sm">
                                {x.lines.map((l, i) => (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className="w-6 text-center">{l.icon}</span>
                                    <span className={l.win ? 'font-bold' : 'text-slate-600'}>{l.label}</span>
                                    <span className="ml-auto tabular-nums text-slate-500">{l.value}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                        <div className="flex items-center justify-between px-1 pt-1 font-extrabold">
                          <span>รวมทั้งหมด</span><span className="text-xl tabular-nums">{fmt(r.total)} คะแนน</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ชนะอะไรบ้าง */}
      <div>
        <div className="label mb-2">ผลแต่ละส่วน (ชนะอะไร ได้เท่าไหร่)</div>
        <div className="grid gap-4 lg:grid-cols-2">
          {perSection.map((p) => (
            <div key={p.sec.id} className="card p-5">
              <div className="flex items-center justify-between">
                <div className="font-extrabold text-lg">{p.sec.name}</div>
                <span className="pill pill-slate">{p.kind === 'bonus' ? `+${fmt(p.sec.points)}` : `${fmt(p.sec.weight)}%`}</span>
              </div>
              {p.kind === 'bonus' ? (
                <div className="mt-3 text-sm">
                  {p.winners.length ? <>⭐ <b>{names(p.winners)}</b> ได้รับโบนัส +{fmt(p.sec.points)} คะแนน</> : <span className="text-slate-400">ยังไม่มีทีมที่ได้รับ</span>}
                </div>
              ) : p.kind === 'rank' ? (
                <div className="mt-3 space-y-3">
                  {p.games.length === 0 && <div className="text-sm text-slate-400">ยังไม่มีเกม</div>}
                  {p.games.map((x) => (
                    <div key={x.g.id} className="rounded-2xl border border-slate-200 p-3">
                      <div className="flex items-center gap-2 font-bold">
                        {x.g.name}
                        {x.done ? <span className="pill pill-green">จบแล้ว</span> : <span className="pill pill-slate">ยังไม่จบ</span>}
                      </div>
                      {x.done ? (
                        <div className="mt-2 text-sm space-y-1">
                          <div>🥇 <b>{names(x.first)}</b></div>
                          <div>🥈 {names(x.second)}</div>
                          <div>🥉 {names(x.third)}{!x.fourth.length && <span className="text-xs text-slate-400"> (ร่วม)</span>}</div>
                          {x.fourth.length > 0 && <div>🏅 {names(x.fourth)}</div>}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : p.any ? (
                <div className="mt-3 space-y-2">
                  {p.ranking.map((i) => (
                    <div key={i.team.id} className="flex items-center gap-2.5 text-sm">
                      <span className="w-7 text-center text-lg">{i.pct > 0 ? MEDAL[Math.min(i.place, 4) - 1] : '–'}</span>
                      <TeamDot team={i.team} size={10} />
                      <span className={i.place === 1 ? 'font-extrabold' : 'font-semibold'}>{i.team.name}</span>
                      <span className="ml-auto tabular-nums font-bold">{fmt(i.pct)}</span>
                      <span className="text-xs text-slate-400 w-16 text-right">จาก {fmt(p.sec.weight)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-3 text-sm text-slate-400">ยังไม่มีคะแนน</div>
              )}
            </div>
          ))}
        </div>
      </div>

      <GameScores sections={sections} games={games} matches={matches} teams={teams} results={results} />

      {/* สคริปต์ */}
      <div className="card p-5">
        <div className="flex items-center gap-3">
          <div>
            <div className="font-extrabold text-lg">สคริปต์พร้อมอ่าน</div>
            <div className="text-sm text-slate-500">สร้างจากผลล่าสุดอัตโนมัติ กดคัดลอกไปแก้หรือพิมพ์ต่อได้</div>
          </div>
          <button className="btn-light ml-auto" onClick={copy}>📋 คัดลอก</button>
        </div>
        <textarea className="input w-full mt-3 text-sm leading-relaxed" rows={Math.min(18, lines.length + 3)} value={script} readOnly />
      </div>
    </div>
  )
}
