import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

// Variables falsas: estas pruebas no tocan Supabase ni Gemini
process.env.SUPABASE_URL ??= 'http://127.0.0.1:1';
process.env.SUPABASE_ANON_KEY ??= 'prueba';
process.env.GEMINI_API_KEY = '';

const { rutasIngesta } = await import('../src/modules/ingesta/rutas.js');
const { manejoErrores } = await import('../src/middleware/manejoErrores.js');
const { limpiarLecturasAbandonadas } = await import('../src/modules/ingesta/limpieza.js');

const ID = '3f2b1c4e-8a7d-4e6f-9b1a-2c3d4e5f6a7b';
const RUTA = 'usuario-1/abc.jpg';

/** Cliente de Supabase falso que registra lo que se le pide. */
function dbFalsa({ lectura = null, errorBorrarImagen = null, errorInsertar = null } = {}) {
  const registro = { removidos: [], filasBorradas: [], subidas: [] };
  const db = {
    from() {
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: lectura, error: null }) }) }),
        delete: () => ({ eq: async (col, id) => { registro.filasBorradas.push(id); return { error: null }; } }),
        insert: () => ({
          select: () => ({
            single: async () => (errorInsertar
              ? { data: null, error: { message: errorInsertar } }
              : { data: { id: ID }, error: null }),
          }),
        }),
      };
    },
    storage: {
      from: () => ({
        upload: async (ruta) => { registro.subidas.push(ruta); return { error: null }; },
        remove: async (rutas) => {
          registro.removidos.push(...rutas);
          return { data: [], error: errorBorrarImagen ? { message: errorBorrarImagen } : null };
        },
        createSignedUrl: async () => ({ data: { signedUrl: 'https://firmada' } }),
      }),
    },
  };
  return { db, registro };
}

let servidor, url, dbActual;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.usuario = { id: 'usuario-1' }; req.db = dbActual; next(); });
  app.use('/api/recetas', rutasIngesta);
  app.use(manejoErrores);
  servidor = app.listen(0);
  await new Promise((r) => servidor.once('listening', r));
  url = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

const descartar = (cuerpo) =>
  fetch(`${url}/api/recetas/descartar`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });

test('descartar: borra la imagen y la lectura (RNF-01)', async () => {
  const { db, registro } = dbFalsa({ lectura: { id: ID, imagen_path: RUTA, confirmada: false } });
  dbActual = db;
  const r = await descartar({ lectura_id: ID });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { descartada: true });
  assert.deepEqual(registro.removidos, [RUTA]);
  assert.deepEqual(registro.filasBorradas, [ID]);
});

test('descartar: 400 si falta lectura_id o no es un UUID', async () => {
  dbActual = dbFalsa().db;
  assert.equal((await descartar({})).status, 400);
  assert.equal((await descartar({ lectura_id: 'no-es-uuid' })).status, 400);
});

test('descartar: 404 si la lectura no existe (o no es del paciente) y no borra nada', async () => {
  const { db, registro } = dbFalsa({ lectura: null });
  dbActual = db;
  assert.equal((await descartar({ lectura_id: ID })).status, 404);
  assert.deepEqual(registro.removidos, []);
  assert.deepEqual(registro.filasBorradas, []);
});

test('descartar: 409 si la receta ya se confirmó y no borra nada', async () => {
  const { db, registro } = dbFalsa({ lectura: { id: ID, imagen_path: null, confirmada: true } });
  dbActual = db;
  assert.equal((await descartar({ lectura_id: ID })).status, 409);
  assert.deepEqual(registro.filasBorradas, []);
});

test('descartar: si no se puede borrar la imagen, la lectura se conserva para reintentar', async () => {
  const { db, registro } = dbFalsa({
    lectura: { id: ID, imagen_path: RUTA, confirmada: false },
    errorBorrarImagen: 'storage caído',
  });
  dbActual = db;
  assert.equal((await descartar({ lectura_id: ID })).status, 500);
  assert.deepEqual(registro.filasBorradas, []);
});

test('leer: si falla al registrar la lectura, se borra la imagen que ya se había subido', async () => {
  const { db, registro } = dbFalsa({ errorInsertar: 'fallo al insertar' });
  dbActual = db;
  const formulario = new FormData();
  formulario.append('imagen', new Blob([Buffer.from('x')], { type: 'image/png' }), 'receta.png');
  const r = await fetch(`${url}/api/recetas/leer`, { method: 'POST', body: formulario });
  assert.equal(r.status, 500);
  assert.equal(registro.subidas.length, 1);
  assert.deepEqual(registro.removidos, registro.subidas); // la subida se deshizo
});

// ─── Limpieza automática ─────────────────────────────────────────────────────
function adminFalso({ filas = [], errorStorage = null } = {}) {
  const reg = { limite: null, removidos: [], borrados: [] };
  const cliente = {
    from: () => ({
      select: () => {
        const q = {
          eq: () => q,
          lt: (col, valor) => { reg.limite = valor; return q; },
          limit: async () => ({ data: filas, error: null }),
        };
        return q;
      },
      delete: () => ({ in: async (col, ids) => { reg.borrados.push(...ids); return { error: null }; } }),
    }),
    storage: {
      from: () => ({
        remove: async (rutas) => { reg.removidos.push(...rutas); return { data: [], error: errorStorage ? { message: errorStorage } : null }; },
      }),
    },
  };
  return { cliente, reg };
}

test('limpieza: borra imágenes y lecturas con más de N minutos sin confirmar', async () => {
  const ahora = Date.parse('2026-11-20T12:00:00Z');
  const { cliente, reg } = adminFalso({ filas: [{ id: 'a', imagen_path: 'u/a.jpg' }, { id: 'b', imagen_path: 'u/b.png' }] });
  const r = await limpiarLecturasAbandonadas({ cliente, minutos: 60, ahora });
  assert.deepEqual(r, { lecturas: 2, imagenes: 2 });
  assert.equal(reg.limite, '2026-11-20T11:00:00.000Z'); // 60 minutos antes
  assert.deepEqual(reg.removidos, ['u/a.jpg', 'u/b.png']);
  assert.deepEqual(reg.borrados, ['a', 'b']);
});

test('limpieza: sin pendientes no hace nada', async () => {
  const { cliente, reg } = adminFalso({ filas: [] });
  assert.deepEqual(await limpiarLecturasAbandonadas({ cliente }), { lecturas: 0, imagenes: 0 });
  assert.deepEqual(reg.removidos, []);
});

test('limpieza: si Storage falla no borra las filas (se reintenta en el siguiente barrido)', async () => {
  const { cliente, reg } = adminFalso({ filas: [{ id: 'a', imagen_path: 'u/a.jpg' }], errorStorage: 'caído' });
  await assert.rejects(() => limpiarLecturasAbandonadas({ cliente }), /No se pudieron borrar las imágenes/);
  assert.deepEqual(reg.borrados, []);
});
