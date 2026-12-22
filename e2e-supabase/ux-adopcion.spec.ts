import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate, type LimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

/**
 * Revisión final de experiencia del PRD adopcion-app-vs-chat, en teléfono y computadora:
 * - acceso con Google primero (hito 3),
 * - «Tu hora de siempre» del cliente, antes y después del toque (hito 2),
 * - «Registrar una cita» del entrenador: formulario, confirmación y error (hito 2b).
 * En cada pantalla exige: sin desplazamiento horizontal, controles de al menos 40px de alto,
 * todos con nombre accesible, y foco visible al recorrer con Tab. Guarda una captura de cada
 * pantalla y la imprime en el registro (el proxy no deja bajar artefactos de CI).
 */

const OUT_DIR = join('ux-capturas', 'adopcion');
const MIN_HEIGHT = 40;

interface Config {
  name: string;
  options: BrowserContextOptions;
  usualTime: string;
  registerTime: string;
}

const CONFIGS: Config[] = [
  {
    name: '390x844',
    options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    usualTime: '07:30',
    registerTime: '10:30',
  },
  { name: '1440x900', options: { viewport: { width: 1440, height: 900 } }, usualTime: '09:30', registerTime: '11:30' },
];

async function checkScreen(page: Page): Promise<string[]> {
  return page.evaluate((minHeight) => {
    const issues: string[] = [];
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const describe = (el: Element) => {
      const id = el.getAttribute('data-testid');
      return id ? `[${id}]` : `${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}"`;
    };
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      issues.push(`[desborde] la página mide ${document.documentElement.scrollWidth}px de ancho (${window.innerWidth}px)`);
    }
    const controls = Array.from(document.querySelectorAll('button, a[href], select, input:not([type="hidden"])')).filter(
      (el) => visible(el) && !el.closest('.react-datepicker'),
    );
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
      if (!inline && Math.round(r.height) < minHeight) {
        issues.push(`[tamaño] ${describe(el)} mide ${Math.round(r.height)}px de alto (${minHeight}px)`);
      }
      const labelled =
        (el.getAttribute('aria-label') || '').trim() ||
        (el.getAttribute('aria-labelledby') || '').trim() ||
        (el.textContent || '').trim() ||
        ((el as HTMLInputElement).labels?.length ?? 0) > 0 ||
        (el.getAttribute('placeholder') || '').trim() ||
        (el.getAttribute('title') || '').trim();
      if (!labelled) issues.push(`[nombre] ${describe(el)} no tiene nombre accesible`);
    }
    return issues;
  }, MIN_HEIGHT);
}

/** Recorre con Tab los primeros controles y exige que el foco se vea (anillo, borde o sombra). */
async function checkFocus(page: Page, stops = 6): Promise<string[]> {
  const issues: string[] = [];
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => undefined);
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const result = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      if (el.closest('.react-datepicker')) return { name: 'calendario', visible: true };
      const s = getComputedStyle(el);
      const ring = s.boxShadow && s.boxShadow !== 'none';
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      const id = el.getAttribute('data-testid');
      return {
        name: id ? `[${id}]` : `${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}"`,
        visible: Boolean(ring || outline),
      };
    });
    if (result && !result.visible) issues.push(`[foco] ${result.name} no muestra el foco`);
  }
  return issues;
}

async function capture(page: Page, config: Config, screen: string, issues: string[], focusStops = 0) {
  const dir = join(OUT_DIR, config.name);
  mkdirSync(dir, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  const file = join(dir, `${screen}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 45, fullPage: true });
  console.log(`[captura ${config.name} ${screen}] ${readFileSync(file).toString('base64')}`);
  for (const issue of await checkScreen(page)) issues.push(`${config.name} ${screen} ${issue}`);
  if (focusStops > 0) {
    for (const issue of await checkFocus(page, focusStops)) issues.push(`${config.name} ${screen} ${issue}`);
  }
}

async function open(browser: Browser, config: Config, account?: TestAccount): Promise<Page> {
  const context = await browser.newContext(config.options);
  const page = await context.newPage();
  if (account) await signIn(page, account);
  return page;
}

test.describe('revisión final de experiencia de la adopción', () => {
  const first = nextBookableLimaDate();
  const second: LimaDate = nextBookableLimaDate(new Date(`${first.isoDate}T17:00:00Z`));
  let trainer: TestAccount | undefined;
  const clients: Record<string, { usual: TestAccount; registered: TestAccount }> = {};

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    trainer = await createTestAccount('trainer');
    const trainerId = trainer.trainerId as string;
    // Las cuentas se crean antes de entrar como entrenador: el formulario de planes
    // carga la lista de clientes una sola vez al abrir el panel.
    for (const config of CONFIGS) {
      clients[config.name] = { usual: await createTestAccount('client'), registered: await createTestAccount('client') };
    }
    const trainerPage = await browser.newPage();
    await signIn(trainerPage, trainer);
    for (const config of CONFIGS) {
      const { usual, registered } = clients[config.name];
      await seedTrainerSlot(trainerId, first.isoDate, config.usualTime);
      await seedTrainerSlot(trainerId, second.isoDate, config.usualTime);
      await seedTrainerSlot(trainerId, first.isoDate, config.registerTime);
      await createPlanAsTrainer(trainerPage, { clientId: usual.userId, sessions: '8' });
      await createPlanAsTrainer(trainerPage, { clientId: registered.userId, sessions: '8' });

      const clientPage = await browser.newPage();
      await signIn(clientPage, usual);
      await bookGymSlot(clientPage, first, trainerId, config.usualTime);
      await clientPage.context().close();
    }
    await trainerPage.context().close();
  });

  test.afterAll(async () => {
    for (const pair of Object.values(clients)) {
      await deleteTestAccount(pair.usual);
      await deleteTestAccount(pair.registered);
    }
    await deleteTestAccount(trainer);
  });

  for (const config of CONFIGS) {
    test(`pantallas del PRD en ${config.name}`, async ({ browser }) => {
      test.setTimeout(240_000);
      const issues: string[] = [];
      const { usual, registered } = clients[config.name];

      // 1. Acceso: Google primero y la explicación de la primera vez
      const login = await open(browser, config);
      await login.goto('/login');
      await expect(login.getByTestId('login-first-time')).toBeVisible();
      await capture(login, config, '01-acceso', issues, 5);
      await login.context().close();

      // 2. Tu hora de siempre, antes y después del toque
      const client = await open(browser, config, usual);
      const option = client.getByTestId(`usual-booking-option-${second.isoDate}`);
      await expect(option).toBeVisible();
      await client.getByTestId('usual-booking').scrollIntoViewIfNeeded();
      await capture(client, config, '02-hora-de-siempre', issues);
      await option.click();
      await expect(client.getByTestId('usual-booking-confirmed')).toBeVisible();
      // Con la reserva hecha ya no queda ningún botón en "Reservando…" y el día sale de la lista
      await expect(client.getByTestId('usual-booking').getByText('Reservando…')).toHaveCount(0);
      await expect(option).toHaveCount(0);
      await capture(client, config, '03-hora-de-siempre-lista', issues);
      await client.context().close();

      // 3. Registrar una cita: formulario lleno, confirmación y error por duplicado
      const coach = await open(browser, config, trainer);
      await coach.getByTestId('tab-appointments').click();
      await coach.getByTestId('register-attendance-open').click();
      await coach.getByTestId('register-attendance-client').selectOption(registered.userId);
      await coach.getByTestId(`register-attendance-day-${first.isoDate}`).click();
      await coach.getByTestId(`register-attendance-time-${config.registerTime}`).click();
      await capture(coach, config, '04-registrar-cita', issues);
      await coach.getByTestId('register-attendance-submit').click();
      await expect(coach.getByTestId('register-attendance-confirmed')).toBeVisible();
      await capture(coach, config, '05-registrar-cita-lista', issues);

      await coach.getByTestId('register-attendance-client').selectOption(registered.userId);
      await coach.getByTestId(`register-attendance-day-${first.isoDate}`).click();
      const sameTime = coach.getByTestId(`register-attendance-time-${config.registerTime}`);
      if (await sameTime.count()) {
        await sameTime.click();
        await coach.getByTestId('register-attendance-submit').click();
        await expect(coach.getByTestId('register-attendance-error')).toContainText('ya tiene una cita a esa hora');
      }
      await capture(coach, config, '06-registrar-cita-error', issues, 6);
      await coach.context().close();

      console.log(`[${config.name}] ${issues.length} problemas de experiencia\n${issues.join('\n')}`);
      expect(issues, `${config.name}: pantallas del PRD sin problemas de experiencia`).toEqual([]);
    });
  }
});
