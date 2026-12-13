import { expect, type Page } from '@playwright/test';

export interface PlanInput {
  clientId: string;
  sessions: '8' | '12' | '16';
  planType?: 'monthly' | 'quarterly';
  duo?: boolean;
  companionName?: string;
  /** Fecha de inicio YYYY-MM-DD (hito 10); sin ella el plan empieza con la primera reserva. */
  startDate?: string;
}

/** Desde el panel del entrenador ya abierto, registra un plan en la pestaña Planes. */
export async function createPlanAsTrainer(page: Page, plan: PlanInput): Promise<void> {
  await page.getByTestId('tab-programs').click();
  await page.getByTestId('select-plan-type').selectOption(plan.planType ?? 'monthly');
  await page.getByTestId('select-sessions').selectOption(plan.sessions);
  if (plan.duo) {
    await page.getByTestId('checkbox-duo').check();
    if (plan.companionName) {
      await page.getByTestId('input-companion-name').fill(plan.companionName);
    }
  }
  if (plan.startDate) {
    await page.getByTestId('input-start-date').fill(plan.startDate);
  }
  const clientBox = page.getByTestId(`client-checkbox-${plan.clientId}`);
  await expect(clientBox, 'el cliente temporal no aparece en el formulario de planes').toBeVisible();
  await clientBox.check();
  await page.getByTestId('btn-submit-program').click();

  const outcome = await Promise.race([
    page.getByTestId('create-program-success').waitFor({ timeout: 15_000 }).then(() => 'ok'),
    page
      .getByTestId('create-program-error')
      .waitFor({ timeout: 15_000 })
      .then(async () => `error en pantalla: ${await page.getByTestId('create-program-error').innerText()}`),
  ]).catch(() => 'sin respuesta al registrar el plan');
  expect(outcome, 'el plan no se registró').toBe('ok');
}

/**
 * Mi Plan del cliente muestra "usadas / total". Espera a que la tarjeta cargue
 * (tras una recarga puede tardar bajo carga en CI) y, si no coincide, el error
 * dice qué mostraba la pantalla.
 */
export async function expectSessionsProgress(page: Page, expected: string, message?: string): Promise<void> {
  await expect(page.getByTestId('client-program-progress'), message).toHaveText(expected, { timeout: 15_000 });
}

