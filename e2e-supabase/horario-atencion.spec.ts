import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate, nextLimaSunday, type LimaDate } from './support/limaDate';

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
