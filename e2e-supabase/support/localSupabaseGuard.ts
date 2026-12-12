// Guardia de la suite E2E: solo corre contra un Supabase local (supabase start).
// Así la suite nunca crea ni borra cuentas en staging o producción por error.

export interface LocalSupabaseEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

export function readLocalSupabaseEnv(
  env: Record<string, string | undefined> = process.env,
): LocalSupabaseEnv {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Faltan variables para la suite E2E: ${missing.join(', ')}. Levanta Supabase local con "supabase start" y exporta "supabase status -o env".`,
    );
  }

  const rawUrl = env.NEXT_PUBLIC_SUPABASE_URL as string;
  let host: string;
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    throw new Error(`NEXT_PUBLIC_SUPABASE_URL no es una URL válida: ${rawUrl}`);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `La suite E2E corre solo contra Supabase local (127.0.0.1 o localhost), no contra ${host}.`,
    );
  }

  return {
    url: rawUrl,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY as string,
  };
}
