import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

/**
 * Hito 2 del PRD adopcion-app-vs-chat: el cliente habitual reserva "la hora de siempre"
 * en un toque. Tras una primera reserva con el calendario, la tarjeta "Tu hora de siempre"
 * ofrece el siguiente día con esa hora libre y lo reserva sin pasar por el calendario.
 */

const SLOT_TIME = '07:30';

test.describe('reserva habitual en un toque', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const first = nextBookableLimaDate();
  // Siguiente día hábil después del primero (mediodía en Lima = 17:00 UTC)
  const second = nextBookableLimaDate(new Date(`${first.isoDate}T17:00:00Z`));

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, first.isoDate, SLOT_TIME);
    await seedTrainerSlot(trainer.trainerId as string, second.isoDate, SLOT_TIME);

    const trainerPage = await browser.newPage();
    await signIn(trainerPage, trainer);
    await createPlanAsTrainer(trainerPage, { clientId: client.userId, sessions: '8' });
    await trainerPage.context().close();
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('sin historial no aparece; tras reservar, repite la hora en un toque', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, client as TestAccount);

    // Cliente sin reservas: solo el flujo completo
    await expect(page.locator('.react-datepicker').first()).toBeVisible();
    await expect(page.getByTestId('usual-booking')).toHaveCount(0);

    // Primera reserva con el calendario
    await bookGymSlot(page, first, trainer!.trainerId as string, SLOT_TIME);

    // La tarjeta propone la misma hora el siguiente día libre, no el ya reservado
    const card = page.getByTestId('usual-booking');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('usual-booking-summary')).toContainText(`${SLOT_TIME} con`);
    await expect(page.getByTestId(`usual-booking-option-${first.isoDate}`)).toHaveCount(0);
    const option = page.getByTestId(`usual-booking-option-${second.isoDate}`);
    await expect(option).toBeVisible();

    // Un toque
    await option.click();
    await expect(page.getByTestId('usual-booking-confirmed')).toContainText(`las ${SLOT_TIME}`);
    await expect(page.getByTestId(`usual-booking-option-${second.isoDate}`)).toHaveCount(0);

    // Las dos citas quedan en Mis citas
    await page.getByTestId('link-my-appointments').click();
    await expect(page.getByTestId('appointments-upcoming').locator('[data-testid^="appointment-item-"]')).toHaveCount(2);
  });
});
