import { Router } from 'express';
import { conciliar } from './motor.js';
import { CacheMemoria } from '../../lib/cache.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasConciliacion = Router();
const cache = new CacheMemoria();

const CAMPOS = 'id, tipo, nombre_leido, denominacion_generica, principios_activos, verificado';

/**
 * POST /api/conciliacion  (RF-11)
 * Admite dos modos de operación:
 * Devuelve el arreglo de avisos informativos, duplicidades e interacciones.
 */
rutasConciliacion.post('/', async (req, res) => {
  const cuerpo = req.body ?? {};

  // Modo 1: Carga directa de arreglos base y temporales
  if (Array.isArray(cuerpo.temporales) && Array.isArray(cuerpo.base)) {
    const temporales = cuerpo.temporales;
    const base = cuerpo.base;
    const resultado = conciliar(temporales, base);
    return res.json({
      ...resultado,
      revisados: { temporales: temporales.length, base: base.length },
      modo: 'directo',
      cache: false,
    });
  }

  // Modo 2: Consulta al botiquín de Supabase con sesión activa (o botiquín simulado si no hay DB)
  const ids = cuerpo.medicamento_ids;
  if (ids !== undefined && (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string'))) {
    throw new ErrorHttp(400, 'medicamento_ids debe ser una lista de identificadores.');
  }

  let activos;
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    activos = [
      {
        id: 'sim-b1',
        tipo: 'base',
        nombre_leido: 'Glucophage',
        denominacion_generica: 'Metformina',
        principios_activos: ['metformina'],
        verificado: true,
      },
      {
        id: 'sim-b2',
        tipo: 'base',
        nombre_leido: 'Coumadin',
        denominacion_generica: 'Warfarina',
        principios_activos: ['warfarina'],
        verificado: true,
      },
      {
        id: 'sim-t1',
        tipo: 'temporal',
        nombre_leido: 'Advil',
        denominacion_generica: 'Ibuprofeno',
        principios_activos: ['ibuprofeno'],
        verificado: true,
      },
    ];
  } else {
    activos = revisar(
      await req.db.from('medicamentos').select(CAMPOS).eq('activo', true),
      'No se pudo leer tu botiquín.',
    );
  }

  const base = activos.filter((m) => m.tipo === 'base');
  const temporales = activos.filter((m) => m.tipo === 'temporal' && (!ids || ids.includes(m.id)));

  if (!temporales.length) {
    throw new ErrorHttp(400, 'No hay recetas temporales activas para revisar. Registra una primero.');
  }

  // La conciliación depende solo de los medicamentos y principios activos: se puede cachear
  const clave = JSON.stringify([
    temporales.map((m) => [m.id, m.principios_activos]).sort(),
    base.map((m) => [m.id, m.principios_activos]).sort(),
  ]);
  let resultado = cache.get(clave);
  const desdeCache = Boolean(resultado);
  if (!resultado) {
    resultado = conciliar(temporales, base);
    cache.set(clave, resultado);
  }

  res.json({
    ...resultado,
    revisados: { temporales: temporales.length, base: base.length },
    modo: 'base_de_datos',
    cache: desdeCache,
  });
});
