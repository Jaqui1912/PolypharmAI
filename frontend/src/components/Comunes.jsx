/** Semáforo de confianza (RF-07): color + texto, para no depender solo del color. */
export function Semaforo({ color, verificado }) {
  const texto = { verde: 'Verificado', amarillo: 'Revisar', rojo: 'No verificado' }[color] ?? color
  return (
    <span className={`semaforo semaforo-${color}`}>
      <span className="punto" aria-hidden="true" />
      {verificado === false && color !== 'rojo' ? `${texto} · No verificado` : texto}
    </span>
  )
}

/** Aviso fijo de carácter informativo (RNF-03). */
export function AvisoMedico({ texto }) {
  return (
    <p className="aviso" role="note">
      {texto ?? 'Esta información es solo de referencia y no sustituye la consulta médica.'}
    </p>
  )
}

export function MensajeError({ error }) {
  if (!error) return null
  return <p className="error" role="alert">{error}</p>
}

/** Nombre a mostrar: siempre la denominación genérica primero (RF-09). */
export function NombreMedicamento({ m }) {
  return (
    <div>
      <strong>{m.denominacion_generica ?? m.nombre_leido}</strong>
      {m.denominacion_generica && m.nombre_leido !== m.denominacion_generica && (
        <div className="sutil">En tu receta: {m.nombre_leido}</div>
      )}
    </div>
  )
}
