import { readFileSync } from 'node:fs';
import { normalizarTexto, normalizarConcentracion, similitud } from '../../lib/texto.js';

/*
 * Catálogo local basado en el Padrón de Registros Sanitarios de COFEPRIS (RF-05).
 */
const archivo = new URL('../../data/catalogo.json', import.meta.url);
const { medicamentos, version } = JSON.parse(readFileSync(archivo, 'utf8'));

export const versionCatalogo = version;

// Índice: nombre normalizado -> registros del catálogo
const indice = new Map();
for (const med of medicamentos) {
  for (const nombre of [...(med.nombres ?? []), med.denominacion_generica]) {
    const clave = normalizarTexto(nombre);
    if (!indice.has(clave)) indice.set(clave, []);
    if (!indice.get(clave).includes(med)) indice.get(clave).push(med);
  }
}
// Nombres más largos primero: "glucophage xr" debe ganarle a "glucophage"
const nombresOrdenados = [...indice.keys()].sort((a, b) => b.length - a.length);

// Umbral de búsqueda aproximada. Por debajo, se considera "sin coincidencia".
// Aprendizaje de la prueba con RxNorm: una coincidencia aproximada NUNCA se acepta sola.
const UMBRAL_APROXIMADO = 0.8;

export function obtenerPorId(id) {
  return medicamentos.find((m) => m.id === id) ?? null;
}

/** Vista pública de un registro (sin inducir marcas comerciales, Art. 225 LGS). */
export function vistaPublica(med) {
  if (!med) return null;
  return {
    catalogo_id: med.id,
    denominacion_generica: med.denominacion_generica,
    principios_activos: med.principios_activos,
    concentraciones: med.concentraciones,
    forma_farmaceutica: med.forma_farmaceutica,
    liberacion: med.liberacion,
    registro_sanitario: med.registro_sanitario,
  };
}

/** GET /api/catalogo/buscar?q= : para que el paciente elija a mano si la lectura salió en rojo o amarillo. */
export function buscar(q, limite = 10) {
  const consulta = normalizarTexto(q);
  if (consulta.length < 2) return [];
  const puntajes = new Map();
  for (const [nombre, regs] of indice) {
    const p = nombre.includes(consulta) ? 1 : similitud(consulta, nombre);
    for (const r of regs) puntajes.set(r, Math.max(puntajes.get(r) ?? 0, p));
  }
  return [...puntajes.entries()]
    .filter(([, p]) => p >= 0.6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limite)
    .map(([med]) => vistaPublica(med));
}

/** Detecta si la frase de la receta combina 2 o más principios activos (ej. "azilsartán / hidroclorotiazida"). */
function esTextoCombinado(textoOriginal = '') {
  return /[a-záéíóúñ]\s*[\/+]\s*[a-záéíóúñ]/i.test(textoOriginal);
}

/** Busca el nombre leído completo dentro de la frase ("Tempra 500 mg tabletas" -> "tempra"). */
function coincidenciaExacta(nombreLeido) {
  const combinado = esTextoCombinado(nombreLeido);
  const texto = ` ${normalizarTexto(nombreLeido)} `;
  for (const nombre of nombresOrdenados) {
    if (!texto.includes(` ${nombre} `)) continue;
    const regs = indice.get(nombre);
    // Si la receta indica explícitamente una combinación de 2 sustancias (A / B),
    // no aceptamos una coincidencia de un solo principio activo.
    if (combinado) {
      const soloCombos = regs.filter((m) => (m.principios_activos?.length ?? 0) > 1);
      if (soloCombos.length) return soloCombos;
      continue;
    }
    return regs;
  }
  return null;
}

function coincidenciaAproximada(nombreLeido) {
  const combinado = esTextoCombinado(nombreLeido);
  const texto = normalizarTexto(nombreLeido);
  const palabrasTexto = texto.split(' ').filter(Boolean);
  const primeraPalabra = palabrasTexto[0] ?? '';
  let mejor = { med: null, puntaje: 0, nombre: '' };

  for (const nombre of nombresOrdenados) {
    const palabrasNombre = nombre.split(' ').filter(Boolean);
    const candidato = indice.get(nombre)[0];
    if (combinado && (candidato.principios_activos?.length ?? 0) <= 1) continue;

    const palabrasFrag = palabrasTexto.slice(0, palabrasNombre.length);
    const fragmento = palabrasFrag.join(' ');
    let p = similitud(fragmento, nombre);

    // En nombres de varias palabras (ej. combinaciones como "telmisartan hidroclorotiazida"),
    // cada palabra clave debe parecerse de verdad para evitar falsos positivos por una palabra larga compartida.
    if (palabrasNombre.length > 1) {
      if (palabrasFrag.length < palabrasNombre.length) continue;
      const cadaPalabraCoincide = palabrasNombre.every((pal, i) => {
        if (pal.length < 4) return similitud(palabrasFrag[i], pal) >= 0.6;
        return similitud(palabrasFrag[i], pal) >= 0.75;
      });
      if (!cadaPalabraCoincide) continue;
    } else if (!combinado) {
      p = Math.max(p, similitud(primeraPalabra, nombre));
    }

    if (p > mejor.puntaje) mejor = { med: candidato, puntaje: p, nombre };
  }
  return mejor.puntaje >= UMBRAL_APROXIMADO ? mejor : null;
}

/** Entre varios registros con el mismo nombre, prefiere el que tenga la concentración leída. */
function elegirPorConcentracion(candidatos, concentracion) {
  const c = normalizarConcentracion(concentracion);
  const conConc = candidatos.find((m) =>
    (m.concentraciones ?? []).some((x) => normalizarConcentracion(x) === c),
  );
  return { med: conConc ?? candidatos[0], concentracionCoincide: Boolean(conConc && c) };
}

/**
 * RF-05 y RF-07: normaliza un medicamento leído y le asigna el semáforo y estado explícito.
 *   verde    -> nombre exacto en catálogo COFEPRIS, concentración coincide y legibilidad/confianza alta
 *   amarillo -> nombre exacto pero sin concentración validada, lectura de mediana confianza,
 *               o nombre aproximado (búsqueda aproximada) -> "No Verificado"
 *   rojo     -> sin coincidencia en el catálogo o confianza baja -> "No Verificado"
 *
 * Solo el verde queda como "Verificado".
 * Amarillo y rojo se marcan explícitamente como "No Verificado".
 */
export function normalizarLectura(leido = {}) {
  const nombre = leido.medicamento || leido.nombre || '';
  const confianzaBaja =
    (leido.confianza_lectura ?? 'alta') === 'baja' || (leido.legibilidad ?? 'alta') === 'baja';

  // 1. Coincidencia exacta por nombre
  let exactos = coincidenciaExacta(nombre);

  // Fallback opcional por principio activo inferido si el nombre comercial no está indexado
  if (!exactos && leido.principio_activo_inferido) {
    exactos = coincidenciaExacta(leido.principio_activo_inferido);
  }

  if (exactos) {
    const { med, concentracionCoincide } = elegirPorConcentracion(exactos, leido.concentracion);
    const verde = concentracionCoincide && !confianzaBaja;
    return {
      ...vistaPublica(med),
      medicamento_leido: nombre,
      principio_activo_inferido: leido.principio_activo_inferido ?? null,
      dosis: leido.dosis ?? null,
      frecuencia: leido.frecuencia ?? null,
      semaforo: verde ? 'verde' : 'amarillo',
      verificado: verde,
      estado_verificacion: verde ? 'Verificado' : 'No Verificado',
      motivo: verde
        ? 'Nombre y concentración verificados en el Catálogo Oficial de COFEPRIS.'
        : !concentracionCoincide
          ? 'El nombre coincide con COFEPRIS, pero la concentración no coincide o requiere confirmación manual.'
          : 'La receta presenta baja legibilidad o baja confianza de lectura. Requiere cotejo con la imagen.',
    };
  }

  // 2. Coincidencia aproximada
  let aprox = coincidenciaAproximada(nombre);
  if (!aprox && leido.principio_activo_inferido) {
    aprox = coincidenciaAproximada(leido.principio_activo_inferido);
  }

  if (aprox) {
    return {
      ...vistaPublica(aprox.med),
      medicamento_leido: nombre,
      principio_activo_inferido: leido.principio_activo_inferido ?? null,
      dosis: leido.dosis ?? null,
      frecuencia: leido.frecuencia ?? null,
      semaforo: 'amarillo',
      verificado: false,
      estado_verificacion: 'No Verificado',
      motivo: `El nombre leído se parece a "${aprox.nombre}", pero no es idéntico. Confirma que sea el mismo medicamento.`,
    };
  }

  // 3. Sin coincidencia
  return {
    ...vistaPublica(null),
    medicamento_leido: nombre,
    catalogo_id: null,
    denominacion_generica: null,
    principios_activos: [],
    dosis: leido.dosis ?? null,
    frecuencia: leido.frecuencia ?? null,
    semaforo: 'rojo',
    verificado: false,
    estado_verificacion: 'No Verificado',
    motivo: 'No se encontró en el catálogo de COFEPRIS. Búscalo a mano o se guardará como "No Verificado".',
  };
}
