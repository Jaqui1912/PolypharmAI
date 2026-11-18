/** "Ácido  Acetilsalicílico®" -> "acido acetilsalicilico" */
export function normalizarTexto(texto = '') {
  return String(texto)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita acentos
    .toLowerCase()
    .replace(/[^a-z0-9/.\s]/g, ' ')  // quita símbolos (®, -, comas)
    .replace(/\s+/g, ' ')
    .trim();
}

/** "500mg", "500 MG", "0.5 g" -> "500 mg". Si hay dos componentes: "10 mg / 250 mg". */
export function normalizarConcentracion(texto = '') {
  const partes = normalizarTexto(texto).split('/').map((p) => p.trim()).filter(Boolean);
  return partes
    .map((p) => {
      const m = p.match(/(\d+(?:[.,]\d+)?)\s*(mg|g|mcg|ug|ml|ui)?/);
      if (!m) return p;
      let valor = Number(m[1].replace(',', '.'));
      let unidad = m[2] ?? 'mg';
      if (unidad === 'g') { valor *= 1000; unidad = 'mg'; }
      if (unidad === 'ug') unidad = 'mcg';
      return `${valor} ${unidad}`;
    })
    .join(' / ');
}

/** Similitud de 0 a 1 basada en la distancia de Levenshtein. */
export function similitud(a, b) {
  a = normalizarTexto(a); b = normalizarTexto(b);
  if (!a.length && !b.length) return 1;
  const filas = a.length + 1, cols = b.length + 1;
  let previa = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < filas; i++) {
    const actual = [i];
    for (let j = 1; j < cols; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      actual[j] = Math.min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + costo);
    }
    previa = actual;
  }
  return 1 - previa[cols - 1] / Math.max(a.length, b.length);
}
