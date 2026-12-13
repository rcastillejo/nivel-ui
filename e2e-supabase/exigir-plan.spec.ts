import { test, expect, type Page } from '@playwright/test';
import {
  createTestAccount,
  deleteTestAccount,
  grantGymAdmin,
  setGymRequirePlan,
  type TestAccount,
} from './support/accounts';
import { signIn } from './support/auth';
import { pickCalendarDate } from './support/booking';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';

/**
 * Exigir plan para reservar desde la app (PRD planes-entrenamiento, hito 12).
 * El ajuste es de todo el gimnasio: al terminar vuelve a quedar apagado, como nace en la base.
 */

const SLOT_TIME = '11:00';

async function openSettings(page: Page): Promise<void> {
  await page.getByTestId('tab-settings').click();
  await expect(page.getByRole('switch', { name: 'Exigir plan para reservar' })).toBeVisible();
}

test.describe('exigir plan para reservar', () => {
  test.describe.configure({ mode: 'serial' });

  let admin: TestAccount | undefined;
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    await setGymRequirePlan(false);
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, SLOT_TIME);
  });

  test.afterAll(async () => {
    await setGymRequirePlan(false);
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
    await deleteTestAccount(admin);
  });

  test('un entrenador sin permiso no ve los ajustes de reservas', async ({ page }) => {
    await signIn(page, trainer as TestAccount);
    await expect(page.getByTestId('tab-programs')).toBeVisible();
    await expect(page.getByTestId('tab-settings')).toHaveCount(0);
  });

  test('el administrador enciende el ajuste tras confirmar', async ({ page }) => {
    await signIn(page, admin as TestAccount);
    await openSettings(page);

    const toggle = page.getByRole('switch', { name: 'Exigir plan para reservar' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();

    await expect(page.getByRole('alertdialog', { name: '¿Exigir plan para reservar?' })).toBeVisible();
    await page.getByRole('button', { name: 'Sí, exigir plan' }).click();

    await expect(page.getByRole('status')).toHaveText('Listo: desde la próxima reserva se exige un plan vigente.');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    // Queda guardado en la base, no solo en pantalla.
    await page.reload();
    await openSettings(page);
    await expect(page.getByRole('switch', { name: 'Exigir plan para reservar' })).toHaveAttribute('aria-checked', 'true');
  });

  test('con el ajuste encendido, un cliente sin plan no puede reservar', async ({ page }) => {
    await signIn(page, client as TestAccount);
    await pickCalendarDate(page, target);

    const slot = page.getByTestId(`time-slot-${(trainer as TestAccount).trainerId}-${SLOT_TIME}`);
    await expect(slot, `no se ofrece la hora ${SLOT_TIME} del ${target.isoDate}`).toBeVisible();
    await slot.click();
    await page.getByTestId('zone-gym').click();
    await page.getByTestId('time-selection-confirm').click();

    await expect(page.locator('.bg-red-50 p.text-red-800').first()).toHaveText(
      'Necesitas un plan vigente para reservar. Consulta con tu entrenador.',
    );
    await expect(page.getByText('¡Reserva Confirmada!')).toHaveCount(0);
  });

  test('el administrador lo vuelve a apagar', async ({ page }) => {
    await signIn(page, admin as TestAccount);
    await openSettings(page);

    await page.getByRole('switch', { name: 'Exigir plan para reservar' }).click();
    await expect(page.getByRole('alertdialog', { name: '¿Dejar de exigir plan?' })).toBeVisible();
    await page.getByRole('button', { name: 'Sí, dejar de exigir' }).click();

    await expect(page.getByRole('status')).toHaveText('Listo: los clientes pueden reservar sin plan.');
    await expect(page.getByRole('switch', { name: 'Exigir plan para reservar' })).toHaveAttribute('aria-checked', 'false');
  });
});
