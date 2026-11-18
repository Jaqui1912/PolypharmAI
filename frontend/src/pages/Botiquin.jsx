import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { Semaforo, MensajeError, NombreMedicamento } from '../components/Comunes'

/** RF-08 y RF-09: consultar, editar y dar de baja medicamentos. */
export default function Botiquin() {
  const [meds, setMeds] = useState(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(null)

  const cargar = () => api('/api/botiquin').then((r) => setMeds(r.medicamentos)).catch((e) => setError(e.message))
  useEffect(() => { cargar() }, [])

  async function guardar(e) {
    e.preventDefault()
    const { id, dosis, frecuencia, duracion } = editando
    try {
      await api(`/api/botiquin/${id}`, { method: 'PATCH', body: { dosis, frecuencia, duracion } })
      setEditando(null); cargar()
    } catch (err) { setError(err.message) }
  }

  async function darDeBaja(m) {
    if (!confirm(`¿Dar de baja ${m.denominacion_generica ?? m.nombre_leido}?`)) return
    try { await api(`/api/botiquin/${m.id}`, { method: 'DELETE' }); cargar() } catch (err) { setError(err.message) }
  }

  if (!meds) return <p>{error || 'Cargando…'}</p>
  const base = meds.filter((m) => m.tipo === 'base')
  const temporales = meds.filter((m) => m.tipo === 'temporal')

  const lista = (titulo, items, vacio) => (
    <section>
      <h2>{titulo} <span className="sutil">({items.length})</span></h2>
      {!items.length && <p className="sutil">{vacio}</p>}
      {items.map((m) => (
        <article key={m.id} className="tarjeta medicamento">
          <div className="fila-entre">
            <NombreMedicamento m={m} />
            <Semaforo color={m.semaforo} verificado={m.verificado} />
          </div>
          {editando?.id === m.id ? (
            <form onSubmit={guardar} className="edicion">
              {['dosis', 'frecuencia', 'duracion'].map((campo) => (
                <label key={campo}>{campo[0].toUpperCase() + campo.slice(1)}
                  <input value={editando[campo] ?? ''} onChange={(e) => setEditando({ ...editando, [campo]: e.target.value })} />
                </label>
              ))}
              <div className="fila"><button className="primario">Guardar</button><button type="button" onClick={() => setEditando(null)}>Cancelar</button></div>
            </form>
          ) : (
            <>
              <p className="detalle">{[m.concentracion, m.dosis, m.frecuencia, m.duracion].filter(Boolean).join(' · ') || 'Sin indicaciones registradas'}</p>
              <div className="fila">
                <button onClick={() => setEditando(m)}>Editar</button>
                <button className="peligro" onClick={() => darDeBaja(m)}>Dar de baja</button>
              </div>
            </>
          )}
        </article>
      ))}
    </section>
  )

  return (
    <>
      <MensajeError error={error} />
      {lista('Tratamiento base', base, 'Aún no registras medicamentos de uso diario.')}
      {lista('Recetas temporales', temporales, 'No tienes recetas temporales activas.')}
      <Link className="boton primario ancho" to="/escanear">📷 Escanear una receta</Link>
    </>
  )
}
