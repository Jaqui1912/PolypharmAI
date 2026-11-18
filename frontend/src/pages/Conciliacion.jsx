import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { AvisoMedico, MensajeError } from '../components/Comunes'

/** RF-11: cruza las recetas temporales contra el botiquín base. Solo texto de la fuente (RNF-03). */
export default function Conciliacion() {
  const [r, setR] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/api/conciliacion', { method: 'POST', body: {} }).then(setR).catch((e) => setError(e.message))
  }, [])

  if (error) {
    return (
      <>
        <h2>Revisión de recetas</h2>
        <MensajeError error={error} />
        <Link className="boton primario ancho" to="/escanear">Registrar una receta temporal</Link>
      </>
    )
  }
  if (!r) return <p>Revisando…</p>

  const nombres = (x) => x.medicamentos.map((m) => m.nombre).join(' + ')
  const sinHallazgos = !r.duplicidades.length && !r.interacciones.length

  return (
    <>
      <h2>Revisión de recetas</h2>
      <p className="sutil">Se revisaron {r.revisados.temporales} medicamento(s) temporales contra {r.revisados.base} de tu botiquín base.</p>
      <AvisoMedico texto={r.aviso} />

      {sinHallazgos && <p className="tarjeta">No se encontraron duplicidades ni interacciones registradas en nuestra tabla. Esto no garantiza que no existan.</p>}

      {r.duplicidades.map((d, i) => (
        <article key={`d${i}`} className="tarjeta alerta">
          <h3>Mismo principio activo</h3>
          <p><strong>{nombres(d)}</strong></p>
          <p>{d.texto}</p>
          <p className="sutil">Fuente: {d.fuente}</p>
        </article>
      ))}

      {r.interacciones.map((x) => (
        <article key={x.id + nombres(x)} className="tarjeta alerta">
          <h3>Interacción registrada</h3>
          <p><strong>{nombres(x)}</strong></p>
          {!x.validado && <p className="advertencia">Texto pendiente de validación por el equipo.</p>}
          <blockquote>{x.texto_fuente}</blockquote>
          <p className="sutil">Fuente: {x.fuente.url ? <a href={x.fuente.url} target="_blank" rel="noreferrer">{x.fuente.nombre}</a> : x.fuente.nombre}</p>
        </article>
      ))}

      {!!r.sin_verificar.length && (
        <p className="advertencia">
          No se pudieron revisar porque no están verificados: {r.sin_verificar.map((m) => m.nombre).join(', ')}.
        </p>
      )}
      <p><strong>{r.remision}</strong></p>
      <Link className="boton ancho" to="/perfil">Descargar resumen para el médico</Link>
    </>
  )
}
