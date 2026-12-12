import { expect, type Page } from '@playwright/test';
import type { LimaDate } from './limaDate';

/** Elige la fecha en el calendario inline (react-datepicker) de la pantalla del cliente. */
export async function pickCalendarDate(page: Page, target: LimaDate): Promise<void> {
  await page.locator('select.react-datepicker__year-select').selectOption(String(target.year));
  await page.locator('select.react-datepicker__month-select').selectOption(String(target.monthIndex));
  const dayClass = `react-datepicker__day--${String(target.day).padStart(3, '0')}`;
  const day = page.locator(`.${dayClass}:not(.react-datepicker__day--outside-month)`);
  await expect(day, `no aparece el día ${target.isoDate} en el calendario`).toHaveCount(1);
  await day.click();
}

export type Zone = 'gym' | 'gabinete';

/**
 * Reserva una hora: fecha, hora del entrenador, zona y confirmación.
 * Termina con el aviso "¡Reserva Confirmada!" cerrado.
 */
export async function bookSlot(
  page: Page,
  target: LimaDate,
  trainerId: string,
  time: string,
  zone: Zone,
): Promise<void> {
  await pickCalendarDate(page, target);

  const slot = page.getByTestId(`time-slot-${trainerId}-${time}`);
  await expect(slot, `no se ofrece la hora ${time} del ${target.isoDate}`).toBeVisible();
  await slot.click();
  await page.getByTestId(`zone-${zone}`).click();

  const confirm = page.getByTestId('time-selection-confirm');
  await expect(confirm).toBeEnabled();
  await confirm.click();

  const success = page.getByText('¡Reserva Confirmada!');
  const outcome = await Promise.race([
    success.waitFor({ timeout: 15_000 }).then(() => 'ok'),
    page
      .locator('.bg-red-50 p.text-red-800')
      .first()
      .waitFor({ timeout: 15_000 })
      .then(async () => `error en pantalla: ${await page.locator('.bg-red-50 p.text-red-800').first().innerText()}`),
  ]).catch(() => 'sin respuesta tras confirmar');
  expect(outcome, 'la reserva no se confirmó').toBe('ok');

  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(success).toBeHidden();
}

/** Reserva una hora en el gym. */
export function bookGymSlot(page: Page, target: LimaDate, trainerId: string, time: string): Promise<void> {
  return bookSlot(page, target, trainerId, time, 'gym');
}
