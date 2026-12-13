import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs';
import { buildContentSecurityPolicy } from './src/lib/contentSecurityPolicy';

// Vercel preview deployments inject a live-feedback widget from vercel.live.
// Allow it in non-production environments so CSP doesn't block the script.
const isProduction = process.env.VERCEL_ENV === 'production';

const securityHeaders = [
  { key: 'X-Frame-Options',        value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy',        value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy',     value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: buildContentSecurityPolicy({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      isProduction,
    }),
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: '/(.*)', headers: securityHeaders },
      {
        // El service worker de avisos siempre se revisa en la red
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  // Sube source maps solo si SENTRY_AUTH_TOKEN está definido (opcional)
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },
});
