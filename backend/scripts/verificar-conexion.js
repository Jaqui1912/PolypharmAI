/**
 * Script de diagnóstico y verificación integral de PolyPharmAI
 * Comprueba:
 * 1. Variables de entorno en .env
 * 2. Conectividad con Supabase (Auth, Base de datos y Storage de recetas)
 * 3. Conectividad con la API de Gemini (Google AI Studio)
 * 4. Integridad del Catálogo Local COFEPRIS y matriz de interacciones
 *
 * Uso (desde backend/): node scripts/verificar-conexion.js
 */
import { config, revisarConfiguracion } from '../src/config.js';
import { clienteAdmin, clientePublico } from '../src/lib/supabase.js';
import { GoogleGenAI } from '@google/genai';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/data');

async function verificarTodo() {
  console.log('====================================================');
  console.log('🩺 PolyPharmAI: Diagnóstico de Conexión y Servicios');
  console.log('====================================================\n');

  let todoCorrecto = true;

  // ── 1. Variables de entorno ─────────────────────────────
  console.log('1️⃣  Revisando variables de entorno...');
  const faltantes = revisarConfiguracion();
  if (faltantes.length > 0) {
    console.warn('   ⚠ Variables pendientes en .env:');
    faltantes.forEach((f) => console.warn(`     - ${f}`));
    todoCorrecto = false;
  } else {
    console.log('   ✓ Todas las variables requeridas están configuradas.');
    console.log(`     - Puerto: ${config.port}`);
    console.log(`     - Modelo Gemini: ${config.gemini.model}`);
    console.log(`     - Supabase URL: ${config.supabase.url}`);
  }

  // ── 2. Integridad de Datos Locales ───────────────────────
  console.log('\n2️⃣  Verificando Catálogo Local COFEPRIS e Interacciones...');
  try {
    const cat = JSON.parse(readFileSync(join(dir, 'catalogo.json'), 'utf8'));
    const it = JSON.parse(readFileSync(join(dir, 'interacciones.json'), 'utf8'));
    console.log(`   ✓ Catálogo COFEPRIS cargado: ${cat.medicamentos.length} fármacos.`);
    console.log(`   ✓ Matriz de Interacciones: ${it.interacciones.length} pares curados.`);
  } catch (err) {
    console.error('   ❌ Error leyendo archivos JSON locales:', err.message);
    todoCorrecto = false;
  }

  // ── 3. Conectividad con Supabase ────────────────────────
  console.log('\n3️⃣  Comprobando conexión con Supabase (PostgreSQL y Storage)...');
  if (!config.supabase.url || !config.supabase.serviceRoleKey) {
    console.warn('   ⚠ Omitiendo prueba de Supabase: faltan credenciales en .env.');
    todoCorrecto = false;
  } else {
    try {
      const admin = clienteAdmin();
      // Prueba de acceso a la tabla medicamentos con timeout de 6 segundos
      const abortSupabase = new AbortController();
      const tSupabase = setTimeout(() => abortSupabase.abort(), 6000);
      let queryRes;
      try {
        queryRes = await admin.from('medicamentos').select('id').limit(1).abortSignal(abortSupabase.signal);
      } finally {
        clearTimeout(tSupabase);
      }
      const { data, error } = queryRes;
      if (error) {
        console.error('   ❌ Error al consultar tabla "medicamentos" en Supabase:');
        console.error(`      Código: ${error.code} | Mensaje: ${error.message}`);
        console.error('      👉 Asegúrate de haber ejecutado "supabase/schema.sql" en el SQL Editor de tu proyecto Supabase.');
        todoCorrecto = false;
      } else {
        console.log('   ✓ Conexión con PostgreSQL en Supabase: EXITOSA.');
      }

      // Prueba de bucket de almacenamiento
      const { data: buckets, error: errBucket } = await admin.storage.listBuckets();
      if (errBucket) {
        console.warn(`   ⚠ No se pudo listar buckets de Storage: ${errBucket.message}`);
      } else {
        const existe = buckets?.some((b) => b.id === config.supabase.bucket);
        if (existe) {
          console.log(`   ✓ Bucket privado "${config.supabase.bucket}" verificado: EXISTE.`);
        } else {
          console.warn(`   ⚠ Bucket "${config.supabase.bucket}" no encontrado. Ejecuta "supabase/schema.sql" para crearlo.`);
        }
      }
    } catch (err) {
      console.error('   ❌ Error de red conectando con Supabase:', err.message);
      todoCorrecto = false;
    }
  }

  // ── 4. Conectividad con Gemini AI ───────────────────────
  console.log('\n4️⃣  Comprobando conexión con Gemini Flash API...');
  if (!config.gemini.apiKey) {
    console.warn('   ⚠ Sin GEMINI_API_KEY: el sistema operará en MODO RESPALDO (lectura_respaldo.json).');
  } else {
    try {
      const ai = new GoogleGenAI({ apiKey: config.gemini.apiKey });
      const inicio = Date.now();
      const ctrl = new AbortController();
      const tGemini = setTimeout(() => ctrl.abort(), 6000);
      let res;
      try {
        res = await ai.models.generateContent({
          model: config.gemini.model,
          contents: 'Responde únicamente con la palabra OK.',
          config: { abortSignal: ctrl.signal },
        });
      } finally {
        clearTimeout(tGemini);
      }
      const ms = Date.now() - inicio;
      const texto = (res.text ?? '').trim();
      console.log(`   ✓ Conexión con ${config.gemini.model}: EXITOSA.`);
      console.log(`     - Tiempo de respuesta: ${ms} ms`);
      console.log(`     - Respuesta recibida: "${texto}"`);
    } catch (err) {
      console.warn(`   ⚠ La llamada a Gemini API falló (${err.message}).`);
      console.warn('      El backend cuenta con respaldo automático, pero revisa tu API Key o la conexión a internet.');
      todoCorrecto = false;
    }
  }

  console.log('\n====================================================');
  if (todoCorrecto) {
    console.log('🚀 ¡Diagnóstico completado con ÉXITO! El entorno está listo.');
  } else {
    console.log('ℹ Diagnóstico completado. Revisa las advertencias anteriores.');
  }
  console.log('====================================================\n');
}

verificarTodo().catch(console.error);
