import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, devices, type Browser, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';

/**
 * Revisión de interfaz del botón de avisos (PRD avisos-reservas): cada estado del
 * botón en teléfono y computadora, dentro del encabezado de cliente y entrenador.
 * La app pide la clave pública a la función `notices` (claves hito 3). El Supabase local no
 * tiene claves VAPID, así que la respuesta se simula con una clave pública de prueba sin
 * clave privada; sin clave el botón no se muestra.
 * El celular se simula en el navegador: nunca se pide una suscripción real.
 */

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;
const SM_BREAKPOINT = 640;
/** Tamaño mínimo de un control táctil (WCAG 2.2, 2.5.8). */
const MIN_TARGET = 24;
const OUT_DIR = join('ux-capturas', 'avisos');

type DeviceState = 'off' | 'on' | 'error' | 'needs-install' | 'blocked' | 'unsupported';

/** Clave pública VAPID solo de prueba: no existe su clave privada. */
const TEST_VAPID_PUBLIC_KEY =
  'BLoDZgY95PM5TqSpaJ4ZygVachK6E3y41vtTqFfwIYffjz7tWCHuPYdYFVffcvZq_4wqGZZ0YXL9c5adVgsXGTY';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const FAKE_SUBSCRIPTION = {
  endpoint: 'https://push.example.test/nivel-e2e',
  keys: { p256dh: 'BPrueba', auth: 'prueba' },
};

/** Simula el celular antes de cargar la app: permiso, soporte y suscripción. */
async function deviceContext(browser: Browser, viewport: { width: number; height: number }, state: DeviceState) {
  const iphone = state === 'needs-install';
  const context = await browser.newContext({
    viewport,
    ...(iphone ? { userAgent: devices['iPhone 13'].userAgent, hasTouch: true } : {}),
  });
  if (state === 'on' || state === 'error') await context.grantPermissions(['notifications']);
  // La función responde la clave de prueba; el resto de llamadas a notices sigue a Supabase local
  await context.route('**/functions/v1/notices', async (route) => {
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (method !== 'GET') return route.continue();
    return route.fulfill({ status: 200, headers: CORS, json: { publicKey: TEST_VAPID_PUBLIC_KEY } });
  });
  await context.addInitScript(
    ({ state: s, fake }) => {
      const w = window as unknown as Record<string, unknown>;
      // El Chromium sin interfaz de CI puede no traer PushManager ni Notification:
      // el celular simulado sí los tiene, salvo en el estado sin soporte.
      if (s !== 'unsupported' && !('PushManager' in window)) w.PushManager = function PushManager() {};
      if (!('Notification' in window)) {
        const current: NotificationPermission = s === 'on' || s === 'error' ? 'granted' : 'default';
        w.Notification = Object.assign(function Notification() {}, {
          get permission() {
            return current;
          },
          requestPermission: async () => current,
        });
      }
      if (s === 'unsupported') delete w.PushManager;
      // El Chromium sin interfaz niega los avisos de entrada; un celular nuevo aún no ha respondido.
      // grantPermissions no cambia ese permiso en el Chromium de CI: se simula aquí.
      const permission = { off: 'default', on: 'granted', error: 'granted' } as Record<string, NotificationPermission>;
      if (permission[s]) {
        Object.defineProperty(Notification, 'permission', { get: () => permission[s] });
      }
      if (s === 'blocked') {
        Object.defineProperty(Notification, 'permission', { get: () => 'denied' });
      }
      if (s === 'on') {
        const subscription = { ...fake, toJSON: () => fake, unsubscribe: async () => true };
        ServiceWorkerContainer.prototype.getRegistration = async () =>
          ({ pushManager: { getSubscription: async () => subscription } }) as unknown as ServiceWorkerRegistration;
      }
      if (s === 'error') {
        ServiceWorkerContainer.prototype.register = async () => {
          throw new Error('sin servicio de push');
        };
      }
    },
    { state, fake: FAKE_SUBSCRIPTION },
  );
  return context;
}

/** El botón (o su aviso) cabe en la pantalla, se lee entero y es fácil de tocar. */
async function checkHeader(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ minTarget, smBreakpoint }) => {
      const problems: string[] = [];
      const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > vw + 1) {
        problems.push(`la página se desplaza a lo ancho (${document.documentElement.scrollWidth} > ${vw})`);
      }
      const header = document.querySelector('[data-testid="page-header"]');
      const items = Array.from(
        document.querySelectorAll(
          '[data-testid="notifications-toggle"], [data-testid="notifications-status"], [data-testid="notifications-install-help"], [data-testid="page-header"] [role="alert"]',
        ),
      );
      for (const el of items) {
        const r = el.getBoundingClientRect();
        const id = el.getAttribute('data-testid') ?? 'alert';
        if (header && !header.contains(el)) problems.push(`${id} fuera del encabezado`);
        if (r.left < -0.5 || r.right > vw + 0.5) problems.push(`${id} se sale de la pantalla (${r.left}-${r.right} de ${vw})`);
        if (el.scrollWidth > el.clientWidth + 1) problems.push(`${id} corta su texto`);
      }
      const button = document.querySelector('[data-testid="notifications-toggle"]');
      if (button) {
        const r = button.getBoundingClientRect();
        if (r.height < minTarget || r.width < minTarget) problems.push(`botón de avisos pequeño (${r.width}x${r.height})`);
      }
      // Los botones de la cuenta quedan en una sola fila; la ayuda, el error o el estado van debajo de todos
      const signOut = header
        ? Array.from(header.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Cerrar sesión')
        : undefined;
      const note = document.querySelector(
        '[data-testid="notifications-install-help"], [data-testid="page-header"] [role="alert"], [data-testid="notifications-status"]',
      );
      if (signOut && button) {
        const a = button.getBoundingClientRect();
        const s = signOut.getBoundingClientRect();
        if (Math.abs(a.top + a.height / 2 - (s.top + s.height / 2)) > 2) {
          problems.push(`"Cerrar sesión" no queda en la fila del botón de avisos (${a.top} vs ${s.top})`);
        }
      }
      if (signOut && note && note.getBoundingClientRect().top < signOut.getBoundingClientRect().bottom - 0.5) {
        problems.push('la ayuda, el error o el estado de avisos no va debajo de los botones');
      }
      // En el teléfono el encabezado se alinea a la izquierda: el texto empieza en el borde del título
      const title = header?.querySelector('h1');
      if (note && title && vw < smBreakpoint) {
        const n = note.getBoundingClientRect().left;
        const t = title.getBoundingClientRect().left;
        if (Math.abs(n - t) > 1) problems.push(`en el teléfono el texto de avisos (${n}) no empieza donde el título (${t})`);
      }
      return problems;
    },
    { minTarget: MIN_TARGET, smBreakpoint: SM_BREAKPOINT },
  );
}

async function capture(page: Page, viewport: string, screen: string): Promise<string[]> {
  const dir = join(OUT_DIR, viewport);
  mkdirSync(dir, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: join(dir, `${screen}.jpg`), type: 'jpeg', quality: 60 });
  return (await checkHeader(page)).map((p) => `[${viewport} ${screen}] ${p}`);
}

async function openAs(browser: Browser, viewport: { width: number; height: number }, state: DeviceState, account: TestAccount) {
  const context = await deviceContext(browser, viewport, state);
  const page = await context.newPage();
  await signIn(page, account);
  const support = await page.evaluate(() => ({
    serviceWorker: 'serviceWorker' in navigator,
    pushManager: 'PushManager' in window,
    notification: 'Notification' in window,
    permission: typeof Notification === 'undefined' ? 'sin Notification' : Notification.permission,
  }));
  console.log(`[${viewport.width}x${viewport.height} ${state}] ${JSON.stringify(support)}`);
  return { context, page };
}

test.describe('revisión de interfaz: botón de avisos', () => {
  let client: TestAccount | undefined;
  let trainer: TestAccount | undefined;

  test.beforeAll(async () => {
    test.setTimeout(60_000);
    client = await createTestAccount('client');
    trainer = await createTestAccount('trainer');
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(trainer);
  });

  for (const viewport of VIEWPORTS) {
    test(`estados del botón de avisos en ${viewport.name}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const problems: string[] = [];

      // Apagado: cliente y entrenador; se llega con el teclado y se ve el foco
      for (const [who, account] of [
        ['cliente', client],
        ['entrenador', trainer],
      ] as const) {
        const { context, page } = await openAs(browser, viewport, 'off', account as TestAccount);
        const toggle = page.getByTestId('notifications-toggle');
        await expect(toggle).toHaveText('Activar avisos');
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        // Con el teclado (Tab) desde el título, como lo haría la persona: así el navegador muestra el foco
        await page.getByRole('heading', { level: 1 }).click();
        const visited: string[] = [];
        for (let i = 0; i < 10 && !(await toggle.evaluate((el) => el === document.activeElement)); i++) {
          await page.keyboard.press('Tab');
          visited.push(await page.evaluate(() => (document.activeElement?.textContent ?? '').trim().slice(0, 30)));
        }
        await expect(toggle, `${who}: Tab no llega al botón de avisos (pasó por: ${visited.join(' | ')})`).toBeFocused();
        const focus = await toggle.evaluate((el) => {
          const s = getComputedStyle(el);
          return { visible: el.matches(':focus-visible'), style: s.outlineStyle, width: parseFloat(s.outlineWidth), shadow: s.boxShadow };
        });
        expect(
          (focus.style !== 'none' && focus.width > 0) || focus.shadow !== 'none',
          `${who}: el botón de avisos no muestra el foco del teclado (${JSON.stringify(focus)})`,
        ).toBe(true);
        problems.push(...(await capture(page, viewport.name, `${who}-01-apagado`)));
        await context.close();
      }

      // Activado: el celular ya tenía avisos
      {
        const { context, page } = await openAs(browser, viewport, 'on', client as TestAccount);
        await expect(page.getByTestId('notifications-toggle')).toHaveText('Avisos activados');
        await expect(page.getByTestId('notifications-toggle')).toHaveAttribute('aria-pressed', 'true');
        problems.push(...(await capture(page, viewport.name, 'cliente-02-activado')));
        await context.close();
      }

      // Error al activar: el mensaje se lee junto al botón y se puede reintentar
      {
        const { context, page } = await openAs(browser, viewport, 'error', client as TestAccount);
        await page.getByTestId('notifications-toggle').click();
        await expect(page.getByRole('alert').filter({ hasText: 'No se pudieron activar los avisos' })).toBeVisible();
        await expect(page.getByTestId('notifications-toggle')).toBeEnabled();
        problems.push(...(await capture(page, viewport.name, 'cliente-03-error')));
        await context.close();
      }

      // iPhone en Safari: explica cómo agregar Nivel a la pantalla de inicio
      {
        const { context, page } = await openAs(browser, viewport, 'needs-install', client as TestAccount);
        await page.getByTestId('notifications-toggle').click();
        await expect(page.getByTestId('notifications-install-help')).toContainText('Agregar a inicio');
        problems.push(...(await capture(page, viewport.name, 'cliente-04-iphone-instalar')));
        await context.close();
      }

      // Permiso bloqueado y navegador sin avisos: texto en lugar del botón
      for (const [state, text, screen] of [
        ['blocked', 'Avisos bloqueados', 'cliente-05-bloqueado'],
        ['unsupported', 'no recibe avisos', 'cliente-06-sin-soporte'],
      ] as const) {
        const { context, page } = await openAs(browser, viewport, state, client as TestAccount);
        await expect(page.getByTestId('notifications-status')).toContainText(text);
        await expect(page.getByTestId('notifications-toggle')).toHaveCount(0);
        problems.push(...(await capture(page, viewport.name, screen)));
        await context.close();
      }

      if (problems.length) console.log(problems.join('\n'));
      expect(problems, 'problemas de interfaz en el botón de avisos').toEqual([]);
    });
  }
});
