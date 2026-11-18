import 'dotenv/config';

// Lee las variables de entorno en un solo lugar 
export const config = {
  port: Number(process.env.PORT ?? 3000),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  supabase: {
    url: (process.env.SUPABASE_URL ?? '').replace(/\/rest\/v1\/?$/, ''),
    anonKey: process.env.SUPABASE_ANON_KEY ?? '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    bucket: 'recetas',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? '',
    model: process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite',
    timeoutMs: Number(process.env.GEMINI_TIMEOUT_MS ?? 8000),
  },
  avisoPrivacidadVersion: process.env.AVISO_PRIVACIDAD_VERSION ?? 'v1',
  // Limpieza de lecturas que nunca se confirmaron ni se descartaron 
  limpieza: {
    minutos: Number(process.env.LIMPIEZA_MINUTOS ?? 60),            // antigüedad a partir de la cual se borran
    cadaMinutos: Number(process.env.LIMPIEZA_CADA_MINUTOS ?? 15),   // cada cuánto corre el barrido
  },
};

// Avisa al arrancar si falta algo, en vez de fallar a mitad de una petición.
export function revisarConfiguracion() {
  const faltan = [];
  if (!config.supabase.url) faltan.push('SUPABASE_URL');
  if (!config.supabase.anonKey) faltan.push('SUPABASE_ANON_KEY');
  if (!config.supabase.serviceRoleKey) faltan.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!config.gemini.apiKey) faltan.push('GEMINI_API_KEY (se usará la lectura de respaldo)');
  return faltan;
}
