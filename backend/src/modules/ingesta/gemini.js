import { readFileSync } from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../../config.js';
import { normalizarTexto } from '../../lib/texto.js';
import { calcularHorariosSugeridos, calcularMetricasInventario, resumirInventarioParaIA } from '../botiquin/inventario.js';

/*
 * Lectura de recetas y control de inventario asistido por Gemini Flash (RF-03, RF-04).
 * Si Gemini falla o tarda demasiado, se usa la lectura/respaldo determinista (RNF-06).
 */
const respaldo = JSON.parse(
  readFileSync(new URL('../../data/lectura_respaldo.json', import.meta.url), 'utf8'),
);

const INSTRUCCIONES = `Eres un sistema experto en visión y extracción de recetas médicas mexicanas e identificación de fármacos y su inventario.
Devuelve SOLO la información extraída de la imagen en formato JSON estructurado. No inventes datos.
Para cada medicamento prescrito o identificado, extrae rigurosamente:
- medicamento: nombre tal como aparece en la receta o caja (marca comercial o genérico)
- principio_activo_inferido: principio(s) activo(s) universal(es) correspondientes a la sustancia o combinación (ej. 'Metformina', 'Amoxicilina / Ácido clavulánico', 'Butilhioscina / Metamizol', 'Telmisartán / Hidroclorotiazida')
- dosis: cantidad prescrita por toma (ej. '1 tableta', '1 cápsula', '10 ml', '1 ampolleta')
- frecuencia: intervalo o periodicidad de administración (ej. 'cada 8 horas', 'cada 12 horas', 'una vez al día', 'antes de dormir')
- duracion: duración total del tratamiento (ej. 'por 7 días', 'por 14 días', 'tratamiento crónico/continuo') o vacío si no se especifica
- concentracion: dosis unitaria presente en la presentación (ej. '500 mg', '850 mg', '875 mg / 125 mg') o vacío
- forma_farmaceutica: presentación (ej. 'Tabletas', 'Cápsulas', 'Suspensión', 'Solución inyectable') o vacío
- cantidad_total: número total de pastillas, cápsulas, grageas o unidades entregadas o impresas en la caja/receta (ej. 30, 14, 28). Usa 0 si no es visible en la imagen.
- unidad_inventario: unidad de conteo del inventario (ej. 'tabletas', 'cápsulas', 'grageas', 'ml', 'unidades')
- dosis_por_toma: cantidad numérica de unidades por cada toma (ej. 1, 2, 0.5). Usa 0 si no se puede determinar.
- tomas_por_dia: número de tomas al día derivadas de la frecuencia (ej. cada 8 horas = 3, cada 12 horas = 2, cada 24 horas = 1). Usa 0 si es por razón necesaria o no se especifica.
- dias_tratamiento_estimados: días que dura el tratamiento o el suministro calculando cantidad_total / (dosis_por_toma * tomas_por_dia), o los días indicados en la receta. Usa 0 si no se puede determinar.
- confianza_lectura: nivel de certeza con que se interpretó la caligrafía médica ('alta', 'media', 'baja')
- legibilidad: nivel de nitidez o claridad visual del texto en la imagen ('alta', 'media', 'baja')

Si la imagen no es una receta médica o empaque farmacéutico, devuelve el arreglo de medicamentos vacío.`;

const ESQUEMA = {
  type: Type.OBJECT,
  properties: {
    medicamentos: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          medicamento: { type: Type.STRING },
          principio_activo_inferido: { type: Type.STRING },
          concentracion: { type: Type.STRING },
          forma_farmaceutica: { type: Type.STRING },
          dosis: { type: Type.STRING },
          frecuencia: { type: Type.STRING },
          duracion: { type: Type.STRING },
          cantidad_total: { type: Type.NUMBER },
          unidad_inventario: { type: Type.STRING },
          dosis_por_toma: { type: Type.NUMBER },
          tomas_por_dia: { type: Type.NUMBER },
          dias_tratamiento_estimados: { type: Type.NUMBER },
          confianza_lectura: { type: Type.STRING, enum: ['alta', 'media', 'baja'] },
          legibilidad: { type: Type.STRING, enum: ['alta', 'media', 'baja'] },
        },
        required: [
          'medicamento',
          'principio_activo_inferido',
          'dosis',
          'frecuencia',
          'confianza_lectura',
          'legibilidad',
        ],
      },
    },
  },
  required: ['medicamentos'],
};

const DECLARACIONES_INVENTARIO = [
  {
    name: 'consultar_estado_inventario',
    description:
      'Consulta el inventario actual de pastillas del paciente para informar cuántas unidades se entregaron, cuántas quedan, cuántas dosis faltan y cuántos días durará el tratamiento.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicamento_id: { type: Type.STRING, description: 'ID del medicamento si se consulta uno específico; opcional.' },
        nombre_medicamento: { type: Type.STRING, description: 'Nombre del medicamento si se consulta uno específico; opcional.' },
      },
    },
  },
  {
    name: 'registrar_surtido_pastillas',
    description:
      'Registra que al paciente se le entregaron o compró nuevas pastillas o cajas de un medicamento existente en su botiquín.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicamento_id: { type: Type.STRING, description: 'ID del medicamento en el botiquín.' },
        nombre_medicamento: { type: Type.STRING, description: 'Nombre comercial o genérico del medicamento.' },
        cantidad_agregada: { type: Type.NUMBER, description: 'Número de pastillas o unidades entregadas al paciente.' },
        motivo: { type: Type.STRING, description: 'Breve descripción (ej. Nueva caja surtida).' },
      },
      required: ['nombre_medicamento', 'cantidad_agregada'],
    },
  },
  {
    name: 'registrar_consumo_o_ajuste',
    description:
      'Descuenta pastillas tomadas por el paciente o ajusta directamente la cantidad exacta de pastillas restantes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicamento_id: { type: Type.STRING, description: 'ID del medicamento en el botiquín.' },
        nombre_medicamento: { type: Type.STRING, description: 'Nombre comercial o genérico del medicamento.' },
        cantidad_consumida: { type: Type.NUMBER, description: 'Unidades a descontar del inventario actual.' },
        cantidad_restante_exacta: { type: Type.NUMBER, description: 'Nueva cantidad exacta de pastillas disponibles (si el paciente indicó cuántas le quedan).' },
        motivo: { type: Type.STRING, description: 'Breve descripción del ajuste o toma.' },
      },
      required: ['nombre_medicamento'],
    },
  },
];

let cliente;
const obtenerCliente = () => (cliente ??= new GoogleGenAI({ apiKey: config.gemini.apiKey }));

function formatearSalida(lista = []) {
  return lista.map((m) => {
    const cantidadTotal = Number(m.cantidad_total) > 0 ? Number(m.cantidad_total) : null;
    const metricas = calcularMetricasInventario({
      ...m,
      cantidad_total: cantidadTotal,
      cantidad_inicial: cantidadTotal,
      cantidad_restante: cantidadTotal,
      dosis_por_toma: Number(m.dosis_por_toma) > 0 ? Number(m.dosis_por_toma) : null,
      tomas_por_dia: Number(m.tomas_por_dia) > 0 ? Number(m.tomas_por_dia) : null,
    });
    return {
      ...m,
      medicamento: m.medicamento || m.nombre || 'Medicamento no especificado',
      nombre: m.medicamento || m.nombre || 'Medicamento no especificado',
      principio_activo_inferido: m.principio_activo_inferido || '',
      concentracion: m.concentracion || '',
      forma_farmaceutica: m.forma_farmaceutica || '',
      dosis: m.dosis || '',
      frecuencia: m.frecuencia || '',
      duracion: m.duracion || '',
      cantidad_total: metricas.cantidad_inicial,
      unidad_inventario: metricas.unidad_inventario,
      dosis_por_toma: metricas.dosis_por_toma,
      tomas_por_dia: metricas.tomas_por_dia,
      dias_tratamiento_estimados: metricas.dias_tratamiento_total ?? (Number(m.dias_tratamiento_estimados) > 0 ? Number(m.dias_tratamiento_estimados) : null),
      horarios_sugeridos: calcularHorariosSugeridos({
        tomas_por_dia: metricas.tomas_por_dia,
        frecuencia: m.frecuencia || '',
      }),
      inventario: metricas,
      confianza_lectura: m.confianza_lectura || m.legibilidad || 'media',
      legibilidad: m.legibilidad || m.confianza_lectura || 'media',
    };
  });
}

function construirContextoInventario(inventarioActual) {
  if (!Array.isArray(inventarioActual) || !inventarioActual.length) return '';
  const resumen = resumirInventarioParaIA(inventarioActual).map((m) => ({
    nombre: m.nombre,
    cantidad_restante: m.cantidad_restante,
    unidad: m.unidad_inventario,
    consumo_diario: m.consumo_diario,
    dias_restantes: m.dias_restantes,
  }));
  return `\n\nContexto del inventario actual del paciente (solo para referencia de existencias): ${JSON.stringify(resumen)}`;
}

/**
 * @param {Buffer} imagen
 * @param {string} mimeType
 * @param {{ inventarioActual?: Array }} [opciones]
 * @returns {Promise<{ medicamentos: Array, respaldo: boolean, ms: number, error?: string }>}
 */
export async function leerReceta(imagen, mimeType, opciones = {}) {
  const inicio = Date.now();
  if (!config.gemini.apiKey) {
    return {
      medicamentos: formatearSalida(respaldo.medicamentos),
      respaldo: true,
      ms: 0,
      error: 'Sin GEMINI_API_KEY (Modo Demostración / Respaldo)',
    };
  }

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), config.gemini.timeoutMs);
  try {
    const prompt = INSTRUCCIONES + construirContextoInventario(opciones.inventarioActual);
    const respuesta = await obtenerCliente().models.generateContent({
      model: config.gemini.model,
      contents: [
        { inlineData: { mimeType, data: imagen.toString('base64') } },
        { text: prompt },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: ESQUEMA,
        temperature: 0,
        abortSignal: controlador.signal,
      },
    });
    const datos = JSON.parse(respuesta.text ?? '{}');
    const crudos = Array.isArray(datos.medicamentos) ? datos.medicamentos : [];
    return { medicamentos: formatearSalida(crudos), respaldo: false, ms: Date.now() - inicio };
  } catch (err) {
    console.warn('[gemini] falló la llamada API, activando lectura de respaldo estructurada:', err.message);
    return {
      medicamentos: formatearSalida(respaldo.medicamentos),
      respaldo: true,
      ms: Date.now() - inicio,
      error: err.message,
    };
  } finally {
    clearTimeout(temporizador);
  }
}

function buscarEnInventario(lista, id, nombre) {
  if (id) {
    const exactoId = lista.find((m) => m.id === id);
    if (exactoId) return exactoId;
  }
  const q = normalizarTexto(nombre ?? '');
  if (!q) return null;
  return (
    lista.find((m) => {
      const n1 = normalizarTexto(m.nombre);
      const n2 = normalizarTexto(m.nombre_receta ?? '');
      return n1 === q || n2 === q || n1.includes(q) || q.includes(n1) || (n2 && (n2.includes(q) || q.includes(n2)));
    }) ?? null
  );
}

function aplicarLlamadaFuncion(call, estado) {
  const args = call.args ?? {};
  if (call.name === 'consultar_estado_inventario') {
    const objetivo = buscarEnInventario(estado, args.medicamento_id, args.nombre_medicamento);
    const lista = objetivo ? [objetivo] : estado;
    return {
      tipo: 'consulta',
      medicamento_id: objetivo?.id ?? null,
      nombre: objetivo?.nombre ?? 'Todo el botiquín',
      detalle: `Se revisaron ${lista.length} medicamento(s) en el inventario.`,
    };
  }

  const med = buscarEnInventario(estado, args.medicamento_id, args.nombre_medicamento);
  if (!med) {
    return {
      tipo: 'no_encontrado',
      medicamento_id: args.medicamento_id ?? null,
      nombre: args.nombre_medicamento ?? 'Desconocido',
      detalle: `No se encontró "${args.nombre_medicamento ?? args.medicamento_id}" en el botiquín activo.`,
    };
  }

  const previa = med.cantidad_restante ?? 0;

  if (call.name === 'registrar_surtido_pastillas') {
    const agregada = Math.max(0, Number(args.cantidad_agregada) || 0);
    const nuevaRestante = Math.round((previa + agregada) * 100) / 100;
    const nuevaInicial = Math.round(((med.cantidad_inicial ?? previa) + agregada) * 100) / 100;
    const recalculado = calcularMetricasInventario({
      ...med,
      cantidad_inicial: nuevaInicial,
      cantidad_restante: nuevaRestante,
    });
    Object.assign(med, recalculado);
    return {
      tipo: 'surtido',
      medicamento_id: med.id,
      nombre: med.nombre,
      cantidad_agregada: agregada,
      cantidad_inicial_nueva: nuevaInicial,
      cantidad_restante_nueva: nuevaRestante,
      dias_restantes_nuevos: med.dias_restantes,
      detalle: args.motivo || `Se sumaron ${agregada} ${med.unidad_inventario} a ${med.nombre}.`,
    };
  }

  if (call.name === 'registrar_consumo_o_ajuste') {
    let nuevaRestante = previa;
    let delta = 0;
    let tipo = 'ajuste';
    if (args.cantidad_restante_exacta !== undefined && args.cantidad_restante_exacta !== null) {
      nuevaRestante = Math.max(0, Number(args.cantidad_restante_exacta) || 0);
      delta = Math.round((nuevaRestante - previa) * 100) / 100;
    } else {
      const consumida = Math.max(0, Number(args.cantidad_consumida) || med.dosis_por_toma || 1);
      nuevaRestante = Math.max(0, Math.round((previa - consumida) * 100) / 100);
      delta = -consumida;
      tipo = 'consumo';
    }
    const recalculado = calcularMetricasInventario({
      ...med,
      cantidad_inicial: med.cantidad_inicial ?? Math.max(previa, nuevaRestante),
      cantidad_restante: nuevaRestante,
    });
    Object.assign(med, recalculado);
    return {
      tipo,
      medicamento_id: med.id,
      nombre: med.nombre,
      delta,
      cantidad_restante_nueva: nuevaRestante,
      dias_restantes_nuevos: med.dias_restantes,
      detalle: args.motivo || `Inventario actualizado de ${med.nombre} a ${nuevaRestante} ${med.unidad_inventario}.`,
    };
  }

  return null;
}

function construirMensajeInformativo(estado, acciones) {
  if (!estado.length) {
    return 'Aún no tienes medicamentos registrados en tu botiquín para calcular su inventario y duración.';
  }
  const lineas = estado.map((m) => {
    if (m.cantidad_restante === null) {
      return `• ${m.nombre}: sin cantidad de pastillas registrada${m.duracion ? ` (duración indicada: ${m.duracion})` : ''}.`;
    }
    const dosisTxt = m.dosis_restantes !== null ? ` (${m.dosis_restantes} dosis aprox.)` : '';
    const diasTxt = m.dias_restantes !== null
      ? ` — alcanza para ~${m.dias_restantes} día(s)${m.fecha_agotamiento_estimada ? ` (hasta ${m.fecha_agotamiento_estimada})` : ''}`
      : ' — duración pendiente de definir frecuencia diaria';
    const alerta = m.estado_inventario === 'agotado'
      ? ' [AGOTADO]'
      : m.estado_inventario === 'por_terminarse'
        ? ' [POR TERMINARSE]'
        : '';
    return `• ${m.nombre}: ${m.cantidad_restante} de ${m.cantidad_inicial ?? m.cantidad_restante} ${m.unidad_inventario}${dosisTxt}${diasTxt}.${alerta}`;
  });

  const aplicadas = acciones.filter((a) => ['surtido', 'consumo', 'ajuste'].includes(a.tipo));
  const encabezado = aplicadas.length
    ? `Cambios aplicados (${aplicadas.map((a) => a.detalle).join(' ')})\n\n`
    : '';
  return `${encabezado}Estado de tu inventario:\n${lineas.join('\n')}`;
}

function ejecutarRespaldoInventarioIA(estado, instruccion = '') {
  const texto = normalizarTexto(instruccion);
  const acciones = [];

  if (texto) {
    const medEncontrado = estado.find((m) => {
      const n1 = normalizarTexto(m.nombre);
      const n2 = normalizarTexto(m.nombre_receta ?? '');
      return (n1 && texto.includes(n1)) || (n2 && texto.includes(n2));
    });
    const cajasMatch = texto.match(/(\d+(?:[.,]\d+)?)\s*cajas?\s*(?:de|con)\s*(\d+(?:[.,]\d+)?)/);
    const numMatch = texto.match(/(\d+(?:[.,]\d+)?)/);
    const cantidad = cajasMatch
      ? Number(cajasMatch[1].replace(',', '.')) * Number(cajasMatch[2].replace(',', '.'))
      : (numMatch ? Number(numMatch[1].replace(',', '.')) : null);

    if (medEncontrado && cantidad !== null) {
      if (/surt|agreg|compr|entreg|recib|sum|caja|aniad/.test(texto)) {
        acciones.push(aplicarLlamadaFuncion({
          name: 'registrar_surtido_pastillas',
          args: {
            medicamento_id: medEncontrado.id,
            nombre_medicamento: medEncontrado.nombre,
            cantidad_agregada: cantidad,
            motivo: `Surtido registrado: +${cantidad} ${medEncontrado.unidad_inventario} en ${medEncontrado.nombre}.`,
          },
        }, estado));
      } else if (/quedan|tengo|restan|ajust|fija/.test(texto)) {
        acciones.push(aplicarLlamadaFuncion({
          name: 'registrar_consumo_o_ajuste',
          args: {
            medicamento_id: medEncontrado.id,
            nombre_medicamento: medEncontrado.nombre,
            cantidad_restante_exacta: cantidad,
            motivo: `Ajuste de inventario de ${medEncontrado.nombre} a ${cantidad} ${medEncontrado.unidad_inventario}.`,
          },
        }, estado));
      } else if (/tom|consum|descont|gast|use|comi/.test(texto)) {
        acciones.push(aplicarLlamadaFuncion({
          name: 'registrar_consumo_o_ajuste',
          args: {
            medicamento_id: medEncontrado.id,
            nombre_medicamento: medEncontrado.nombre,
            cantidad_consumida: cantidad,
            motivo: `Consumo registrado: -${cantidad} ${medEncontrado.unidad_inventario} de ${medEncontrado.nombre}.`,
          },
        }, estado));
      }
    } else if (medEncontrado && /tom|consum|descont/.test(texto)) {
      const dosis = medEncontrado.dosis_por_toma || 1;
      acciones.push(aplicarLlamadaFuncion({
        name: 'registrar_consumo_o_ajuste',
        args: {
          medicamento_id: medEncontrado.id,
          nombre_medicamento: medEncontrado.nombre,
          cantidad_consumida: dosis,
          motivo: `Toma registrada: -${dosis} ${medEncontrado.unidad_inventario} de ${medEncontrado.nombre}.`,
        },
      }, estado));
    }
  }

  if (!acciones.length) {
    acciones.push(aplicarLlamadaFuncion({ name: 'consultar_estado_inventario', args: {} }, estado));
  }

  return {
    acciones: acciones.filter(Boolean),
    mensaje_ia: construirMensajeInformativo(estado, acciones.filter(Boolean)),
  };
}

/**
 * Función de IA para control e interpretación del inventario de pastillas del paciente.
 * Usa Gemini Function Calling cuando GEMINI_API_KEY está configurada y respaldo determinista en caso contrario.
 *
 * @param {{ medicamentos: Array, instruccion?: string }} params
 */
export async function gestionarInventarioIA({ medicamentos = [], instruccion = '' } = {}) {
  const inicio = Date.now();
  const estado = resumirInventarioParaIA(medicamentos);

  if (!config.gemini.apiKey) {
    const res = ejecutarRespaldoInventarioIA(estado, instruccion);
    return {
      ...res,
      inventario: estado,
      respaldo: true,
      ms: 0,
      aviso: 'Control informativo de inventario. Consulta a tu médico o farmacéutico antes de suspender o modificar un tratamiento.',
    };
  }

  const instruccionesInventario = `Eres el asistente de control de inventario farmacéutico de PolyPharmAI.
Tu única labor es informar y gestionar el conteo de pastillas/unidades entregadas, dosis disponibles y días estimados de tratamiento.
Cumplimiento estricto (Art. 225 LGS): NO diagnostiques, NO recetes, NO sugieras marcas comerciales ni sustituciones, y NO indiques al paciente cambiar o suspender su tratamiento por su cuenta.
Usa las herramientas disponibles si el paciente indica un surtido, una toma, un ajuste de pastillas o pregunta por la duración de su tratamiento.

Inventario actual del paciente:
${JSON.stringify(estado, null, 2)}

Instrucción del paciente: ${instruccion?.trim() || 'Resume cuántas pastillas y dosis tengo disponibles y cuántos días durará cada tratamiento.'}`;

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), config.gemini.timeoutMs);
  try {
    const respuesta = await obtenerCliente().models.generateContent({
      model: config.gemini.model,
      contents: [{ text: instruccionesInventario }],
      config: {
        tools: [{ functionDeclarations: DECLARACIONES_INVENTARIO }],
        temperature: 0,
        abortSignal: controlador.signal,
      },
    });

    const llamadas = Array.isArray(respuesta.functionCalls) ? respuesta.functionCalls : [];
    const acciones = llamadas.map((c) => aplicarLlamadaFuncion(c, estado)).filter(Boolean);
    if (!acciones.length) {
      acciones.push(aplicarLlamadaFuncion({ name: 'consultar_estado_inventario', args: {} }, estado));
    }

    const textoGemini = typeof respuesta.text === 'string' ? respuesta.text.trim() : '';
    const mensajeIA = textoGemini || construirMensajeInformativo(estado, acciones);

    return {
      acciones,
      mensaje_ia: mensajeIA,
      inventario: estado,
      respaldo: false,
      ms: Date.now() - inicio,
      aviso: 'Control informativo de inventario. Consulta a tu médico o farmacéutico antes de suspender o modificar un tratamiento.',
    };
  } catch (err) {
    console.warn('[gemini] falló control de inventario IA, usando respaldo determinista:', err.message);
    const res = ejecutarRespaldoInventarioIA(estado, instruccion);
    return {
      ...res,
      inventario: estado,
      respaldo: true,
      ms: Date.now() - inicio,
      error: err.message,
      aviso: 'Control informativo de inventario. Consulta a tu médico o farmacéutico antes de suspender o modificar un tratamiento.',
    };
  } finally {
    clearTimeout(temporizador);
  }
}
