import { test, expect } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';

test.describe('inicio de sesión real contra Supabase local', () => {
  test.describe('entrenador', () => {
    let trainer: TestAccount | undefined;
    test.beforeAll(async () => {
      trainer = await createTestAccount('trainer');
    });
    test.afterAll(async () => {
      await deleteTestAccount(trainer);
    });

    test('entra con correo y contraseña y ve su panel con Planes', async ({ page }) => {
      await signIn(page, trainer as TestAccount);
      await expect(page.getByTestId('tab-programs')).toBeVisible();
    });
  });

  test.describe('cliente', () => {
    let client: TestAccount | undefined;
    test.beforeAll(async () => {
      client = await createTestAccount('client');
    });
    test.afterAll(async () => {
      await deleteTestAccount(client);
    });

    test('entra con correo y contraseña y ve su pantalla de citas', async ({ page }) => {
      await signIn(page, client as TestAccount);
      await expect(page.getByTestId('link-my-appointments')).toBeVisible();
    });
  });
});
