import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, setOnboardingGuideEnabled, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';

/**
 * Guía de primeros pasos del cliente (PRD guia-primeros-pasos, hito 1).
 * Un cliente nuevo ve la guía abierta; al cerrarla no vuelve a abrirse sola en ese navegador
 * y el acceso sigue mostrando cuántos pasos faltan.
 */

test.describe('guía de primeros pasos del cliente', () => {
  let client: TestAccount | undefined;

  test.beforeAll(async () => {
    client = await createTestAccount('client');
    // La guía nace apagada: el administrador la enciende
    await setOnboardingGuideEnabled(true);
  });

  test.afterAll(async () => {
    await setOnboardingGuideEnabled(false);
    if (client) await deleteTestAccount(client);
  });

  test('un cliente nuevo ve la guía, la cierra y la vuelve a abrir', async ({ page }) => {
    await signIn(page, client as TestAccount);
    await page.goto('/client');

    const guide = page.getByRole('region', { name: 'Primeros pasos' });
    await expect(guide).toBeVisible();
    await expect(guide).toContainText('Pide a tu entrenador');
    // Hito 3: Mi Plan explica cómo conseguir el plan en vez de desaparecer
    await expect(page.getByTestId('client-program-none')).toContainText('Aún no tienes un plan');

    const toggle = page.getByTestId('onboarding-toggle');
    await expect(toggle).toContainText('pendiente');

    await page.getByRole('button', { name: 'Cerrar guía' }).click();
    await expect(guide).toBeHidden();

    await page.reload();
    await expect(page.getByTestId('onboarding-toggle')).toContainText('pendiente');
    await expect(page.getByRole('region', { name: 'Primeros pasos' })).toBeHidden();

    await page.getByTestId('onboarding-toggle').click();
    await expect(page.getByRole('region', { name: 'Primeros pasos' })).toBeVisible();
  });

  test('ir a Mis citas desde la guía deja ese paso hecho', async ({ page }) => {
    await signIn(page, client as TestAccount);
    await page.goto('/client');
    // Navegador nuevo: la guía se abre sola
    await expect(page.getByRole('region', { name: 'Primeros pasos' })).toBeVisible();

    await page.getByRole('button', { name: 'Ir a Mis citas' }).click();
    await expect(page).toHaveURL(/\/client\/citas/);

    await page.goto('/client');
    await expect(page.getByRole('region', { name: 'Primeros pasos' })).toBeVisible();
    const step = page.getByTestId('onboarding-step-appointments');
    await expect(step).toContainText('Hecho');
  });

  test('entrar a Mis citas por el enlace del encabezado también deja el paso hecho (QA #297)', async ({ page }) => {
    await signIn(page, client as TestAccount);
    await page.goto('/client');
    await expect(page.getByTestId('onboarding-step-appointments')).not.toContainText('Hecho');

    await page.getByRole('link', { name: 'Mis citas' }).first().click();
    await expect(page).toHaveURL(/\/client\/citas/);

    await page.goto('/client');
    await expect(page.getByTestId('onboarding-step-appointments')).toContainText('Hecho');
  });

  test('abrir Mis citas directamente (recarga o enlace guardado) deja el paso hecho (QA #297)', async ({ page }) => {
    await signIn(page, client as TestAccount);
    await page.goto('/client/citas');
    await expect(page.getByTestId('link-back-to-booking')).toBeVisible();

    await page.goto('/client');
    await expect(page.getByTestId('onboarding-step-appointments')).toContainText('Hecho');
  });
});
