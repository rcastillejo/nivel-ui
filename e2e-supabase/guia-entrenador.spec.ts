import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, grantGymAdmin, setOnboardingGuideEnabled, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { seedTrainerSlot } from './support/schedule';
import { nextBookableLimaDate } from './support/limaDate';

/**
 * Guía de primeros pasos del entrenador y del administrador (PRD guia-primeros-pasos, hito 2).
 * Un entrenador nuevo ve su disponibilidad pendiente y la guía lo lleva a la pestaña correcta;
 * con una hora disponible el paso queda hecho; un administrador ve dos pasos más.
 */

test.describe('guía de primeros pasos del entrenador', () => {
  let trainer: TestAccount | undefined;
  let admin: TestAccount | undefined;

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    // La guía nace apagada: el administrador la enciende
    await setOnboardingGuideEnabled(true);
  });

  test.afterAll(async () => {
    await setOnboardingGuideEnabled(false);
    await deleteTestAccount(trainer);
    await deleteTestAccount(admin);
  });

  test('un entrenador nuevo ve sus pasos y la guía abre la pestaña de Planes', async ({ page }) => {
    await signIn(page, trainer as TestAccount);
    await page.goto('/trainer');

    const guide = page.getByRole('region', { name: 'Primeros pasos' });
    await expect(guide).toBeVisible();
    await expect(page.getByTestId('onboarding-step-availability')).toContainText('Pendiente');
    await expect(page.getByTestId('onboarding-step-programs')).toContainText('entrar');
    await expect(page.getByTestId('onboarding-step-gym-hours')).toHaveCount(0);

    await page.getByRole('button', { name: 'Ir a Planes' }).click();
    await expect(page.getByTestId('section-program-list')).toBeVisible();

    await page.getByRole('button', { name: 'Ver mis citas' }).click();
    await expect(page.getByTestId('onboarding-step-appointments')).toContainText('Hecho');
  });

  test('con una hora disponible el paso de disponibilidad queda hecho y el administrador ve sus pasos', async ({ page }) => {
    const account = admin as TestAccount;
    await seedTrainerSlot(account.trainerId as string, nextBookableLimaDate().isoDate, '10:00');
    await signIn(page, account);
    await page.goto('/trainer');

    await expect(page.getByRole('region', { name: 'Primeros pasos' })).toBeVisible();
    await expect(page.getByTestId('onboarding-step-availability')).toContainText('Hecho');
    await expect(page.getByTestId('onboarding-step-gym-hours')).toBeVisible();

    await page.getByRole('button', { name: 'Revisar ajustes' }).click();
    await expect(page.getByTestId('tab-settings')).toHaveClass(/border-blue-500/);
    await expect(page.getByTestId('onboarding-step-booking-settings')).toContainText('Hecho');
  });
});
