import { Router } from 'express';
import { obtenerPorId, vistaPublica } from '../catalogo/catalogo.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasBotiquin = Router();

// GET /api/botiquin?tipo=base|temporal&incluir_bajas=true  (RF-08, RF-09)
rutasBotiquin.get('/', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({
      medicamentos: [
        {
          id: 'sim-b1',
          tipo: 'base',
          nombre_leido: 'Glucophage',
          denominacion_generica: 'Metformina',
          principios_activos: ['metformina'],
          concentracion: '850 mg',
          dosis: '1 tableta',
          frecuencia: 'cada 12 horas',
          duracion: 'continuo',
          semaforo: 'verde',
          verificado: true,
          activo: true,
        },
        {
          id: 'sim-b2',
          tipo: 'base',
          nombre_leido: 'Coumadin',
          denominacion_generica: 'Warfarina',
          principios_activos: ['warfarina'],
          concentracion: '5 mg',
          dosis: '1 tableta',
          frecuencia: 'cada 24 horas',
          duracion: 'continuo',
          semaforo: 'verde',
          verificado: true,
          activo: true,
        },
        {
          id: 'sim-t1',
          tipo: 'temporal',
          nombre_leido: 'Advil',
          denominacion_generica: 'Ibuprofeno',
          principios_activos: ['ibuprofeno'],
          concentracion: '400 mg',
          dosis: '1 tableta',
          frecuencia: 'cada 8 horas',
          duracion: '5 días',
          semaforo: 'verde',
          verificado: true,
          activo: true,
        },
      ],
      modo: 'simulacion',
    });
  }

  let consulta = req.db.from('medicamentos').select('*').order('created_at', { ascending: false });
  if (['base', 'temporal'].includes(req.query.tipo)) consulta = consulta.eq('tipo', req.query.tipo);
  if (req.query.incluir_bajas !== 'true') consulta = consulta.eq('activo', true);
  res.json({ medicamentos: revisar(await consulta, 'No se pudo leer tu botiquín.') });
});

const EDITABLES = ['dosis', 'frecuencia', 'duracion', 'concentracion', 'forma_farmaceutica', 'fecha_fin', 'tipo'];

// PATCH /api/botiquin/:id  (RF-08)
rutasBotiquin.patch('/:id', async (req, res) => {
  const cambios = {};
  for (const campo of EDITABLES) {
    if (req.body?.[campo] !== undefined) cambios[campo] = req.body[campo] === '' ? null : req.body[campo];
  }
  if (cambios.tipo && !['base', 'temporal'].includes(cambios.tipo)) throw new ErrorHttp(400, 'tipo no válido.');

  if (req.body?.catalogo_id !== undefined) {
    const med = obtenerPorId(req.body.catalogo_id);
    if (!med) throw new ErrorHttp(400, 'Ese medicamento no está en el catálogo.');
    const v = vistaPublica(med);
    Object.assign(cambios, {
      catalogo_id: v.catalogo_id, denominacion_generica: v.denominacion_generica,
      principios_activos: v.principios_activos, semaforo: 'amarillo', verificado: false,
    });
  }
  if (!Object.keys(cambios).length) throw new ErrorHttp(400, 'No hay cambios que guardar.');
  cambios.updated_at = new Date().toISOString();

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ id: req.params.id, ...cambios, modo: 'simulacion' });
  }

  const fila = revisar(
    await req.db.from('medicamentos').update(cambios).eq('id', req.params.id).select().maybeSingle(),
    'No se pudo actualizar el medicamento.',
  );
  if (!fila) throw new ErrorHttp(404, 'No se encontró el medicamento.');
  res.json(fila);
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
