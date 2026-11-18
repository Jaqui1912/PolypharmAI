/**
 
 * Ejecuta el barrido de lecturas abandonadas una sola vez 
 * Uso (desde backend/):  npm run limpiar:imagenes            -> borra lo que tenga más de LIMPIEZA_MINUTOS
 *                        npm run limpiar:imagenes -- 0       -> borra todo lo pendiente, sin importar la antigüedad
 */
import { limpiarLecturasAbandonadas } from '../src/modules/ingesta/limpieza.js';
import { revisarConfiguracion } from '../src/config.js';

const faltan = revisarConfiguracion().filter((v) => v.startsWith('SUPABASE'));
if (faltan.length) {
  console.error(`Faltan variables en .env: ${faltan.join(', ')}`);
  process.exit(1);
}

const arg = process.argv[2];
const opciones = arg !== undefined && !Number.isNaN(Number(arg)) ? { minutos: Number(arg) } : {};

try {
  const r = await limpiarLecturasAbandonadas(opciones);
  console.log(`Lecturas borradas: ${r.lecturas}. Imágenes borradas: ${r.imagenes}.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
