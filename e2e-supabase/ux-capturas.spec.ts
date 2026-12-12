// Rama temporal de revisión de UX: no se integra. Imprime capturas en el log en base64.
import { test, expect, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { limaWeeksAhead, nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot, pickCalendarDate } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  const buf = await page.screenshot({ fullPage: true, type: 'jpeg', quality: 50 });
  const b64 = buf.toString('base64');
  const size = 8000;
  for (let i = 0; i * size < b64.length; i++) {
    console.log(`UXSHOT ${name} ${i} ${b64.slice(i * size, (i + 1) * size)}`);
  }
  console.log(`UXSHOT-END ${name}`);
}

test.describe.configure({ timeout: 180_000 });

test('capturas de UX de planes', async ({ browser }) => {
  const target = nextBookableLimaDate();
  const trainer = await createTestAccount('trainer');
  const duo = await createTestAccount('client');
  const plain = await createTestAccount('client');
  const noPlan = await createTestAccount('client');
  const accounts: TestAccount[] = [duo, plain, noPlan, trainer];
  try {
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, '10:00');
    await seedTrainerSlot(trainer.trainerId as string, target.isoDate, '11:00');

    for (const [label, viewport] of [['desktop', DESKTOP], ['mobile', MOBILE]] as const) {
      const ctx = await browser.newContext({ viewport });
      const p = await ctx.newPage();
      await signIn(p, trainer);
      await p.getByTestId('tab-programs').click();
      await expect(p.getByTestId('create-program-form')).toBeVisible();
      await shot(p, `${label}-entrenador-planes-vacio`);
      await ctx.close();
    }

    const tctx = await browser.newContext({ viewport: DESKTOP });
    const tp = await tctx.newPage();
    await signIn(tp, trainer);
    await tp.getByTestId('tab-programs').click();
    await tp.getByTestId('checkbox-duo').check();
    await shot(tp, 'desktop-entrenador-form-duo');
    await tp.getByTestId('checkbox-duo').uncheck();
    await createPlanAsTrainer(tp, { clientId: duo.userId, sessions: '8', duo: true, companionName: 'Ana Pérez' });
    await shot(tp, 'desktop-entrenador-plan-registrado');
    await tp.reload();
    await createPlanAsTrainer(tp, { clientId: plain.userId, sessions: '12' });
    await tctx.close();

    // Cliente sin plan (móvil)
    const nctx = await browser.newContext({ viewport: MOBILE });
    const np = await nctx.newPage();
    await signIn(np, noPlan);
    await shot(np, 'mobile-cliente-sin-plan');
    await nctx.close();

    // Cliente con plan pendiente (móvil): Mi Plan, horas, confirmación, después
    const cctx = await browser.newContext({ viewport: MOBILE });
    const cp = await cctx.newPage();
    await signIn(cp, plain);
    await expect(cp.getByTestId('client-program-pending')).toBeVisible();
    await shot(cp, 'mobile-cliente-plan-pendiente');
    await pickCalendarDate(cp, target);
    await cp.getByTestId(`time-slot-${trainer.trainerId}-10:00`).click();
    await cp.getByTestId('zone-gym').click();
    await shot(cp, 'mobile-cliente-horas');
    await cp.getByTestId('time-selection-confirm').click();
    await expect(cp.getByText('¡Reserva Confirmada!')).toBeVisible();
    await shot(cp, 'mobile-cliente-confirmada');
    await cp.getByRole('button', { name: 'Salir' }).click();
    await shot(cp, 'mobile-cliente-plan-activo');
    await cctx.close();

    // Cliente dúo (escritorio)
    const dctx = await browser.newContext({ viewport: DESKTOP });
    const dp = await dctx.newPage();
    await signIn(dp, duo);
    await bookGymSlot(dp, target, trainer.trainerId as string, '10:00');
    await pickCalendarDate(dp, target);
    await dp.getByTestId(`time-slot-${trainer.trainerId}-11:00`).click();
    await shot(dp, 'desktop-cliente-duo');
    await dctx.close();

    // Entrenador: vistas de Planes y Citas
    for (const [label, viewport] of [['desktop', DESKTOP], ['mobile', MOBILE]] as const) {
      const ctx = await browser.newContext({ viewport });
      const p = await ctx.newPage();
      await signIn(p, trainer);
      await p.getByTestId('tab-programs').click();
      const browse = p.getByTestId('plan-browse-section');
      await browse.scrollIntoViewIfNeeded();
      await shot(p, `${label}-entrenador-planes-resumen`);
      await browse.getByTestId('plan-summary-monthly').click();
      await browse.getByTestId('sessions-row-12').click();
      await browse.locator('[data-testid^="plan-client-row-"]').first().click();
      await shot(p, `${label}-entrenador-planes-clientes`);
      await p.getByTestId('tab-appointments').click();
      for (let i = 0; i < limaWeeksAhead(target.isoDate); i++) {
        await p.getByTitle('Semana siguiente').click();
      }
      await shot(p, `${label}-entrenador-citas`);
      await ctx.close();
    }
  } finally {
    for (const a of accounts) await deleteTestAccount(a);
  }
});
