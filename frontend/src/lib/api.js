import { supabase } from './supabase'

const rawBase = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '')
const BASE = rawBase && !/^https?:\/\//i.test(rawBase) ? `https://${rawBase}` : rawBase

/**
 * Llama al backend agregando el token de la sesión.
 * api('/api/botiquin')                         -> GET
 * api('/api/perfil', { method: 'PUT', body })  -> envía JSON
 * api('/api/recetas/leer', { method: 'POST', body: formData })  -> envía archivo
 */
export async function api(ruta, { method = 'GET', body, comoArchivo = false } = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  let cuerpo = body
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    cuerpo = JSON.stringify(body)
  }

  const respuesta = await fetch(BASE + ruta, { method, headers, body: cuerpo })
  if (!respuesta.ok) {
    const error = await respuesta.json().catch(() => ({}))
    throw new Error(error.error ?? `Error ${respuesta.status}`)
  }
  return comoArchivo ? respuesta.blob() : respuesta.json()
}
