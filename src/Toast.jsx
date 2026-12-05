import { useEffect, useState } from 'react'

/** แสดง pop-up แจ้งเตือนมุมขวาบน (เรียกผ่าน notify() จาก lib/supabase) */
export default function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const on = (e) => {
      const id = Math.random()
      setItems((x) => [...x.slice(-3), { id, ...e.detail }])
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), e.detail.type === 'err' ? 6000 : 3500)
    }
    window.addEventListener('toast', on)
    return () => window.removeEventListener('toast', on)
  }, [])
  const tone = { ok: 'border-emerald-200 bg-emerald-50 text-emerald-800', err: 'border-red-200 bg-red-50 text-red-700', info: 'border-slate-200 bg-white text-slate-700' }
  const icon = { ok: '✓', err: '!', info: 'i' }
  return (
    <div className="fixed z-50 top-4 right-4 left-4 sm:left-auto sm:w-96 space-y-2 pointer-events-none">
      {items.map((t) => (
        <div key={t.id} className={`pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-lg text-sm font-semibold ${tone[t.type] || tone.info}`}>
          <span className="w-6 h-6 shrink-0 rounded-full bg-white/70 grid place-items-center text-xs font-black">{icon[t.type] || 'i'}</span>
          <span className="break-words">{t.msg}</span>
        </div>
      ))}
    </div>
  )
}
