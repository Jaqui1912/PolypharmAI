import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

// Variables falsas: estas pruebas no tocan Supabase ni Gemini
process.env.SUPABASE_URL ??= 'http://127.0.0.1:1';
process.env.SUPABASE_ANON_KEY ??= 'prueba';
process.env.GEMINI_API_KEY = '';

const { crearApp } = await import('../src/app.js');
const { leerReceta } = await import('../src/modules/ingesta/gemini.js');
const { generarResumenPdf } = await import('../src/modules/resumen/pdf.js');

let servidor, url;
before(async () => {
  servidor = crearApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  url = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

test('GET /api/salud responde sin sesión', async () => {
  const r = await fetch(`${url}/api/salud`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
});

test('los 16 endpoints exigen sesión (columna Auth)', async () => {
  const rutas = [
    ['POST', '/api/auth/registro'], ['GET', '/api/perfil'], ['PUT', '/api/perfil'],
    ['POST', '/api/recetas/leer'], ['POST', '/api/recetas/confirmar'], ['POST', '/api/recetas/descartar'], ['GET', '/api/catalogo/buscar?q=tempra'],
    ['GET', '/api/botiquin'], ['PATCH', '/api/botiquin/1'], ['DELETE', '/api/botiquin/1'],
    ['POST', '/api/conciliacion'], ['GET', '/api/recordatorios'], ['POST', '/api/recordatorios'],
    ['PATCH', '/api/recordatorios/1/tomado'], ['GET', '/api/resumen/pdf'], ['DELETE', '/api/cuenta'],
  ];
  for (const [method, ruta] of rutas) {
    const r = await fetch(url + ruta, { method });
    assert.equal(r.status, 401, `${method} ${ruta} debería pedir sesión`);
  }
});

test('RNF-06: sin Gemini disponible se usa la lectura de respaldo', async () => {
  const r = await leerReceta(Buffer.from('x'), 'image/jpeg');
  assert.equal(r.respaldo, true);
  assert.ok(r.medicamentos.length > 0);
});

test('RF-13: el resumen genera un PDF válido', async () => {
  const pdf = await generarResumenPdf({
    nombre: 'Paciente de prueba',
    condiciones: ['Diabetes tipo 2'],
    base: [{ nombre_leido: 'Glucophage', denominacion_generica: 'Metformina', concentracion: '850 mg', dosis: '1 tableta', frecuencia: 'cada 12 horas', verificado: true }],
    temporales: [{ nombre_leido: 'Altruline', verificado: false, fecha_fin: '2026-12-01' }],
  });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});
