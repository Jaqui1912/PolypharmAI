import { Router } from 'express';
import { obtenerPorId, vistaPublica } from '../catalogo/catalogo.js';
import { gestionarInventarioIA } from '../ingesta/gemini.js';
import { aNumeroPositivo, calcularMetricasInventario } from './inventario.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasBotiquin = Router();

const MEDICAMENTOS_SIMULADOS = [
  {
    id: 'sim-b1',
    tipo: 'base',
    nombre_leido: 'Glucophage',
    denominacion_generica: 'Metformina',
    principios_activos: ['metformina'],
    concentracion: '850 mg',
    forma_farmaceutica: 'Tabletas',
    dosis: '1 tableta',
    frecuencia: 'cada 12 horas',
    duracion: 'continuo',
    semaforo: 'verde',
    verificado: true,
    activo: true,
    cantidad_inicial: 30,
    cantidad_restante: 24,
    unidad_inventario: 'tabletas',
    dosis_por_toma: 1,
    tomas_por_dia: 2,
    dias_estimados: 12,
  },
  {
    id: 'sim-b2',
    tipo: 'base',
    nombre_leido: 'Coumadin',
    denominacion_generica: 'Warfarina',
    principios_activos: ['warfarina'],
    concentracion: '5 mg',
    forma_farmaceutica: 'Tabletas',
    dosis: '1 tableta',
    frecuencia: 'cada 24 horas',
    duracion: 'continuo',
    semaforo: 'verde',
    verificado: true,
    activo: true,
    cantidad_inicial: 30,
    cantidad_restante: 3,
    unidad_inventario: 'tabletas',
    dosis_por_toma: 1,
    tomas_por_dia: 1,
    dias_estimados: 3,
  },
  {
    id: 'sim-t1',
    tipo: 'temporal',
    nombre_leido: 'Advil',
    denominacion_generica: 'Ibuprofeno',
    principios_activos: ['ibuprofeno'],
    concentracion: '400 mg',
    forma_farmaceutica: 'Tabletas',
    dosis: '1 tableta',
    frecuencia: 'cada 8 horas',
    duracion: '5 días',
    semaforo: 'verde',
    verificado: true,
    activo: true,
    cantidad_inicial: 15,
    cantidad_restante: 9,
    unidad_inventario: 'tabletas',
    dosis_por_toma: 1,
    tomas_por_dia: 3,
    dias_estimados: 3,
  },
];

const enriquecerMedicamento = (m) => ({
  ...m,
  inventario: calcularMetricasInventario(m),
});

// GET /api/botiquin?tipo=base|temporal&incluir_bajas=true  (RF-08, RF-09)
rutasBotiquin.get('/', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({
      medicamentos: MEDICAMENTOS_SIMULADOS.map(enriquecerMedicamento),
      modo: 'simulacion',
    });
  }

  let consulta = req.db.from('medicamentos').select('*').order('created_at', { ascending: false });
  if (['base', 'temporal'].includes(req.query.tipo)) consulta = consulta.eq('tipo', req.query.tipo);
  if (req.query.incluir_bajas !== 'true') consulta = consulta.eq('activo', true);
  const filas = revisar(await consulta, 'No se pudo leer tu botiquín.');
  res.json({ medicamentos: filas.map(enriquecerMedicamento) });
});

/**
 * POST /api/botiquin/ia-inventario
 * Función de IA para consultar y controlar el inventario de pastillas del paciente
 * (unidades entregadas, dosis disponibles y días estimados de duración del tratamiento).
 */
rutasBotiquin.post('/ia-inventario', async (req, res) => {
  const instruccion = typeof req.body?.instruccion === 'string' ? req.body.instruccion.trim().slice(0, 500) : '';
  const esSim = !req.db || req.token === 'simulacion' || req.token === 'demo';

  const medicamentos = esSim
    ? MEDICAMENTOS_SIMULADOS.map((m) => ({ ...m }))
    : revisar(
        await req.db.from('medicamentos').select('*').eq('activo', true).order('created_at', { ascending: false }),
        'No se pudo leer tu botiquín.',
      );

  const resultadoIA = await gestionarInventarioIA({ medicamentos, instruccion });

  if (!esSim) {
    const mutaciones = resultadoIA.acciones.filter((a) =>
      ['surtido', 'consumo', 'ajuste'].includes(a.tipo) && a.medicamento_id,
    );
    for (const acc of mutaciones) {
      const cambios = {
        cantidad_restante: acc.cantidad_restante_nueva,
        dias_estimados: acc.dias_restantes_nuevos,
        updated_at: new Date().toISOString(),
      };
      if (acc.cantidad_inicial_nueva !== undefined) cambios.cantidad_inicial = acc.cantidad_inicial_nueva;
      revisar(
        await req.db.from('medicamentos').update(cambios).eq('id', acc.medicamento_id),
        'No se pudo guardar el ajuste de inventario.',
      );
    }
  }

  const invLista = resultadoIA.inventario ?? [];
  const resumen_global = {
    total_medicamentos: invLista.length,
    con_inventario: invLista.filter((m) => m.cantidad_restante !== null).length,
    por_terminarse: invLista.filter((m) => m.estado_inventario === 'por_terminarse').length,
    agotados: invLista.filter((m) => m.estado_inventario === 'agotado').length,
  };

  res.json({
    ...resultadoIA,
    resumen_global,
    ...(esSim ? { modo: 'simulacion' } : {}),
  });
});

const EDITABLES = [
  'dosis',
  'frecuencia',
  'duracion',
  'concentracion',
  'forma_farmaceutica',
  'fecha_fin',
  'tipo',
  'cantidad_inicial',
  'cantidad_restante',
  'unidad_inventario',
  'dosis_por_toma',
  'tomas_por_dia',
];

// PATCH /api/botiquin/:id  (RF-08)
rutasBotiquin.patch('/:id', async (req, res) => {
  const cambios = {};
  for (const campo of EDITABLES) {
    if (req.body?.[campo] !== undefined) cambios[campo] = req.body[campo] === '' ? null : req.body[campo];
  }
  if (cambios.tipo && !['base', 'temporal'].includes(cambios.tipo)) throw new ErrorHttp(400, 'tipo no válido.');

  for (const numCampo of ['cantidad_inicial', 'cantidad_restante', 'tomas_por_dia']) {
    if (cambios[numCampo] !== undefined && cambios[numCampo] !== null) {
      const val = aNumeroPositivo(cambios[numCampo]);
      if (val === null) throw new ErrorHttp(400, `${numCampo} debe ser un número mayor o igual a 0.`);
      cambios[numCampo] = val;
    }
  }
  if (cambios.dosis_por_toma !== undefined && cambios.dosis_por_toma !== null) {
    const val = aNumeroPositivo(cambios.dosis_por_toma);
    if (!val || val <= 0) throw new ErrorHttp(400, 'dosis_por_toma debe ser mayor a 0.');
    cambios.dosis_por_toma = val;
  }

  const sumarUnidades = req.body?.sumar_unidades !== undefined ? aNumeroPositivo(req.body.sumar_unidades) : null;
  if (req.body?.sumar_unidades !== undefined && (!sumarUnidades || sumarUnidades <= 0)) {
    throw new ErrorHttp(400, 'sumar_unidades debe ser un número positivo.');
  }
  const descontarToma = Boolean(req.body?.descontar_toma);

  if (req.body?.catalogo_id !== undefined) {
    const med = obtenerPorId(req.body.catalogo_id);
    if (!med) throw new ErrorHttp(400, 'Ese medicamento no está en el catálogo.');
    const v = vistaPublica(med);
    Object.assign(cambios, {
      catalogo_id: v.catalogo_id, denominacion_generica: v.denominacion_generica,
      principios_activos: v.principios_activos, semaforo: 'amarillo', verificado: false,
    });
  }

  if (!Object.keys(cambios).length && !sumarUnidades && !descontarToma) {
    throw new ErrorHttp(400, 'No hay cambios que guardar.');
  }
  cambios.updated_at = new Date().toISOString();

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    const baseSim = MEDICAMENTOS_SIMULADOS.find((m) => m.id === req.params.id) ?? { id: req.params.id };
    const combinado = { ...baseSim, ...cambios };
    if (sumarUnidades) {
      combinado.cantidad_restante = (combinado.cantidad_restante ?? 0) + sumarUnidades;
      combinado.cantidad_inicial = (combinado.cantidad_inicial ?? 0) + sumarUnidades;
    }
    if (descontarToma) {
      const paso = combinado.dosis_por_toma || 1;
      combinado.cantidad_restante = Math.max(0, Math.round(((combinado.cantidad_restante ?? 0) - paso) * 100) / 100);
    }
    const inv = calcularMetricasInventario(combinado);
    combinado.dias_estimados = inv.dias_restantes;
    return res.json({ ...enriquecerMedicamento(combinado), modo: 'simulacion' });
  }

  const actual = revisar(
    await req.db.from('medicamentos').select('*').eq('id', req.params.id).maybeSingle(),
    'No se pudo consultar el medicamento.',
  );
  if (!actual) throw new ErrorHttp(404, 'No se encontró el medicamento.');

  const combinado = { ...actual, ...cambios };
  if (sumarUnidades) {
    combinado.cantidad_restante = Math.round(((combinado.cantidad_restante ?? 0) + sumarUnidades) * 100) / 100;
    combinado.cantidad_inicial = Math.round(((combinado.cantidad_inicial ?? 0) + sumarUnidades) * 100) / 100;
    cambios.cantidad_restante = combinado.cantidad_restante;
    cambios.cantidad_inicial = combinado.cantidad_inicial;
  }
  if (descontarToma) {
    const paso = combinado.dosis_por_toma || 1;
    combinado.cantidad_restante = Math.max(0, Math.round(((combinado.cantidad_restante ?? 0) - paso) * 100) / 100);
    cambios.cantidad_restante = combinado.cantidad_restante;
  }

  const inv = calcularMetricasInventario(combinado);
  cambios.dias_estimados = inv.dias_restantes;
  if (inv.cantidad_inicial !== null && !cambios.unidad_inventario && !actual.unidad_inventario) {
    cambios.unidad_inventario = inv.unidad_inventario;
  }

  const fila = revisar(
    await req.db.from('medicamentos').update(cambios).eq('id', req.params.id).select().maybeSingle(),
    'No se pudo actualizar el medicamento.',
  );
  if (!fila) throw new ErrorHttp(404, 'No se encontró el medicamento.');
  res.json(enriquecerMedicamento(fila));
});

// DELETE /api/botiquin/:id  -> baja lógica (se conserva para el historial)
rutasBotiquin.delete('/:id', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ ok: true, id: req.params.id, modo: 'simulacion' });
  }

  const fila = revisar(
    await req.db.from('medicamentos')
      .update({ activo: false, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).select('id').maybeSingle(),
    'No se pudo dar de baja el medicamento.',
  );
  if (!fila) throw new ErrorHttp(404, 'No se encontró el medicamento.');
  res.json({ ok: true, id: fila.id });
});
