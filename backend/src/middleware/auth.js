import { clientePublico, clienteDeUsuario } from '../lib/supabase.js';

/**
 * Exige un token de Supabase Auth en el encabezado "Authorization: Bearer <token>".
 * Si es válido, agrega a la petición:
 *   req.usuario -> { id, email }
 *   req.db      -> cliente de Supabase que actúa como ese paciente (RLS activo)
 */
export async function requiereSesion(req, res, next) {
  const encabezado = req.headers.authorization ?? '';
  const token = encabezado.startsWith('Bearer ') ? encabezado.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Inicia sesión para continuar.' });

  // Modo simulación y pruebas de API (Postman / desarrollo sin login previo)
  if (token === 'simulacion' || token === 'demo') {
    req.usuario = { id: '00000000-0000-0000-0000-000000000000', email: 'demo@polypharmai.local' };
    req.token = token;
    req.db = null;
    return next();
  }

  const { data, error } = await clientePublico().auth.getUser(token);
  if (error || !data?.user) return res.status(401).json({ error: 'Tu sesión expiró. Vuelve a iniciar sesión.' });

  req.usuario = { id: data.user.id, email: data.user.email };
  req.token = token;
  req.db = clienteDeUsuario(token);
  next();
}
