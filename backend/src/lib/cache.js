/**
 * Caché en memoria del servidor con vencimiento (sustituye a Redis en el prototipo).
 * Se pierde al reiniciar el servidor, y eso está bien: solo acelera respuestas repetidas.
 */
export class CacheMemoria {
  constructor({ ttlMs = 10 * 60 * 1000, maximo = 500 } = {}) {
    this.ttlMs = ttlMs;
    this.maximo = maximo;
    this.datos = new Map();
  }

  get(clave) {
    const entrada = this.datos.get(clave);
    if (!entrada) return undefined;
    if (Date.now() > entrada.vence) { this.datos.delete(clave); return undefined; }
    return entrada.valor;
  }

  set(clave, valor) {
    if (this.datos.size >= this.maximo) this.datos.delete(this.datos.keys().next().value);
    this.datos.set(clave, { valor, vence: Date.now() + this.ttlMs });
  }
}
