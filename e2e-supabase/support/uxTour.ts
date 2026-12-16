import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import type { TestAccount } from './accounts';
import { signIn } from './auth';
import { pickCalendarDate } from './booking';
import type { nextBookableLimaDate } from './limaDate';

/**
 * Recorrido de pantallas de cliente, entrenador y administrador para las revisiones de
 * interfaz. En cada pantalla llama a `onScreen(page, nombre)`; quien llama decide qué medir.
 */

export interface UxTourAccounts {
  admin: TestAccount;
  client: TestAccount;
  target: ReturnType<typeof nextBookableLimaDate>;
  /** Hora libre del entrenador en `target` que el cliente elige sin reservarla. */
  freeSlot: string;
}

export type OnScreen = (page: Page, screen: string) => Promise<void>;

export async function newUxPage(browser: Browser, options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext(options);
  return context.newPage();
}

export async function tourScreens(
  browser: Browser,
  options: BrowserContextOptions,
  accounts: UxTourAccounts,
  onScreen: OnScreen,
): Promise<void> {
  const { admin, client, target, freeSlot } = accounts;
  const trainerId = admin.trainerId as string;

  // Inicio de sesión
  const loginPage = await newUxPage(browser, options);
  await loginPage.goto('/login');
  await expect(loginPage.getByTestId('login-submit')).toBeVisible();
  await onScreen(loginPage, '01-login');
  await loginPage.context().close();

  // Cliente
  const c = await newUxPage(browser, options);
  await signIn(c, client);
  await expect(c.getByTestId('client-program-progress')).toBeVisible({ timeout: 15_000 });
  await onScreen(c, '02-cliente-inicio');
  await pickCalendarDate(c, target);
  const slot = c.getByTestId(`time-slot-${trainerId}-${freeSlot}`);
  await expect(slot).toBeVisible();
  await slot.click();
  await onScreen(c, '03-cliente-hora-y-zona');
  await c.getByTestId('link-my-appointments').click();
  await expect(c.getByTestId('appointments-upcoming')).toBeVisible({ timeout: 15_000 });
  await onScreen(c, '04-cliente-mis-citas');
  const reschedule = c.locator('[data-testid^="appointment-reschedule-"]').first();
  if (await reschedule.isVisible()) {
    await reschedule.click();
    await expect(c.getByTestId('reschedule-dialog')).toBeVisible();
    await onScreen(c, '05-cliente-reprogramar');
    await c.getByTestId('reschedule-close').click();
  }
  const cancel = c
    .locator('[data-testid^="appointment-cancel-"]:not([data-testid^="appointment-cancel-blocked"])')
    .first();
  if (await cancel.isVisible()) {
    await cancel.click();
    await expect(c.getByTestId('cancel-dialog')).toBeVisible();
    await onScreen(c, '06-cliente-cancelar');
    await c.getByTestId('cancel-dismiss').click();
  }
  await c.context().close();

  // Entrenador y administrador
  const t = await newUxPage(browser, options);
  await signIn(t, admin);
  await expect(t.getByTestId('tab-hours')).toBeVisible({ timeout: 15_000 });
  await onScreen(t, '07-entrenador-disponibilidad');
  await t.getByTestId('tab-appointments').click();
  await onScreen(t, '08-entrenador-citas');
  await t.getByTestId('tab-programs').click();
  const browse = t.getByTestId('plan-browse-section');
  await expect(browse.getByTestId('plan-summary-monthly')).toBeVisible({ timeout: 15_000 });
  await onScreen(t, '09-entrenador-planes');
  await browse.getByTestId('plan-summary-monthly').click();
  await browse.getByTestId('sessions-row-8').click();
  await browse.locator('[data-testid^="plan-client-row-"]').first().click();
  await expect(browse.locator('[data-testid^="plan-client-details-"]').first()).toBeVisible();
  await onScreen(t, '10-entrenador-plan-detalle');
  const freeze = browse.locator('[data-testid^="freeze-program-btn-"]').first();
  if (await freeze.isVisible()) {
    await freeze.click();
    await expect(t.getByTestId('freeze-modal')).toBeVisible();
    await onScreen(t, '11-entrenador-freezing');
    await t.getByTestId('freeze-modal-cancel').click();
  }
  const renew = browse.locator('[data-testid^="renew-program-btn-"]').first();
  if (await renew.isVisible()) {
    await renew.click();
    await expect(t.getByTestId('renew-modal')).toBeVisible();
    await onScreen(t, '12-entrenador-renovar');
    await t.getByTestId('renew-modal-cancel').click();
  }
  await t.getByTestId('tab-hours').click();
  await expect(t.getByText('Horario nuevo', { exact: true })).toBeVisible();
  await onScreen(t, '13-admin-horario');
  await t.getByTestId('tab-settings').click();
  await expect(t.getByTestId('switch-require-plan')).toBeVisible();
  await onScreen(t, '14-admin-ajustes');
  await t.context().close();
}
