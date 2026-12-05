import { useEffect, useRef, useState } from 'react'

/** pop-up แจ้งเตือนกลางจอ (เรียกผ่าน notify()) + กล่องยืนยันกลางจอ (เรียกผ่าน confirmBox()) */
export default function Toaster() {
  const [queue, setQueue] = useState([])
  const [ask, setAsk] = useState(null)
  const timer = useRef()

  useEffect(() => {
    const on = (e) => setQueue((q) => [...q.slice(-2), { id: Math.random(), ...e.detail }])
    const onAsk = (e) => setAsk(e.detail)
    window.addEventListener('toast', on)
    window.addEventListener('confirmbox', onAsk)
    return () => { window.removeEventListener('toast', on); window.removeEventListener('confirmbox', onAsk) }
  }, [])

  const cur = queue[0]
  const close = () => setQueue((q) => q.slice(1))
  // สำเร็จ/ข้อมูล: ปิดเองใน 2 วินาที · ผิดพลาด: รอให้กดตกลง
  useEffect(() => {
    clearTimeout(timer.current)
    if (cur && cur.type !== 'err') timer.current = setTimeout(close, 2000)
    return () => clearTimeout(timer.current)
  }, [cur?.id])

  const answer = (v) => { ask?.resolve(v); setAsk(null) }
  const tone = {
    ok: ['bg-emerald-100 text-emerald-600', '✓', 'สำเร็จ'],
    err: ['bg-red-100 text-red-600', '!', 'เกิดข้อผิดพลาด'],
    info: ['bg-blue-100 text-blue-600', 'i', 'แจ้งให้ทราบ'],
  }
  const [iconCls, icon, title] = tone[cur?.type] || tone.info

  return (
    <>
      {cur && !ask && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4" onClick={close}>
          <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-7 text-center animate-[pop_.18s_ease-out]" onClick={(e) => e.stopPropagation()}>
            <div className={`mx-auto w-16 h-16 rounded-full grid place-items-center text-3xl font-black ${iconCls}`}>{icon}</div>
            <div className="mt-4 text-lg font-extrabold">{title}</div>
            <div className="mt-1.5 text-sm text-slate-500 font-medium break-words whitespace-pre-line">{cur.msg}</div>
            <button className="btn-dark w-full mt-6" autoFocus onClick={close}>ตกลง</button>
          </div>
        </div>
      )}
      {ask && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 backdrop-blur-[2px] p-4" onClick={() => answer(false)}>
          <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-7 text-center animate-[pop_.18s_ease-out]" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto w-16 h-16 rounded-full grid place-items-center text-3xl font-black bg-amber-100 text-amber-700">?</div>
            <div className="mt-4 text-lg font-extrabold">ยืนยันการทำรายการ</div>
            <div className="mt-1.5 text-sm text-slate-500 font-medium break-words whitespace-pre-line">{ask.msg}</div>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button className="btn-light" onClick={() => answer(false)}>ยกเลิก</button>
              <button className="btn-dark" autoFocus onClick={() => answer(true)}>{ask.okLabel}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
