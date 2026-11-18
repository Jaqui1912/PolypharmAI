import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conciliar, paresSinFuente, AVISO } from '../src/modules/conciliacion/motor.js';

const med = (id, generico, principios) => ({ id, denominacion_generica: generico, principios_activos: principios });

const base = [
  med('b1', 'Metamizol sódico', ['metamizol']),
  med('b2', 'Warfarina sódica', ['warfarina']),
  med('b3', 'Metformina', ['metformina']),
];

test('detecta duplicidad de principio activo en una combinación', () => {
  const temp = [med('t1', 'Butilhioscina con metamizol sódico', ['butilhioscina', 'metamizol'])];
  const r = conciliar(temp, base);
  assert.equal(r.duplicidades.length, 1);
  assert.equal(r.duplicidades[0].principio_activo, 'metamizol');
});

test('detecta interacción de la tabla curada y muestra su fuente', () => {
  const temp = [med('t1', 'Naproxeno sódico', ['naproxeno'])];
  const r = conciliar(temp, base);
  assert.equal(r.interacciones.length, 1);
  assert.equal(r.interacciones[0].id, 'warfarina__naproxeno');
  assert.ok(r.interacciones[0].fuente.nombre);
});

test('reconoce la interacción aunque cambien acentos o el orden', () => {
  const r = conciliar([med('t1', 'Aspirina', ['Acido acetilsalicilico'])], [med('b1', 'Warfarina', ['warfarina'])]);
  assert.equal(r.interacciones.length, 1);
});

test('también cruza temporales entre sí', () => {
  const r = conciliar([med('t1', 'Ketorolaco', ['ketorolaco']), med('t2', 'Ketorolaco', ['ketorolaco'])], []);
  assert.equal(r.duplicidades.length, 1);
});

test('sin hallazgos devuelve listas vacías y siempre el aviso (RNF-03)', () => {
  const r = conciliar([med('t1', 'Amlodipino', ['amlodipino'])], base);
  assert.deepEqual(r.duplicidades, []);
  assert.deepEqual(r.interacciones, []);
  assert.equal(r.aviso, AVISO);
});

test('los medicamentos no verificados se reportan aparte', () => {
  const r = conciliar([{ id: 't1', nombre_leido: 'Altruline', principios_activos: [] }], base);
  assert.equal(r.sin_verificar.length, 1);
});

test('RNF-04: todos los pares de la tabla curada tienen fuente', () => {
  assert.deepEqual(paresSinFuente(), []);
});

test('rendimiento: 30 temporales contra 30 base en menos de 2 s (RNF-05)', () => {
  const muchos = (p) => Array.from({ length: 30 }, (_, i) => med(`${p}${i}`, 'x', ['warfarina', 'metamizol']));
  const inicio = performance.now();
  conciliar(muchos('t'), muchos('b'));
  assert.ok(performance.now() - inicio < 2000);
});
