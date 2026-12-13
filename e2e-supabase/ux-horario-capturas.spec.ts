import { test, expect, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, grantGymAdmin, removeBusinessHoursFrom, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { limaMondayAfterDays } from './support/limaDate';

/** Capturas temporales para la revisión de UX del horario (no se integra a main). */
const VIEWPORTS = [
  { name: 'movil-390x844', width: 390, height: 844 },
  { name: 'escritorio-1440x900', width: 1440, height: 900 },
];
const OUT = 'ux-capturas';

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${OUT}/${name}.jpg`, fullPage: true, type: 'jpeg', quality: 55 });
}

test.describe('capturas UX horario', () => {
  test.describe.configure({ mode: 'serial' });
  let admin: TestAccount | undefined;
  let trainer: TestAccount | undefined;
  const from = limaMondayAfterDays(49);

  test.beforeAll(async () => {
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    trainer = await createTestAccount('trainer');
  });
  test.afterAll(async () => {
    await removeBusinessHoursFrom(from.isoDate);
    await deleteTestAccount(trainer);
    await deleteTestAccount(admin);
  });

  for (const vp of VIEWPORTS) {
    test(`recorrido ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      await signIn(page, trainer as TestAccount);
      await shot(page, `${vp.name}-01-sin-permiso`);
      await page.context().clearCookies();
      await page.evaluate(() => localStorage.clear());

      await signIn(page, admin as TestAccount);
      await shot(page, `${vp.name}-02-pestanas`);

      // Error al cargar (se corta la lectura del horario una vez).
      let failed = false;
      await page.route('**/rest/v1/gym_business_hours*', async (route) => {
        if (!failed) { failed = true; await route.abort(); } else { await route.continue(); }
      });
      await page.getByTestId('tab-hours').click();
      await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      await shot(page, `${vp.name}-03-error`);
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await expect(page.getByRole('region', { name: 'Horario que rige hoy' })).toBeVisible();
      await shot(page, `${vp.name}-04-inicial`);

      // Problema: apertura después del último inicio.
      await page.getByLabel('Rige desde').fill(from.isoDate);
      await page.getByRole('combobox', { name: 'Apertura del lunes' }).selectOption('21:00');
      await shot(page, `${vp.name}-05-problema`);
      await page.getByRole('combobox', { name: 'Apertura del lunes' }).selectOption('06:00');

      // Foco con teclado sobre el primer control del día.
      await page.getByRole('checkbox', { name: 'Lunes abierto' }).focus();
      await page.keyboard.press('Tab');
      await page.screenshot({ path: `${OUT}/${vp.name}-06-foco.jpg`, type: 'jpeg', quality: 55 });

      await page.getByRole('checkbox', { name: 'Domingo abierto' }).check();
      await page.getByRole('button', { name: 'Revisar cambios' }).click();
      await expect(page.getByRole('button', { name: 'Guardar horario' })).toBeVisible();
      await shot(page, `${vp.name}-07-confirmar`);
      await page.getByRole('button', { name: 'Guardar horario' }).click();
      await expect(page.getByText(/^Horario guardado/)).toBeVisible();
      await shot(page, `${vp.name}-08-guardado`);
      await page.getByRole('button', { name: 'Hacer otro cambio' }).click();
      await shot(page, `${vp.name}-09-otro-cambio`);
      await page.unroute('**/rest/v1/gym_business_hours*');
      await removeBusinessHoursFrom(from.isoDate);
    });
  }
});
