import { useState } from 'react'
import { api } from '../lib/api'
import { useSesion } from '../context/Sesion'
import { MensajeError } from '../components/Comunes'

/** RF-01: consentimiento expreso ANTES de tratar cualquier dato de salud. */
export default function CompletarRegistro() {
  const { cargarPerfil, salir } = useSesion()
  const [nombre, setNombre] = useState('')
  const [acepto, setAcepto] = useState(false)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setCargando(true); setError('')
    try {
      await api('/api/auth/registro', { method: 'POST', body: { nombre, consentimiento: acepto } })
      await cargarPerfil()
    } catch (err) { setError(err.message) } finally { setCargando(false) }
  }

  return (
    <div className="pantalla-centrada">
      <h1>Antes de empezar</h1>
      <form onSubmit={enviar} className="tarjeta">
        <label>¿Cómo te llamas?<input required maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <div className="caja-aviso">
          <p><strong>Aviso de privacidad (resumen)</strong></p>
          <ul>
            <li>PolyPharmAI guarda los medicamentos que registres y, si quieres, tus condiciones de salud. Son datos sensibles.</li>
            <li>Las fotos de tus recetas se borran en cuanto confirmas los datos.</li>
            <li>La app no diagnostica, no receta y no recomienda marcas. No sustituye a tu médico.</li>
            <li>Puedes eliminar tu cuenta y todos tus datos cuando quieras desde tu perfil.</li>
          </ul>
          <p className="sutil">El equipo debe enlazar aquí el aviso de privacidad completo.</p>
        </div>
        <label className="casilla">
          <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
          Leí el aviso y doy mi consentimiento expreso para el tratamiento de mis datos de salud.
        </label>
        <MensajeError error={error} />
        <button className="primario" disabled={!acepto || cargando}>Continuar</button>
        <button type="button" className="enlace" onClick={salir}>Salir</button>
      </form>
    </div>
  )
}
