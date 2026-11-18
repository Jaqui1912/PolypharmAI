/**
 * Valida catalogo.json e interacciones.json antes de subirlos al repositorio.
 * Uso (desde backend/):  npm run validar:datos
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizarTexto } from '../src/lib/texto.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/data');
const leer = (nombre) => JSON.parse(readFileSync(join(dir, nombre), 'utf8'));

const errores = [];
const avisos = [];
const texto = (v) => typeof v === 'string' && v.trim().length > 0;

// ─── Catálogo ────────────────────────────────────────────────────────────────
const { medicamentos } = leer('catalogo.json');
const ids = new Set();
const principios = new Set();
let sinConcentracion = 0, sinRegistro = 0, sinForma = 0;

if (!Array.isArray(medicamentos)) errores.push('catalogo.json: "medicamentos" debe ser un arreglo.');

for (const m of Array.isArray(medicamentos) ? medicamentos : []) {
  const ref = m?.id ?? '(sin id)';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m?.id ?? '')) errores.push(`${ref}: el id debe ir en minúsculas, sin acentos y con guiones.`);
  if (ids.has(m.id)) errores.push(`${ref}: id repetido.`);
  ids.add(m.id);
  if (!texto(m.denominacion_generica)) errores.push(`${ref}: falta denominacion_generica.`);
  if (!Array.isArray(m.principios_activos) || !m.principios_activos.length) {
    errores.push(`${ref}: principios_activos necesita al menos uno.`);
  } else m.principios_activos.forEach((p) => principios.add(normalizarTexto(p)));
  if (!Array.isArray(m.nombres) || !m.nombres.length || m.nombres.some((n) => !texto(n))) {
    errores.push(`${ref}: nombres debe tener al menos un nombre no vacío.`);
  }
  if (!['inmediata', 'prolongada'].includes(m.liberacion)) errores.push(`${ref}: liberacion debe ser "inmediata" o "prolongada".`);
  if (!Array.isArray(m.concentraciones)) errores.push(`${ref}: concentraciones debe ser un arreglo (puede ir vacío).`);
  else if (!m.concentraciones.length) sinConcentracion++;
  if (m.registro_sanitario == null) sinRegistro++;
  if (m.forma_farmaceutica == null) sinForma++;
  if (m.registro_sanitario != null && m.estado_datos === 'pendiente_cofepris') {
    avisos.push(`${ref}: ya tiene registro sanitario pero sigue en "pendiente_cofepris".`);
  }
}

// Un registro sanitario no puede repetirse entre medicamentos con principios activos distintos
const porRegistro = new Map();
for (const m of Array.isArray(medicamentos) ? medicamentos : []) {
  if (!m.registro_sanitario) continue;
  const clave = (m.principios_activos ?? []).map(normalizarTexto).sort().join('+');
  if (porRegistro.has(m.registro_sanitario) && porRegistro.get(m.registro_sanitario) !== clave) {
    errores.push(`El registro ${m.registro_sanitario} aparece en medicamentos con principios activos distintos.`);
  }
  porRegistro.set(m.registro_sanitario, clave);
}

// Un nombre (marca) no debe estar en dos registros con la misma liberación: sería ambiguo
const nombreUsado = new Map();
for (const m of Array.isArray(medicamentos) ? medicamentos : []) {
  for (const n of m.nombres ?? []) {
    const clave = `${normalizarTexto(n)}|${m.liberacion}`;
    if (nombreUsado.has(clave) && nombreUsado.get(clave) !== m.id) {
      avisos.push(`El nombre "${n}" está en "${nombreUsado.get(clave)}" y en "${m.id}" (puede dar coincidencias ambiguas).`);
    }
    nombreUsado.set(clave, m.id);
  }
}

// ─── Interacciones ───────────────────────────────────────────────────────────
const { interacciones } = leer('interacciones.json');
const idsInt = new Set();
const pares = new Set();
const PROHIBIDOS = ['severidad', 'gravedad', 'mensaje_paciente', 'alternativa', 'recomendacion'];
let validadas = 0;

if (!Array.isArray(interacciones)) errores.push('interacciones.json: "interacciones" debe ser un arreglo.');

for (const it of Array.isArray(interacciones) ? interacciones : []) {
  const ref = it?.id ?? '(sin id)';
  if (!texto(it.id)) errores.push(`${ref}: falta id.`);
  if (idsInt.has(it.id)) errores.push(`${ref}: id repetido.`);
  idsInt.add(it.id);

  if (!Array.isArray(it.principios) || it.principios.length !== 2) {
    errores.push(`${ref}: "principios" debe tener exactamente 2 principios activos.`);
  } else {
    const [a, b] = it.principios.map(normalizarTexto);
    for (const p of [a, b]) if (!principios.has(p)) errores.push(`${ref}: "${p}" no es un principio activo del catálogo.`);
    if (a === b) errores.push(`${ref}: los dos principios son iguales (eso es una duplicidad, no una interacción).`);
    const clave = [a, b].sort().join('|');
    if (pares.has(clave)) errores.push(`${ref}: el par ${clave} ya está registrado.`);
    pares.add(clave);
  }

  const f = it.fuente ?? {};
  if (!texto(f.nombre)) errores.push(`${ref}: fuente.nombre es obligatorio (RNF-04).`);
  if (!/^https?:\/\//.test(f.url ?? '')) errores.push(`${ref}: fuente.url debe ser un enlace http(s) (RNF-04).`);
  for (const campo of PROHIBIDOS) {
    if (campo in it) errores.push(`${ref}: el campo "${campo}" no está permitido (RNF-03: sin severidad propia ni recomendaciones).`);
  }

  if (it.validado === true) {
    validadas++;
    if (!texto(it.texto_fuente) || /^PENDIENTE/i.test(it.texto_fuente)) errores.push(`${ref}: validado=true pero falta el texto_fuente literal.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha_consulta ?? '')) errores.push(`${ref}: validado=true exige fuente.fecha_consulta (AAAA-MM-DD).`);
    if (!texto(f.seccion)) errores.push(`${ref}: validado=true exige fuente.seccion (sección del documento donde está el texto).`);
  } else if (it.validado !== false) {
    errores.push(`${ref}: "validado" debe ser true o false.`);
  }
}

// ─── Resultado ───────────────────────────────────────────────────────────────
const total = Array.isArray(interacciones) ? interacciones.length : 0;
console.log(`Catálogo: ${medicamentos.length} registros, ${principios.size} principios activos.`);
console.log(`Interacciones: ${total} (${validadas} validadas, ${total - validadas} pendientes). Meta: 15 a 20 validadas.`);

const falta = [];
if (sinConcentracion) falta.push(`${sinConcentracion} registros sin concentraciones (sin ellas nada puede salir en verde)`);
if (sinRegistro) falta.push(`${sinRegistro} sin registro sanitario`);
if (sinForma) falta.push(`${sinForma} sin forma farmacéutica`);
if (falta.length) console.log(`\nFalta completar en el catálogo: ${falta.join('; ')}.`);
if (validadas < 15) console.log(`Faltan ${15 - validadas} interacciones validadas para llegar a la meta mínima.`);
if (total > 20) avisos.push(`Hay ${total} interacciones; la meta es de 15 a 20.`);

if (avisos.length) console.log(`\nAvisos:\n- ${avisos.join('\n- ')}`);
if (errores.length) {
  console.error(`\nErrores (${errores.length}):\n- ${errores.join('\n- ')}`);
  process.exit(1);
}
console.log('\nEstructura válida.');
