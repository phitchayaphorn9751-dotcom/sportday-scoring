import { useCallback, useEffect, useState } from 'react'
import { configured, supabase, signInGoogle } from './lib/supabase'
import Icon from './Icon.jsx'
import Judge from './pages/Judge.jsx'
import { Dashboard, CriteriaPage, TeamsPage, SettingsPage } from './pages/Admin.jsx'
import Toaster from './Toast.jsx'

function useHash() {
  const [h, setH] = useState(window.location.hash)
  useEffect(() => {
    const f = () => setH(window.location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return h
}

function useAuth() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadProfile = useCallback(async (s) => {
    if (!s) { setProfile(null); return }
    // trigger สร้างโปรไฟล์ตอนสมัคร อาจช้ากว่าเล็กน้อย ลองซ้ำสั้นๆ
    for (let i = 0; i < 5; i++) {
      const { data, error: err } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
      if (err) { setError(err.message); console.error('profiles', err); return }
      if (data) { setError(''); setProfile(data); return }
      await new Promise((r) => setTimeout(r, 400))
    }
  }, [])

  useEffect(() => {
    if (!configured) { setLoading(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      loadProfile(data.session).finally(() => setLoading(false))
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      // อย่าเรียก supabase ใน callback ตรงๆ (deadlock) → เลื่อนออกไป
      setTimeout(() => loadProfile(s), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  return { session, profile, loading, error, reload: () => loadProfile(session) }
}

/* ---------- ส่วนประกอบร่วม ---------- */
const Center = ({ children }) => <div className="min-h-screen grid place-items-center p-6 bg-slate-50">{children}</div>

function Brand({ size = 'lg' }) {
  const box = size === 'lg' ? 'w-14 h-14 rounded-2xl' : 'w-10 h-10 rounded-xl'
  return (
    <div className="flex items-center gap-4">
      <div className={`${box} bg-orange-500 text-white grid place-items-center shadow-lg shadow-orange-500/30`}>
        <Icon name="trophy" size={size === 'lg' ? 26 : 20} />
      </div>
      <div className={`font-display font-extrabold tracking-tight ${size === 'lg' ? 'text-3xl' : 'text-xl'}`}>
        SPORT<span className="text-orange-500">DAY</span>
      </div>
    </div>
  )
}

function Setup() {
  return (
    <Center>
      <div className="card p-8 max-w-lg">
        <h1 className="text-xl font-extrabold">ยังไม่ได้เชื่อมต่อ Supabase</h1>
        <p className="mt-2 text-sm text-slate-600">
          คัดลอก <code>.env.example</code> เป็น <code>.env</code> แล้วใส่ <code>VITE_SUPABASE_URL</code> และ{' '}
          <code>VITE_SUPABASE_ANON_KEY</code> จากนั้นรีสตาร์ท <code>npm run dev</code>
        </p>
      </div>
    </Center>
  )
}

function Login() {
  return (
    <Center>
      <div className="card p-10 max-w-md w-full text-center">
        <div className="flex justify-center"><Brand /></div>
        <h1 className="mt-8 text-2xl font-extrabold">ระบบให้คะแนนกีฬาสี</h1>
        <p className="mt-2 text-sm text-slate-500">สำหรับกรรมการและผู้ดูแลระบบ เข้าสู่ระบบด้วยบัญชี Google</p>
        <button className="btn-dark w-full mt-8 py-3.5 text-base" onClick={signInGoogle}>เข้าสู่ระบบด้วย Google</button>
      </div>
    </Center>
  )
}

function Pending({ profile, reload }) {
  const [name, setName] = useState(profile.display_name || '')
  const save = async () => { await supabase.rpc('set_my_name', { n: name }); reload() }
  return (
    <Center>
      <div className="card p-8 max-w-md w-full">
        <Brand size="sm" />
        <h1 className="mt-6 text-xl font-extrabold">รอแอดมินอนุมัติ</h1>
        <p className="mt-2 text-sm text-slate-600">
          คุณเข้าสู่ระบบด้วย <b>{profile.email}</b> แล้ว โปรดใส่ <b>ชื่อ-นามสกุลจริง</b> เพื่อให้แอดมินทราบว่าเป็นใคร
          จากนั้นรอแอดมินกำหนดสิทธิ์
        </p>
        <input className="input w-full mt-4" value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อ-นามสกุล" />
        <div className="flex gap-2 mt-4 flex-wrap">
          <button className="btn-dark" onClick={save}>บันทึกชื่อ</button>
          <button className="btn-light" onClick={reload}>ตรวจสอบสถานะ</button>
          <button className="btn-light ml-auto" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button>
        </div>
      </div>
    </Center>
  )
}

/* ---------- โครงหน้าหลัก (เมนูซ้าย + เนื้อหา + แถบล่างบนมือถือ) ---------- */
// [key, ชื่อเมนู, ไอคอน, เฉพาะแอดมิน]
const NAV = [
  ['dash', 'Dashboard', 'grid', true],
  ['score', 'กรอกคะแนน', 'edit', false],
  ['criteria', 'เกณฑ์การให้คะแนน', 'list', true],
  ['teams', 'ทีม / สี', 'users', true],
  ['settings', 'Setting', 'sliders', true],
]
const TITLES = {
  dash: ['Dashboard', 'ผลคะแนนแบบสด · ซ่อน/แสดงอันดับได้ · เห็นได้เฉพาะแอดมิน'],
  score: ['กรอกคะแนน', 'เลือกส่วนด้านบน แล้วให้คะแนนเฉพาะส่วนที่คุณได้รับสิทธิ์'],
  criteria: ['เกณฑ์การให้คะแนน', 'เพิ่ม/ลบ/แก้ส่วน เกม หัวข้อประเมิน สัดส่วน และคะแนนต่ออันดับ'],
  teams: ['ทีม / สี', 'ชื่อสี โค้ดสี โลโก้ จำนวนสมาชิก และโบนัสพิเศษ'],
  settings: ['Setting', 'ชื่องาน · ผู้ใช้และสิทธิ์ · ประวัติการแก้ไข · ปิดรับคะแนน'],
}

function Shell({ profile }) {
  const hash = useHash()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(0)
  const [event, setEvent] = useState({ event_name: '', event_detail: '' })
  const [me, setMe] = useState(null)
  const isAdmin = profile.role === 'admin'

  const [seg1, seg2] = hash.replace(/^#\/?/, '').split('/')
  const tab = isAdmin ? (NAV.some((n) => n[0] === seg1) ? seg1 : 'dash') : 'score'

  useEffect(() => { setOpen(false) }, [hash])
  useEffect(() => { setMe(profile.id) }, [profile.id])
  useEffect(() => {
    supabase.from('settings').select('event_name,event_detail').eq('id', 1).maybeSingle().then(({ data }) => data && setEvent(data))
  }, [hash])
  useEffect(() => {
    if (!isAdmin) return
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'pending')
      .then(({ count }) => setPending(count || 0))
  }, [isAdmin, hash])

  const initials = (profile.display_name || profile.email || '?').trim().slice(0, 2).toUpperCase()
  const [title, sub] = TITLES[tab]
  const items = NAV.filter((n) => isAdmin || !n[3])

  const Avatar = ({ cls }) => profile.avatar_url
    ? <img src={profile.avatar_url} alt="" className={cls} referrerPolicy="no-referrer" />
    : <div className={`${cls} bg-orange-100 text-orange-600 font-bold grid place-items-center`}>{initials}</div>

  const bottom = isAdmin
    ? items.map(([k, label, icon]) => ({ label: k === 'criteria' ? 'เกณฑ์' : k === 'score' ? 'กรอกคะแนน' : label, icon, href: `#/${k}`, on: tab === k, badge: k === 'settings' ? pending : 0 }))
    : [
        { label: 'กรอกคะแนน', icon: 'edit', href: '#/score', on: true },
        { label: 'ออกจากระบบ', icon: 'logout', onClick: () => supabase.auth.signOut(), on: false },
      ]

  return (
    <div className="min-h-screen">
      {/* แถบบน (มือถือ) */}
      <div className="lg:hidden sticky top-0 z-20 bg-white border-b border-slate-200 h-16 px-4 flex items-center justify-between">
        <Brand size="sm" />
        <button className="rounded-xl" onClick={() => setOpen(!open)} aria-label="บัญชีผู้ใช้">
          {open ? <span className="p-2 block"><Icon name="close" /></span> : <Avatar cls="w-10 h-10 rounded-xl" />}
        </button>
      </div>
      {open && <div className="lg:hidden fixed inset-0 z-[25] bg-slate-900/30" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 w-72 bg-white border-r border-slate-200 flex flex-col transition-transform lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-7 pt-8 pb-6 hidden lg:block"><Brand /></div>
        <nav className="flex-1 overflow-y-auto px-4 pt-4 lg:pt-0 space-y-1">
          <div className="label px-5 pt-3 pb-2">{isAdmin ? 'ADMIN' : 'กรรมการ'}</div>
          {items.map(([k, label, icon]) => (
            <a key={k} href={`#/${k}`} className={`nav-item ${tab === k ? 'nav-on' : ''}`}>
              <Icon name={icon} />
              <span className="flex-1">{label}</span>
              {k === 'settings' && pending > 0 && <span className={`count ${tab === k ? '!bg-white !text-orange-600' : ''}`}>{pending}</span>}
            </a>
          ))}
        </nav>
        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3">
            <Avatar cls="w-11 h-11 rounded-xl" />
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{profile.display_name || profile.email}</div>
              <div className="text-xs text-slate-500">{isAdmin ? 'Super Admin' : 'กรรมการ'}</div>
            </div>
          </div>
          <button className="mt-2 w-full flex items-center justify-center gap-2 py-3 text-sm font-semibold text-slate-500 hover:text-slate-900" onClick={() => supabase.auth.signOut()}>
            <Icon name="logout" size={18} /> Log Out
          </button>
        </div>
      </aside>

      <main className="lg:ml-72 px-5 pt-6 pb-28 lg:px-12 lg:py-12">
        <div className="max-w-6xl">
          <div className="flex items-start gap-4">
            <div className="w-2.5 h-11 rounded-full bg-orange-500 mt-1" />
            <div>
              {event.event_name && <div className="label !text-orange-500">{event.event_name}</div>}
              <h1 className="text-3xl lg:text-4xl font-extrabold leading-tight">{title}</h1>
              <p className="text-sm text-slate-500 mt-1">{tab === 'score' && event.event_detail ? event.event_detail : sub}</p>
            </div>
          </div>
          <div className="mt-8">
            {tab === 'score' && <Judge profile={profile} />}
            {tab === 'dash' && <Dashboard />}
            {tab === 'criteria' && <CriteriaPage />}
            {tab === 'teams' && <TeamsPage />}
            {tab === 'settings' && <SettingsPage sub={seg2} me={me} />}
          </div>
        </div>
      </main>

      {/* แถบเมนูล่าง (มือถือ) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white/95 backdrop-blur border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${bottom.length}, minmax(0, 1fr))` }}>
          {bottom.map((b) => {
            const cls = `relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-bold transition ${b.on ? 'text-orange-600' : 'text-slate-400'}`
            const inner = (
              <>
                {b.on && <span className="absolute top-0 h-1 w-10 rounded-b-full bg-orange-500" />}
                <span className="relative">
                  <Icon name={b.icon} size={24} />
                  {b.badge > 0 && <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-orange-500 text-white text-[10px] grid place-items-center">{b.badge}</span>}
                </span>
                {b.label}
              </>
            )
            return b.href
              ? <a key={b.label} href={b.href} className={cls}>{inner}</a>
              : <button key={b.label} onClick={b.onClick} className={cls}>{inner}</button>
          })}
        </div>
      </nav>
    </div>
  )
}

function AppInner() {
  const { session, profile, loading, error, reload } = useAuth()

  if (!configured) return <Setup />
  if (loading) return <Center><div className="text-slate-400">กำลังโหลด…</div></Center>
  if (!session) return <Login />
  if (!profile) return (
    <Center>
      <div className="card p-8 max-w-md text-center">
        <div className="text-slate-500">กำลังตรวจสอบสิทธิ์…</div>
        <p className="mt-3 text-sm text-slate-500">
          ถ้าค้างนานเกิน 5 วินาที แปลว่าหาโปรไฟล์ของ <b>{session.user.email}</b> ในฐานข้อมูลไม่เจอ
          (ตรวจว่ารัน schema.sql สำเร็จแล้ว หรือให้แอดมินระบบสร้างโปรไฟล์ให้)
        </p>
        {error && <p className="mt-3 text-sm font-semibold text-red-600 break-words">Error: {error}</p>}
        <div className="flex gap-2 justify-center mt-4">
          <button className="btn-dark" onClick={reload}>ลองอีกครั้ง</button>
          <button className="btn-light" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button>
        </div>
      </div>
    </Center>
  )
  if (profile.role === 'pending') return <Pending profile={profile} reload={reload} />
  return <Shell profile={profile} />
}

export default function App() {
  return (
    <>
      <Toaster />
      <AppInner />
    </>
  )
}
