import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useSesion } from '../context/Sesion'
import { MensajeError } from '../components/Comunes'

/** RF-02 (condiciones), RF-13 (resumen PDF) y RF-14 (eliminar cuenta). */
export default function Perfil() {
  const { perfil, cargarPerfil, salir } = useSesion()
  const [condiciones, setCondiciones] = useState([])
  const [otra, setOtra] = useState('')
  const [error, setError] = useState('')
  const [guardado, setGuardado] = useState(false)

  useEffect(() => { if (perfil) setCondiciones(perfil.condiciones) }, [perfil])
  if (!perfil) return <p>Cargando…</p>

  const alternar = (c) => setCondiciones((xs) => (xs.includes(c) ? xs.filter((x) => x !== c) : [...xs, c]))
  const opciones = [...new Set([...perfil.condiciones_sugeridas, ...condiciones])]

  async function guardar() {
    setError(''); setGuardado(false)
    try { await api('/api/perfil', { method: 'PUT', body: { condiciones } }); await cargarPerfil(); setGuardado(true) }
    catch (err) { setError(err.message) }
  }

  async function descargarPdf() {
    try {
      const blob = await api('/api/resumen/pdf', { comoArchivo: true })
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: 'resumen-medicamentos.pdf' })
      a.click(); URL.revokeObjectURL(url)
    } catch (err) { setError(err.message) }
  }

  async function eliminarCuenta() {
    const texto = prompt('Esto borra tu cuenta y todos tus datos. No se puede deshacer. Escribe ELIMINAR para confirmar.')
    if (texto !== 'ELIMINAR') return
    try { await api('/api/cuenta', { method: 'DELETE', body: { confirmacion: 'ELIMINAR' } }); await salir() }
    catch (err) { setError(err.message) }
  }

  return (
    <>
      <h2>Hola, {perfil.nombre}</h2>
      <p className="sutil">{perfil.email}</p>
      <MensajeError error={error} />

      <section className="tarjeta">
        <h3>Resumen para tu médico</h3>
        <p className="sutil">Un PDF de una página con tus medicamentos y condiciones.</p>
        <button className="primario ancho" onClick={descargarPdf}>Descargar PDF</button>
      </section>

      <section className="tarjeta">
        <h3>Mis condiciones (opcional)</h3>
        <p className="sutil">Solo se usan para organizar tu botiquín y encabezar el resumen.</p>
        {opciones.map((c) => (
          <label key={c} className="casilla"><input type="checkbox" checked={condiciones.includes(c)} onChange={() => alternar(c)} />{c}</label>
        ))}
        <div className="fila">
          <input placeholder="Otra condición" value={otra} onChange={(e) => setOtra(e.target.value)} />
          <button type="button" onClick={() => { if (otra.trim()) { alternar(otra.trim()); setOtra('') } }}>Agregar</button>
        </div>
        <button className="primario" onClick={guardar}>Guardar</button>
        {guardado && <span className="exito"> Guardado</span>}
      </section>

      <section className="tarjeta">
        <button className="ancho" onClick={salir}>Cerrar sesión</button>
        <button className="enlace peligro" onClick={eliminarCuenta}>Eliminar mi cuenta y mis datos</button>
      </section>
    </>
  )
}
