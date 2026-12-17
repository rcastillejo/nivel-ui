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

test.describe('alta de planes seguidos (QA #297, hito 1)', () => {
  let trainer: TestAccount | undefined;
  let first: TestAccount | undefined;
  let second: TestAccount | undefined;

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    first = await createTestAccount('client');
    second = await createTestAccount('client');
  });

  test.afterAll(async () => {
    await deleteTestAccount(first);
    await deleteTestAccount(second);
    await deleteTestAccount(trainer);
  });

  test('registra dos planes seguidos sin recargar y el rechazo muestra un solo mensaje correcto', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, trainer as TestAccount);

    // 1. Primer plan: tras registrarlo, el formulario sigue listo para otro.
    await createPlanAsTrainer(page, { clientId: (first as TestAccount).userId, sessions: '8' });

    // 2. Segundo plan para otro cliente, sin recargar ni pulsar "Limpiar".
    await page.getByTestId(`client-checkbox-${(second as TestAccount).userId}`).check();
    await expect(page.getByTestId('btn-submit-program')).toBeEnabled();
    await page.getByTestId('btn-submit-program').click();
    await expect(page.getByTestId('create-program-success')).toContainText('registrado');

    // 3. Un tercer plan para quien ya tiene uno sin empezar se rechaza con el mensaje correcto.
    await page.getByTestId(`client-checkbox-${(first as TestAccount).userId}`).check();
    await page.getByTestId('btn-submit-program').click();

    const error = page.getByTestId('create-program-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('aún no empieza');
    await expect(error).not.toContainText('siguiente plan');
    // Sin el aviso verde del plan anterior y con el error una sola vez en pantalla.
    await expect(page.getByTestId('create-program-success')).toBeHidden();
    await expect(page.getByText('aún no empieza')).toHaveCount(1);

    await context.close();
  });
});
