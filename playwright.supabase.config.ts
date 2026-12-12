import { defineConfig, devices } from '@playwright/test';

// Suite E2E contra Supabase local (ver DEVELOPMENT.md, "Pruebas E2E con Supabase local").
// Sin reintentos: una prueba que falla una vez cuenta como fallo, para no esconder inestabilidad.
export default defineConfig({
  testDir: './e2e-supabase',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    // Mismo host que la URL de Supabase local (127.0.0.1) y que site_url de supabase/config.toml.
    baseURL: 'http://127.0.0.1:3000',
    timezoneId: 'America/Lima',
    locale: 'es-PE',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run start',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
