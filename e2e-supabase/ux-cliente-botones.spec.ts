import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type BrowserContextOptions, type Page } from '@playwright/test';
import { createTestAccount, deleteTestAccount, grantGymAdmin, type TestAccount } from './support/accounts';
import { signIn } from './support/auth';
import { nextBookableLimaDate } from './support/limaDate';
import { seedTrainerSlot } from './support/schedule';
import { bookGymSlot } from './support/booking';
import { createPlanAsTrainer } from './support/plans';
import { newUxPage, tourScreens } from './support/uxTour';

/**
 * Botones alineados en las pantallas del cliente (inicio, hora y zona, Mis citas,
 * reprogramar y cancelar), en teléfono y computadora. Exige:
 * - botones y enlaces que comparten una fila: mismo borde de arriba y misma altura,
 * - las acciones del cliente (Mis citas, Volver a reservar, Reprogramar, Cancelar,
 *   Modificar selección, Confirmar reserva) con forma de botón: 40px de alto, borde o
 *   fondo y esquinas de 8px,
 * - Reprogramar y Cancelar de una cita en la misma fila,
 * - textos de botón con mayúscula solo al inicio,
 * - la flecha de mes del calendario a la altura del nombre del mes.
 */

const SLOT_TIME = '10:00';
const FREE_SLOT = '11:00';
const OUT_DIR = join('ux-capturas', 'cliente-botones');
const CLIENT_SCREENS = /^0[1-6]-/;

const CONFIGS: { name: string; options: BrowserContextOptions }[] = [
  {
    name: '390x844',
    options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  },
  { name: '1440x900', options: { viewport: { width: 1440, height: 900 } } },
];

/** Acciones del cliente que deben verse como botón (por data-testid). */
const ACTION_TESTIDS = [
  'link-my-appointments',
  'link-back-to-booking',
  'time-selection-back',
  'time-selection-confirm',
];
const ACTION_TESTID_PREFIXES = ['appointment-reschedule-', 'appointment-cancel-'];
const EXPECTED_LABELS: Record<string, string> = {
  'time-selection-back': 'Modificar selección',
  'time-selection-confirm': 'Confirmar reserva',
};

async function measureButtons(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ ids, prefixes, labels }) => {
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
      const controls = Array.from(document.querySelectorAll('button, a[href], [role="button"]')).filter(
        (el) =>
          visible(el) &&
          !el.closest('.react-datepicker') &&
          !(el.getAttribute('data-testid') || '').startsWith('time-slot-'),
      );

      // 1. Controles que comparten fila dentro del mismo contenedor: mismo borde de arriba y misma altura
      const byParent = new Map<Element, Element[]>();
      for (const el of controls) {
        const parent = el.parentElement;
        if (!parent) continue;
        byParent.set(parent, [...(byParent.get(parent) || []), el]);
      }
      for (const group of byParent.values()) {
        for (let i = 0; i < group.length; i++) {
          for (let j = i + 1; j < group.length; j++) {
            const a = group[i].getBoundingClientRect();
            const b = group[j].getBoundingClientRect();
            const sameRow = a.top < b.bottom && b.top < a.bottom;
            if (!sameRow) continue;
            if (Math.abs(a.top - b.top) > 1 || Math.abs(a.height - b.height) > 1) {
              issues.push(
                `[fila] ${describe(group[i])} (${Math.round(a.top)}px, alto ${Math.round(a.height)}) y ` +
                  `${describe(group[j])} (${Math.round(b.top)}px, alto ${Math.round(b.height)}) no están alineados`,
              );
            }
          }
        }
      }

      // 2. Acciones del cliente con forma de botón
      const actions = controls.filter((el) => {
        const id = el.getAttribute('data-testid') || '';
        return ids.includes(id) || prefixes.some((p) => id.startsWith(p));
      });
      for (const el of actions) {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        const hasBorder = parseFloat(s.borderTopWidth) > 0;
        const hasBg = s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent';
        if (Math.round(r.height) < 40) issues.push(`[forma] ${describe(el)} mide ${Math.round(r.height)}px de alto (40px)`);
        if (!hasBorder && !hasBg) issues.push(`[forma] ${describe(el)} se ve como texto, no como botón`);
        if (s.borderTopLeftRadius !== '8px') issues.push(`[forma] ${describe(el)} esquinas ${s.borderTopLeftRadius} (8px)`);
        const id = el.getAttribute('data-testid') || '';
        const text = (el.textContent || '').trim();
        if (labels[id] && text !== labels[id]) {
          issues.push(`[texto] ${describe(el)} dice "${text}" (se espera "${labels[id]}")`);
        }
      }

      // 3. Reprogramar y Cancelar de una misma cita en una sola fila
      const reschedules = controls.filter((el) =>
        (el.getAttribute('data-testid') || '').startsWith('appointment-reschedule-'),
      );
      for (const re of reschedules) {
        const bookingId = (re.getAttribute('data-testid') || '').replace('appointment-reschedule-', '');
        const cancel = document.querySelector(`[data-testid="appointment-cancel-${bookingId}"]`);
        if (!cancel || !visible(cancel)) continue;
        const a = re.getBoundingClientRect();
        const b = cancel.getBoundingClientRect();
        if (Math.abs(a.top - b.top) > 1) issues.push(`[cita] Reprogramar y Cancelar de ${bookingId} están en filas distintas`);
      }

      // 4. Flecha de mes del calendario a la altura del nombre del mes
      for (const nav of Array.from(document.querySelectorAll('.react-datepicker__navigation')).filter(visible)) {
        const month = nav.closest('.react-datepicker')?.querySelector('.react-datepicker__current-month');
        if (!month || !visible(month)) continue;
        const n = nav.getBoundingClientRect();
        const m = month.getBoundingClientRect();
        const diff = Math.abs(n.top + n.height / 2 - (m.top + m.height / 2));
        if (diff > 4) issues.push(`[calendario] la flecha de mes está ${Math.round(diff)}px fuera de la línea del mes`);
      }
      return issues;
    },
    { ids: ACTION_TESTIDS, prefixes: ACTION_TESTID_PREFIXES, labels: EXPECTED_LABELS },
  );
}

test.describe('botones alineados en las pantallas del cliente', () => {
  let admin: TestAccount | undefined;
  let client: TestAccount | undefined;
  const target = nextBookableLimaDate();

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    admin = await createTestAccount('trainer');
    await grantGymAdmin(admin);
    client = await createTestAccount('client');
    await seedTrainerSlot(admin.trainerId as string, target.isoDate, SLOT_TIME);
    await seedTrainerSlot(admin.trainerId as string, target.isoDate, FREE_SLOT);

    const trainerPage = await newUxPage(browser, { viewport: { width: 1440, height: 900 } });
    await signIn(trainerPage, admin);
    await createPlanAsTrainer(trainerPage, { clientId: client.userId, sessions: '8' });
    await trainerPage.context().close();

    const clientPage = await newUxPage(browser, { viewport: { width: 1440, height: 900 } });
    await signIn(clientPage, client);
    await bookGymSlot(clientPage, target, admin.trainerId as string, SLOT_TIME);
    await clientPage.context().close();
  });

  test.afterAll(async () => {
    await deleteTestAccount(client);
    await deleteTestAccount(admin);
  });

  for (const config of CONFIGS) {
    test(`botones alineados en ${config.name}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const dir = join(OUT_DIR, config.name);
      mkdirSync(dir, { recursive: true });
      const issues: string[] = [];
      const seen: string[] = [];

      await tourScreens(
        browser,
        config.options,
        { admin: admin as TestAccount, client: client as TestAccount, target, freeSlot: FREE_SLOT },
        async (page, screen) => {
          if (!CLIENT_SCREENS.test(screen)) return;
          seen.push(screen);
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.screenshot({ path: join(dir, `${screen}.png`), fullPage: true });
          const jpg = await page.screenshot({ type: 'jpeg', quality: 60, fullPage: true });
          console.log(`UXIMG ${config.name}_${screen} ${jpg.toString('base64')}`);
          for (const issue of await measureButtons(page)) issues.push(`${screen} ${issue}`);
        },
      );

      console.log(`[${config.name}] ${issues.length} problemas de botones\n${issues.join('\n')}`);
      expect(seen.length, `${config.name}: pantallas del cliente recorridas`).toBeGreaterThanOrEqual(5);
      expect(issues, `${config.name}: botones del cliente alineados`).toEqual([]);
    });
  }
});
