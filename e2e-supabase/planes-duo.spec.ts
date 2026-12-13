import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { limaWeeksAhead, nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot, pickCalendarDate } from './support/booking';
import { createPlanAsTrainer, expectSessionsProgress } from './support/plans';

const GYM_TIME = '10:00';
const GABINETE_TIME = '11:00';
const COMPANION = 'Acompañante E2E';

test.describe('recorrido del plan dúo', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, GYM_TIME);
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, GABINETE_TIME);
  });

  test.afterAll(async () => {
    // Al borrar las cuentas se borran en cascada el plan, el horario y las reservas.
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('una cita dúo ocupa 2 cupos del gym, descuenta una sesión y al cliente dúo no se le ofrece el gabinete', async ({ browser }) => {
    const t = trainer as TestAccount;
    const c = client as TestAccount;
    const trainerId = t.trainerId as string;

    // 1. El entrenador registra un plan Mensual dúo de 8 sesiones con acompañante.
    const setupContext = await browser.newContext();
    const setupPage = await setupContext.newPage();
    await signIn(setupPage, t);
    await createPlanAsTrainer(setupPage, {
      clientId: c.userId,
      sessions: '8',
      planType: 'monthly',
      duo: true,
      companionName: COMPANION,
    });
    await setupContext.close();

    // 2. El cliente reserva en el gym: el plan dúo descuenta una sesión.
    const clientContext = await browser.newContext();
    const page = await clientContext.newPage();
    await signIn(page, c);
    await expect(page.getByTestId('client-program-pending')).toBeVisible();
    await bookGymSlot(page, target, trainerId, GYM_TIME);
    await expectSessionsProgress(page, '1 / 8');

    // 3. El plan dúo no cubre el gabinete: al elegir otra hora solo se ofrece el gym.
    await page.reload();
    await pickCalendarDate(page, target);
    await page.getByTestId(`time-slot-${trainerId}-${GABINETE_TIME}`).click();
    await expect(page.getByTestId('zone-gym')).toBeVisible();
    await expect(page.getByTestId('zone-gabinete'), 'se ofrece el gabinete a un cliente con plan dúo').toHaveCount(0);
    await expectSessionsProgress(page, '1 / 8');
    await clientContext.close();

    // 4. En Citas del entrenador la hora del gym muestra 2 cupos y la cita lleva la marca dúo.
    const trainerContext = await browser.newContext();
    const trainerPage = await trainerContext.newPage();
    await signIn(trainerPage, t);
    await trainerPage.getByTestId('tab-appointments').click();
    for (let i = 0; i < limaWeeksAhead(target.isoDate); i++) {
      await trainerPage.getByTitle('Semana siguiente').click();
    }
    await expect(trainerPage.getByTestId(`slot-gym-occupancy-${target.isoDate}-${GYM_TIME}`)).toHaveText('2/10');
    await expect(trainerPage.getByTestId(`slot-gym-occupancy-${target.isoDate}-${GABINETE_TIME}`)).toHaveText('0/10');
    const duoLabels = trainerPage.locator('[data-testid^="appointment-duo-"]');
    await expect(duoLabels, 'solo la cita del gym debe salir del plan dúo').toHaveCount(1);
    await expect(duoLabels.first()).toHaveText(`Dúo · con ${COMPANION}`);
    await trainerContext.close();
  });
});
