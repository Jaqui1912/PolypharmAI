import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { leerReceta } from './gemini.js';
import { normalizarLectura, obtenerPorId, vistaPublica } from '../catalogo/catalogo.js';
import { aNumeroPositivo, calcularHorariosSugeridos, calcularMetricasInventario } from '../botiquin/inventario.js';
import { config } from '../../config.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasIngesta = Router();

const TIPOS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const subir = multer({
  storage: multer.memoryStorage(), // la imagen no se escribe en el disco del servidor
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, archivo, cb) =>
    TIPOS[archivo.mimetype] ? cb(null, true) : cb(new ErrorHttp(400, 'Sube una imagen JPG, PNG o WEBP.')),
});

/**
 * POST /api/recetas/leer  (RF-03, RF-04, RF-05, RF-07)
 * multipart/form-data con el campo "imagen".
 * Devuelve el JSON leído y normalizado, y una URL temporal de la imagen para la pantalla de cotejo.
 */
rutasIngesta.post('/leer', subir.single('imagen'), async (req, res) => {
  if (!req.file) throw new ErrorHttp(400, 'No llegó ninguna imagen.');

  // Modo simulación de Postman (permite probar sin conexión a Supabase Storage / Auth)
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    const lectura = await leerReceta(req.file.buffer, req.file.mimetype);
    const medicamentos = lectura.medicamentos.map((leido) => ({ leido, ...normalizarLectura(leido) }));
    const resultado = { medicamentos, respaldo: lectura.respaldo, ms_lectura: lectura.ms };

    return res.status(201).json({
      lectura_id: 'sim-lectura-' + randomUUID(),
      imagen_url: `https://demo.polypharmai.local/recetas/simulada.jpg`,
      ...resultado,
      modo: 'simulacion',
      aviso: lectura.respaldo
        ? 'El servicio de lectura no respondió o está en modo de prueba. Se muestra una lectura de demostración: revisa todo con cuidado.'
        : 'Receta procesada exitosamente en modo simulación (Gemini Flash).',
    });
  }

  const ruta = `${req.usuario.id}/${randomUUID()}.${TIPOS[req.file.mimetype]}`;
  const storage = req.db.storage.from(config.supabase.bucket);

  // 1. Guardar la imagen temporalmente (se borra al confirmar, RNF-01)
  const subida = await storage.upload(ruta, req.file.buffer, { contentType: req.file.mimetype });
  if (subida.error) throw new ErrorHttp(500, 'No se pudo guardar la imagen.', subida.error.message);

  // 2. Leer con Gemini (o respaldo) y 3. normalizar contra el catálogo
  let lectura, resultado, fila;
  try {
    let inventarioActual = [];
    try {
      const consultaInv = await req.db
        .from('medicamentos')
        .select('id, tipo, nombre_leido, denominacion_generica, dosis, frecuencia, duracion, cantidad_inicial, cantidad_restante, unidad_inventario, dosis_por_toma, tomas_por_dia')
        .eq('activo', true);
      if (Array.isArray(consultaInv?.data)) inventarioActual = consultaInv.data;
    } catch {
      inventarioActual = [];
    }

    lectura = await leerReceta(req.file.buffer, req.file.mimetype, { inventarioActual });
    const medicamentos = lectura.medicamentos.map((leido) => ({ leido, ...normalizarLectura(leido) }));

    resultado = { medicamentos, respaldo: lectura.respaldo, ms_lectura: lectura.ms };
    fila = revisar(
      await req.db.from('lecturas')
        .insert({ user_id: req.usuario.id, imagen_path: ruta, resultado })
        .select('id').single(),
      'No se pudo registrar la lectura.',
    );
  } catch (error) {
    // Si algo falla después de subir la foto, no se deja huérfana en Storage (RNF-01)
    await storage.remove([ruta]).catch(() => { });
    throw error;
  }

  // 4. URL firmada por 15 minutos para mostrar la imagen junto a los datos (RF-06)
  const firmada = await storage.createSignedUrl(ruta, 15 * 60);

  res.status(201).json({
    lectura_id: fila.id,
    imagen_url: firmada.data?.signedUrl ?? null,
    ...resultado,
    aviso: lectura.respaldo
      ? 'El servicio de lectura no respondió. Se muestra una lectura de demostración: revisa todo con cuidado.'
      : undefined,
  });
});

/**
 * POST /api/recetas/extraer 
 * Invoca el pipeline de IA multimodal y devuelve JSON estructurado con:
 * medicamento, principio_activo_inferido, dosis, frecuencia y nivel de confianza.
 * Acepta multipart ("imagen") o JSON { imagen_base64, mime_type }.
 * Responde en 2 a 3 segundos (o inmediato con fallback).
 */
rutasIngesta.post('/extraer', subir.single('imagen'), async (req, res) => {
  let buffer;
  let mimeType = 'image/jpeg';

  if (req.file) {
    buffer = req.file.buffer;
    mimeType = req.file.mimetype;
  } else if (req.body?.imagen_base64) {
    buffer = Buffer.from(req.body.imagen_base64, 'base64');
    mimeType = req.body.mime_type || 'image/jpeg';
  } else {
    // Si se invoca sin carga de imagen directa, evalúa con búfer de prueba
    buffer = Buffer.from('polypharmai-receta-test');
  }

  const lectura = await leerReceta(buffer, mimeType);
  res.json({
    ok: true,
    modelo: config.gemini.model,
    ms_lectura: lectura.ms,
    respaldo: lectura.respaldo,
    medicamentos: lectura.medicamentos,
    aviso: lectura.respaldo
      ? 'Extracción realizada mediante respaldo estructurado / modo demostración.'
      : 'Extracción completada mediante Gemini Flash.',
  });
});

const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function resolverHorariosMedicamento(m, inv, frecFinal) {
  if (m.crear_recordatorios === false) return [];
  if (Array.isArray(m.horarios) && m.horarios.length) {
    return [...new Set(m.horarios.filter((h) => typeof h === 'string' && HORA_RE.test(h.trim())).map((h) => h.trim()))];
  }
  return calcularHorariosSugeridos({
    tomas_por_dia: inv.tomas_por_dia,
    frecuencia: frecFinal ?? '',
    hora_inicio: typeof m.hora_inicio === 'string' && HORA_RE.test(m.hora_inicio) ? m.hora_inicio : '08:00',
  });
}

function construirCamposInventario(m, formaFarmaceutica, dosis, frecuencia, duracion) {
  const cantidadInicial = aNumeroPositivo(m.cantidad_inicial ?? m.cantidad_total);
  const cantidadRestante = aNumeroPositivo(m.cantidad_restante) ?? cantidadInicial;
  const inv = calcularMetricasInventario({
    cantidad_inicial: cantidadInicial,
    cantidad_restante: cantidadRestante,
    unidad_inventario: texto(m.unidad_inventario, 40),
    dosis_por_toma: aNumeroPositivo(m.dosis_por_toma),
    tomas_por_dia: aNumeroPositivo(m.tomas_por_dia),
    forma_farmaceutica: formaFarmaceutica,
    dosis,
    frecuencia,
    duracion,
  });
  return {
    cantidad_inicial: inv.cantidad_inicial,
    cantidad_restante: inv.cantidad_restante,
    unidad_inventario: inv.cantidad_inicial !== null ? inv.unidad_inventario : null,
    dosis_por_toma: inv.dosis_por_toma,
    tomas_por_dia: inv.tomas_por_dia,
    dias_estimados: inv.dias_restantes,
    inventario: inv,
  };
}

/**
 * POST /api/recetas/confirmar  (RF-06, RF-07, RF-10, RNF-01)
 * { lectura_id, tipo: "base" | "temporal", fecha_fin?: "YYYY-MM-DD",
 *   medicamentos: [{ nombre, concentracion, forma_farmaceutica, dosis, frecuencia, duracion, catalogo_id?,
 *                    cantidad_total?, cantidad_inicial?, cantidad_restante?, unidad_inventario?, dosis_por_toma?, tomas_por_dia? }] }
 * Lo que el paciente corrigió en el cotejo se vuelve a normalizar en el servidor:
 * nunca se confía en el semáforo que mande el cliente.
 */
rutasIngesta.post('/confirmar', async (req, res) => {
  const { lectura_id, tipo, medicamentos, fecha_fin } = req.body ?? {};
  if (!lectura_id) throw new ErrorHttp(400, 'Falta lectura_id.');
  if (!['base', 'temporal'].includes(tipo)) throw new ErrorHttp(400, 'tipo debe ser "base" o "temporal".');
  if (!Array.isArray(medicamentos) || !medicamentos.length) throw new ErrorHttp(400, 'No hay medicamentos para guardar.');

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    const recordatorios_creados = [];
    const guardados = medicamentos.map((m, idx) => {
      const leido = {
        nombre: texto(m.nombre),
        concentracion: texto(m.concentracion),
        forma_farmaceutica: texto(m.forma_farmaceutica),
        legibilidad: 'alta',
      };
      const elegido = m.catalogo_id ? obtenerPorId(m.catalogo_id) : null;
      const norm = elegido
        ? { ...vistaPublica(elegido), semaforo: 'amarillo', verificado: false }
        : normalizarLectura(leido);
      if (!leido.nombre) throw new ErrorHttp(400, 'Cada medicamento necesita un nombre.');
      const formaFinal = leido.forma_farmaceutica || norm.forma_farmaceutica || null;
      const dosisFinal = texto(m.dosis) || null;
      const frecFinal = texto(m.frecuencia) || null;
      const durFinal = texto(m.duracion) || null;
      const inv = construirCamposInventario(m, formaFinal, dosisFinal, frecFinal, durFinal);
      const medId = `sim-med-${idx + 1}`;
      const horarios = resolverHorariosMedicamento(m, inv, frecFinal);
      for (const hora of horarios) {
        recordatorios_creados.push({
          id: `sim-rec-${idx + 1}-${hora.replace(':', '')}`,
          medicamento_id: medId,
          hora,
          dias_semana: [1, 2, 3, 4, 5, 6, 7],
          activo: true,
        });
      }
      return {
        id: medId,
        user_id: req.usuario.id,
        lectura_id,
        tipo,
        catalogo_id: norm.catalogo_id,
        nombre_leido: leido.nombre,
        denominacion_generica: norm.denominacion_generica,
        principios_activos: norm.principios_activos ?? [],
        concentracion: leido.concentracion || null,
        forma_farmaceutica: formaFinal,
        dosis: dosisFinal,
        frecuencia: frecFinal,
        duracion: durFinal,
        semaforo: norm.semaforo,
        verificado: norm.verificado,
        cantidad_inicial: inv.cantidad_inicial,
        cantidad_restante: inv.cantidad_restante,
        unidad_inventario: inv.unidad_inventario,
        dosis_por_toma: inv.dosis_por_toma,
        tomas_por_dia: inv.tomas_por_dia,
        dias_estimados: inv.dias_estimados,
        inventario: inv.inventario,
        fecha_fin: tipo === 'temporal' && fecha_fin ? fecha_fin : null,
      };
    });

    return res.status(201).json({ guardados, recordatorios_creados, modo: 'simulacion' });
  }

  const lectura = revisar(
    await req.db.from('lecturas').select('id, imagen_path, confirmada').eq('id', lectura_id).maybeSingle(),
  );
  if (!lectura) throw new ErrorHttp(404, 'No se encontró la lectura.');
  if (lectura.confirmada) throw new ErrorHttp(409, 'Esta receta ya se había guardado.');

  const horariosPorFila = [];
  const filas = medicamentos.map((m) => {
    const leido = {
      nombre: texto(m.nombre), concentracion: texto(m.concentracion), forma_farmaceutica: texto(m.forma_farmaceutica),
      legibilidad: 'alta', // el paciente ya lo revisó contra la imagen
    };
    // Si el paciente eligió el medicamento a mano en el catálogo, se usa ese registro
    const elegido = m.catalogo_id ? obtenerPorId(m.catalogo_id) : null;
    const norm = elegido
      ? { ...vistaPublica(elegido), semaforo: 'amarillo', verificado: false }
      : normalizarLectura(leido);
    if (!leido.nombre) throw new ErrorHttp(400, 'Cada medicamento necesita un nombre.');
    const formaFinal = leido.forma_farmaceutica || norm.forma_farmaceutica || null;
    const dosisFinal = texto(m.dosis) || null;
    const frecFinal = texto(m.frecuencia) || null;
    const durFinal = texto(m.duracion) || null;
    const inv = construirCamposInventario(m, formaFinal, dosisFinal, frecFinal, durFinal);
    horariosPorFila.push(resolverHorariosMedicamento(m, inv, frecFinal));
    return {
      user_id: req.usuario.id,
      lectura_id,
      tipo,
      catalogo_id: norm.catalogo_id,
      nombre_leido: leido.nombre,
      denominacion_generica: norm.denominacion_generica,
      principios_activos: norm.principios_activos ?? [],
      concentracion: leido.concentracion || null,
      forma_farmaceutica: formaFinal,
      dosis: dosisFinal,
      frecuencia: frecFinal,
      duracion: durFinal,
      semaforo: norm.semaforo,
      verificado: norm.verificado,
      cantidad_inicial: inv.cantidad_inicial,
      cantidad_restante: inv.cantidad_restante,
      unidad_inventario: inv.unidad_inventario,
      dosis_por_toma: inv.dosis_por_toma,
      tomas_por_dia: inv.tomas_por_dia,
      dias_estimados: inv.dias_estimados,
      fecha_fin: tipo === 'temporal' && fecha_fin ? fecha_fin : null,
    };
  });

  const guardados = revisar(
    await req.db.from('medicamentos').insert(filas).select(),
    'No se pudieron guardar los medicamentos.',
  );

  // Crear recordatorios automáticamente según la frecuencia de la receta confirmada
  const filasRecordatorios = [];
  guardados.forEach((med, idx) => {
    const horarios = horariosPorFila[idx] ?? [];
    for (const hora of horarios) {
      filasRecordatorios.push({
        user_id: req.usuario.id,
        medicamento_id: med.id,
        hora,
      });
    }
  });

  let recordatorios_creados = [];
  if (filasRecordatorios.length) {
    const respRec = await req.db.from('recordatorios').insert(filasRecordatorios).select();
    if (respRec.error) {
      console.error('[confirmar] no se pudieron crear los recordatorios automáticos:', respRec.error.message);
    } else if (Array.isArray(respRec.data)) {
      recordatorios_creados = respRec.data;
    }
  }

  // RNF-01: borrar la imagen en cuanto se confirma
  if (lectura.imagen_path) {
    const borrado = await req.db.storage.from(config.supabase.bucket).remove([lectura.imagen_path]);
    if (borrado.error) console.error('[confirmar] no se pudo borrar la imagen', borrado.error.message);
  }
  revisar(await req.db.from('lecturas').update({ imagen_path: null, confirmada: true }).eq('id', lectura_id));

  res.status(201).json({ guardados, recordatorios_creados });
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/recetas/descartar  (RNF-01)
 * { lectura_id } — el paciente canceló en la pantalla de cotejo: se borra la imagen y la lectura.
 * Si la imagen no se puede borrar, la lectura se conserva para que la limpieza automática lo reintente.
 */
rutasIngesta.post('/descartar', async (req, res) => {
  const { lectura_id } = req.body ?? {};
  if (typeof lectura_id !== 'string') throw new ErrorHttp(400, 'Falta un lectura_id válido.');

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ descartada: true, lectura_id, modo: 'simulacion' });
  }

  if (!UUID.test(lectura_id)) throw new ErrorHttp(400, 'Falta un lectura_id válido.');

  const lectura = revisar(
    await req.db.from('lecturas').select('id, imagen_path, confirmada').eq('id', lectura_id).maybeSingle(),
  );
  if (!lectura) throw new ErrorHttp(404, 'No se encontró la lectura.');
  if (lectura.confirmada) {
    throw new ErrorHttp(409, 'Esta receta ya se guardó. Para quitarla, dala de baja en tu botiquín.');
  }

  if (lectura.imagen_path) {
    const borrado = await req.db.storage.from(config.supabase.bucket).remove([lectura.imagen_path]);
    if (borrado.error) throw new ErrorHttp(500, 'No se pudo borrar la imagen. Intenta de nuevo.', borrado.error.message);
  }
  revisar(await req.db.from('lecturas').delete().eq('id', lectura_id), 'No se pudo descartar la lectura.');

  res.json({ descartada: true });
});
