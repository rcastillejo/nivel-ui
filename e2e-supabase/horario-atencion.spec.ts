import { test, expect } from '@playwright/test';
import {
  createTestAccount,
  deleteTestAccount,
  grantGymAdmin,
  removeBusinessHoursFrom,
  type TestAccount,
} from './support/accounts';
import { signIn } from './support/auth';
import { limaMondayAfterDays, nextBookableLimaDate, nextLimaSunday, type LimaDate } from './support/limaDate';

/**
 * Horario de atención (PRD horario-atencion-gym, hito 2), con el horario que
 * carga la migración: lunes a viernes 06:00–20:00, sábado 06:00–13:00 y domingo cerrado.
 */

function calendarDay(page: import('@playwright/test').Page, target: LimaDate) {
  const dayClass = `react-datepicker__day--${String(target.day).padStart(3, '0')}`;
  return page.locator(`.${dayClass}:not(.react-datepicker__day--outside-month)`);
}

async function showMonth(page: import('@playwright/test').Page, target: LimaDate): Promise<void> {
  await page.locator('select.react-datepicker__year-select').selectOption(String(target.year));
  await page.locator('select.react-datepicker__month-select').selectOption(String(target.monthIndex));
}

test.describe('horario de atención del gimnasio', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('el cliente no puede elegir un domingo en el calendario', async ({ page }) => {
    await signIn(page, client as TestAccount);

    const sunday = nextLimaSunday();
    await showMonth(page, sunday);
    const sundayCell = calendarDay(page, sunday);
    await expect(sundayCell, `no aparece el domingo ${sunday.isoDate}`).toHaveCount(1);
    await expect(sundayCell).toHaveAttribute('aria-disabled', 'true');

    const open = nextBookableLimaDate();
    await showMonth(page, open);
    await expect(calendarDay(page, open)).toHaveAttribute('aria-disabled', 'false');
  });

  test('la disponibilidad del entrenador solo muestra los días y horas de atención', async ({ page }) => {
    await signIn(page, trainer as TestAccount);

    await expect(page.getByRole('columnheader', { name: /^Sábado/ })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /^Domingo/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Lunes 20:00', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lunes 20:30', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sábado 13:00', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sábado 13:30', exact: true })).toHaveCount(0);
  });
});

/**
 * Edición del horario por el administrador (PRD horario-atencion-gym, hito 3).
 * Cierra un lunes lejano (5 semanas) para no tocar las reservas de las demás pruebas,
 * y al terminar quita ese horario de la base.
 */
test.describe('horario de atención editado por el administrador', () => {
  test.describe.configure({ mode: 'serial' });

  let admin: TestAccount | undefined;
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const closedMonday = limaMondayAfterDays(35);
  const mondayBefore = limaMondayAfterDays(28);

  test.beforeAll(async () => {
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
  });

  test.afterAll(async () => {
    await removeBusinessHoursFrom(closedMonday.isoDate);
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
    await deleteTestAccount(admin);
  });

  test('un entrenador sin permiso no ve la pestaña del horario', async ({ page }) => {
    await signIn(page, trainer as TestAccount);
    await expect(page.getByTestId('tab-programs')).toBeVisible();
    await expect(page.getByTestId('tab-hours')).toHaveCount(0);
  });

  test('el administrador cierra los lunes desde una fecha futura', async ({ page }) => {
    await signIn(page, admin as TestAccount);
    await page.getByTestId('tab-hours').click();

    await expect(page.getByRole('region', { name: 'Horario que rige hoy' })).toBeVisible();
    await page.getByLabel('Rige desde').fill(closedMonday.isoDate);
    await page.getByRole('checkbox', { name: 'Lunes abierto' }).uncheck();
    await page.getByRole('button', { name: 'Revisar cambios' }).click();

    await expect(page.getByText('Ninguna reserva confirmada queda fuera del horario nuevo.')).toBeVisible();
    await page.getByRole('button', { name: 'Guardar horario' }).click();

    await expect(page.getByText(/^Horario guardado\. Rige desde el lunes/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Cambios programados' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Historial de cambios' })).toContainText('Entrenador E2E');
  });

  test('el cliente ya no puede elegir ese lunes, pero sí el anterior', async ({ page }) => {
    await signIn(page, client as TestAccount);

    await showMonth(page, closedMonday);
    await expect(calendarDay(page, closedMonday), `no aparece el lunes ${closedMonday.isoDate}`).toHaveCount(1);
    await expect(calendarDay(page, closedMonday)).toHaveAttribute('aria-disabled', 'true');

    await showMonth(page, mondayBefore);
    await expect(calendarDay(page, mondayBefore)).toHaveAttribute('aria-disabled', 'false');
  });
});
