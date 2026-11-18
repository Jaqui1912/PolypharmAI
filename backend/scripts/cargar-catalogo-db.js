/**
 * Carga catalogo.json e interacciones.json directamente a Supabase
 * Crea/actualiza registros en las tablas relacionales:
 *   - principios_activos
 *   - catalogo_medicamentos
 *   - medicamento_principios (N a N)
 *   - interacciones_referencia
 *
 * Uso (desde backend/): node scripts/cargar-catalogo-db.js
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { clienteAdmin } from '../src/lib/supabase.js';
import { config, revisarConfiguracion } from '../src/config.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/data');
const catalogo = JSON.parse(readFileSync(join(dir, 'catalogo.json'), 'utf8'));
const interacciones = JSON.parse(readFileSync(join(dir, 'interacciones.json'), 'utf8'));

async function main() {
  console.log('--- Cargador del Catálogo COFEPRIS e Interacciones en Supabase ---');
  if (!config.supabase.url || !config.supabase.serviceRoleKey) {
    console.warn('[AVISO] Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env');
    console.log('Para cargar por SQL, ejecuta el archivo "supabase/catalogo_cofepris.sql" en el SQL Editor de Supabase.');
    return;
  }

  const supabase = clienteAdmin();

  // 1. Extraer principios activos únicos
  const principiosMap = new Map();
  for (const m of catalogo.medicamentos) {
    for (const p of m.principios_activos) {
      if (!principiosMap.has(p)) {
        principiosMap.set(p, {
          id: p,
          nombre: p.charAt(0).toUpperCase() + p.slice(1),
          nombre_en: m.nombre_en ?? null,
          rxcui_ingrediente: m.rxcui_ingrediente ?? null,
        });
      }
    }
  }

  console.log(`Cargando ${principiosMap.size} principios activos...`);
  const { error: errP } = await supabase
    .from('principios_activos')
    .upsert([...principiosMap.values()], { onConflict: 'id' });
  if (errP) console.error('Error insertando principios_activos:', errP.message);
  else console.log('✓ Principios activos sincronizados.');

  // 2. Insertar medicamentos en catalogo_medicamentos
  console.log(`Cargando ${catalogo.medicamentos.length} medicamentos en el catálogo...`);
  const filasMed = catalogo.medicamentos.map((m) => ({
    id: m.id,
    denominacion_generica: m.denominacion_generica,
    registro_sanitario: m.registro_sanitario,
    forma_farmaceutica: m.forma_farmaceutica,
    liberacion: m.liberacion,
    estado_datos: m.estado_datos ?? 'verificado_cofepris',
    nombres: m.nombres,
    concentraciones: m.concentraciones,
  }));

  const { error: errM } = await supabase
    .from('catalogo_medicamentos')
    .upsert(filasMed, { onConflict: 'id' });
  if (errM) console.error('Error insertando catalogo_medicamentos:', errM.message);
  else console.log('✓ Catálogo de medicamentos sincronizado.');

  // 3. Relación N a N (medicamento_principios)
  console.log('Cargando relaciones N a N (medicamento_principios)...');
  const filasRel = [];
  for (const m of catalogo.medicamentos) {
    for (const p of m.principios_activos) {
      filasRel.push({
        medicamento_id: m.id,
        principio_activo_id: p,
        concentracion: m.concentraciones?.[0] ?? null,
      });
    }
  }
  const { error: errRel } = await supabase
    .from('medicamento_principios')
    .upsert(filasRel, { onConflict: 'medicamento_id,principio_activo_id' });
  if (errRel) console.error('Error insertando medicamento_principios:', errRel.message);
  else console.log(`✓ ${filasRel.length} relaciones N a N sincronizadas.`);

  // 4. Interacciones curadas
  console.log(`Cargando ${interacciones.interacciones.length} interacciones curadas...`);
  const filasInt = interacciones.interacciones.map((i) => ({
    id: i.id,
    principio_a_id: i.principios[0],
    principio_b_id: i.principios[1],
    texto_fuente: i.texto_fuente,
    fuente_nombre: i.fuente.nombre,
    fuente_url: i.fuente.url,
    fuente_seccion: i.fuente.seccion ?? null,
    fecha_consulta: i.fuente.fecha_consulta ?? new Date().toISOString().split('T')[0],
    validado: i.validado,
  }));
  const { error: errInt } = await supabase
    .from('interacciones_referencia')
    .upsert(filasInt, { onConflict: 'id' });
  if (errInt) console.error('Error insertando interacciones_referencia:', errInt.message);
  else console.log('✓ Interacciones curadas sincronizadas.');

  console.log('¡Carga completa!');
}

main().catch(console.error);
