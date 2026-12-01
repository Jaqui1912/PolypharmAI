import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { api } from '../lib/api'

const SesionContext = createContext(null)

/** Guarda la sesión de Supabase Auth y el perfil del paciente para toda la app. */
export function SesionProvider({ children }) {
  const [sesion, setSesion] = useState(undefined) // undefined = cargando
  const [perfil, setPerfil] = useState(null)
  const [errorPerfil, setErrorPerfil] = useState('')

  const cargarPerfil = useCallback(async () => {
    setErrorPerfil('')
    try {
      setPerfil(await api('/api/perfil'))
    } catch (err) {
      setPerfil(null)
      setErrorPerfil(err?.message || 'No se pudo conectar con el servidor. Si está iniciando, intenta de nuevo en unos segundos.')
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSesion(data.session))
    const { data } = supabase.auth.onAuthStateChange((_evento, nueva) => setSesion(nueva))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (sesion) cargarPerfil()
    else { setPerfil(null); setErrorPerfil('') }
  }, [sesion, cargarPerfil])

  const salir = () => supabase.auth.signOut()

  return (
    <SesionContext.Provider value={{ sesion, perfil, errorPerfil, cargarPerfil, salir }}>
      {children}
    </SesionContext.Provider>
  )
}

export const useSesion = () => useContext(SesionContext)
