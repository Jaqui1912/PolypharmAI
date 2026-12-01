import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsearDosisPorToma,
  parsearTomasPorDia,
  parsearDiasDuracion,
  calcularHorariosSugeridos,
  calcularMetricasInventario,
  resumirInventarioParaIA,
} from '../src/modules/botiquin/inventario.js';
import { gestionarInventarioIA } from '../src/modules/ingesta/gemini.js';

test('parsea dosis por toma en texto español', () => {
  assert.equal(parsearDosisPorToma('1 tableta'), 1);
  assert.equal(parsearDosisPorToma('2 cápsulas'), 2);
  assert.equal(parsearDosisPorToma('1/2 tableta'), 0.5);
  assert.equal(parsearDosisPorToma('media tableta'), 0.5);
});

test('parsea tomas por día a partir de la frecuencia', () => {
  assert.equal(parsearTomasPorDia('cada 8 horas'), 3);
  assert.equal(parsearTomasPorDia('cada 12 horas'), 2);
  assert.equal(parsearTomasPorDia('cada 24 horas'), 1);
  assert.equal(parsearTomasPorDia('antes de dormir'), 1);
  assert.equal(parsearTomasPorDia('2 veces al día'), 2);
  assert.equal(parsearTomasPorDia('por razón necesaria'), 0);
});

test('parsea duración en días', () => {
  assert.equal(parsearDiasDuracion('por 7 días'), 7);
  assert.equal(parsearDiasDuracion('2 semanas'), 14);
  assert.equal(parsearDiasDuracion('1 mes'), 30);
  assert.equal(parsearDiasDuracion('tratamiento continuo'), null);
});

test('calcula consumo diario, dosis restantes y días de tratamiento', () => {
  const m = calcularMetricasInventario({
    forma_farmaceutica: 'Tabletas',
    dosis: '1 tableta',
    frecuencia: 'cada 12 horas',
    duracion: 'por 10 días',
    cantidad_inicial: 30,
    cantidad_restante: 24,
  });

  assert.equal(m.unidad_inventario, 'tabletas');
  assert.equal(m.dosis_por_toma, 1);
  assert.equal(m.tomas_por_dia, 2);
  assert.equal(m.consumo_diario, 2);
  assert.equal(m.dosis_iniciales, 30);
  assert.equal(m.dosis_restantes, 24);
  assert.equal(m.dias_tratamiento_total, 15);
  assert.equal(m.dias_restantes, 12);
  assert.equal(m.alcanza_para_tratamiento, true);
  assert.equal(m.unidades_faltantes, 0);
  assert.equal(m.estado_inventario, 'disponible');
});

test('detecta cuando las unidades entregadas no cubren los días prescritos y marca por_terminarse o agotado', () => {
  const corto = calcularMetricasInventario({
    forma_farmaceutica: 'Tabletas',
    dosis: '1 tableta',
    frecuencia: 'cada 8 horas',
    duracion: '7 días',
    cantidad_inicial: 15,
    cantidad_restante: 6,
  });
  assert.equal(corto.consumo_diario, 3);
  assert.equal(corto.unidades_necesarias_tratamiento, 21);
  assert.equal(corto.alcanza_para_tratamiento, false);
  assert.equal(corto.unidades_faltantes, 6);
  assert.equal(corto.dias_restantes, 2);
  assert.equal(corto.estado_inventario, 'por_terminarse');

  const agotado = calcularMetricasInventario({
    dosis: '1 tableta',
    frecuencia: 'cada 24 horas',
    cantidad_inicial: 30,
    cantidad_restante: 0,
  });
  assert.equal(agotado.dias_restantes, 0);
  assert.equal(agotado.estado_inventario, 'agotado');
});

test('resumirInventarioParaIA genera vista estructurada uniforme', () => {
  const resumen = resumirInventarioParaIA([
    {
      id: 'm1',
      nombre_leido: 'Glucophage',
      denominacion_generica: 'Metformina',
      dosis: '1 tableta',
      frecuencia: 'cada 12 horas',
      cantidad_inicial: 30,
      cantidad_restante: 10,
    },
  ]);

  assert.equal(resumen.length, 1);
  assert.equal(resumen[0].nombre, 'Metformina');
  assert.equal(resumen[0].dias_restantes, 5);
  assert.equal(resumen[0].dosis_restantes, 10);
});

test('calcularHorariosSugeridos genera horarios automáticos según frecuencia', () => {
  assert.deepEqual(calcularHorariosSugeridos({ tomas_por_dia: 3, hora_inicio: '08:00' }), ['08:00', '16:00', '00:00']);
  assert.deepEqual(calcularHorariosSugeridos({ tomas_por_dia: 2, hora_inicio: '07:30' }), ['07:30', '19:30']);
  assert.deepEqual(calcularHorariosSugeridos({ frecuencia: 'antes de dormir' }), ['22:00']);
  assert.deepEqual(calcularHorariosSugeridos({ frecuencia: 'por razón necesaria' }), []);
});

test('respaldo de IA multiplica "1 caja de 12 tabletas" correctamente', async () => {
  const res = await gestionarInventarioIA({
    medicamentos: [
      {
        id: 't1',
        nombre_leido: 'Advil',
        denominacion_generica: 'Ibuprofeno',
        dosis: '1 tableta',
        frecuencia: 'cada 8 horas',
        cantidad_inicial: 12,
        cantidad_restante: 12,
      },
    ],
    instruccion: 'Compré 1 caja de 12 tabletas de Ibuprofeno',
  });
  const acc = res.acciones.find((a) => a.tipo === 'surtido');
  assert.ok(acc, 'Debe registrar el surtido');
  assert.equal(acc.cantidad_agregada, 12);
  assert.equal(acc.cantidad_restante_nueva, 24);
});
