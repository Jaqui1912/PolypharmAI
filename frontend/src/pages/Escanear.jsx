import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../lib/api'
import { Semaforo, MensajeError, AvisoMedico } from '../components/Comunes'

const CAMPOS = [
  ['nombre', 'Nombre en la receta'], ['concentracion', 'Concentración'], ['forma_farmaceutica', 'Forma'],
  ['dosis', 'Dosis'], ['frecuencia', 'Frecuencia'], ['duracion', 'Duración'],
]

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
      setItems(r.medicamentos.map((m) => ({ ...m.leido, ...pick(m), busqueda: '', resultados: [] })))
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
          // Solo se envían los datos; el servidor recalcula el semáforo
          medicamentos: items.map((m) => ({
            nombre: m.nombre, concentracion: m.concentracion, forma_farmaceutica: m.forma_farmaceutica,
            dosis: m.dosis, frecuencia: m.frecuencia, duracion: m.duracion, catalogo_id: m.catalogo_id,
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
        <p className="sutil">Toma la foto con buena luz y que se vea toda la receta.</p>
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
          {items.map((m, i) => (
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
          ))}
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
