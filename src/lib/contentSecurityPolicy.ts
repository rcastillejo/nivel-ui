// Content-Security-Policy de la app. Vive aparte de next.config.ts para poder probarla.

export interface CspOptions {
  /** NEXT_PUBLIC_SUPABASE_URL con la que se compiló la app. */
  supabaseUrl: string | undefined;
  /** true en el deploy de producción de Vercel (sin el widget de vercel.live). */
  isProduction: boolean;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * Orígenes extra para un Supabase local (`supabase start` o la suite E2E en CI).
 * El Supabase hospedado ya entra por https://*.supabase.co; un host remoto distinto no se abre.
 */
function localSupabaseOrigins(supabaseUrl: string | undefined): string[] {
  if (!supabaseUrl) return [];
  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    return [];
  }
  if (!LOCAL_HOSTS.has(url.hostname)) return [];
  const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return [url.origin, `${wsProtocol}//${url.host}`];
}

export function buildContentSecurityPolicy({ supabaseUrl, isProduction }: CspOptions): string {
  const vercelLive = isProduction ? [] : ['https://vercel.live', 'https://*.vercel.live'];
  const withHosts = (base: string, hosts: string[]) => [base, ...hosts].join(' ');

  return [
    "default-src 'self'",
    withHosts("script-src 'self' 'unsafe-inline' 'unsafe-eval'", vercelLive),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    withHosts("connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.sentry.io", [
      ...localSupabaseOrigins(supabaseUrl),
      ...vercelLive,
    ]),
    withHosts("frame-src 'self'", vercelLive),
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
}
