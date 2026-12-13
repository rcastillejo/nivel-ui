import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { limaTodayIso, nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer, expectSessionsProgress } from './support/plans';

const SLOT_TIME = '10:00';

test.describe('recorrido base de planes', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  let manualClient: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    manualClient = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, SLOT_TIME);
  });

  test.afterAll(async () => {
    // Al borrar las cuentas se borran en cascada el plan, el horario y la reserva.
    await deleteTestAccount(client);
    await deleteTestAccount(manualClient);
    await deleteTestAccount(trainer);
  });

  test('el entrenador registra un plan y la primera reserva del cliente lo activa', async ({ browser }) => {
    const t = trainer as TestAccount;
    const c = client as TestAccount;

    // 1. El entrenador registra un plan Mensual de 8 sesiones para el cliente.
    const trainerContext = await browser.newContext();
    const trainerPage = await trainerContext.newPage();
    await signIn(trainerPage, t);
    await createPlanAsTrainer(trainerPage, { clientId: c.userId, sessions: '8' });
    await trainerContext.close();

    // 2. El cliente ve el plan pendiente de inicio.
    const clientContext = await browser.newContext();
    const page = await clientContext.newPage();
    await signIn(page, c);
    await expect(page.getByTestId('client-program-pending')).toBeVisible();
    await expectSessionsProgress(page, '0 / 8');

    // 3. Reserva una hora en el gym.
    await bookGymSlot(page, target, t.trainerId as string, SLOT_TIME);

    // 4. Mi Plan queda activo, con una sesión usada y sus fechas.
    await expectSessionsProgress(page, '1 / 8');
    await expect(page.getByTestId('client-program-pending')).toBeHidden();
    await expect(page.getByTestId('client-program-dates')).toBeVisible();

    // 5. Al volver a entrar se mantiene (no es solo estado en memoria).
    await page.reload();
    await expectSessionsProgress(page, '1 / 8');
    await clientContext.close();
  });

  test('con fecha de inicio hoy el plan ya está vigente sin reservar (hito 10)', async ({ browser }) => {
    const t = trainer as TestAccount;
    const c = manualClient as TestAccount;

    const trainerContext = await browser.newContext();
    const trainerPage = await trainerContext.newPage();
    await signIn(trainerPage, t);
    await createPlanAsTrainer(trainerPage, { clientId: c.userId, sessions: '12', startDate: limaTodayIso() });
    await trainerContext.close();

    const clientContext = await browser.newContext();
    const page = await clientContext.newPage();
    await signIn(page, c);
    await expectSessionsProgress(page, '0 / 12');
    await expect(page.getByTestId('client-program-pending')).toBeHidden();
    await expect(page.getByTestId('client-program-dates')).toBeVisible();
    await clientContext.close();
  });
});
