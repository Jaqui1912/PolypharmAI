/** Error con código HTTP y mensaje en lenguaje llano para el usuario. */
export class ErrorHttp extends Error {
  constructor(status, mensaje, detalle) {
    super(mensaje);
    this.status = status;
    this.detalle = detalle;
  }
}

/** Lanza ErrorHttp si Supabase devolvió un error. Devuelve los datos si todo salió bien. */
export function revisar({ data, error }, mensaje = 'Error en la base de datos') {
  if (error) throw new ErrorHttp(500, mensaje, error.message);
  return data;
}
