import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';

const SLOT_TIME = '10:00';

test.describe('recorrido base de planes', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, SLOT_TIME);
  });

  test.afterAll(async () => {
    // Al borrar las cuentas se borran en cascada el plan, el horario y la reserva.
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('el entrenador registra un plan y la primera reserva del cliente lo activa', async ({ browser }) => {
    const t = trainer as TestAccount;
    const c = client as TestAccount;

    // 1. El entrenador registra un plan Mensual de 8 sesiones para el cliente.
    const trainerContext = await browser.newContext();
    const trainerPage = await trainerContext.newPage();
    await signIn(trainerPage, t);
    await trainerPage.getByTestId('tab-programs').click();
    await trainerPage.getByTestId('select-plan-type').selectOption('monthly');
    await trainerPage.getByTestId('select-sessions').selectOption('8');
    const clientBox = trainerPage.getByTestId(`client-checkbox-${c.userId}`);
    await expect(clientBox, 'el cliente temporal no aparece en el formulario de planes').toBeVisible();
    await clientBox.check();
    await trainerPage.getByTestId('btn-submit-program').click();
    await expect(trainerPage.getByTestId('create-program-success')).toBeVisible();
    await trainerContext.close();

    // 2. El cliente ve el plan pendiente de inicio.
    const clientContext = await browser.newContext();
    const page = await clientContext.newPage();
    await signIn(page, c);
    await expect(page.getByTestId('client-program-pending')).toBeVisible();
    await expect(page.getByText('0 / 8', { exact: true })).toBeVisible();

    // 3. Reserva una hora en el gym.
    await bookGymSlot(page, target, t.trainerId as string, SLOT_TIME);

    // 4. Mi Plan queda activo, con una sesión usada y sus fechas.
    await expect(page.getByText('1 / 8', { exact: true })).toBeVisible();
    await expect(page.getByTestId('client-program-pending')).toBeHidden();
    await expect(page.getByTestId('client-program-dates')).toBeVisible();

    // 5. Al volver a entrar se mantiene (no es solo estado en memoria).
    await page.reload();
    await expect(page.getByText('1 / 8', { exact: true })).toBeVisible();
    await clientContext.close();
  });
});
