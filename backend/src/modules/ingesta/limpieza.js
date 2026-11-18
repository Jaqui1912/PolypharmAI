import { clienteAdmin } from '../../lib/supabase.js';
import { config } from '../../config.js';

/**
 * RNF-01: borra las lecturas que se quedaron a medias (el paciente cerró la pestaña o perdió la
 * conexión antes de confirmar o cancelar) junto con su imagen en Storage.
 *
 * Primero se borran los archivos y solo después las filas: si Storage falla, las filas se conservan
 * y el siguiente barrido lo reintenta (si se borraran primero, la imagen quedaría huérfana).
 * Usa el cliente admin porque corre sin sesión de paciente.
 */
export async function limpiarLecturasAbandonadas({
  minutos = config.limpieza.minutos,
  cliente = clienteAdmin(),
  ahora = Date.now(),
  maximo = 200,
} = {}) {
  const limite = new Date(ahora - minutos * 60_000).toISOString();

  const { data: filas, error } = await cliente
    .from('lecturas')
    .select('id, imagen_path')
    .eq('confirmada', false)
    .lt('created_at', limite)
    .limit(maximo);
  if (error) throw new Error(`No se pudieron consultar las lecturas abandonadas: ${error.message}`);
  if (!filas?.length) return { lecturas: 0, imagenes: 0 };

  const rutas = filas.map((f) => f.imagen_path).filter(Boolean);
  if (rutas.length) {
    const borrado = await cliente.storage.from(config.supabase.bucket).remove(rutas);
    if (borrado.error) throw new Error(`No se pudieron borrar las imágenes: ${borrado.error.message}`);
  }

  const { error: errorFilas } = await cliente.from('lecturas').delete().in('id', filas.map((f) => f.id));
  if (errorFilas) throw new Error(`No se pudieron borrar las lecturas: ${errorFilas.message}`);

  return { lecturas: filas.length, imagenes: rutas.length };
}
