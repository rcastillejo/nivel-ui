import { test, expect, type Locator } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate, planTableDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

const SLOT_TIME = '10:00';

/** La única fila de cliente del grupo abierto y el id de su plan. */
async function onlyClientRow(rows: Locator): Promise<{ row: Locator; programId: string }> {
  await expect(rows, 'el grupo debe tener un solo cliente').toHaveCount(1);
  const row = rows.first();
  const testId = (await row.getAttribute('data-testid')) as string;
  return { row, programId: testId.replace('plan-client-row-', '') };
}

test.describe('recorrido de las vistas de Planes', () => {
  let trainer: TestAccount | undefined;
  let activeClient: TestAccount | undefined;
  let pendingClient: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    activeClient = await createTestAccount('client');
    pendingClient = await createTestAccount('client');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, SLOT_TIME);
  });

  test.afterAll(async () => {
    // Al borrar las cuentas se borran en cascada los planes, el horario y la reserva.
    await deleteTestAccount(activeClient);
    await deleteTestAccount(pendingClient);
    await deleteTestAccount(trainer);
  });

  test('el entrenador baja de Plan a Sesiones a Clientes y ve fechas y sesiones tomadas', async ({ browser }) => {
    const t = trainer as TestAccount;
    const active = activeClient as TestAccount;
    const pending = pendingClient as TestAccount;

    // 1. Dos planes: Mensual 8 (se activará) y Trimestral 12 (queda pendiente).
    const setupContext = await browser.newContext();
    const setupPage = await setupContext.newPage();
    await signIn(setupPage, t);
    await createPlanAsTrainer(setupPage, { clientId: active.userId, sessions: '8', planType: 'monthly' });
    await setupPage.reload();
    await createPlanAsTrainer(setupPage, { clientId: pending.userId, sessions: '12', planType: 'quarterly' });
    await setupContext.close();

    // 2. El cliente del plan Mensual reserva y lo activa.
    const clientContext = await browser.newContext();
    const clientPage = await clientContext.newPage();
    await signIn(clientPage, active);
    await bookGymSlot(clientPage, target, t.trainerId as string, SLOT_TIME);
    await expect(clientPage.getByText('1 / 8', { exact: true })).toBeVisible();
    await clientContext.close();

    // 3. El entrenador recorre Planes → En curso.
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, t);
    await page.getByTestId('tab-programs').click();
    const browse = page.getByTestId('plan-browse-section');
    await browse.getByTestId('plan-scope-ongoing').click();
    const rows = browse.locator('[data-testid^="plan-client-row-"]');

    // Plan Mensual → 8 sesiones → cliente activo con fechas y 1/8
    await expect(browse.getByTestId('plan-summary-monthly')).toContainText('1 cliente');
    await browse.getByTestId('plan-summary-monthly').click();
    await expect(browse.getByTestId('sessions-row-8')).toContainText('1 cliente');
    await browse.getByTestId('sessions-row-8').click();
    const monthly = await onlyClientRow(rows);
    await expect(browse.getByTestId(`plan-client-start-${monthly.programId}`)).toHaveText(planTableDate(target.isoDate));
    await expect(browse.getByTestId(`plan-client-end-${monthly.programId}`)).not.toHaveText('Pendiente');
    await expect(monthly.row).toContainText('1/8');

    // Al tocar la fila se despliegan el detalle y las acciones del plan
    await monthly.row.click();
    await expect(monthly.row).toHaveAttribute('aria-expanded', 'true');
    await expect(browse.getByTestId(`plan-client-details-${monthly.programId}`)).toBeVisible();

    // Vuelta a los planes con la ruta de navegación
    await browse.getByTestId('breadcrumb-plans').click();
    await expect(browse.getByTestId('plan-summary-quarterly')).toContainText('1 cliente');

    // Plan Trimestral → 12 sesiones → cliente pendiente, sin fechas y 0/12
    await browse.getByTestId('plan-summary-quarterly').click();
    await browse.getByTestId('sessions-row-12').click();
    const quarterly = await onlyClientRow(rows);
    await expect(browse.getByTestId(`plan-client-start-${quarterly.programId}`)).toHaveText('Pendiente');
    await expect(browse.getByTestId(`plan-client-end-${quarterly.programId}`)).toHaveText('Pendiente');
    await expect(quarterly.row).toContainText('0/12');

    // Volver a las sesiones del plan con la ruta de navegación
    await browse.getByTestId('breadcrumb-plan').click();
    await expect(browse.getByTestId('sessions-row-12')).toBeVisible();

    // 4. Historial no cuenta planes en curso.
    await browse.getByTestId('breadcrumb-plans').click();
    await browse.getByTestId('plan-scope-history').click();
    await expect(browse.getByTestId('plan-summary-monthly')).toContainText('0 clientes');
    await expect(browse.getByTestId('plan-summary-quarterly')).toContainText('0 clientes');
    await context.close();
  });
});
