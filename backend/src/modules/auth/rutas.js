import { Router } from 'express';
import { config } from '../../config.js';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasAuth = Router();

/**
 * POST /api/auth/registro  (RF-01)
 * El frontend crea la cuenta con Supabase Auth (correo y contraseña) y luego llama aquí,
 * ya con sesión, para crear el perfil y guardar el consentimiento.
 */
rutasAuth.post('/registro', async (req, res) => {
  const { nombre, consentimiento } = req.body ?? {};
  if (consentimiento !== true) {
    throw new ErrorHttp(400, 'Para usar PolyPharmAI necesitas aceptar el aviso de privacidad.');
  }
  const limpio = typeof nombre === 'string' ? nombre.trim() : '';
  if (!limpio || limpio.length > 120) throw new ErrorHttp(400, 'Escribe tu nombre (máximo 120 caracteres).');

  // Modo simulación de Postman (permite probar sin crear cuenta previa en Supabase Auth)
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.status(201).json({
      ok: true,
      usuario_id: req.usuario.id,
      nombre: limpio,
      consentimiento: true,
      version_aviso: config.avisoPrivacidadVersion,
      modo: 'simulacion',
      mensaje: 'Perfil y consentimiento registrados en modo simulación.',
    });
  }

  const user_id = req.usuario.id;
  revisar(await req.db.from('identidades').upsert({ user_id, nombre: limpio }), 'No se pudo crear tu perfil.');
  revisar(
    await req.db.from('consentimientos').insert({ user_id, version: config.avisoPrivacidadVersion }),
    'No se pudo guardar tu consentimiento.',
  );
  revisar(await req.db.from('perfil_salud').upsert({ user_id }, { onConflict: 'user_id', ignoreDuplicates: true }));

  res.status(201).json({ ok: true, version_aviso: config.avisoPrivacidadVersion });
});
