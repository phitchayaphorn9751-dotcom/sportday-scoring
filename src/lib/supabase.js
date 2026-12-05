import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing')

export const signInGoogle = () =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + window.location.pathname },
  })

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

export const fail = (error) => { if (error) { alert(error.message); return true } return false }
