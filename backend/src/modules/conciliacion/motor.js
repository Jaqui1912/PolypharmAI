import { readFileSync } from 'node:fs';
import { normalizarTexto } from '../../lib/texto.js';

/*
 * Motor de conciliación (RF-11). Es determinista: no usa IA.
 * Cruza los medicamentos temporales contra el botiquín base y detecta:
 *   1. Duplicidades: dos medicamentos con el mismo principio activo.
 *   2. Interacciones: pares registrados en la tabla curada, con su fuente oficial (RNF-04).
 * Solo muestra el texto de la fuente, sin severidad propia ni diagnóstico (RNF-03).
 */
const archivo = new URL('../../data/interacciones.json', import.meta.url);
const tabla = JSON.parse(readFileSync(archivo, 'utf8'));

export const AVISO =
  'Esta información es de carácter estrictamente informativo y preventivo, orientada al contexto sanitario mexicano. ' +
  'No constituye un diagnóstico médico ni una indicación terapéutica. ' +
  'Antes de suspender, modificar o combinar cualquier medicamento, consulta a tu médico tratante o farmacéutico.';

const clavePar = (a, b) => [normalizarTexto(a), normalizarTexto(b)].sort().join('|');

const indiceInteracciones = new Map(
  tabla.interacciones.map((i) => [clavePar(i.principios[0], i.principios[1]), i]),
);

/** Revisa que cada par tenga fuente (RNF-04). Lo usan las pruebas y el arranque. */
export function paresSinFuente() {
  return tabla.interacciones.filter((i) => !i.fuente?.nombre || !i.fuente?.url).map((i) => i.id);
}

const etiqueta = (m) => m.denominacion_generica ?? m.nombre_leido ?? m.nombre ?? m.medicamento ?? 'Medicamento';

/**
 * @param {Array} temporales  medicamentos de la receta temporal
 * @param {Array} base        medicamentos del botiquín base
 * Cada medicamento: { id?, nombre_leido?, denominacion_generica?, principios_activos: [] }
 */
export function conciliar(temporales = [], base = []) {
  const duplicidades = [];
  const interacciones = [];
  const vistos = new Set();

  // Compara cada temporal contra la base y contra los demás temporales
  const pares = [];
  temporales.forEach((t, i) => {
    base.forEach((b) => pares.push([t, b]));
    temporales.slice(i + 1).forEach((t2) => pares.push([t, t2]));
  });

  for (const [a, b] of pares) {
    const pa = (a.principios_activos ?? []).map(normalizarTexto);
    const pb = (b.principios_activos ?? []).map(normalizarTexto);

    // 1. Duplicidad de principio activo
    const compartidos = (a.principios_activos ?? []).filter((p) => pb.includes(normalizarTexto(p)));
    for (const principio of compartidos) {
      const clave = `dup|${principio}|${[a.id ?? etiqueta(a), b.id ?? etiqueta(b)].sort().join('|')}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      duplicidades.push({
        principio_activo: principio,
        medicamentos: [
          { id: a.id ?? null, nombre: etiqueta(a), tipo: a.tipo ?? 'temporal' },
          { id: b.id ?? null, nombre: etiqueta(b), tipo: b.tipo ?? 'base' },
        ],
        texto: `Ambos medicamentos contienen ${principio}.`,
        fuente: 'Catálogo oficial de medicamentos COFEPRIS (principios activos registrados).',
      });
    }

    // 2. Interacciones de la tabla curada
    for (const x of pa) {
      for (const y of pb) {
        if (x === y) continue;
        const reg = indiceInteracciones.get(clavePar(x, y));
        if (!reg) continue;
        const clave = `int|${reg.id}|${[a.id ?? etiqueta(a), b.id ?? etiqueta(b)].sort().join('|')}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        interacciones.push({
          id: reg.id,
          principios: reg.principios,
          medicamentos: [
            { id: a.id ?? null, nombre: etiqueta(a), tipo: a.tipo ?? 'temporal' },
            { id: b.id ?? null, nombre: etiqueta(b), tipo: b.tipo ?? 'base' },
          ],
          texto_fuente: reg.texto_fuente,
          fuente: reg.fuente,
          validado: reg.validado,
        });
      }
    }
  }

  // Los "No verificado" no se pueden cruzar con certeza: se avisan aparte
  const sinVerificar = [...temporales, ...base]
    .filter((m) => !(m.principios_activos?.length))
    .map((m) => ({ id: m.id ?? null, nombre: etiqueta(m), tipo: m.tipo ?? 'no_especificado' }));

  // Arreglo consolidado de avisos informativos 
  const avisos_informativos = [
    ...duplicidades.map((d) => ({
      categoria: 'duplicidad',
      titulo: `Aviso Informativo de Duplicidad: ${d.principio_activo}`,
      descripcion: `Se detectó que "${d.medicamentos[0].nombre}" y "${d.medicamentos[1].nombre}" comparten el mismo principio activo (${d.principio_activo}).`,
      medicamentos: d.medicamentos.map((m) => m.nombre),
      fuente_oficial: d.fuente,
    })),
    ...interacciones.map((i) => ({
      categoria: 'interaccion',
      titulo: `Interacción Farmacológica Reportada: ${i.principios[0]} + ${i.principios[1]}`,
      descripcion: i.texto_fuente,
      medicamentos: i.medicamentos.map((m) => m.nombre),
      fuente_oficial: `${i.fuente.nombre} (${i.fuente.seccion ?? 'Monografía clínica'})`,
      url_fuente: i.fuente.url,
      fecha_consulta: i.fuente.fecha_consulta,
    })),
    ...sinVerificar.map((sv) => ({
      categoria: 'no_verificado',
      titulo: `Medicamento en Estado "No Verificado": ${sv.nombre}`,
      descripcion: `"${sv.nombre}" no cuenta con sustancias activas validadas contra el Catálogo COFEPRIS. Requiere verificación humana y no pudo cotejarse para interacciones.`,
      medicamentos: [sv.nombre],
      fuente_oficial: 'Flujo Human-in-the-Loop pendiente',
    })),
  ];

  return {
    duplicidades,
    interacciones,
    sin_verificar: sinVerificar,
    avisos_informativos,
    total_avisos: avisos_informativos.length,
    aviso: AVISO,
    remision: 'Lleva este resultado a tu médico o farmacéutico.',
  };
}
