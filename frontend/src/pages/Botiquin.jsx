import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { Semaforo, MensajeError, NombreMedicamento } from '../components/Comunes'

function ResumenInventario({ m }) {
  const inv = m.inventario
  if (!inv || inv.cantidad_restante === null || inv.cantidad_restante === undefined) {
    return <p className="sutil">Sin inventario registrado. Edita para agregar pastillas disponibles.</p>
  }
  const clase = inv.estado_inventario === 'agotado'
    ? 'inventario-alerta rojo'
    : inv.estado_inventario === 'por_terminarse'
      ? 'inventario-alerta'
      : 'inventario-resumen'

  return (
    <div className={clase}>
      <strong>
        {inv.cantidad_restante} / {inv.cantidad_inicial ?? inv.cantidad_restante} {inv.unidad_inventario}
      </strong>
      {inv.dosis_restantes !== null && <span> · {inv.dosis_restantes} dosis restantes</span>}
      {inv.dias_restantes !== null && (
        <span>
          {' '}· Alcanza para <strong>~{inv.dias_restantes} día(s)</strong>
          {inv.fecha_agotamiento_estimada ? ` (hasta ${inv.fecha_agotamiento_estimada})` : ''}
        </span>
      )}
      {inv.estado_inventario === 'agotado' && <div><strong>Agotado:</strong> registra un resurtido si recibiste más.</div>}
      {inv.estado_inventario === 'por_terminarse' && <div><strong>Por terminarse:</strong> quedan pocos días de suministro.</div>}
    </div>
  )
}

/** RF-08 y RF-09: consultar, editar, dar de baja medicamentos y controlar inventario con IA. */
export default function Botiquin() {
  const [meds, setMeds] = useState(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(null)
  const [instruccionIA, setInstruccionIA] = useState('')
  const [respuestaIA, setRespuestaIA] = useState(null)
  const [cargandoIA, setCargandoIA] = useState(false)

  const cargar = () => api('/api/botiquin').then((r) => setMeds(r.medicamentos)).catch((e) => setError(e.message))
  useEffect(() => { cargar() }, [])

  async function guardar(e) {
    e.preventDefault()
    const {
      id, dosis, frecuencia, duracion,
      cantidad_inicial, cantidad_restante, unidad_inventario, dosis_por_toma, tomas_por_dia,
    } = editando
    try {
      await api(`/api/botiquin/${id}`, {
        method: 'PATCH',
        body: {
          dosis,
          frecuencia,
          duracion,
          cantidad_inicial: cantidad_inicial === '' ? null : Number(cantidad_inicial),
          cantidad_restante: cantidad_restante === '' ? null : Number(cantidad_restante),
          unidad_inventario: unidad_inventario || null,
          dosis_por_toma: dosis_por_toma === '' ? null : Number(dosis_por_toma),
          tomas_por_dia: tomas_por_dia === '' ? null : Number(tomas_por_dia),
        },
      })
      setEditando(null); cargar()
    } catch (err) { setError(err.message) }
  }

  async function descontarToma(m) {
    setError('')
    try {
      await api(`/api/botiquin/${m.id}`, { method: 'PATCH', body: { descontar_toma: true } })
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function resurtir(m) {
    const entrada = prompt(`¿Cuántas ${m.inventario?.unidad_inventario ?? 'unidades'} recibiste de ${m.denominacion_generica ?? m.nombre_leido}?`, '30')
    if (!entrada) return
    const cantidad = Number(entrada)
    if (!Number.isFinite(cantidad) || cantidad <= 0) return setError('Ingresa una cantidad válida mayor a 0.')
    setError('')
    try {
      await api(`/api/botiquin/${m.id}`, { method: 'PATCH', body: { sumar_unidades: cantidad } })
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function consultarIA(textoPersonalizado) {
    setCargandoIA(true); setError('')
    try {
      const res = await api('/api/botiquin/ia-inventario', {
        method: 'POST',
        body: { instruccion: textoPersonalizado ?? instruccionIA },
      })
      setRespuestaIA(res)
      if (textoPersonalizado === undefined) setInstruccionIA('')
      if (res.acciones?.some((a) => ['surtido', 'consumo', 'ajuste'].includes(a.tipo))) {
        await cargar()
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setCargandoIA(false)
    }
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
              <div className="grid-2">
                <label>Pastillas restantes
                  <input type="number" min="0" step="any"
                    value={editando.cantidad_restante ?? ''} onChange={(e) => setEditando({ ...editando, cantidad_restante: e.target.value })} />
                </label>
                <label>Cantidad inicial
                  <input type="number" min="0" step="any"
                    value={editando.cantidad_inicial ?? ''} onChange={(e) => setEditando({ ...editando, cantidad_inicial: e.target.value })} />
                </label>
                <label>Unidades por toma
                  <input type="number" min="0.25" step="any"
                    value={editando.dosis_por_toma ?? ''} onChange={(e) => setEditando({ ...editando, dosis_por_toma: e.target.value })} />
                </label>
                <label>Tomas al día
                  <input type="number" min="0" step="any"
                    value={editando.tomas_por_dia ?? ''} onChange={(e) => setEditando({ ...editando, tomas_por_dia: e.target.value })} />
                </label>
              </div>
              <div className="fila"><button className="primario">Guardar</button><button type="button" onClick={() => setEditando(null)}>Cancelar</button></div>
            </form>
          ) : (
            <>
              <p className="detalle">{[m.concentracion, m.dosis, m.frecuencia, m.duracion].filter(Boolean).join(' · ') || 'Sin indicaciones registradas'}</p>
              <ResumenInventario m={m} />
              <div className="fila">
                {m.inventario?.cantidad_restante > 0 && (
                  <button type="button" onClick={() => descontarToma(m)}>-1 toma</button>
                )}
                <button type="button" onClick={() => resurtir(m)}>+ Resurtir</button>
                <button onClick={() => setEditando({
                  ...m,
                  cantidad_inicial: m.cantidad_inicial ?? m.inventario?.cantidad_inicial ?? '',
                  cantidad_restante: m.cantidad_restante ?? m.inventario?.cantidad_restante ?? '',
                  unidad_inventario: m.unidad_inventario ?? m.inventario?.unidad_inventario ?? 'tabletas',
                  dosis_por_toma: m.dosis_por_toma ?? m.inventario?.dosis_por_toma ?? 1,
                  tomas_por_dia: m.tomas_por_dia ?? m.inventario?.tomas_por_dia ?? '',
                })}>Editar</button>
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

      <section className="tarjeta">
        <div className="fila-entre">
          <h3>Control de inventario con IA</h3>
          <button type="button" onClick={() => consultarIA('')} disabled={cargandoIA}>
            {cargandoIA ? 'Analizando…' : 'Ver duración con IA'}
          </button>
        </div>
        <p className="sutil">
          Pregunta cuánto durará tu tratamiento o registra entregas y tomas (ej. &quot;Me surtieron 30 tabletas de Metformina&quot;).
        </p>
        <form className="fila" onSubmit={(e) => { e.preventDefault(); consultarIA() }}>
          <input
            value={instruccionIA}
            onChange={(e) => setInstruccionIA(e.target.value)}
            placeholder="Ej. Me entregaron 30 tabletas de Metformina"
            disabled={cargandoIA}
          />
          <button className="primario" disabled={cargandoIA}>Enviar</button>
        </form>
        {respuestaIA && (
          <div className="ia-respuesta">
            <p style={{ whiteSpace: 'pre-line', margin: '0.5rem 0' }}>{respuestaIA.mensaje_ia}</p>
            <p className="sutil" style={{ margin: 0 }}>{respuestaIA.aviso}</p>
          </div>
        )}
      </section>

      {lista('Tratamiento base', base, 'Aún no registras medicamentos de uso diario.')}
      {lista('Recetas temporales', temporales, 'No tienes recetas temporales activas.')}
      <Link className="boton primario ancho" to="/escanear">📷 Escanear una receta</Link>
    </>
  )
}
