import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing')

export const signInGoogle = () =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + window.location.pathname },
  })

/** แจ้งเตือนแบบ pop-up (toast) type: ok | err | info */
export const notify = (msg, type = 'ok') =>
  window.dispatchEvent(new CustomEvent('toast', { detail: { msg, type } }))

/** กล่องยืนยันกลางจอ (แทน confirm ของเบราว์เซอร์) คืน Promise<boolean> */
export const confirmBox = (msg, okLabel = 'ยืนยัน') =>
  new Promise((resolve) => window.dispatchEvent(new CustomEvent('confirmbox', { detail: { msg, okLabel, resolve } })))

/** ป๊อปอัปกรอกคะแนนที่ปรับ + เหตุผล คืน Promise<{points, reason} | null> */
export const adjustBox = (title, current = []) =>
  new Promise((resolve) => window.dispatchEvent(new CustomEvent('adjustbox', { detail: { title, current, resolve } })))

/** แจ้ง error ถ้ามี (คืน true เมื่อมี error) */
export const fail = (error) => {
  if (error) { notify(error.message, 'err'); return true }
  return false
}

/** โหลดทั้งตารางแล้วเรียงตามคอลัมน์ที่กำหนด */
export function useRows(table, orderBy = 'created_at') {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const reload = useCallback(async () => {
    const { data, error } = await supabase.from(table).select('*').order(orderBy, { ascending: true })
    if (error) console.error(table, error.message)
    setRows(data || [])
    setLoading(false)
  }, [table, orderBy])
  useEffect(() => { reload() }, [reload])
  return { rows, reload, loading }
}

/** ฟังการเปลี่ยนแปลงของตารางแบบ realtime แล้วเรียก callback (หน่วงเล็กน้อยกันเรียกรัว) */
export function useRealtime(tables, cb) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    let timer
    const fire = () => { clearTimeout(timer); timer = setTimeout(() => ref.current(), 300) }
    const ch = supabase.channel('rt-' + Math.random().toString(36).slice(2))
    tables.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, fire))
    ch.subscribe()
    return () => { clearTimeout(timer); supabase.removeChannel(ch) }
  }, [])
}
