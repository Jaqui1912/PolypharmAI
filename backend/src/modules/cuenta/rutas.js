import { Router } from 'express';
import { clienteAdmin } from '../../lib/supabase.js';
import { config } from '../../config.js';
import { ErrorHttp } from '../../lib/errores.js';

export const rutasCuenta = Router();

/**
 * DELETE /api/cuenta  (RF-14)
 * 1. Borra las imágenes que queden en Storage.
 * 2. Borra el usuario de Supabase Auth. Todas las tablas tienen "on delete cascade",
 *    así que sus datos se borran con él.
 */
rutasCuenta.delete('/', async (req, res) => {
  if (req.body?.confirmacion !== 'ELIMINAR') {
    throw new ErrorHttp(400, 'Para eliminar tu cuenta escribe ELIMINAR.');
  }

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ ok: true, mensaje: 'Cuenta simulada eliminada con éxito.', modo: 'simulacion' });
  }

  const admin = clienteAdmin();
  const carpeta = req.usuario.id;

  const { data: archivos } = await admin.storage.from(config.supabase.bucket).list(carpeta, { limit: 1000 });
  if (archivos?.length) {
    await admin.storage.from(config.supabase.bucket).remove(archivos.map((a) => `${carpeta}/${a.name}`));
  }

  const { error } = await admin.auth.admin.deleteUser(req.usuario.id);
  if (error) throw new ErrorHttp(500, 'No se pudo eliminar la cuenta.', error.message);
  res.json({ ok: true });
});
