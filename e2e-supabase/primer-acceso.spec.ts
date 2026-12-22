import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

/**
 * Hito 3 del PRD adopcion-app-vs-chat: primer acceso sin fricción.
 * La pantalla de acceso pone primero «Continuar con Google» (el único camino para crear cuenta,
 * que además no envía correo) y lo explica; los errores llegan en español; un cliente recién
 * creado entra y hace su primera reserva sin ayuda.
 */

const SLOT_TIME = '08:30';

test.describe('primer acceso sin fricción', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const day = nextBookableLimaDate();

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, day.isoDate, SLOT_TIME);

    const trainerPage = await browser.newPage();
    await signIn(trainerPage, trainer);
    await createPlanAsTrainer(trainerPage, { clientId: client.userId, sessions: '8' });
    await trainerPage.context().close();
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('la pantalla de acceso ofrece Google primero y explica la primera vez', async ({ page }) => {
    await page.goto('/login');

    const google = page.getByTestId('login-google');
    await expect(google).toBeVisible();
    await expect(page.getByTestId('login-first-time')).toHaveText(
      '¿Primera vez? Entra con tu cuenta de Google. No necesitas crear una contraseña.',
    );

    const googleBox = await google.boundingBox();
    const emailBox = await page.getByTestId('login-email').boundingBox();
    expect(googleBox && emailBox && googleBox.y < emailBox.y, 'Google debe ir antes del formulario').toBeTruthy();
  });

  test('una contraseña errada se explica en español', async ({ page }) => {
    await page.goto('/login');
    await page.getByTestId('login-email').fill((client as TestAccount).email);
    await page.getByTestId('login-password').fill('no-es-la-clave');
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('login-error')).toHaveText('El correo o la contraseña no son correctos.');
  });

  test('un cliente nuevo entra y hace su primera reserva sin ayuda', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, client as TestAccount);

    await bookGymSlot(page, day, (trainer as TestAccount).trainerId as string, SLOT_TIME);

    await page.getByTestId('link-my-appointments').click();
    await expect(page.getByTestId('appointments-upcoming').locator('[data-testid^="appointment-item-"]')).toHaveCount(1);
  });
});
