import { expect, type Page } from '@playwright/test';
import type { TestAccount } from './accounts';

/** Inicia sesión por la pantalla real de la app con una cuenta temporal. */
export async function signIn(page: Page, account: TestAccount): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-email').fill(account.email);
  await page.getByTestId('login-password').fill(account.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(account.role === 'trainer' ? /\/trainer/ : /\/client/);
}
