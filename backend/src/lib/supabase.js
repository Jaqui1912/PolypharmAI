import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

const opcionesSinSesion = { auth: { persistSession: false, autoRefreshToken: false } };

/**
 * Cliente que actúa COMO el paciente (con su token).
 * Así las políticas RLS de la base de datos garantizan que solo vea sus datos (RNF-09),
 * aunque el código tuviera un error en algún filtro.
 */
export function clienteDeUsuario(token) {
  return createClient(config.supabase.url, config.supabase.anonKey, {
    ...opcionesSinSesion,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/**
 * Cliente con la clave secreta: se salta RLS.
 * Uso solo para operaciones de administración (borrar la cuenta).
 */
let admin;
export function clienteAdmin() {
  admin ??= createClient(config.supabase.url, config.supabase.serviceRoleKey, opcionesSinSesion);
  return admin;
}

/** Cliente público, solo para validar tokens. */
let publico;
export function clientePublico() {
  publico ??= createClient(config.supabase.url, config.supabase.anonKey, opcionesSinSesion);
  return publico;
}
