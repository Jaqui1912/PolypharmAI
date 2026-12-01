import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { Semaforo, MensajeError, NombreMedicamento } from '../components/Comunes'

function ResumenInventario({ m }) {
  const inv = m.inventario
  if (!inv || inv.cantidad_restante === null || inv.cantidad_restante === undefined) {
    return (
      <p className="sutil" style={{ margin: '.4rem 0' }}>
        Sin inventario registrado. Usa <strong>+ Surtir caja</strong> para llevar la cuenta de tus pastillas.
      </p>
    )
  }

  const inicial = Math.max(inv.cantidad_inicial ?? inv.cantidad_restante, inv.cantidad_restante, 1)
  const porcentaje = Math.max(0, Math.min(100, Math.round((inv.cantidad_restante / inicial) * 100)))
  const clase = inv.estado_inventario === 'agotado'
    ? 'inventario-alerta rojo'
    : (inv.estado_inventario === 'por_terminarse' || inv.alcanza_para_tratamiento === false)
      ? 'inventario-alerta'
      : 'inventario-resumen'

  return (
    <div className={clase}>
      <div className="fila-entre">
        <strong>
          📦 {inv.cantidad_restante} de {inv.cantidad_inicial ?? inv.cantidad_restante} {inv.unidad_inventario}
        </strong>
        {inv.dias_restantes !== null && (
          <span><strong>~{inv.dias_restantes} día(s)</strong></span>
        )}
      </div>
      <div className="barra-stock" aria-hidden="true">
        <div className="barra-stock-relleno" style={{ width: `${porcentaje}%` }} />
      </div>
      <div style={{ fontSize: '.85rem' }}>
        {inv.dosis_restantes !== null && <span>{inv.dosis_restantes} dosis restantes</span>}
        {inv.fecha_agotamiento_estimada && <span> · Hasta aprox. {inv.fecha_agotamiento_estimada}</span>}
      </div>
      {inv.alcanza_para_tratamiento === false && inv.unidades_faltantes > 0 && (
        <div style={{ marginTop: '.35rem' }}>
          <strong>Surtido parcial:</strong> tu receta requiere ~{inv.unidades_necesarias_tratamiento} {inv.unidad_inventario}; te faltan{' '}
          <strong>{inv.unidades_faltantes} {inv.unidad_inventario}</strong> para completar los {inv.dias_prescritos} días.
        </div>
      )}
      {inv.estado_inventario === 'agotado' && (
        <div style={{ marginTop: '.35rem' }}><strong>Agotado:</strong> registra un resurtido si ya compraste otra caja.</div>
      )}
      {inv.estado_inventario === 'por_terminarse' && (
        <div style={{ marginTop: '.35rem' }}><strong>Por terminarse:</strong> quedan pocos días de suministro.</div>
      )}
    </div>
  )
}

const EJEMPLOS_IA = [
  { etiqueta: '¿Para cuántos días me alcanza todo?', texto: 'Resume cuántas pastillas tengo y para cuántos días me alcanza cada medicamento.' },
  { etiqueta: '¿Cuál se me acaba primero?', texto: '¿Qué medicamento tiene menos días restantes o está por terminarse?' },
  { etiqueta: 'Resumen de dosis restantes', texto: '¿Cuántas dosis restantes tengo de cada medicamento en mi botiquín?' },
]

/** RF-08 y RF-09: botiquín primero, inventario visual con surtido por caja y asistente IA opcional abajo. */
export default function Botiquin() {
  const [meds, setMeds] = useState(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(null)
  const [surtiendo, setSurtiendo] = useState(null) // { id, cajas, porCaja, sueltas, modo: 'cajas' | 'unidades' }
  const [mostrarIA, setMostrarIA] = useState(false)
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

  async function confirmarResurtido(e) {
    e.preventDefault()
    if (!surtiendo) return
    const total = surtiendo.modo === 'cajas'
      ? Number(surtiendo.cajas) * Number(surtiendo.porCaja)
      : Number(surtiendo.sueltas)
    if (!Number.isFinite(total) || total <= 0) {
      return setError('Ingresa una cantidad válida mayor a 0.')
    }
    setError('')
    try {
      await api(`/api/botiquin/${surtiendo.id}`, { method: 'PATCH', body: { sumar_unidades: total } })
      setSurtiendo(null)
      cargar()
    } catch (err) { setError(err.message) }
  }

  async function consultarIA(textoPersonalizado) {
    setCargandoIA(true); setError(''); setMostrarIA(true)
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
  const conInventario = meds.filter((m) => m.inventario?.cantidad_restante !== null && m.inventario?.cantidad_restante !== undefined).length
  const porSurtir = meds.filter((m) =>
    m.inventario?.estado_inventario === 'agotado' ||
    m.inventario?.estado_inventario === 'por_terminarse' ||
    m.inventario?.alcanza_para_tratamiento === false,
  ).length

  const lista = (titulo, items, vacio) => (
    <section>
      <h2>{titulo} <span className="sutil">({items.length})</span></h2>
      {!items.length && <p className="sutil">{vacio}</p>}
      {items.map((m) => {
        const unidad = m.inventario?.unidad_inventario ?? 'unidades'
        const totalSurtir = surtiendo?.id === m.id
          ? (surtiendo.modo === 'cajas' ? Number(surtiendo.cajas) * Number(surtiendo.porCaja) : Number(surtiendo.sueltas))
          : 0

        return (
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

                {surtiendo?.id === m.id && (
                  <form onSubmit={confirmarResurtido} className="panel-surtir">
                    <div className="fila" style={{ marginBottom: '.4rem' }}>
                      <label className="casilla">
                        <input type="radio" checked={surtiendo.modo === 'cajas'} onChange={() => setSurtiendo({ ...surtiendo, modo: 'cajas' })} />
                        Por cajas
                      </label>
                      <label className="casilla">
                        <input type="radio" checked={surtiendo.modo === 'unidades'} onChange={() => setSurtiendo({ ...surtiendo, modo: 'unidades' })} />
                        Por {unidad} sueltas
                      </label>
                    </div>
                    {surtiendo.modo === 'cajas' ? (
                      <div className="grid-2">
                        <label>¿Cuántas cajas?
                          <input type="number" min="1" required value={surtiendo.cajas}
                            onChange={(e) => setSurtiendo({ ...surtiendo, cajas: e.target.value })} />
                        </label>
                        <label>{unidad[0].toUpperCase() + unidad.slice(1)} por caja
                          <input type="number" min="1" required placeholder="Ej. 12" value={surtiendo.porCaja}
                            onChange={(e) => setSurtiendo({ ...surtiendo, porCaja: e.target.value })} />
                        </label>
                      </div>
                    ) : (
                      <label>Cantidad de {unidad} a sumar
                        <input type="number" min="1" step="any" required placeholder="Ej. 12" value={surtiendo.sueltas}
                          onChange={(e) => setSurtiendo({ ...surtiendo, sueltas: e.target.value })} />
                      </label>
                    )}
                    {Number.isFinite(totalSurtir) && totalSurtir > 0 && (
                      <p className="sutil" style={{ margin: '.35rem 0' }}>
                        Se sumarán <strong>+{totalSurtir} {unidad}</strong> a tu inventario.
                      </p>
                    )}
                    <div className="fila">
                      <button className="primario">Agregar al inventario</button>
                      <button type="button" onClick={() => setSurtiendo(null)}>Cancelar</button>
                    </div>
                  </form>
                )}

                <div className="fila">
                  {m.inventario?.cantidad_restante > 0 && (
                    <button type="button" onClick={() => descontarToma(m)}>-1 toma</button>
                  )}
                  <button
                    type="button"
                    className="primario"
                    onClick={() => setSurtiendo(surtiendo?.id === m.id ? null : { id: m.id, modo: 'cajas', cajas: '1', porCaja: '12', sueltas: '' })}
                  >
                    + Surtir caja
                  </button>
                  <button onClick={() => {
                    setSurtiendo(null)
                    setEditando({
                      ...m,
                      cantidad_inicial: m.cantidad_inicial ?? m.inventario?.cantidad_inicial ?? '',
                      cantidad_restante: m.cantidad_restante ?? m.inventario?.cantidad_restante ?? '',
                      unidad_inventario: m.unidad_inventario ?? m.inventario?.unidad_inventario ?? 'tabletas',
                      dosis_por_toma: m.dosis_por_toma ?? m.inventario?.dosis_por_toma ?? 1,
                      tomas_por_dia: m.tomas_por_dia ?? m.inventario?.tomas_por_dia ?? '',
                    })
                  }}>Editar</button>
                  <button className="peligro" onClick={() => darDeBaja(m)}>Dar de baja</button>
                </div>
              </>
            )}
          </article>
        )
      })}
    </section>
  )

  return (
    <>
      <MensajeError error={error} />

      <section className="resumen-botiquin" aria-label="Resumen de tu botiquín">
        <div className="resumen-kpi">
          <strong>{meds.length}</strong>
          <span>Activos</span>
        </div>
        <div className="resumen-kpi">
          <strong>{conInventario}</strong>
          <span>Con inventario</span>
        </div>
        <div className={`resumen-kpi ${porSurtir > 0 ? 'alerta-kpi' : ''}`}>
          <strong>{porSurtir}</strong>
          <span>Por surtir</span>
        </div>
      </section>

      <Link className="boton primario ancho" to="/escanear">📷 Escanear receta o caja</Link>

      {lista('Tratamiento base', base, 'Aún no registras medicamentos de uso diario.')}
      {lista('Recetas temporales', temporales, 'No tienes recetas temporales activas.')}

      <section className="tarjeta">
        <div className="fila-entre">
          <div>
            <h3 style={{ margin: 0 }}>🤖 Asistente de inventario con IA</h3>
            <p className="sutil" style={{ margin: '.2rem 0 0' }}>Opcional: pregunta o actualiza tus existencias escribiendo.</p>
          </div>
          <button type="button" onClick={() => setMostrarIA((v) => !v)}>
            {mostrarIA ? 'Ocultar' : 'Abrir'}
          </button>
        </div>

        {mostrarIA && (
          <div style={{ marginTop: '.75rem' }}>
            <div className="chips-ia">
              {EJEMPLOS_IA.map((ej) => (
                <button key={ej.etiqueta} type="button" className="chip-ia" disabled={cargandoIA}
                  onClick={() => consultarIA(ej.texto)}>
                  {ej.etiqueta}
                </button>
              ))}
            </div>
            <form className="fila" onSubmit={(e) => { e.preventDefault(); consultarIA() }}>
              <input
                value={instruccionIA}
                onChange={(e) => setInstruccionIA(e.target.value)}
                placeholder="Ej. Compré 1 caja de 12 tabletas de Advil"
                disabled={cargandoIA}
              />
              <button className="primario" disabled={cargandoIA}>
                {cargandoIA ? '…' : 'Enviar'}
              </button>
            </form>
            {respuestaIA && (
              <div className="ia-respuesta">
                <p style={{ whiteSpace: 'pre-line', margin: '0.5rem 0' }}>{respuestaIA.mensaje_ia}</p>
                <p className="sutil" style={{ margin: 0 }}>{respuestaIA.aviso}</p>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  )
}
