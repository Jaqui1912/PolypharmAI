import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { MensajeError } from '../components/Comunes'

/** RF-12: recordatorios automáticos y manuales, y confirmación de tomas con descuento de inventario. */
export default function Recordatorios() {
  const [recs, setRecs] = useState([])
  const [meds, setMeds] = useState([])
  const [nuevo, setNuevo] = useState({ medicamento_id: '', hora: '08:00' })
  const [auto, setAuto] = useState({ medicamento_id: '', hora_inicio: '08:00' })
  const [error, setError] = useState('')
  const [avisoInv, setAvisoInv] = useState('')

  const cargar = () => Promise.all([api('/api/recordatorios'), api('/api/botiquin')])
    .then(([r, b]) => { setRecs(r.recordatorios); setMeds(b.medicamentos) })
    .catch((e) => setError(e.message))
  useEffect(() => { cargar() }, [])

  async function crear(e) {
    e.preventDefault(); setError(''); setAvisoInv('')
    try {
      await api('/api/recordatorios', { method: 'POST', body: nuevo })
      setAvisoInv('Recordatorio manual agregado.')
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function generarAutomaticos(e) {
    e.preventDefault(); setError(''); setAvisoInv('')
    try {
      const r = await api('/api/recordatorios/sugerir', {
        method: 'POST',
        body: { medicamento_id: auto.medicamento_id, hora_inicio: auto.hora_inicio, aplicar: true },
      })
      setAvisoInv(
        r.creados?.length
          ? `Se crearon ${r.creados.length} recordatorio(s): ${r.horarios_sugeridos.join(' · ')}.`
          : `Los horarios (${r.horarios_sugeridos.join(' · ')}) ya existían para este medicamento.`,
      )
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function quitar(id) {
    setError('')
    try {
      await api(`/api/recordatorios/${id}`, { method: 'DELETE' })
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function tomar(id) {
    setError(''); setAvisoInv('')
    try {
      const r = await api(`/api/recordatorios/${id}/tomado`, { method: 'PATCH' })
      if (r.inventario_actualizado && r.inventario_actualizado.cantidad_restante !== null) {
        const inv = r.inventario_actualizado
        setAvisoInv(
          `Toma descontada del inventario: quedan ${inv.cantidad_restante} ${inv.unidad_inventario}` +
          (inv.dias_restantes !== null ? ` (~${inv.dias_restantes} días)` : '') + '.',
        )
      }
      cargar()
    } catch (err) { setError(err.message) }
  }

  return (
    <>
      <h2>Tomas de hoy</h2>
      <p className="sutil">Los recordatorios se crean al guardar una receta, pero también puedes generarlos o agregar horarios a mano.</p>
      <MensajeError error={error} />
      {avisoInv && <p className="advertencia">{avisoInv}</p>}
      {!recs.length && <p className="sutil">No tienes recordatorios activos todavía.</p>}
      {recs.map((r) => (
        <article key={r.id} className="tarjeta fila-entre">
          <div>
            <strong>{r.hora.slice(0, 5)}</strong> · {r.medicamento?.denominacion_generica ?? r.medicamento?.nombre_leido}
            {r.medicamento?.dosis && <div className="sutil">{r.medicamento.dosis}</div>}
            {r.medicamento?.cantidad_restante !== null && r.medicamento?.cantidad_restante !== undefined && (
              <div className="sutil">
                Inventario: {r.medicamento.cantidad_restante} {r.medicamento.unidad_inventario ?? 'unidades'}
                {r.medicamento.dias_estimados !== null && r.medicamento.dias_estimados !== undefined
                  ? ` (~${r.medicamento.dias_estimados} días)`
                  : ''}
              </div>
            )}
          </div>
          <div className="fila">
            {r.tomado_hoy ? <span className="exito">✔ Tomado</span> : <button className="primario" onClick={() => tomar(r.id)}>Ya lo tomé</button>}
            <button type="button" className="peligro" onClick={() => quitar(r.id)} aria-label="Quitar recordatorio">✕</button>
          </div>
        </article>
      ))}

      <h2>Generar horarios desde tu botiquín</h2>
      <form className="tarjeta" onSubmit={generarAutomaticos}>
        <p className="sutil">Crea automáticamente todos los horarios del día según la frecuencia del medicamento.</p>
        <label>Medicamento
          <select required value={auto.medicamento_id} onChange={(e) => setAuto({ ...auto, medicamento_id: e.target.value })}>
            <option value="">Elige uno</option>
            {meds.map((m) => (
              <option key={m.id} value={m.id}>
                {m.denominacion_generica ?? m.nombre_leido}{m.frecuencia ? ` (${m.frecuencia})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label>Hora de primera toma
          <input type="time" required value={auto.hora_inicio} onChange={(e) => setAuto({ ...auto, hora_inicio: e.target.value })} />
        </label>
        <button className="primario">Generar horarios</button>
      </form>

      <h2>Nuevo recordatorio manual</h2>
      <form className="tarjeta" onSubmit={crear}>
        <label>Medicamento
          <select required value={nuevo.medicamento_id} onChange={(e) => setNuevo({ ...nuevo, medicamento_id: e.target.value })}>
            <option value="">Elige uno</option>
            {meds.map((m) => <option key={m.id} value={m.id}>{m.denominacion_generica ?? m.nombre_leido}</option>)}
          </select>
        </label>
        <label>Hora<input type="time" required value={nuevo.hora} onChange={(e) => setNuevo({ ...nuevo, hora: e.target.value })} /></label>
        <button className="primario">Agregar</button>
      </form>
    </>
  )
}
