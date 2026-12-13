import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, grantGymAdmin, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot, pickCalendarDate } from './support/booking';
import { createPlanAsTrainer } from './support/plans';

/**
 * Revisión de interfaz: recorre las pantallas de cliente, entrenador y administrador
 * en teléfono y computadora, guarda una captura de cada una en `ux-capturas/` y
 * comprueba que ningún elemento se salga de los márgenes de su página o de su ventana.
 */

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;

/** Margen mínimo entre una ventana (modal) y el borde de la pantalla. */
const DIALOG_MIN_GAP = 12;
/** Separación mínima entre dos tarjetas de la página, una debajo de otra. */
const CARD_MIN_GAP = 16;
/** Relleno máximo de una tarjeta de página en el teléfono, igual al margen de la página. */
const MOBILE_CARD_MAX_PADDING = 16;
/** Ancho bajo el cual la pantalla se considera de teléfono (punto sm de Tailwind). */
const SM_BREAKPOINT = 640;
const SLOT_TIME = '10:00';
const OUT_DIR = 'ux-capturas';

interface MarginIssue {
  screen: string;
  kind: 'page' | 'dialog' | 'overflow' | 'align' | 'gap' | 'padding' | 'capitalize' | 'scroll';
  element: string;
  left: number;
  right: number;
  limitLeft: number;
  limitRight: number;
}

/**
 * Busca elementos visibles que se salen del área de contenido: el contenedor con
 * margen que está dentro de <main> (o la pantalla, para las ventanas modales).
 * Lo que vive dentro de un contenedor con desplazamiento horizontal no cuenta:
 * se revisa el contenedor, no su contenido.
 */
async function findMarginIssues(page: Page, screen: string): Promise<MarginIssue[]> {
  const raw = await page.evaluate(
    ({ dialogGap, cardGap, mobilePadding, smBreakpoint }) => {
      const issues: Omit<MarginIssue, 'screen'>[] = [];
      const describe = (el: Element): string => {
        const testId = el.getAttribute('data-testid');
        const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const cls = (el.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.');
        return `${el.tagName.toLowerCase()}${testId ? `[${testId}]` : ''}${cls ? `.${cls}` : ''} "${text}"`;
      };
      const isVisible = (el: Element): boolean => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.opacity === '0') return false;
        if (style.position === 'absolute' && style.clip.startsWith('rect(0')) return false;
        return true;
      };
      const clippedBy = (el: Element, stop: Element): boolean => {
        let p = el.parentElement;
        while (p && p !== stop) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden') return true;
          p = p.parentElement;
        }
        return false;
      };
      const insideFixed = (el: Element): boolean => {
        let p: Element | null = el;
        while (p) {
          if (getComputedStyle(p).position === 'fixed') return true;
          p = p.parentElement;
        }
        return false;
      };

      const docEl = document.documentElement;
      if (docEl.scrollWidth > docEl.clientWidth) {
        issues.push({
          kind: 'overflow',
          element: 'html',
          left: 0,
          right: docEl.scrollWidth,
          limitLeft: 0,
          limitRight: docEl.clientWidth,
        });
      }

      // Página: el contenedor con margen dentro de <main>
      const main = document.querySelector('main');
      const container = (main?.firstElementChild as HTMLElement | null) ?? main;
      if (container) {
        const cs = getComputedStyle(container);
        const box = container.getBoundingClientRect();
        const limitLeft = box.left + parseFloat(cs.paddingLeft);
        const limitRight = box.right - parseFloat(cs.paddingRight);
        for (const el of Array.from(container.querySelectorAll('*'))) {
          if (!isVisible(el) || insideFixed(el) || clippedBy(el, container)) continue;
          const r = el.getBoundingClientRect();
          if (r.left < limitLeft - 0.5 || r.right > limitRight + 0.5) {
            issues.push({ kind: 'page', element: describe(el), left: r.left, right: r.right, limitLeft, limitRight });
          }
        }
      }

      if (container) {
        const cs = getComputedStyle(container);
        const box = container.getBoundingClientRect();
        const limitLeft = box.left + parseFloat(cs.paddingLeft);
        const limitRight = box.right - parseFloat(cs.paddingRight);

        // El título de la página empieza en el borde del contenido, como las tarjetas
        const title = container.querySelector('h1');
        if (title && isVisible(title)) {
          const range = document.createRange();
          range.selectNodeContents(title);
          const textLeft = range.getBoundingClientRect().left;
          if (Math.abs(textLeft - limitLeft) > 1) {
            issues.push({ kind: 'align', element: describe(title), left: textLeft, right: textLeft, limitLeft, limitRight: limitLeft });
          }
        }

        // Tarjetas de la página: separadas entre sí y con relleno corto en el teléfono
        const cards = Array.from(container.querySelectorAll('.shadow-lg'))
          .filter((el) => isVisible(el) && !insideFixed(el))
          .filter((el, _i, all) => !all.some((other) => other !== el && other.contains(el)))
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        for (let i = 1; i < cards.length; i++) {
          const above = cards[i - 1].getBoundingClientRect();
          const below = cards[i].getBoundingClientRect();
          if (below.top - above.bottom < cardGap - 0.5) {
            issues.push({ kind: 'gap', element: describe(cards[i]), left: above.bottom, right: below.top, limitLeft: cardGap, limitRight: cardGap });
          }
        }
        if (docEl.clientWidth < smBreakpoint) {
          for (const card of cards) {
            let padding = parseFloat(getComputedStyle(card).paddingLeft);
            if (padding === 0 && card.lastElementChild) padding = parseFloat(getComputedStyle(card.lastElementChild).paddingLeft);
            if (padding > mobilePadding + 0.5) {
              const r = card.getBoundingClientRect();
              issues.push({ kind: 'padding', element: describe(card), left: r.left, right: r.left + padding, limitLeft: r.left, limitRight: r.left + mobilePadding });
            }
          }
        }

        // Fechas en español: solo la primera letra en mayúscula ("14 de diciembre", no "14 De Diciembre")
        for (const el of Array.from(container.querySelectorAll('*'))) {
          if (!isVisible(el) || insideFixed(el)) continue;
          if (getComputedStyle(el).textTransform !== 'capitalize') continue;
          if (!/ de /.test(el.textContent ?? '')) continue;
          const r = el.getBoundingClientRect();
          issues.push({ kind: 'capitalize', element: describe(el), left: r.left, right: r.right, limitLeft, limitRight });
        }

        // Tablas que deben caber enteras, sin desplazamiento lateral
        for (const table of Array.from(container.querySelectorAll('[data-testid="plan-clients-table"]'))) {
          const holder = table.parentElement;
          if (!holder || !isVisible(table)) continue;
          if (holder.scrollWidth > holder.clientWidth + 1) {
            const r = holder.getBoundingClientRect();
            issues.push({ kind: 'scroll', element: describe(table), left: r.left, right: r.left + holder.scrollWidth, limitLeft: r.left, limitRight: r.right });
          }
        }
      }

      // Ventanas modales: el panel no debe tocar el borde de la pantalla
      const vw = docEl.clientWidth;
      for (const overlay of Array.from(document.querySelectorAll('.fixed.inset-0'))) {
        const panel = overlay.firstElementChild;
        if (!panel || !isVisible(panel)) continue;
        const r = panel.getBoundingClientRect();
        if (r.left < dialogGap - 0.5 || r.right > vw - dialogGap + 0.5) {
          issues.push({
            kind: 'dialog',
            element: describe(panel),
            left: r.left,
            right: r.right,
            limitLeft: dialogGap,
            limitRight: vw - dialogGap,
          });
        }
        for (const el of Array.from(panel.querySelectorAll('*'))) {
          if (!isVisible(el) || clippedBy(el, panel)) continue;
          const e = el.getBoundingClientRect();
          if (e.left < r.left - 0.5 || e.right > r.right + 0.5) {
            issues.push({ kind: 'dialog', element: describe(el), left: e.left, right: e.right, limitLeft: r.left, limitRight: r.right });
          }
        }
      }
      return issues;
    },
    { dialogGap: DIALOG_MIN_GAP, cardGap: CARD_MIN_GAP, mobilePadding: MOBILE_CARD_MAX_PADDING, smBreakpoint: SM_BREAKPOINT },
  );
  return raw.map((issue) => ({ screen, ...issue }));
}

class ScreenRecorder {
  readonly issues: MarginIssue[] = [];
  private readonly dir: string;

  constructor(viewport: string) {
    this.dir = join(OUT_DIR, viewport);
    mkdirSync(this.dir, { recursive: true });
  }

  async capture(page: Page, screen: string): Promise<void> {
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.screenshot({ path: join(this.dir, `${screen}.png`), fullPage: true });
    // TEMPORAL: las capturas salen en el log para revisarlas sin descargar el artefacto
    const jpg = (await page.screenshot({ fullPage: true, type: 'jpeg', quality: 55 })).toString('base64');
    const name = `${this.dir.split('/').pop()}__${screen}`;
    for (let i = 0; i * 60000 < jpg.length; i++) console.log(`UXIMG ${name} ${i} ${jpg.slice(i * 60000, (i + 1) * 60000)}`);
    this.issues.push(...(await findMarginIssues(page, screen)));
  }

  save(): void {
    writeFileSync(join(this.dir, 'margenes.json'), JSON.stringify(this.issues, null, 2));
  }
}

async function newPage(browser: Browser, viewport: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ viewport });
  return context.newPage();
}

test.describe('revisión de interfaz: todo dentro de los márgenes', () => {
  let admin: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    client = await createTestAccount('client');
    await seedTrainerSlot(admin.trainerId as string, target.isoDate, SLOT_TIME);
    await seedTrainerSlot(admin.trainerId as string, target.isoDate, '11:00');

    const trainerPage = await newPage(browser, { width: 1440, height: 900 });
    await signIn(trainerPage, admin);
    await createPlanAsTrainer(trainerPage, { clientId: client.userId, sessions: '8' });
    await trainerPage.context().close();

    const clientPage = await newPage(browser, { width: 1440, height: 900 });
    await signIn(clientPage, client);
    await bookGymSlot(clientPage, target, admin.trainerId as string, SLOT_TIME);
    await clientPage.context().close();
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(admin);
  });

  for (const viewport of VIEWPORTS) {
    test(`pantallas en ${viewport.name}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const rec = new ScreenRecorder(viewport.name);
      const size = { width: viewport.width, height: viewport.height };
      const trainerId = (admin as TestAccount).trainerId as string;

      // Inicio de sesión
      const loginPage = await newPage(browser, size);
      await loginPage.goto('/login');
      await expect(loginPage.getByTestId('login-submit')).toBeVisible();
      await rec.capture(loginPage, '01-login');
      await loginPage.context().close();

      // Cliente
      const c = await newPage(browser, size);
      await signIn(c, client as TestAccount);
      await expect(c.getByTestId('client-program-progress')).toBeVisible({ timeout: 15_000 });
      await rec.capture(c, '02-cliente-inicio');
      await pickCalendarDate(c, target);
      const slot = c.getByTestId(`time-slot-${trainerId}-11:00`);
      await expect(slot).toBeVisible();
      await slot.click();
      await rec.capture(c, '03-cliente-hora-y-zona');
      await c.getByTestId('link-my-appointments').click();
      await expect(c.getByTestId('appointments-upcoming')).toBeVisible({ timeout: 15_000 });
      await rec.capture(c, '04-cliente-mis-citas');
      const reschedule = c.locator('[data-testid^="appointment-reschedule-"]').first();
      if (await reschedule.isVisible()) {
        await reschedule.click();
        await expect(c.getByTestId('reschedule-dialog')).toBeVisible();
        await rec.capture(c, '05-cliente-reprogramar');
        await c.getByTestId('reschedule-close').click();
      }
      const cancel = c
        .locator('[data-testid^="appointment-cancel-"]:not([data-testid^="appointment-cancel-blocked"])')
        .first();
      if (await cancel.isVisible()) {
        await cancel.click();
        await expect(c.getByTestId('cancel-dialog')).toBeVisible();
        await rec.capture(c, '06-cliente-cancelar');
        await c.getByTestId('cancel-dismiss').click();
      }
      await c.context().close();

      // Entrenador y administrador
      const t = await newPage(browser, size);
      await signIn(t, admin as TestAccount);
      await expect(t.getByTestId('tab-hours')).toBeVisible({ timeout: 15_000 });
      await rec.capture(t, '07-entrenador-disponibilidad');
      await t.getByTestId('tab-appointments').click();
      await rec.capture(t, '08-entrenador-citas');
      await t.getByTestId('tab-programs').click();
      const browse = t.getByTestId('plan-browse-section');
      await expect(browse.getByTestId('plan-summary-monthly')).toBeVisible({ timeout: 15_000 });
      await rec.capture(t, '09-entrenador-planes');
      await browse.getByTestId('plan-summary-monthly').click();
      await browse.getByTestId('sessions-row-8').click();
      await browse.locator('[data-testid^="plan-client-row-"]').first().click();
      await expect(browse.locator('[data-testid^="plan-client-details-"]').first()).toBeVisible();
      await rec.capture(t, '10-entrenador-plan-detalle');
      const freeze = browse.locator('[data-testid^="freeze-program-btn-"]').first();
      if (await freeze.isVisible()) {
        await freeze.click();
        await expect(t.getByTestId('freeze-modal')).toBeVisible();
        await rec.capture(t, '11-entrenador-freezing');
        await t.getByTestId('freeze-modal-cancel').click();
      }
      const renew = browse.locator('[data-testid^="renew-program-btn-"]').first();
      if (await renew.isVisible()) {
        await renew.click();
        await expect(t.getByTestId('renew-modal')).toBeVisible();
        await rec.capture(t, '12-entrenador-renovar');
        await t.getByTestId('renew-modal-cancel').click();
      }
      await t.getByTestId('tab-hours').click();
      await expect(t.getByText('Horario nuevo', { exact: true })).toBeVisible();
      await rec.capture(t, '13-admin-horario');
      await t.getByTestId('tab-settings').click();
      await expect(t.getByTestId('switch-require-plan')).toBeVisible();
      await rec.capture(t, '14-admin-ajustes');
      await t.context().close();

      rec.save();
      const summary = rec.issues.map(
        (i) =>
          `${i.screen} [${i.kind}] ${i.element} (${Math.round(i.left)}–${Math.round(i.right)} fuera de ${Math.round(i.limitLeft)}–${Math.round(i.limitRight)})`,
      );
      console.log(`[${viewport.name}] ${rec.issues.length} elementos fuera de margen\n${summary.slice(0, 80).join('\n')}`);
      expect(summary, `${viewport.name}: elementos fuera de margen o desalineados`).toEqual([]);
    });
  }
});
