import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { api } from '../lib/api'

const SesionContext = createContext(null)

/** Guarda la sesión de Supabase Auth y el perfil del paciente para toda la app. */
export function SesionProvider({ children }) {
  const [sesion, setSesion] = useState(undefined) // undefined = cargando
  const [perfil, setPerfil] = useState(null)

  const cargarPerfil = useCallback(async () => {
    try { setPerfil(await api('/api/perfil')) } catch { setPerfil(null) }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSesion(data.session))
    const { data } = supabase.auth.onAuthStateChange((_evento, nueva) => setSesion(nueva))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (sesion) cargarPerfil()
    else setPerfil(null)
  }, [sesion, cargarPerfil])

  const salir = () => supabase.auth.signOut()

  return (
    <SesionContext.Provider value={{ sesion, perfil, cargarPerfil, salir }}>
      {children}
    </SesionContext.Provider>
  )
}

export const useSesion = () => useContext(SesionContext)
