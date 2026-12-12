import { test, expect, Page } from '@playwright/test';

// Helpers

async function clearProgramStorage(page: Page) {
  await page.evaluate(() => {
    Object.keys(localStorage)
      .filter(k => k.includes('program') || k.includes('Program'))
      .forEach(k => localStorage.removeItem(k));
  });
}

async function navigateToPrograms(page: Page) {
  await page.goto('/trainer');
  await page.click('[data-testid="tab-programs"]');
  await expect(page.locator('[data-testid="program-list-view"]')).toBeVisible();
}

async function selectFirstClient(page: Page) {
  const firstCheckbox = page.locator('[data-testid^="client-checkbox-"]').first();
  if ((await firstCheckbox.count()) > 0) {
    await firstCheckbox.check();
  }
}

/**
 * Registra un plan desde el catálogo. Las fechas no se piden: el plan
 * empieza con la primera sesión que reserve el cliente.
 */
async function fillCreateProgramForm(
  page: Page,
  opts: {
    name?: string;
    planType?: 'monthly' | 'bimonthly' | 'quarterly' | 'custom';
    sessions?: '8' | '12' | '16' | 'other';
    customSessions?: number;
    durationDays?: number;
    description?: string;
    clientCheckboxTestId?: string;
  } = {}
) {
  const {
    name,
    planType = 'monthly',
    sessions = '12',
    customSessions,
    durationDays,
    description,
    clientCheckboxTestId,
  } = opts;

  await page.selectOption('[data-testid="select-plan-type"]', planType);
  if (planType === 'custom' && durationDays) {
    await page.fill('[data-testid="input-duration-days"]', String(durationDays));
  }
  await page.selectOption('[data-testid="select-sessions"]', sessions);
  if (sessions === 'other' && customSessions) {
    await page.fill('[data-testid="input-total-sessions"]', String(customSessions));
  }
  if (name) {
    await page.fill('[data-testid="input-program-name"]', name);
  }
  if (description) {
    await page.fill('[data-testid="input-description"]', description);
  }
  if (clientCheckboxTestId) {
    await page.check(`[data-testid="${clientCheckboxTestId}"]`);
  } else {
    await selectFirstClient(page);
  }
}

// ---------------------------------------------------------------------------
// Suite: Ver lista de programas activos
// ---------------------------------------------------------------------------

test.describe('Program List View', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/trainer');
    await clearProgramStorage(page);
    await page.reload();
    await page.click('[data-testid="tab-programs"]');
  });

  test('muestra estado vacío cuando no hay planes en curso', async ({ page }) => {
    await expect(page.locator('[data-testid="active-programs-empty"]')).toBeVisible();
    await expect(page.locator('[data-testid="active-programs-empty"]')).toContainText(
      'No hay planes en curso'
    );
  });

  test('muestra el contador de planes en curso en el heading', async ({ page }) => {
    await expect(page.locator('[data-testid="active-programs-count"]')).toContainText(
      'Planes en curso (0)'
    );
  });

  test('no muestra la sección historial cuando no hay programas expirados', async ({ page }) => {
    await expect(page.locator('[data-testid="historical-programs-section"]')).not.toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Suite: Crear programa — Happy Path
// ---------------------------------------------------------------------------

test.describe('Create Program - Happy Path', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/trainer');
    await clearProgramStorage(page);
    await page.reload();
    await page.click('[data-testid="tab-programs"]');
  });

  test('navega al tab Programas y muestra el formulario y la lista', async ({ page }) => {
    await expect(page.locator('[data-testid="section-program-list"]')).toBeVisible();
    await expect(page.locator('[data-testid="section-create-program"]')).toBeVisible();
    await expect(page.locator('[data-testid="create-program-form"]')).toBeVisible();
  });

  test('botón Registrar plan está deshabilitado sin cliente seleccionado', async ({ page }) => {
    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeDisabled();
  });

  test('el formulario no pide fechas y explica que el plan empieza con la primera reserva', async ({ page }) => {
    await expect(page.locator('[data-testid="input-start-date"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="input-end-date"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-start-note"]')).toContainText(
      'El plan empieza con la primera sesión que reserve el cliente.'
    );
    await expect(page.locator('[data-testid="plan-end-preview"]')).toContainText('vencería el');
  });

  test('el plan Otro pide los días de duración', async ({ page }) => {
    await expect(page.locator('[data-testid="input-duration-days"]')).toHaveCount(0);
    await page.selectOption('[data-testid="select-plan-type"]', 'custom');
    await expect(page.locator('[data-testid="input-duration-days"]')).toBeVisible();
  });

  test('el botón Limpiar resetea los campos', async ({ page }) => {
    await page.selectOption('[data-testid="select-plan-type"]', 'quarterly');
    await page.fill('[data-testid="input-program-name"]', 'Nombre temporal');

    await page.click('[data-testid="btn-clear-form"]');

    await expect(page.locator('[data-testid="input-program-name"]')).toHaveValue('');
    await expect(page.locator('[data-testid="select-plan-type"]')).toHaveValue('monthly');
    await expect(page.locator('[data-testid="select-sessions"]')).toHaveValue('12');
  });

  test('registra el plan y muestra banner de éxito', async ({ page }) => {
    await fillCreateProgramForm(page, { name: 'Plan E2E Exitoso' });

    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeEnabled();
    await page.click('[data-testid="btn-submit-program"]');

    await expect(page.locator('[data-testid="create-program-success"]')).toBeVisible();
    await expect(page.locator('[data-testid="create-program-success"]')).toContainText(
      'Plan E2E Exitoso'
    );
  });

  test('sin nombre usa el nombre sugerido del catálogo', async ({ page }) => {
    await fillCreateProgramForm(page, { planType: 'bimonthly', sessions: '8' });
    await page.click('[data-testid="btn-submit-program"]');

    await expect(page.locator('[data-testid="create-program-success"]')).toContainText(
      'Bimestral · 8 sesiones'
    );
  });

  test('el plan nuevo aparece en Planes en curso como pendiente, sin botón Renovar', async ({ page }) => {
    await fillCreateProgramForm(page, { name: 'Plan Listado' });
    await page.click('[data-testid="btn-submit-program"]');

    await expect(page.locator('[data-testid="create-program-success"]')).toBeVisible();

    await expect(page.locator('[data-testid="active-programs-grid"]')).toBeVisible();
    await expect(page.locator('[data-testid^="program-card-name-"]')).toContainText('Plan Listado');
    // Un plan pendiente aún no empezó: no se renueva hasta que esté vigente.
    await expect(page.locator('[data-testid^="renew-program-btn-"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Suite: Validaciones de formulario
// ---------------------------------------------------------------------------

test.describe('Create Program - Form Validation', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/trainer');
    await clearProgramStorage(page);
    await page.reload();
    await page.click('[data-testid="tab-programs"]');
  });

  test('el botón Registrar plan está deshabilitado sin clientes seleccionados', async ({ page }) => {
    await page.selectOption('[data-testid="select-plan-type"]', 'monthly');
    await page.selectOption('[data-testid="select-sessions"]', '12');
    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeDisabled();
  });

  test('el botón Registrar plan está deshabilitado si Otro no tiene días', async ({ page }) => {
    await page.selectOption('[data-testid="select-plan-type"]', 'custom');
    await selectFirstClient(page);
    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeDisabled();
  });

  test('el botón Registrar plan está deshabilitado si Otro no tiene sesiones', async ({ page }) => {
    await page.selectOption('[data-testid="select-sessions"]', 'other');
    await selectFirstClient(page);
    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeDisabled();
  });

  test('nombre y descripción son opcionales', async ({ page }) => {
    const firstCheckbox = page.locator('[data-testid^="client-checkbox-"]').first();
    test.skip((await firstCheckbox.count()) === 0, 'No hay clientes activos en el sistema de datos');
    await firstCheckbox.check();
    await expect(page.locator('[data-testid="btn-submit-program"]')).toBeEnabled();
  });
});

// ---------------------------------------------------------------------------
// Suite: Bloqueo si cliente ya tiene programa activo
// ---------------------------------------------------------------------------

test.describe('Active Program Conflict', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/trainer');
    await clearProgramStorage(page);
    await page.reload();
    await page.click('[data-testid="tab-programs"]');
  });

  test('muestra error si el cliente ya tiene un plan en curso', async ({ page }) => {
    // Create first program
    const firstCheckbox = page.locator('[data-testid^="client-checkbox-"]').first();
    const hasClients = (await firstCheckbox.count()) > 0;
    test.skip(!hasClients, 'No hay clientes activos en el sistema de datos');

    await fillCreateProgramForm(page, { name: 'Primer Programa' });
    await page.click('[data-testid="btn-submit-program"]');
    await expect(page.locator('[data-testid="create-program-success"]')).toBeVisible();

    // Try to create second program for same client
    await fillCreateProgramForm(page, { name: 'Segundo Programa Debe Fallar' });
    await page.click('[data-testid="btn-submit-program"]');

    await expect(page.locator('[data-testid="create-program-error"]')).toBeVisible();
    await expect(page.locator('[data-testid="create-program-error"]')).toContainText(
      'ya tiene un plan en curso'
    );
  });

  test('el formulario sigue disponible tras el error para corrección', async ({ page }) => {
    const firstCheckbox = page.locator('[data-testid^="client-checkbox-"]').first();
    const hasClients = (await firstCheckbox.count()) > 0;
    test.skip(!hasClients, 'No hay clientes activos en el sistema de datos');

    // Create first program
    await fillCreateProgramForm(page, { name: 'Primer Programa Conflict' });
    await page.click('[data-testid="btn-submit-program"]');
    await expect(page.locator('[data-testid="create-program-success"]')).toBeVisible();

    // Try duplicate
    await fillCreateProgramForm(page, { name: 'Segundo Programa Conflict' });
    await page.click('[data-testid="btn-submit-program"]');

    // Error is visible but form is still accessible
    await expect(page.locator('[data-testid="create-program-error"]')).toBeVisible();
    await expect(page.locator('[data-testid="create-program-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-clear-form"]')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Suite: Renovar programa
// ---------------------------------------------------------------------------

test.describe('Renew Program', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/trainer');
    await clearProgramStorage(page);
    await page.reload();
    await page.click('[data-testid="tab-programs"]');

    // Un plan registrado desde el formulario queda pendiente hasta la primera
    // reserva, así que estas pruebas usan un plan ya vigente de los datos.
  });

  test('botón "Renovar Programa" abre el modal con la información del programa', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();

    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="renew-modal-program-name"]')).not.toBeEmpty();
    await expect(page.locator('[data-testid="renew-modal-clients"]')).toBeVisible();
    await expect(page.locator('[data-testid="renew-modal-sessions-used"]')).toBeVisible();
  });

  test('modal muestra el input de sesiones nuevas pre-cargado con el total del programa', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();

    const inputValue = await page.locator('[data-testid="input-new-sessions"]').inputValue();
    expect(Number(inputValue)).toBeGreaterThan(0);
  });

  test('el botón × cierra el modal sin renovar', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();

    await page.click('[data-testid="renew-modal-close-x"]');
    await expect(page.locator('[data-testid="renew-modal"]')).not.toBeVisible();
  });

  test('el botón Cancelar cierra el modal sin renovar', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();

    await page.click('[data-testid="renew-modal-cancel"]');
    await expect(page.locator('[data-testid="renew-modal"]')).not.toBeVisible();
  });

  test('renueva programa exitosamente y el modal se cierra', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();

    await page.fill('[data-testid="input-new-sessions"]', '20');
    await page.click('[data-testid="renew-modal-submit"]');

    await expect(page.locator('[data-testid="renew-modal"]')).not.toBeVisible();
  });

  test('el programa renovado aparece como activo en la lista', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await page.fill('[data-testid="input-new-sessions"]', '20');
    await page.click('[data-testid="renew-modal-submit"]');

    await expect(page.locator('[data-testid="renew-modal"]')).not.toBeVisible();
    // A program card (the renewed one) should still be in the active grid
    await expect(page.locator('[data-testid="active-programs-grid"]')).toBeVisible();
    await expect(page.locator('[data-testid^="program-card-name-"]').first()).toBeVisible();
  });

  test('el programa anterior aparece en el historial tras renovar', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await page.fill('[data-testid="input-new-sessions"]', '15');
    await page.click('[data-testid="renew-modal-submit"]');

    await expect(page.locator('[data-testid="renew-modal"]')).not.toBeVisible();
    await expect(page.locator('[data-testid="historical-programs-section"]')).toBeVisible();
    await expect(page.locator('[data-testid="historical-programs-table"]')).toBeVisible();
  });

  test('el botón Renovar está deshabilitado si newSessions < 1', async ({ page }) => {
    const renewBtn = page.locator('[data-testid^="renew-program-btn-"]').first();
    const hasProg = (await renewBtn.count()) > 0;
    test.skip(!hasProg, 'No hay programas activos para renovar');

    await renewBtn.click();
    await expect(page.locator('[data-testid="renew-modal"]')).toBeVisible();

    await page.fill('[data-testid="input-new-sessions"]', '0');
    await expect(page.locator('[data-testid="renew-modal-submit"]')).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// Suite: Navegación de tabs
// ---------------------------------------------------------------------------

test.describe('Trainer Dashboard Navigation', () => {
  test('puede navegar entre los tres tabs del dashboard', async ({ page }) => {
    await page.goto('/trainer');

    await page.click('[data-testid="tab-appointments"]');
    await expect(page.locator('[data-testid="tab-programs"]')).toBeVisible();

    await page.click('[data-testid="tab-schedule"]');
    await expect(page.locator('[data-testid="tab-programs"]')).toBeVisible();

    await page.click('[data-testid="tab-programs"]');
    await expect(page.locator('[data-testid="section-program-list"]')).toBeVisible();
    await expect(page.locator('[data-testid="section-create-program"]')).toBeVisible();
  });
});
