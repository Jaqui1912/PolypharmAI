import multer from 'multer';
import { ErrorHttp } from '../lib/errores.js';

// Convierte cualquier error en una respuesta JSON clara.
// eslint-disable-next-line no-unused-vars
export function manejoErrores(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'La imagen pesa más de 8 MB.' : 'No se pudo recibir la imagen.';
    return res.status(400).json({ error: mensaje });
  }
  if (err instanceof ErrorHttp) {
    if (err.status >= 500) console.error(`[${req.method} ${req.path}]`, err.message, err.detalle ?? '');
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`[${req.method} ${req.path}]`, err);
  res.status(500).json({ error: 'Ocurrió un error inesperado. Intenta de nuevo.' });
}
