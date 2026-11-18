import { createClient } from '@supabase/supabase-js'

// Solo claves públicas en el frontend (RNF-02).
const rawUrl = import.meta.env.VITE_SUPABASE_URL ?? ''
const url = rawUrl.replace(/\/rest\/v1\/?$/, '')
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const configuracionLista = Boolean(url && anonKey)
export const supabase = configuracionLista ? createClient(url, anonKey) : null
