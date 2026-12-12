import { expect, type Page } from '@playwright/test';
import type { TestAccount } from './accounts';

/**
 * Inicia sesión por la pantalla real de la app con una cuenta temporal.
 * Si la app muestra un error de inicio de sesión, la prueba falla con ese texto
 * y con los errores de la consola, para que el reporte diga por qué.
 */
export async function signIn(page: Page, account: TestAccount): Promise<void> {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (req) => {
    consoleErrors.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText ?? 'falló'}`);
  });

  await page.goto('/login');
  // El botón de Google solo aparece si la app se compiló con Supabase configurado.
  await expect(page.getByTestId('login-google'), 'la app no se compiló con Supabase local').toBeVisible();
  await page.getByTestId('login-email').fill(account.email);
  await page.getByTestId('login-password').fill(account.password);
  await page.getByTestId('login-submit').click();

  const target = account.role === 'trainer' ? /\/trainer/ : /\/client/;
  const loginError = page.getByTestId('login-error');
  await expect
    .poll(
      async () => {
        if (target.test(page.url())) return 'ok';
        if (await loginError.isVisible()) {
          return `error en pantalla: ${await loginError.innerText()}; consola: ${consoleErrors.join(' | ') || 'sin errores'}`;
        }
        return `sigue en ${page.url()}; consola: ${consoleErrors.join(' | ') || 'sin errores'}`;
      },
      { timeout: 15_000, message: `no llegó a ${target} tras iniciar sesión` },
    )
    .toBe('ok');
}
