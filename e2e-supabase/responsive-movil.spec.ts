import { test, expect, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';

/** Pantalla de un teléfono común (iPhone 12/13/14). */
const MOBILE = { width: 390, height: 844 };
/** Alto máximo del título en móvil: dos líneas de texto como mucho. */
const MAX_TITLE_HEIGHT = 80;
/** Ancho mínimo de cada día en la semana del entrenador para que los nombres no se monten. */
const MIN_DAY_WIDTH = 80;

async function expectNoHorizontalOverflow(page: Page, where: string): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `${where}: la página se sale ${scrollWidth - clientWidth}px de la pantalla`).toBeLessThanOrEqual(
    clientWidth,
  );
}

async function expectCompactTitle(page: Page, where: string): Promise<void> {
  const box = await page.locator('h1').first().boundingBox();
  expect(box, `${where}: no hay título`).not.toBeNull();
  expect(box!.height, `${where}: el título ocupa ${box!.height}px de alto`).toBeLessThanOrEqual(MAX_TITLE_HEIGHT);
}

test.describe('pantallas en móvil', () => {
  let trainer: TestAccount | undefined;
  let client: TestAccount | undefined;

  test.beforeAll(async () => {
    trainer = await createTestAccount('trainer');
    client = await createTestAccount('client');
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  test('la pantalla del cliente cabe en el ancho del teléfono', async ({ browser }) => {
    const context = await browser.newContext({ viewport: MOBILE });
    const page = await context.newPage();
    await signIn(page, client as TestAccount);

    await expectNoHorizontalOverflow(page, 'cliente');
    await expectCompactTitle(page, 'cliente');
    await context.close();
  });

  test('el panel del entrenador cabe en el ancho del teléfono y la semana se lee', async ({ browser }) => {
    const context = await browser.newContext({ viewport: MOBILE });
    const page = await context.newPage();
    await signIn(page, trainer as TestAccount);

    await expectNoHorizontalOverflow(page, 'entrenador, disponibilidad');
    await expectCompactTitle(page, 'entrenador');

    await page.getByTestId('tab-appointments').click();
    const dayHeaders = page.locator('[data-testid^="week-day-header-"]');
    await expect(dayHeaders).toHaveCount(7);
    await expectNoHorizontalOverflow(page, 'entrenador, citas');
    for (const header of await dayHeaders.all()) {
      const box = await header.boundingBox();
      expect(box!.width, 'cada día de la semana necesita espacio para su nombre').toBeGreaterThanOrEqual(MIN_DAY_WIDTH);
    }

    await page.getByTestId('tab-programs').click();
    await expect(page.getByText('Registrar nuevo plan')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'entrenador, planes');
    await context.close();
  });
});
