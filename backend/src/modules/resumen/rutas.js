import { Router } from 'express';
import { generarResumenPdf } from './pdf.js';
import { revisar } from '../../lib/errores.js';

export const rutasResumen = Router();

// GET /api/resumen/pdf  (RF-13)
rutasResumen.get('/pdf', async (req, res) => {
  if (!req.db || req.token === 'simulacion' || req.token === 'demo') {
    const pdf = await generarResumenPdf({
      nombre: 'Paciente de Prueba (Simulación)',
      condiciones: ['Diabetes tipo 2', 'Hipertensión arterial'],
      base: [
        {
          nombre_leido: 'Glucophage',
          denominacion_generica: 'Metformina',
          concentracion: '850 mg',
          dosis: '1 tableta',
          frecuencia: 'cada 12 horas',
        },
      ],
      temporales: [
        {
          nombre_leido: 'Advil',
          denominacion_generica: 'Ibuprofeno',
          concentracion: '400 mg',
          dosis: '1 tableta',
          frecuencia: 'cada 8 horas',
          duracion: '5 días',
        },
      ],
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="resumen-medicamentos-simulacion.pdf"',
      'Cache-Control': 'no-store',
    });
    return res.send(pdf);
  }

  const id = req.usuario.id;
  const identidad = revisar(await req.db.from('identidades').select('nombre').eq('user_id', id).maybeSingle());
  const salud = revisar(await req.db.from('perfil_salud').select('condiciones').eq('user_id', id).maybeSingle());
  const meds = revisar(
    await req.db.from('medicamentos').select('*').eq('activo', true).order('created_at'),
    'No se pudo leer tu botiquín.',
  );
  const pdf = await generarResumenPdf({
    nombre: identidad?.nombre,
    condiciones: salud?.condiciones ?? [],
    base: meds.filter((m) => m.tipo === 'base'),
    temporales: meds.filter((m) => m.tipo === 'temporal'),
  });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'attachment; filename="resumen-medicamentos.pdf"',
    'Cache-Control': 'no-store',
  });
  res.send(pdf);
});
