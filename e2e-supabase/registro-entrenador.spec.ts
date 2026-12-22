import { test, expect } from '@playwright/test';
import { adminSupabase, createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { limaWeeksAhead, nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';

/**
 * Hito 2b del PRD adopcion-app-vs-chat: cuando un cliente pide la cita por el chat, el entrenador
 * la registra desde Citas en pocos toques. La cita cuenta en el aforo, queda en Mis citas del
 * cliente y guarda que la registró el entrenador (la métrica del piloto separa ese origen).
 */

const SLOT_TIME = '08:00';

test.describe('registro rápido del entrenador', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, SLOT_TIME);
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('registra la cita de un cliente en 4 toques y el cliente la ve en Mis citas', async ({ browser }) => {
    test.setTimeout(120_000);
    const t = trainer as TestAccount;
    const c = client as TestAccount;

    const trainerContext = await browser.newContext();
    const trainerPage = await trainerContext.newPage();
    await signIn(trainerPage, t);
    await trainerPage.getByTestId('tab-appointments').click();

    // 1. Abrir · 2. Cliente · (día) · 3. Hora · 4. Registrar
    await trainerPage.getByTestId('register-attendance-open').click();
    await trainerPage.getByTestId('register-attendance-client').selectOption(c.userId);
    await trainerPage.getByTestId(`register-attendance-day-${target.isoDate}`).click();
    await trainerPage.getByTestId(`register-attendance-time-${SLOT_TIME}`).click();
    await expect(trainerPage.getByTestId('register-attendance-zone-gym')).toHaveAttribute('aria-pressed', 'true');
    await trainerPage.getByTestId('register-attendance-submit').click();

    await expect(trainerPage.getByTestId('register-attendance-confirmed')).toHaveText(
      `Listo, quedó registrada la cita de ${c.fullName} a las ${SLOT_TIME}`
    );
    // El formulario queda listo para registrar otra
    await expect(trainerPage.getByTestId('register-attendance-client')).toHaveValue('');

    // Cuenta en el aforo de Citas
    await trainerPage.getByTestId('register-attendance').getByRole('button', { name: 'Cerrar' }).click();
    for (let i = 0; i < limaWeeksAhead(target.isoDate); i++) {
      await trainerPage.getByTitle('Semana siguiente').click();
    }
    await expect(trainerPage.getByTestId(`slot-gym-occupancy-${target.isoDate}-${SLOT_TIME}`)).toHaveText('1/10');

    // Un segundo registro del mismo cliente a la misma hora respeta la regla de duplicados
    await trainerPage.getByTestId('register-attendance-open').click();
    await trainerPage.getByTestId('register-attendance-client').selectOption(c.userId);
    await trainerPage.getByTestId(`register-attendance-day-${target.isoDate}`).click();
    await trainerPage.getByTestId(`register-attendance-time-${SLOT_TIME}`).click();
    await trainerPage.getByTestId('register-attendance-submit').click();
    await expect(trainerPage.getByTestId('register-attendance-error')).toBeVisible();
    await trainerContext.close();

    // Queda guardado quién la registró
    const { data: rows, error } = await adminSupabase()
      .from('bookings')
      .select('created_by, status, time_slot')
      .eq('client_id', c.userId);
    expect(error).toBeNull();
    expect(rows).toEqual([{ created_by: t.userId, status: 'confirmed', time_slot: SLOT_TIME }]);

    // El cliente la ve en Mis citas
    const clientContext = await browser.newContext();
    const clientPage = await clientContext.newPage();
    await signIn(clientPage, c);
    await clientPage.getByTestId('link-my-appointments').click();
    await expect(
      clientPage.getByTestId('appointments-upcoming').locator('[data-testid^="appointment-item-"]')
    ).toHaveCount(1);
    await clientContext.close();
  });
});
