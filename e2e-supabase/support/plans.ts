import { expect, type Page } from '@playwright/test';

export interface PlanInput {
  clientId: string;
  sessions: '8' | '12' | '16';
  planType?: 'monthly' | 'quarterly';
  duo?: boolean;
  companionName?: string;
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
