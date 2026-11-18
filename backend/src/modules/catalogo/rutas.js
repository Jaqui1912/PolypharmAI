import { Router } from 'express';
import { buscar, normalizarLectura, versionCatalogo } from './catalogo.js';

export const rutasCatalogo = Router();

// GET /api/catalogo/buscar?q=tempra  (RF-05, RF-09)
rutasCatalogo.get('/buscar', (req, res) => {
  const q = String(req.query.q ?? '');
  res.json({ version: versionCatalogo, resultados: buscar(q) });
});

/**
 * POST /api/catalogo/normalizar
 * Recibe el texto extraído por Gemini y lo mapea contra el Catálogo Oficial de COFEPRIS.
 * Asigna estado explícito de "Verificado" (Verde) o "No Verificado" (Amarillo / Rojo).
 *
 * Acepta:
 *   - Objeto individual: { medicamento, concentracion, dosis, frecuencia, confianza_lectura, legibilidad }
 *   - Contenedor con arreglo: { medicamentos: [ ... ] }
 *   - Arreglo directo: [ { ... }, { ... } ]
 */
rutasCatalogo.post('/normalizar', (req, res) => {
  const cuerpo = req.body ?? {};
  let lista;

  if (Array.isArray(cuerpo)) {
    lista = cuerpo;
  } else if (Array.isArray(cuerpo.medicamentos)) {
    lista = cuerpo.medicamentos;
  } else if (cuerpo && typeof cuerpo === 'object' && (cuerpo.medicamento || cuerpo.nombre)) {
    lista = [cuerpo];
  } else {
    return res.status(400).json({
      error: 'Debes enviar un medicamento o arreglo de medicamentos con al menos el campo "medicamento" o "nombre".',
    });
  }

  const resultados = lista.map((m) => {
    const norm = normalizarLectura(m);
    return {
      leido: {
        medicamento: m.medicamento || m.nombre || '',
        concentracion: m.concentracion || '',
        forma_farmaceutica: m.forma_farmaceutica || '',
        dosis: m.dosis || '',
        frecuencia: m.frecuencia || '',
        duracion: m.duracion || '',
        confianza_lectura: m.confianza_lectura || m.legibilidad || 'alta',
      },
      ...norm,
    };
  });

  const todosVerificados = resultados.every((r) => r.verificado);
  const resumen = {
    total: resultados.length,
    verificados: resultados.filter((r) => r.verificado).length,
    no_verificados: resultados.filter((r) => !r.verificado).length,
    estado_general: todosVerificados ? 'Completo y Verificado' : 'Requiere Validación Humana (HITL)',
  };

  res.json({
    version_catalogo: versionCatalogo,
    resumen,
    medicamentos: resultados,
  });
});
