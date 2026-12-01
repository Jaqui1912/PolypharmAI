import { Router } from 'express';
import { calcularHorariosSugeridos, calcularMetricasInventario, parsearDosisPorToma } from '../botiquin/inventario.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasRecordatorios = Router();
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// GET /api/recordatorios  (RF-12)
rutasRecordatorios.get('/', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({
      recordatorios: [
        {
          id: 'sim-rec-1',
          hora: '08:00',
          dias_semana: [1, 2, 3, 4, 5, 6, 7],
          activo: true,
          medicamento: {
            id: 'sim-b1',
            nombre_leido: 'Glucophage',
            denominacion_generica: 'Metformina',
            dosis: '1 tableta',
          },
          tomado_hoy: true,
        },
        {
          id: 'sim-rec-2',
          hora: '20:00',
          dias_semana: [1, 2, 3, 4, 5, 6, 7],
          activo: true,
          medicamento: {
            id: 'sim-b1',
            nombre_leido: 'Glucophage',
            denominacion_generica: 'Metformina',
            dosis: '1 tableta',
          },
          tomado_hoy: false,
        },
      ],
      modo: 'simulacion',
    });
  }

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const recordatorios = revisar(
    await req.db.from('recordatorios')
      .select('id, hora, dias_semana, activo, medicamento:medicamentos(id, nombre_leido, denominacion_generica, dosis, cantidad_restante, unidad_inventario, dias_estimados)')
      .eq('activo', true).order('hora'),
  );
  const tomasHoy = revisar(
    await req.db.from('tomas').select('recordatorio_id, tomada_at').gte('tomada_at', hoy.toISOString()),
  );
  const tomados = new Set(tomasHoy.map((t) => t.recordatorio_id));
  res.json({ recordatorios: recordatorios.map((r) => ({ ...r, tomado_hoy: tomados.has(r.id) })) });
});

// POST /api/recordatorios  { medicamento_id, hora: "08:00", dias_semana?: [1..7] }  (RF-12)
rutasRecordatorios.post('/', async (req, res) => {
  const { medicamento_id, hora, dias_semana } = req.body ?? {};
  if (!medicamento_id) throw new ErrorHttp(400, 'Elige un medicamento.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora ?? '')) throw new ErrorHttp(400, 'La hora debe tener el formato HH:MM.');
  if (dias_semana !== undefined &&
      (!Array.isArray(dias_semana) || !dias_semana.length || dias_semana.some((d) => !Number.isInteger(d) || d < 1 || d > 7))) {
    throw new ErrorHttp(400, 'dias_semana debe ser una lista con números del 1 (lunes) al 7 (domingo).');
  }

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.status(201).json({
      id: 'sim-rec-nuevo',
      medicamento_id,
      hora,
      dias_semana: dias_semana ?? [1, 2, 3, 4, 5, 6, 7],
      activo: true,
      modo: 'simulacion',
    });
  }

  // RLS impide usar un medicamento de otro paciente, pero damos un mensaje claro
  const med = revisar(await req.db.from('medicamentos').select('id').eq('id', medicamento_id).maybeSingle());
  if (!med) throw new ErrorHttp(404, 'No se encontró el medicamento.');

  const fila = revisar(
    await req.db.from('recordatorios')
      .insert({ user_id: req.usuario.id, medicamento_id, hora, ...(dias_semana ? { dias_semana } : {}) })
      .select().single(),
    'No se pudo crear el recordatorio.',
  );
  res.status(201).json(fila);
});

// PATCH /api/recordatorios/:id/tomado  -> registra la toma y descuenta del inventario  (RF-12)
rutasRecordatorios.patch('/:id/tomado', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.status(200).json({
      ok: true,
      recordatorio_id: req.params.id,
      tomada_at: new Date().toISOString(),
      inventario_actualizado: {
        cantidad_restante: 23,
        unidad_inventario: 'tabletas',
        dias_restantes: 11,
      },
      modo: 'simulacion',
    });
  }

  const rec = revisar(await req.db.from('recordatorios').select('id, medicamento_id').eq('id', req.params.id).maybeSingle());
  if (!rec) throw new ErrorHttp(404, 'No se encontró el recordatorio.');
  const toma = revisar(
    await req.db.from('tomas').insert({ user_id: req.usuario.id, recordatorio_id: rec.id }).select().single(),
    'No se pudo registrar la toma.',
  );

  let inventarioActualizado = null;
  if (rec.medicamento_id) {
    const med = revisar(
      await req.db.from('medicamentos').select('*').eq('id', rec.medicamento_id).maybeSingle(),
    );
    if (med && med.cantidad_restante !== null && med.cantidad_restante !== undefined) {
      const paso = Number(med.dosis_por_toma) || parsearDosisPorToma(med.dosis) || 1;
      const nuevaRestante = Math.max(0, Math.round((Number(med.cantidad_restante) - paso) * 100) / 100);
      const inv = calcularMetricasInventario({ ...med, cantidad_restante: nuevaRestante });
      revisar(
        await req.db.from('medicamentos')
          .update({
            cantidad_restante: nuevaRestante,
            dias_estimados: inv.dias_restantes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', med.id),
      );
      inventarioActualizado = inv;
    }
  }

  res.status(201).json({ ...toma, inventario_actualizado: inventarioActualizado });
});

/**
 * POST /api/recordatorios/sugerir
 * Genera horarios automáticos a partir de la frecuencia de un medicamento ya guardado.
 * { medicamento_id, hora_inicio?: "08:00", aplicar?: true }
 */
rutasRecordatorios.post('/sugerir', async (req, res) => {
  const { medicamento_id, hora_inicio = '08:00', aplicar = true } = req.body ?? {};
  if (!medicamento_id) throw new ErrorHttp(400, 'Elige un medicamento.');
  if (!HORA_RE.test(hora_inicio)) throw new ErrorHttp(400, 'hora_inicio debe tener formato HH:MM.');

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    const horarios = calcularHorariosSugeridos({ tomas_por_dia: 2, hora_inicio });
    return res.status(aplicar ? 201 : 200).json({
      medicamento_id,
      horarios_sugeridos: horarios,
      creados: aplicar ? horarios.map((hora, i) => ({ id: `sim-rec-auto-${i + 1}`, medicamento_id, hora, activo: true })) : [],
      modo: 'simulacion',
    });
  }

  const med = revisar(
    await req.db.from('medicamentos')
      .select('id, nombre_leido, denominacion_generica, frecuencia, tomas_por_dia')
      .eq('id', medicamento_id)
      .maybeSingle(),
  );
  if (!med) throw new ErrorHttp(404, 'No se encontró el medicamento.');

  const horarios = calcularHorariosSugeridos({
    tomas_por_dia: med.tomas_por_dia,
    frecuencia: med.frecuencia ?? '',
    hora_inicio,
  });
  if (!horarios.length) {
    throw new ErrorHttp(400, 'Este medicamento no tiene una frecuencia diaria definida. Agrega el horario manualmente.');
  }

  let creados = [];
  if (aplicar) {
    const existentesResp = revisar(
      await req.db.from('recordatorios').select('hora').eq('medicamento_id', med.id).eq('activo', true),
    );
    const existentes = new Set(existentesResp.map((r) => r.hora.slice(0, 5)));
    const nuevos = horarios
      .filter((h) => !existentes.has(h))
      .map((hora) => ({ user_id: req.usuario.id, medicamento_id: med.id, hora }));
    if (nuevos.length) {
      creados = revisar(
        await req.db.from('recordatorios').insert(nuevos).select(),
        'No se pudieron crear los recordatorios automáticos.',
      );
    }
  }

  res.status(aplicar ? 201 : 200).json({
    medicamento_id: med.id,
    horarios_sugeridos: horarios,
    creados,
  });
});

// DELETE /api/recordatorios/:id  -> desactiva un recordatorio
rutasRecordatorios.delete('/:id', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ ok: true, id: req.params.id, modo: 'simulacion' });
  }
  const fila = revisar(
    await req.db.from('recordatorios')
      .update({ activo: false })
      .eq('id', req.params.id)
      .select('id')
      .maybeSingle(),
    'No se pudo quitar el recordatorio.',
  );
  if (!fila) throw new ErrorHttp(404, 'No se encontró el recordatorio.');
  res.json({ ok: true, id: fila.id });
});
