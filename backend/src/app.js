import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { requiereSesion } from './middleware/auth.js';
import { manejoErrores } from './middleware/manejoErrores.js';
import { rutasAuth } from './modules/auth/rutas.js';
import { rutasPerfil } from './modules/perfil/rutas.js';
import { rutasIngesta } from './modules/ingesta/rutas.js';
import { rutasCatalogo } from './modules/catalogo/rutas.js';
import { rutasBotiquin } from './modules/botiquin/rutas.js';
import { rutasConciliacion } from './modules/conciliacion/rutas.js';
import { rutasRecordatorios } from './modules/recordatorios/rutas.js';
import { rutasResumen } from './modules/resumen/rutas.js';
import { rutasCuenta } from './modules/cuenta/rutas.js';

export function crearApp() {
  const app = express();
  const origenesPermitidos = String(config.frontendOrigin ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  app.use(cors({
    origin: (origen, cb) => {
      if (!origen || !origenesPermitidos.length || origenesPermitidos.includes('*')) return cb(null, true);
      const limpio = origen.replace(/\/+$/, '');
      return origenesPermitidos.includes(limpio) ? cb(null, true) : cb(new Error('Origen no permitido por CORS.'));
    },
  }));
  app.use(express.json({ limit: '1mb' }));

  // Bienvenida en raíz para navegación en navegador
  app.get('/', (req, res) => res.json({
    ok: true,
    servicio: 'PolyPharmAI Backend API',
    version: '0.1.0 (Fase 2)',
    salud: '/api/salud',
    mensaje: 'Servidor operativo.'
  }));

  // Pública: para comprobar que el servidor está arriba
  app.get('/api/salud', (req, res) => res.json({ ok: true, servicio: 'polypharmai-api' }));

  // Todo lo demás exige sesión (columna "Auth: Sí" de la tabla de endpoints)
  app.use('/api', requiereSesion);
  app.use('/api/auth', rutasAuth);
  app.use('/api/perfil', rutasPerfil);
  app.use('/api/recetas', rutasIngesta);
  app.use('/api/catalogo', rutasCatalogo);
  app.use('/api/botiquin', rutasBotiquin);
  app.use('/api/conciliacion', rutasConciliacion);
  app.use('/api/recordatorios', rutasRecordatorios);
  app.use('/api/resumen', rutasResumen);
  app.use('/api/cuenta', rutasCuenta);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
  app.use(manejoErrores);
  return app;
}
