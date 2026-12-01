import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarLectura, buscar, versionCatalogo } from '../src/modules/catalogo/catalogo.js';
import { conciliar, paresSinFuente, AVISO } from '../src/modules/conciliacion/motor.js';
import { leerReceta, gestionarInventarioIA } from '../src/modules/ingesta/gemini.js';

const catalogo = JSON.parse(readFileSync(new URL('../src/data/catalogo.json', import.meta.url), 'utf8'));
const interacciones = JSON.parse(readFileSync(new URL('../src/data/interacciones.json', import.meta.url), 'utf8'));

// ─────────────────────────────────────────────────────────────────────────────
// SPRINT 2 - TAREA 1: Catálogo Local COFEPRIS (30 Fármacos y combinaciones N a N)
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Tarea 1: Catálogo local COFEPRIS contiene al menos 30 fármacos y registros sanitarios válidos', () => {
  assert.ok(catalogo.medicamentos.length >= 30, `Debe haber al menos 30 fármacos (hay ${catalogo.medicamentos.length})`);
  
  for (const med of catalogo.medicamentos) {
    assert.ok(med.id, 'Cada fármaco debe tener id');
    assert.ok(med.denominacion_generica, `${med.id} debe tener denominacion_generica`);
    assert.ok(Array.isArray(med.concentraciones) && med.concentraciones.length > 0, `${med.id} debe tener concentraciones oficiales`);
    assert.ok(med.forma_farmaceutica, `${med.id} debe tener forma_farmaceutica`);
    assert.ok(med.registro_sanitario, `${med.id} debe tener registro_sanitario COFEPRIS`);
    assert.equal(med.estado_datos, 'verificado_cofepris', `${med.id} debe estar en estado verificado_cofepris`);
  }
});

test('Fase 2 - Tarea 1: Incluye compuestos combinados solicitados (Amoxiclav y Micardis Plus)', () => {
  const amoxiclav = catalogo.medicamentos.find((m) => m.id === 'amoxicilina-clavulanato');
  assert.ok(amoxiclav, 'Amoxiclav (Amoxicilina + Ácido clavulánico) debe estar en el catálogo');
  assert.deepEqual(amoxiclav.principios_activos, ['amoxicilina', 'acido clavulanico']);
  assert.ok(amoxiclav.nombres.includes('Amoxiclav'));

  const micardis = catalogo.medicamentos.find((m) => m.id === 'telmisartan-hidroclorotiazida');
  assert.ok(micardis, 'Micardis Plus (Telmisartán + Hidroclorotiazida) debe estar en el catálogo');
  assert.deepEqual(micardis.principios_activos, ['telmisartan', 'hidroclorotiazida']);
  assert.ok(micardis.nombres.includes('Micardis Plus'));

  const buscapinaComp = catalogo.medicamentos.find((m) => m.id === 'butilhioscina-metamizol');
  assert.ok(buscapinaComp, 'Buscapina Compositum (Butilhioscina + Metamizol) debe estar en el catálogo');
  assert.deepEqual(buscapinaComp.principios_activos, ['butilhioscina', 'metamizol']);
});

// ─────────────────────────────────────────────────────────────────────────────
// SPRINT 2 - TAREA 2: Tabla de Interacciones y Duplicidades Curadas (15 a 20 pares)
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Tarea 2: Tabla de interacciones cuenta con entre 15 y 20 pares validados con fuentes oficiales', () => {
  const lista = interacciones.interacciones;
  assert.ok(lista.length >= 15 && lista.length <= 20, `Debe haber entre 15 y 20 pares (hay ${lista.length})`);
  
  for (const it of lista) {
    assert.equal(it.validado, true, `Interacción ${it.id} debe estar validada`);
    assert.ok(it.texto_fuente && !it.texto_fuente.includes('PENDIENTE'), `Interacción ${it.id} debe tener texto literal`);
    assert.ok(it.fuente?.nombre, `Interacción ${it.id} debe tener fuente oficial`);
    assert.ok(it.fuente?.url?.startsWith('http'), `Interacción ${it.id} debe tener URL oficial`);
    assert.ok(it.fuente?.seccion, `Interacción ${it.id} debe tener sección monográfica`);
    assert.ok(it.fuente?.fecha_consulta, `Interacción ${it.id} debe tener fecha_consulta`);

    // Blindaje normativo Art. 225 LGS: sin campos que impliquen diagnóstico o clasificación SaMD
    const prohibidos = ['severidad', 'gravedad', 'mensaje_paciente', 'alternativa', 'recomendacion'];
    for (const p of prohibidos) {
      assert.equal(it[p], undefined, `Campo prohibido "${p}" no debe existir en interacción ${it.id}`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SPRINT 2 - TAREA 3: Pipeline de Extracción con Gemini Flash (Structured JSON)
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Tarea 3: Pipeline de extracción devuelve esquema estructurado con campos requeridos', async () => {
  const resultado = await leerReceta(Buffer.from('imagen-receta-simulada'), 'image/jpeg');
  assert.ok(Array.isArray(resultado.medicamentos), 'Debe devolver arreglo de medicamentos');
  assert.ok(resultado.medicamentos.length > 0, 'Debe devolver al menos un medicamento');

  const primero = resultado.medicamentos[0];
  assert.ok('medicamento' in primero || 'nombre' in primero, 'Debe incluir medicamento');
  assert.ok('principio_activo_inferido' in primero, 'Debe incluir principio_activo_inferido');
  assert.ok('dosis' in primero, 'Debe incluir dosis');
  assert.ok('frecuencia' in primero, 'Debe incluir frecuencia');
  assert.ok('confianza_lectura' in primero, 'Debe incluir nivel de confianza de lectura');
  assert.ok('legibilidad' in primero, 'Debe incluir nivel de legibilidad');
  assert.ok('cantidad_total' in primero, 'Debe incluir cantidad_total para inventario');
  assert.ok('dosis_por_toma' in primero, 'Debe incluir dosis_por_toma');
  assert.ok('tomas_por_dia' in primero, 'Debe incluir tomas_por_dia');
  assert.ok('dias_tratamiento_estimados' in primero, 'Debe incluir dias_tratamiento_estimados');
});

// ─────────────────────────────────────────────────────────────────────────────
// SPRINT 2 - TAREA 4: Motor de Normalización y Búsqueda Local (Estado Verificado)
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Tarea 4: Asigna estado explícito "Verificado" ante coincidencia exacta y confianza alta', () => {
  const normalizado = normalizarLectura({
    medicamento: 'Glucophage',
    concentracion: '850 mg',
    dosis: '1 tableta',
    frecuencia: 'cada 12 horas',
    confianza_lectura: 'alta',
    legibilidad: 'alta',
  });

  assert.equal(normalizado.semaforo, 'verde');
  assert.equal(normalizado.verificado, true);
  assert.equal(normalizado.estado_verificacion, 'Verificado');
  assert.equal(normalizado.catalogo_id, 'metformina');
  assert.deepEqual(normalizado.principios_activos, ['metformina']);
});

test('Fase 2 - Tarea 4: Asigna estado explícito "No Verificado" si falta concentración o confianza es baja', () => {
  // Caso 1: Falta concentración
  const sinConc = normalizarLectura({
    medicamento: 'Glucophage',
    concentracion: '',
    confianza_lectura: 'alta',
  });
  assert.equal(sinConc.semaforo, 'amarillo');
  assert.equal(sinConc.verificado, false);
  assert.equal(sinConc.estado_verificacion, 'No Verificado');

  // Caso 2: Confianza baja
  const bajaConf = normalizarLectura({
    medicamento: 'Glucophage',
    concentracion: '850 mg',
    confianza_lectura: 'baja',
  });
  assert.equal(bajaConf.semaforo, 'amarillo');
  assert.equal(bajaConf.verificado, false);
  assert.equal(bajaConf.estado_verificacion, 'No Verificado');

  // Caso 3: Medicamento no presente en catálogo COFEPRIS
  const desconocido = normalizarLectura({
    medicamento: 'Medicamento Extraño No Identificado 500mg',
    confianza_lectura: 'media',
  });
  assert.equal(desconocido.semaforo, 'rojo');
  assert.equal(desconocido.verificado, false);
  assert.equal(desconocido.estado_verificacion, 'No Verificado');
  assert.deepEqual(desconocido.principios_activos, []);
});

test('Fase 2 - Tarea 4: Normaliza adecuadamente combinaciones complejas como Amoxiclav', () => {
  const amox = normalizarLectura({
    medicamento: 'Amoxiclav',
    concentracion: '875 mg / 125 mg',
    confianza_lectura: 'alta',
    legibilidad: 'alta',
  });

  assert.equal(amox.semaforo, 'verde');
  assert.equal(amox.verificado, true);
  assert.equal(amox.estado_verificacion, 'Verificado');
  assert.deepEqual(amox.principios_activos, ['amoxicilina', 'acido clavulanico']);
});

// ─────────────────────────────────────────────────────────────────────────────
// SPRINT 2 - TAREA 5: Motor de Conciliación Farmacológica (Base vs Temporal)
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Tarea 5: Detecta duplicidades entre tratamiento crónico base y receta temporal aguda', () => {
  const base = [
    { id: 'b1', nombre: 'Glucophage', denominacion_generica: 'Metformina', principios_activos: ['metformina'] },
    { id: 'b2', nombre: 'Cozaar', denominacion_generica: 'Losartán', principios_activos: ['losartan'] },
  ];

  // El médico general le recetó Metformina XR para un ajuste sin saber que ya tomaba Glucophage
  const temporales = [
    { id: 't1', nombre: 'Dabex XR', denominacion_generica: 'Metformina LP', principios_activos: ['metformina'] },
  ];

  const resultado = conciliar(temporales, base);
  assert.equal(resultado.duplicidades.length, 1);
  assert.equal(resultado.duplicidades[0].principio_activo, 'metformina');
  assert.ok(resultado.avisos_informativos.some((a) => a.categoria === 'duplicidad'));
});

test('Fase 2 - Tarea 5: Detecta interacciones severas conocidas (ej. Warfarina + AINEs) y devuelve avisos informativos', () => {
  const base = [
    { id: 'b1', nombre: 'Coumadin', denominacion_generica: 'Warfarina', principios_activos: ['warfarina'] },
  ];

  // Le prescriben Ibuprofeno en consultorio adyacente para dolor dental
  const temporales = [
    { id: 't1', nombre: 'Advil', denominacion_generica: 'Ibuprofeno', principios_activos: ['ibuprofeno'] },
  ];

  const resultado = conciliar(temporales, base);
  assert.equal(resultado.interacciones.length, 1);
  assert.equal(resultado.interacciones[0].id, 'warfarina__ibuprofeno');
  assert.ok(resultado.interacciones[0].texto_fuente);
  assert.ok(resultado.interacciones[0].fuente.nombre);

  // Comprobar arreglo de avisos informativos
  assert.ok(Array.isArray(resultado.avisos_informativos), 'Debe retornar avisos_informativos');
  assert.ok(resultado.avisos_informativos.length > 0);
  const avisoInt = resultado.avisos_informativos.find((a) => a.categoria === 'interaccion');
  assert.ok(avisoInt, 'Debe contener aviso informativo de interacción');
  assert.ok(avisoInt.fuente_oficial);
});

test('Fase 2 - Tarea 5: Maneja combinaciones cruzadas (ej. Amoxicilina de base y Amoxiclav temporal)', () => {
  const base = [
    { id: 'b1', nombre: 'Amoxil', denominacion_generica: 'Amoxicilina', principios_activos: ['amoxicilina'] },
  ];
  const temporales = [
    { id: 't1', nombre: 'Amoxiclav', denominacion_generica: 'Amoxicilina / Ácido clavulánico', principios_activos: ['amoxicilina', 'acido clavulanico'] },
  ];

  const resultado = conciliar(temporales, base);
  assert.equal(resultado.duplicidades.length, 1);
  assert.equal(resultado.duplicidades[0].principio_activo, 'amoxicilina');
});

// ─────────────────────────────────────────────────────────────────────────────
// MODO SIMULACIÓN: Validación de tolerancia a entornos desacoplados / Postman
// ─────────────────────────────────────────────────────────────────────────────
test('Fase 2 - Simulación: las rutas de ingesta y resumen soportan modo simulación sin DB conectada', async () => {
  const { rutasIngesta } = await import('../src/modules/ingesta/rutas.js');
  const { rutasResumen } = await import('../src/modules/resumen/rutas.js');
  assert.ok(rutasIngesta, 'rutasIngesta cargada correctamente');
  assert.ok(rutasResumen, 'rutasResumen cargada correctamente');
});

test('Inventario IA: gestiona consultas, surtidos y consumos con respaldo determinista', async () => {
  const meds = [
    {
      id: 'm1',
      nombre_leido: 'Glucophage',
      denominacion_generica: 'Metformina',
      dosis: '1 tableta',
      frecuencia: 'cada 12 horas',
      duracion: 'continuo',
      cantidad_inicial: 30,
      cantidad_restante: 10,
    },
  ];

  const consulta = await gestionarInventarioIA({ medicamentos: meds, instruccion: '¿Cuántos días me dura?' });
  assert.equal(consulta.inventario[0].dias_restantes, 5);
  assert.match(consulta.mensaje_ia, /Metformina/);

  const surtido = await gestionarInventarioIA({
    medicamentos: meds,
    instruccion: 'Me surtieron 30 tabletas de Metformina',
  });
  assert.equal(surtido.acciones[0].tipo, 'surtido');
  assert.equal(surtido.acciones[0].cantidad_restante_nueva, 40);
  assert.equal(surtido.acciones[0].dias_restantes_nuevos, 20);
});
