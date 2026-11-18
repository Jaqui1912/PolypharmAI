import { Router } from 'express';
import { ErrorHttp, revisar } from '../../lib/errores.js';

export const rutasPerfil = Router();

// Lista sugerida para la interfaz. El paciente puede escribir otra (RF-02).
export const CONDICIONES_SUGERIDAS = [
  'Diabetes tipo 2', 'Hipertensión arterial', 'Dislipidemia (colesterol o triglicéridos altos)',
  'Hipotiroidismo', 'Enfermedad renal crónica', 'Insuficiencia cardiaca', 'Asma o EPOC',
  'Artritis', 'Depresión o ansiedad',
];

// GET /api/perfil  (RF-02)
rutasPerfil.get('/', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({
      email: req.usuario.email,
      nombre: 'Paciente de Prueba (Simulación)',
      condiciones: ['Diabetes tipo 2', 'Hipertensión arterial'],
      consentimiento: { version: 'v1-2026-11', aceptado_at: new Date().toISOString() },
      registro_completo: true,
      condiciones_sugeridas: CONDICIONES_SUGERIDAS,
      modo: 'simulacion',
    });
  }

  const id = req.usuario.id;
  const identidad = revisar(await req.db.from('identidades').select('nombre').eq('user_id', id).maybeSingle());
  const salud = revisar(await req.db.from('perfil_salud').select('condiciones').eq('user_id', id).maybeSingle());
  const consentimiento = revisar(
    await req.db.from('consentimientos').select('version, aceptado_at')
      .eq('user_id', id).order('aceptado_at', { ascending: false }).limit(1).maybeSingle(),
  );
  res.json({
    email: req.usuario.email,
    nombre: identidad?.nombre ?? null,
    condiciones: salud?.condiciones ?? [],
    consentimiento,
    registro_completo: Boolean(identidad && consentimiento),
    condiciones_sugeridas: CONDICIONES_SUGERIDAS,
  });
});

// PUT /api/perfil  { condiciones: ["Diabetes tipo 2", ...] }  (RF-02, opcional)
rutasPerfil.put('/', async (req, res) => {
  const { condiciones } = req.body ?? {};
  if (!Array.isArray(condiciones) || condiciones.length > 20 ||
      condiciones.some((c) => typeof c !== 'string' || !c.trim() || c.length > 80)) {
    throw new ErrorHttp(400, 'condiciones debe ser una lista de hasta 20 textos cortos.');
  }
  const limpias = [...new Set(condiciones.map((c) => c.trim()))];

  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    return res.json({ condiciones: limpias, modo: 'simulacion' });
  }

  const fila = revisar(
    await req.db.from('perfil_salud')
      .upsert({ user_id: req.usuario.id, condiciones: limpias, updated_at: new Date().toISOString() })
      .select('condiciones').single(),
    'No se pudieron guardar tus condiciones.',
  );
  res.json(fila);
});
