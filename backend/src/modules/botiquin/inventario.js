import { normalizarTexto } from '../../lib/texto.js';

/*
 * Motor determinista de inventario de medicamentos.
 * Calcula dosis por toma, consumo diario, dosis restantes y días estimados de duración
 * a partir de las unidades entregadas y la posología.
 */

const PALABRAS_NUM = {
  un: 1,
  una: 1,
  uno: 1,
  media: 0.5,
  medio: 0.5,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
};

function redondear(n, decimales = 2) {
  if (!Number.isFinite(n)) return null;
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
}

export function aNumeroPositivo(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Extrae cuántas unidades se toman por dosis (ej. "1 tableta" -> 1, "1/2 tableta" -> 0.5).
 */
export function parsearDosisPorToma(dosisTexto = '') {
  const t = normalizarTexto(dosisTexto);
  if (!t) return null;

  const fraccion = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (fraccion) {
    const num = Number(fraccion[1]);
    const den = Number(fraccion[2]);
    if (den > 0) return redondear(num / den);
  }

  const numMatch = t.match(/(\d+(?:[.,]\d+)?)/);
  if (numMatch) {
    const val = Number(numMatch[1].replace(',', '.'));
    if (val > 0) return val;
  }

  for (const [palabra, val] of Object.entries(PALABRAS_NUM)) {
    if (new RegExp(`\\b${palabra}\\b`).test(t)) return val;
  }
  return null;
}

/**
 * Extrae cuántas tomas al día implica la frecuencia (ej. "cada 8 horas" -> 3).
 */
export function parsearTomasPorDia(frecuenciaTexto = '') {
  const t = normalizarTexto(frecuenciaTexto);
  if (!t) return null;

  if (/razon necesaria|si hay dolor|segun necesidad|prn/.test(t)) return 0;

  const cadaHoras = t.match(/cada\s+(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hora|horas)\b/);
  if (cadaHoras) {
    const h = Number(cadaHoras[1].replace(',', '.'));
    if (h > 0 && h <= 24) return redondear(24 / h);
    if (h > 24) return redondear(24 / h);
  }

  const vecesDia = t.match(/(\d+)\s*(?:veces|vez)\s*(?:al|por)\s*dia/);
  if (vecesDia) {
    const v = Number(vecesDia[1]);
    if (v > 0) return v;
  }

  if (/una vez al dia|cada 24|diario|cada manana|cada noche|antes de dormir|al acostarse|en ayunas/.test(t)) {
    return 1;
  }
  if (/dos veces al dia|manana y noche/.test(t)) return 2;
  if (/tres veces al dia|con cada comida/.test(t)) return 3;
  if (/cuatro veces al dia/.test(t)) return 4;

  return null;
}

/**
 * Extrae la duración prescrita en días (ej. "por 7 días" -> 7, "2 semanas" -> 14).
 * Devuelve null para tratamientos continuos/crónicos o sin especificar.
 */
export function parsearDiasDuracion(duracionTexto = '') {
  const t = normalizarTexto(duracionTexto);
  if (!t || /continuo|cronico|permanente|indefinido/.test(t)) return null;

  const dias = t.match(/(\d+)\s*dias?\b/);
  if (dias) return Number(dias[1]);

  const semanas = t.match(/(\d+)\s*semanas?\b/);
  if (semanas) return Number(semanas[1]) * 7;

  const meses = t.match(/(\d+)\s*mes(?:es)?\b/);
  if (meses) return Number(meses[1]) * 30;

  return null;
}

/**
 * Infere una unidad legible a partir de la forma farmacéutica o dosis.
 */
export function inferirUnidadInventario(unidad, formaFarmaceutica = '', dosis = '') {
  if (typeof unidad === 'string' && unidad.trim()) return unidad.trim().toLowerCase();
  const texto = normalizarTexto(`${formaFarmaceutica} ${dosis}`);
  if (/capsula/.test(texto)) return 'cápsulas';
  if (/gragea/.test(texto)) return 'grageas';
  if (/comprimido/.test(texto)) return 'comprimidos';
  if (/tableta/.test(texto)) return 'tabletas';
  if (/ampolleta/.test(texto)) return 'ampolletas';
  if (/sobre/.test(texto)) return 'sobres';
  if (/ml|suspension|jarabe|solucion/.test(texto)) return 'ml';
  if (/gota/.test(texto)) return 'gotas';
  return 'unidades';
}

function sumarDiasIso(dias) {
  if (!Number.isFinite(dias) || dias < 0) return null;
  const fecha = new Date();
  fecha.setDate(fecha.getDate() + Math.floor(dias));
  return fecha.toISOString().slice(0, 10);
}

const HORA_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Calcula horarios sugeridos (HH:MM) a partir de tomas_por_dia y frecuencia en texto.
 * Si la frecuencia es "por razón necesaria" (0 tomas/día) o no se puede inferir, devuelve [].
 */
export function calcularHorariosSugeridos({ tomas_por_dia, frecuencia = '', hora_inicio = '08:00' } = {}) {
  const f = normalizarTexto(frecuencia);
  const tomasExplicitas = aNumeroPositivo(tomas_por_dia);
  const tomas = tomasExplicitas !== null && tomasExplicitas > 0
    ? tomasExplicitas
    : parsearTomasPorDia(frecuencia);

  if (!tomas || tomas <= 0) return [];

  if (tomas === 1 && /noche|dormir|acostarse|cena/.test(f)) {
    return ['22:00'];
  }

  const base = HORA_HHMM.test(hora_inicio) ? hora_inicio : '08:00';
  const [h0, m0] = base.split(':').map(Number);

  if (tomas <= 1) {
    return [base];
  }

  const cantidad = Math.min(8, Math.max(1, Math.round(tomas)));
  const pasoMinutos = Math.round((24 * 60) / cantidad);
  const inicioMinutos = h0 * 60 + m0;
  const horarios = [];

  for (let i = 0; i < cantidad; i++) {
    const total = (inicioMinutos + i * pasoMinutos) % (24 * 60);
    const hh = String(Math.floor(total / 60)).padStart(2, '0');
    const mm = String(total % 60).padStart(2, '0');
    horarios.push(`${hh}:${mm}`);
  }

  return [...new Set(horarios)];
}

/**
 * Calcula las métricas completas de inventario y duración de tratamiento para un medicamento.
 */
export function calcularMetricasInventario(med = {}) {
  const inicialRaw = aNumeroPositivo(med.cantidad_inicial ?? med.cantidad_total);
  const restanteRaw = aNumeroPositivo(med.cantidad_restante ?? med.cantidad_total ?? med.cantidad_inicial);
  const cantidadInicial = inicialRaw ?? restanteRaw;
  const cantidadRestante = restanteRaw ?? inicialRaw;

  const dosisParsed = parsearDosisPorToma(med.dosis);
  const dosisPorToma = aNumeroPositivo(med.dosis_por_toma) || dosisParsed || 1;

  const tomasParsed = parsearTomasPorDia(med.frecuencia);
  const tomasExplicitas = aNumeroPositivo(med.tomas_por_dia);
  const tomasPorDia = tomasExplicitas !== null && tomasExplicitas > 0
    ? tomasExplicitas
    : (tomasParsed ?? (tomasExplicitas === 0 ? 0 : null));

  const consumoDiario = tomasPorDia !== null && tomasPorDia > 0
    ? redondear(dosisPorToma * tomasPorDia)
    : null;

  const dosisIniciales = cantidadInicial !== null ? redondear(cantidadInicial / dosisPorToma) : null;
  const dosisRestantes = cantidadRestante !== null ? redondear(cantidadRestante / dosisPorToma) : null;

  const diasTratamientoTotal =
    cantidadInicial !== null && consumoDiario
      ? Math.floor(cantidadInicial / consumoDiario)
      : null;

  const diasRestantes =
    cantidadRestante !== null && consumoDiario
      ? Math.floor(cantidadRestante / consumoDiario)
      : (aNumeroPositivo(med.dias_estimados ?? med.dias_tratamiento_estimados) ?? null);

  const diasPrescritos = parsearDiasDuracion(med.duracion);
  const unidadesNecesariasTratamiento =
    diasPrescritos !== null && consumoDiario
      ? redondear(diasPrescritos * consumoDiario)
      : null;

  const alcanzaParaTratamiento =
    diasPrescritos !== null && diasTratamientoTotal !== null
      ? diasTratamientoTotal >= diasPrescritos
      : null;

  const unidadesFaltantes =
    unidadesNecesariasTratamiento !== null && cantidadInicial !== null && unidadesNecesariasTratamiento > cantidadInicial
      ? redondear(unidadesNecesariasTratamiento - cantidadInicial)
      : 0;

  let estadoInventario = 'sin_registro';
  if (cantidadRestante !== null) {
    if (cantidadRestante <= 0) {
      estadoInventario = 'agotado';
    } else if (
      (diasRestantes !== null && diasRestantes <= 3) ||
      (cantidadInicial && cantidadRestante / cantidadInicial <= 0.2)
    ) {
      estadoInventario = 'por_terminarse';
    } else {
      estadoInventario = 'disponible';
    }
  }

  return {
    cantidad_inicial: cantidadInicial,
    cantidad_restante: cantidadRestante,
    unidad_inventario: inferirUnidadInventario(med.unidad_inventario, med.forma_farmaceutica, med.dosis),
    dosis_por_toma: dosisPorToma,
    tomas_por_dia: tomasPorDia,
    consumo_diario: consumoDiario,
    dosis_iniciales: dosisIniciales,
    dosis_restantes: dosisRestantes,
    dias_tratamiento_total: diasTratamientoTotal,
    dias_restantes: diasRestantes,
    dias_prescritos: diasPrescritos,
    unidades_necesarias_tratamiento: unidadesNecesariasTratamiento,
    alcanza_para_tratamiento: alcanzaParaTratamiento,
    unidades_faltantes: unidadesFaltantes,
    fecha_agotamiento_estimada: diasRestantes !== null ? sumarDiasIso(diasRestantes) : null,
    estado_inventario: estadoInventario,
  };
}

/**
 * Genera una vista resumida y uniforme del botiquín para pasársela a la IA o al cliente.
 */
export function resumirInventarioParaIA(medicamentos = []) {
  return medicamentos.map((m) => {
    const inv = calcularMetricasInventario(m);
    return {
      id: m.id ?? null,
      nombre: m.denominacion_generica ?? m.nombre_leido ?? m.nombre ?? 'Medicamento',
      nombre_receta: m.nombre_leido ?? m.nombre ?? null,
      tipo: m.tipo ?? 'base',
      dosis: m.dosis ?? null,
      frecuencia: m.frecuencia ?? null,
      duracion: m.duracion ?? null,
      ...inv,
    };
  });
}
