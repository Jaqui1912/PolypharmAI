import { readFileSync } from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../../config.js';

/*
 * Lectura de recetas con Gemini Flash (RF-03 y RF-04).
 * Si Gemini falla o tarda demasiado, se usa la lectura de respaldo (RNF-06).
 */
const respaldo = JSON.parse(
  readFileSync(new URL('../../data/lectura_respaldo.json', import.meta.url), 'utf8'),
);

const INSTRUCCIONES = `Eres un sistema experto en visión y extracción de recetas médicas mexicanas e identificación de fármacos.
Devuelve SOLO la información extraída de la imagen en formato JSON estructurado. No inventes datos.
Para cada medicamento prescrito o identificado, extrae rigurosamente:
- medicamento: nombre tal como aparece en la receta o caja (marca comercial o genérico)
- principio_activo_inferido: principio(s) activo(s) universal(es) correspondientes a la sustancia o combinación (ej. 'Metformina', 'Amoxicilina / Ácido clavulánico', 'Butilhioscina / Metamizol', 'Telmisartán / Hidroclorotiazida')
- dosis: cantidad prescrita por toma (ej. '1 tableta', '1 cápsula', '10 ml', '1 ampolleta')
- frecuencia: intervalo o periodicidad de administración (ej. 'cada 8 horas', 'cada 12 horas', 'una vez al día', 'antes de dormir')
- duracion: duración total del tratamiento (ej. 'por 7 días', 'por 14 días', 'tratamiento crónico/continuo') o vacío si no se especifica
- concentracion: dosis unitaria presente en la presentación (ej. '500 mg', '850 mg', '875 mg / 125 mg') o vacío
- forma_farmaceutica: presentación (ej. 'Tabletas', 'Cápsulas', 'Suspensión', 'Solución inyectable') o vacío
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

let cliente;
const obtenerCliente = () => (cliente ??= new GoogleGenAI({ apiKey: config.gemini.apiKey }));

function formatearSalida(lista = []) {
  return lista.map((m) => ({
    ...m,
    medicamento: m.medicamento || m.nombre || 'Medicamento no especificado',
    nombre: m.medicamento || m.nombre || 'Medicamento no especificado',
    principio_activo_inferido: m.principio_activo_inferido || '',
    concentracion: m.concentracion || '',
    forma_farmaceutica: m.forma_farmaceutica || '',
    dosis: m.dosis || '',
    frecuencia: m.frecuencia || '',
    duracion: m.duracion || '',
    confianza_lectura: m.confianza_lectura || m.legibilidad || 'media',
    legibilidad: m.legibilidad || m.confianza_lectura || 'media',
  }));
}

/**
 * @param {Buffer} imagen
 * @param {string} mimeType
 * @returns {Promise<{ medicamentos: Array, respaldo: boolean, ms: number, error?: string }>}
 */
export async function leerReceta(imagen, mimeType) {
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
    const respuesta = await obtenerCliente().models.generateContent({
      model: config.gemini.model,
      contents: [
        { inlineData: { mimeType, data: imagen.toString('base64') } },
        { text: INSTRUCCIONES },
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
