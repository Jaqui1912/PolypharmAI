import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { MensajeError } from '../components/Comunes'

/** Inicio de sesión y creación de cuenta con Supabase Auth (RF-01). */
export default function Entrar() {
  const [modo, setModo] = useState('entrar')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [cargando, setCargando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setError(''); setMensaje(''); setCargando(true)
    const { data, error } = modo === 'entrar'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password })
    setCargando(false)
    if (error) return setError(traducir(error.message))
    if (modo === 'crear' && !data.session) {
      setMensaje('Te enviamos un correo para confirmar tu cuenta. Después, inicia sesión.')
      setModo('entrar')
    }
  }

  return (
    <div className="pantalla-centrada">
      <h1>PolyPharmAI</h1>
      <p className="sutil">Tu botiquín organizado y tus recetas revisadas antes de la consulta.</p>
      <div className="pestanas" role="tablist">
        <button role="tab" aria-selected={modo === 'entrar'} onClick={() => setModo('entrar')}>Iniciar sesión</button>
        <button role="tab" aria-selected={modo === 'crear'} onClick={() => setModo('crear')}>Crear cuenta</button>
      </div>
      <form onSubmit={enviar} className="tarjeta">
        <label>Correo<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label>Contraseña
          <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} />
        </label>
        <MensajeError error={error} />
        {mensaje && <p className="exito">{mensaje}</p>}
        <button className="primario" disabled={cargando}>
          {cargando ? 'Un momento…' : modo === 'entrar' ? 'Entrar' : 'Crear cuenta'}
        </button>
      </form>
    </div>
  )
}

function traducir(mensaje) {
  if (/invalid login/i.test(mensaje)) return 'Correo o contraseña incorrectos.'
  if (/already registered/i.test(mensaje)) return 'Ese correo ya tiene una cuenta. Inicia sesión.'
  if (/password/i.test(mensaje)) return 'La contraseña debe tener al menos 8 caracteres.'
  return mensaje
}
