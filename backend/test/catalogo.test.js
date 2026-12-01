import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarLectura, buscar } from '../src/modules/catalogo/catalogo.js';
import { normalizarConcentracion, normalizarTexto } from '../src/lib/texto.js';

// Estas pruebas no dependen de que el catálogo esté completo: las que necesitan
// concentraciones se omiten hasta que alguien las llene (ver "Falta completar" en los avisos de npm run validar:datos).
const { medicamentos } = JSON.parse(readFileSync(new URL('../src/data/catalogo.json', import.meta.url), 'utf8'));
const conConcentracion = medicamentos.find((m) => m.concentraciones?.length);

test('normaliza texto y concentraciones', () => {
  assert.equal(normalizarTexto('Ácido  Acetilsalicílico®'), 'acido acetilsalicilico');
  assert.equal(normalizarConcentracion('500MG'), '500 mg');
  assert.equal(normalizarConcentracion('0.5 g'), '500 mg');
  assert.equal(normalizarConcentracion('10mg/250 mg'), '10 mg / 250 mg');
});

test(
  'verde: marca y concentración exactas (con el primer registro que tenga concentraciones)',
  { skip: conConcentracion ? false : 'Pendiente: el catálogo aún no tiene concentraciones' },
  () => {
    const r = normalizarLectura({
      nombre: `${conConcentracion.nombres[0]} ${conConcentracion.concentraciones[0]}`,
      concentracion: conConcentracion.concentraciones[0],
      legibilidad: 'alta',
    });
    assert.equal(r.semaforo, 'verde');
    assert.equal(r.verificado, true);
    assert.deepEqual(r.principios_activos, conConcentracion.principios_activos);
  },
);

test('elige la presentación de liberación prolongada si el nombre lo dice', () => {
  const r = normalizarLectura({ nombre: 'Glucophage XR', concentracion: '', legibilidad: 'alta' });
  assert.equal(r.catalogo_id, 'metformina-lp');
  assert.equal(r.liberacion, 'prolongada');
});

test('amarillo: nombre exacto sin concentración', () => {
  const r = normalizarLectura({ nombre: 'Losartán', concentracion: '', legibilidad: 'alta' });
  assert.equal(r.semaforo, 'amarillo');
  assert.equal(r.verificado, false);
});

test('amarillo: receta poco legible aunque coincida todo', () => {
  const r = normalizarLectura({ nombre: 'Norvas', concentracion: '5 mg', legibilidad: 'baja' });
  assert.equal(r.semaforo, 'amarillo');
});

test('amarillo: nombre parecido (error de escritura)', () => {
  const r = normalizarLectura({ nombre: 'Glucofage', concentracion: '850 mg', legibilidad: 'media' });
  assert.equal(r.semaforo, 'amarillo');
  assert.equal(r.catalogo_id, 'metformina');
});

test('rojo: medicamento que no está en el catálogo', () => {
  const r = normalizarLectura({ nombre: 'Zyrtec', concentracion: '10 mg', legibilidad: 'alta' });
  assert.equal(r.semaforo, 'rojo');
  assert.equal(r.verificado, false);
  assert.deepEqual(r.principios_activos, []);
});

test('una coincidencia aproximada nunca es verde (lección de la prueba con RxNorm)', () => {
  // RxNorm devolvía "Saxon blue" para "Daxon". Aquí un nombre parecido solo puede ser amarillo, nunca verde.
  const r = normalizarLectura({ nombre: 'Saxon', concentracion: '500 mg', legibilidad: 'alta' });
  assert.notEqual(r.semaforo, 'verde');
  assert.equal(r.verificado, false);
});

test('combinaciones: Buscapina Compositum no se confunde con Buscapina', () => {
  const comp = normalizarLectura({ nombre: 'Buscapina Compositum N', concentracion: '10 mg / 250 mg' });
  assert.equal(comp.catalogo_id, 'butilhioscina-metamizol');
  assert.deepEqual(comp.principios_activos, ['butilhioscina', 'metamizol']);
  const simple = normalizarLectura({ nombre: 'Buscapina', concentracion: '10 mg' });
  assert.equal(simple.catalogo_id, 'butilhioscina');
});

test('combinaciones fuera de catálogo no se confunden con otra combinación que comparte un componente', () => {
  const r = normalizarLectura({
    nombre: 'azilsartán / hidroclorotiazida 40 mg + 12.5 mg',
    concentracion: '40 mg / 12.5 mg',
    legibilidad: 'alta',
  });
  assert.equal(r.semaforo, 'rojo');
  assert.equal(r.verificado, false);
  assert.equal(r.catalogo_id, null);
  assert.equal(r.denominacion_generica, null);
  assert.deepEqual(r.principios_activos, []);
});

test('búsqueda manual en el catálogo', () => {
  const r = buscar('metamizol');
  assert.ok(r.some((m) => m.catalogo_id === 'metamizol'));
  assert.ok(r.some((m) => m.catalogo_id === 'butilhioscina-metamizol'));
  assert.deepEqual(buscar('x'), []);
});

test('los medicamentos de riesgo de la investigación están en el catálogo (no salen en rojo)', () => {
  // Altruline, Neo-Melubrina, Buscapina, Flanax, Dolac y Daxon son los casos que RxNorm/OpenFDA no resolvían bien.
  for (const nombre of ['Altruline', 'Neo-Melubrina', 'Buscapina', 'Flanax', 'Dolac', 'Daxon']) {
    const r = normalizarLectura({ nombre, concentracion: '', legibilidad: 'alta' });
    assert.notEqual(r.semaforo, 'rojo', `${nombre} debería estar en el catálogo`);
  }
});

test('el catálogo conserva los 27 principios activos de la investigación', () => {
  const esperados = [
    'acido acetilsalicilico', 'paracetamol', 'metformina', 'losartan', 'amlodipino', 'atorvastatina', 'enalapril',
    'captopril', 'glibenclamida', 'levotiroxina', 'clopidogrel', 'warfarina', 'bezafibrato', 'sertralina', 'omeprazol',
    'metamizol', 'butilhioscina', 'clonixinato de lisina', 'naproxeno', 'ibuprofeno', 'ketorolaco', 'diclofenaco',
    'ciprofloxacino', 'amoxicilina', 'nitazoxanida', 'salbutamol', 'insulina glargina',
  ];
  const presentes = new Set(medicamentos.flatMap((m) => m.principios_activos.map(normalizarTexto)));
  const faltan = esperados.filter((p) => !presentes.has(p));
  assert.deepEqual(faltan, []);
});
