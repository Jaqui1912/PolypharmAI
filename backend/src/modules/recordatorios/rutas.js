import { Router } from 'express';
import { calcularMetricasInventario, parsearDosisPorToma } from '../botiquin/inventario.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasRecordatorios = Router();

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
      .select('id, hora, dias_semana, activo, medicamento:medicamentos(id, nombre_leido, denominacion_generica, dosis)')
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
