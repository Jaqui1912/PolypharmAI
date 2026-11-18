import { crearApp } from './app.js';
import { config, revisarConfiguracion } from './config.js';
import { paresSinFuente } from './modules/conciliacion/motor.js';
import { limpiarLecturasAbandonadas } from './modules/ingesta/limpieza.js';

const faltan = revisarConfiguracion();
if (faltan.length) console.warn(`⚠ Faltan variables en .env: ${faltan.join(', ')}`);

const sinFuente = paresSinFuente();
if (sinFuente.length) console.warn(`⚠ Interacciones sin fuente oficial (RNF-04): ${sinFuente.join(', ')}`);

const app = crearApp();
const server = app.listen(config.port, () => {
  console.log(`\n🚀 PolyPharmAI API escuchando en http://localhost:${config.port}`);
  console.log(`👉 Prueba de salud: http://localhost:${config.port}/api/salud\n`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Error: El puerto ${config.port} ya está en uso.`);
    console.error(`   - Es muy probable que tengas otra terminal abierta con el servidor corriendo.`);
    console.error(`   - Cierra esa terminal o presiona Ctrl+C para liberar el puerto.`);
    console.error(`   - O bien cambia PORT en tu archivo .env (ejemplo: PORT=3001).\n`);
  } else {
    console.error(`\n❌ Error en el servidor HTTP:`, err.message);
  }
  process.exit(1);
});

// Borra imágenes de recetas que el paciente nunca confirmó ni descartó
if (config.supabase.url && config.supabase.serviceRoleKey) {
  const barrer = () =>
    limpiarLecturasAbandonadas()
      .then((r) => { if (r.lecturas) console.log(`[limpieza] ${r.lecturas} lecturas abandonadas (${r.imagenes} imágenes)`); })
      .catch((e) => console.error('[limpieza]', e.message));
  barrer();
  setInterval(barrer, config.limpieza.cadaMinutos * 60_000).unref();
}

// Cierre ordenado con Ctrl+C
const apagar = () => {
  server.close(() => process.exit(0));
};
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);
