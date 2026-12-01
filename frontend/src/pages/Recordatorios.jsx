import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { MensajeError } from '../components/Comunes'

/** RF-12: recordatorios simulados (no envían notificaciones) y confirmación de tomas. */
export default function Recordatorios() {
  const [recs, setRecs] = useState([])
  const [meds, setMeds] = useState([])
  const [nuevo, setNuevo] = useState({ medicamento_id: '', hora: '08:00' })
  const [error, setError] = useState('')
  const [avisoInv, setAvisoInv] = useState('')

  const cargar = () => Promise.all([api('/api/recordatorios'), api('/api/botiquin')])
    .then(([r, b]) => { setRecs(r.recordatorios); setMeds(b.medicamentos) })
    .catch((e) => setError(e.message))
  useEffect(() => { cargar() }, [])

  async function crear(e) {
    e.preventDefault(); setError('')
    try { await api('/api/recordatorios', { method: 'POST', body: nuevo }); cargar() } catch (err) { setError(err.message) }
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
      <p className="sutil">Recordatorios de práctica: la app aún no envía notificaciones.</p>
      <MensajeError error={error} />
      {avisoInv && <p className="advertencia">{avisoInv}</p>}
      {!recs.length && <p className="sutil">No tienes recordatorios.</p>}
      {recs.map((r) => (
        <article key={r.id} className="tarjeta fila-entre">
          <div>
            <strong>{r.hora.slice(0, 5)}</strong> · {r.medicamento?.denominacion_generica ?? r.medicamento?.nombre_leido}
            {r.medicamento?.dosis && <div className="sutil">{r.medicamento.dosis}</div>}
          </div>
          {r.tomado_hoy ? <span className="exito">✔ Tomado</span> : <button className="primario" onClick={() => tomar(r.id)}>Ya lo tomé</button>}
        </article>
      ))}

      <h2>Nuevo recordatorio</h2>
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
