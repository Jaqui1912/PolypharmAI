import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../lib/api'
import { Semaforo, MensajeError, AvisoMedico } from '../components/Comunes'

const CAMPOS = [
  ['nombre', 'Nombre en la receta'], ['concentracion', 'Concentración'], ['forma_farmaceutica', 'Forma'],
  ['dosis', 'Dosis'], ['frecuencia', 'Frecuencia'], ['duracion', 'Duración'],
]

function estimarDias(item) {
  const cant = Number(item.cantidad_total)
  const dosis = Number(item.dosis_por_toma) || 1
  const tomas = Number(item.tomas_por_dia)
  if (!Number.isFinite(cant) || cant <= 0) return null
  const dosisTotales = Math.round((cant / dosis) * 10) / 10
  if (!Number.isFinite(tomas) || tomas <= 0) return { dosisTotales, dias: null }
  return { dosisTotales, dias: Math.floor(cant / (dosis * tomas)) }
}

function calcularHorariosVista(tomasPorDia, horaInicio = '08:00', frecuencia = '') {
  const tomas = Number(tomasPorDia)
  if (!Number.isFinite(tomas) || tomas <= 0) return []
  if (tomas === 1 && /noche|dormir|acostarse|cena/i.test(frecuencia)) return ['22:00']
  const base = /^([01]\d|2[0-3]):[0-5]\d$/.test(horaInicio) ? horaInicio : '08:00'
  if (tomas <= 1) return [base]
  const [h0, m0] = base.split(':').map(Number)
  const cantidad = Math.min(8, Math.max(1, Math.round(tomas)))
  const paso = Math.round((24 * 60) / cantidad)
  const inicio = h0 * 60 + m0
  const lista = []
  for (let i = 0; i < cantidad; i++) {
    const t = (inicio + i * paso) % (24 * 60)
    lista.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`)
  }
  return [...new Set(lista)]
}

/** RF-03 a RF-07 y RF-10: foto -> lectura -> pantalla de cotejo -> confirmar. */
export default function Escanear() {
  const navegar = useNavigate()
  const [tipo, setTipo] = useState('base')
  const [lectura, setLectura] = useState(null)
  const [items, setItems] = useState([])
  const [fechaFin, setFechaFin] = useState('')
  const [estado, setEstado] = useState('inicio') // inicio | leyendo | cotejo | guardando
  const [error, setError] = useState('')

  async function leer(e) {
    const archivo = e.target.files?.[0]
    if (!archivo) return
    setError(''); setEstado('leyendo')
    const datos = new FormData()
    datos.append('imagen', archivo)
    try {
      const r = await api('/api/recetas/leer', { method: 'POST', body: datos })
      setLectura(r)
      setItems(r.medicamentos.map((m) => {
        const horariosInit = m.leido?.horarios_sugeridos ?? []
        const tomasInit = m.leido?.tomas_por_dia ?? ''
        return {
          ...m.leido,
          ...pick(m),
          cantidad_total: m.leido?.cantidad_total ?? '',
          unidad_inventario: m.leido?.unidad_inventario ?? 'tabletas',
          dosis_por_toma: m.leido?.dosis_por_toma ?? 1,
          tomas_por_dia: tomasInit,
          crear_recordatorios: horariosInit.length > 0 || Number(tomasInit) > 0,
          hora_inicio: horariosInit[0] ?? '08:00',
          busqueda: '',
          resultados: [],
        }
      }))
      setEstado('cotejo')
    } catch (err) { setError(err.message); setEstado('inicio') }
  }

  const cambiar = (i, cambios) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...cambios } : x)))

  async function buscarEnCatalogo(i) {
    const q = items[i].busqueda.trim()
    if (q.length < 2) return
    try {
      const r = await api(`/api/catalogo/buscar?q=${encodeURIComponent(q)}`)
      cambiar(i, { resultados: r.resultados })
    } catch (err) { setError(err.message) }
  }

  //avisa al servidor para borrar la imagen. Si falla, la limpieza automática la borra después.
  function cancelar() {
    if (lectura?.lectura_id) {
      api('/api/recetas/descartar', { method: 'POST', body: { lectura_id: lectura.lectura_id } }).catch(() => { })
    }
    setEstado('inicio'); setLectura(null)
  }

  async function confirmar() {
    setEstado('guardando'); setError('')
    try {
      await api('/api/recetas/confirmar', {
        method: 'POST',
        body: {
          lectura_id: lectura.lectura_id, tipo, fecha_fin: fechaFin || undefined,
          // Solo se envían los datos; el servidor recalcula el semáforo e inventario
          medicamentos: items.map((m) => ({
            nombre: m.nombre,
            concentracion: m.concentracion,
            forma_farmaceutica: m.forma_farmaceutica,
            dosis: m.dosis,
            frecuencia: m.frecuencia,
            duracion: m.duracion,
            catalogo_id: m.catalogo_id,
            cantidad_inicial: m.cantidad_total !== '' ? Number(m.cantidad_total) : undefined,
            cantidad_restante: m.cantidad_total !== '' ? Number(m.cantidad_total) : undefined,
            unidad_inventario: m.unidad_inventario || undefined,
            dosis_por_toma: m.dosis_por_toma !== '' ? Number(m.dosis_por_toma) : undefined,
            tomas_por_dia: m.tomas_por_dia !== '' ? Number(m.tomas_por_dia) : undefined,
            crear_recordatorios: m.crear_recordatorios,
            hora_inicio: m.hora_inicio,
            horarios: m.crear_recordatorios
              ? calcularHorariosVista(m.tomas_por_dia, m.hora_inicio, m.frecuencia)
              : [],
          })),
        },
      })
      navegar(tipo === 'temporal' ? '/conciliacion' : '/')
    } catch (err) { setError(err.message); setEstado('cotejo') }
  }

  if (estado === 'inicio' || estado === 'leyendo') {
    return (
      <>
        <h2>Escanear receta o caja</h2>
        <fieldset className="tarjeta">
          <legend>¿Qué vas a registrar?</legend>
          <label className="casilla"><input type="radio" checked={tipo === 'base'} onChange={() => setTipo('base')} />
            Tratamiento de uso diario (botiquín base)</label>
          <label className="casilla"><input type="radio" checked={tipo === 'temporal'} onChange={() => setTipo('temporal')} />
            Receta temporal (por unos días)</label>
        </fieldset>
        <label className={`boton primario ancho ${estado === 'leyendo' ? 'deshabilitado' : ''}`}>
          {estado === 'leyendo' ? 'Leyendo la receta…' : '📷 Tomar o elegir foto'}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden
            onChange={leer} disabled={estado === 'leyendo'} />
        </label>
        <p className="sutil">Toma la foto con buena luz y que se vea toda la receta o caja.</p>
        <MensajeError error={error} />
      </>
    )
  }

  return (
    <>
      <h2>Compara con tu receta</h2>
      {lectura.aviso && <p className="advertencia">{lectura.aviso}</p>}
      <div className="cotejo">
        {lectura.imagen_url && <img src={lectura.imagen_url} alt="Foto de la receta" className="imagen-receta" />}
        <div>
          {!items.length && <p>No se encontraron medicamentos en la imagen. Intenta con otra foto.</p>}
          {items.map((m, i) => {
            const est = estimarDias(m)
            return (
              <article key={i} className="tarjeta">
                <div className="fila-entre">
                  <strong>{m.denominacion_generica ?? 'Sin coincidencia'}</strong>
                  <Semaforo color={m.semaforo} verificado={m.verificado} />
                </div>
                <p className="sutil">{m.motivo}</p>
                {CAMPOS.map(([campo, etiqueta]) => (
                  <label key={campo}>{etiqueta}
                    <input value={m[campo] ?? ''} onChange={(e) => cambiar(i, { [campo]: e.target.value })} />
                  </label>
                ))}
                <div className="caja-aviso">
                  <strong>Inventario inicial (detectado por IA)</strong>
                  <div className="grid-2">
                    <label>Cantidad entregada
                      <input type="number" min="0" step="any" placeholder="Ej. 30"
                        value={m.cantidad_total ?? ''} onChange={(e) => cambiar(i, { cantidad_total: e.target.value })} />
                    </label>
                    <label>Unidad
                      <input placeholder="Ej. tabletas"
                        value={m.unidad_inventario ?? ''} onChange={(e) => cambiar(i, { unidad_inventario: e.target.value })} />
                    </label>
                    <label>Unidades por toma
                      <input type="number" min="0.25" step="any"
                        value={m.dosis_por_toma ?? ''} onChange={(e) => cambiar(i, { dosis_por_toma: e.target.value })} />
                    </label>
                    <label>Tomas al día
                      <input type="number" min="0" step="any" placeholder="Ej. 2"
                        value={m.tomas_por_dia ?? ''} onChange={(e) => cambiar(i, { tomas_por_dia: e.target.value })} />
                    </label>
                  </div>
                  {est && (
                    <p className="sutil">
                      Equivale a <strong>{est.dosisTotales}</strong> dosis
                      {est.dias !== null ? ` · Duración estimada: ~${est.dias} día(s)` : ''}.
                    </p>
                  )}
                  <hr style={{ border: 0, borderTop: '1px solid var(--borde)', margin: '.6rem 0' }} />
                  <label className="casilla">
                    <input
                      type="checkbox"
                      checked={Boolean(m.crear_recordatorios)}
                      onChange={(e) => cambiar(i, { crear_recordatorios: e.target.checked })}
                    />
                    <span><strong>⏰ Crear recordatorios automáticamente</strong> al guardar</span>
                  </label>
                  {m.crear_recordatorios && (() => {
                    const horarios = calcularHorariosVista(m.tomas_por_dia, m.hora_inicio, m.frecuencia)
                    return (
                      <>
                        <label>Hora de tu primera toma
                          <input
                            type="time"
                            value={m.hora_inicio ?? '08:00'}
                            onChange={(e) => cambiar(i, { hora_inicio: e.target.value })}
                          />
                        </label>
                        {horarios.length ? (
                          <p className="sutil">Se crearán recordatorios a las: <strong>{horarios.join(' · ')}</strong></p>
                        ) : (
                          <p className="sutil">Indica cuántas &quot;Tomas al día&quot; tiene (ej. 2 o 3) para generar los horarios.</p>
                        )}
                      </>
                    )
                  })()}
                </div>
                {m.semaforo !== 'verde' && (
                  <div className="buscador">
                    <label>Buscar en el catálogo
                      <div className="fila">
                        <input value={m.busqueda} onChange={(e) => cambiar(i, { busqueda: e.target.value })} placeholder="Ej. metformina" />
                        <button type="button" onClick={() => buscarEnCatalogo(i)}>Buscar</button>
                      </div>
                    </label>
                    {m.resultados.map((r) => (
                      <button type="button" key={r.catalogo_id} className="opcion"
                        onClick={() => cambiar(i, {
                          catalogo_id: r.catalogo_id, denominacion_generica: r.denominacion_generica,
                          semaforo: 'amarillo', verificado: false, resultados: [],
                          motivo: 'Elegido por ti en el catálogo. Quedará como "Revisar".',
                        })}>
                        {r.denominacion_generica} · {r.concentraciones.join(', ')} · {r.forma_farmaceutica}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" className="enlace peligro" onClick={() => setItems(items.filter((_, j) => j !== i))}>Quitar este medicamento</button>
              </article>
            )
          })}
          {tipo === 'temporal' && (
            <label>¿Hasta qué día dura el tratamiento?
              <input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} />
            </label>
          )}
        </div>
      </div>
      <AvisoMedico texto="Revisa que cada dato coincida con la foto antes de guardar. Lo que no esté en el catálogo se guardará como No verificado." />
      <MensajeError error={error} />
      <button className="primario ancho" disabled={!items.length || estado === 'guardando'} onClick={confirmar}>
        {estado === 'guardando' ? 'Guardando…' : 'Los datos son correctos, guardar'}
      </button>
      <button className="enlace" onClick={cancelar}>Cancelar</button>
    </>
  )
}

function pick(m) {
  const { catalogo_id, denominacion_generica, semaforo, verificado, motivo } = m
  return { catalogo_id, denominacion_generica, semaforo, verificado, motivo }
}
