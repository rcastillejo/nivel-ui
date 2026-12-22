import { mkdirSync, writeFileSync } from 'node:fs';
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
 * Letras legibles y uso desde el celular.
 * Recorre las pantallas de cliente, entrenador y administrador en un teléfono con tema
 * claro, en un teléfono con tema oscuro y en computadora, y exige:
 * - contraste del texto con su fondo de al menos 4.5:1 (3:1 en letra grande),
 * - letra de al menos 12px,
 * - en el teléfono, campos con letra de 16px o más (si no, iPhone acerca la pantalla al tocarlos)
 *   y botones y enlaces de al menos 24px de alto y ancho,
 * - una sola familia de letra en toda la app,
 * - botones de acción con el mismo azul (o rojo si borran algo) y las mismas esquinas.
 * Aparte, comprueba que Chrome puede instalar la app (PWA) y que el ícono de inicio existe.
 */

const SLOT_TIME = '10:00';
const FREE_SLOT = '11:00';
const OUT_DIR = join('ux-capturas', 'legibilidad');
const MIN_CONTRAST = 4.5;
const MIN_CONTRAST_LARGE = 3;
const MIN_FONT_PX = 12;
const MIN_FIELD_FONT_PX = 16;
const MIN_TARGET_PX = 24;

const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

const CONFIGS: { name: string; options: BrowserContextOptions; phone: boolean }[] = [
  { name: '390x844-claro', options: { ...PHONE, colorScheme: 'light' }, phone: true },
  { name: '390x844-oscuro', options: { ...PHONE, colorScheme: 'dark' }, phone: true },
  { name: '1440x900-claro', options: { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }, phone: false },
];

interface ReadabilityIssue {
  screen: string;
  kind: 'contrast' | 'size' | 'field-zoom' | 'target' | 'button';
  element: string;
  detail: string;
}

interface ScreenStyle {
  families: string[];
}

async function measure(page: Page, phone: boolean): Promise<{ issues: Omit<ReadabilityIssue, 'screen'>[]; style: ScreenStyle }> {
  // Un botón recién tocado puede estar a mitad de su transición de color: se mide el color final
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  return page.evaluate(
    ({ phone, minContrast, minContrastLarge, minFont, minFieldFont, minTarget }) => {
      type Rgba = [number, number, number, number];
      const issues: { kind: 'contrast' | 'size' | 'field-zoom' | 'target' | 'button'; element: string; detail: string }[] = [];
      const families = new Set<string>();

      // Tailwind 4 usa colores oklch: el navegador los convierte a RGB pintando un punto
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
      const parse = (value: string): Rgba | null => {
        if (!value || value === 'transparent') return [0, 0, 0, 0];
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#000';
        ctx.fillStyle = value;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };
      const blend = (top: Rgba, bottom: Rgba): Rgba => {
        const a = top[3];
        return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1];
      };
      const luminance = (c: Rgba): number => {
        const ch = c.slice(0, 3).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
      };
      const ratio = (a: Rgba, b: Rgba): number => {
        const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (l1 + 0.05) / (l2 + 0.05);
      };
      const describe = (el: Element): string => {
        const testId = el.getAttribute('data-testid');
        const text = (el.textContent || (el as HTMLInputElement).placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const cls = (el.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.');
        return `${el.tagName.toLowerCase()}${testId ? `[${testId}]` : ''}${cls ? `.${cls}` : ''} "${text}"`;
      };
      const isVisible = (el: Element): boolean => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden') return false;
        if (style.position === 'absolute' && style.clip.startsWith('rect(0')) return false;
        let p: Element | null = el;
        while (p) {
          if (getComputedStyle(p).opacity === '0') return false;
          p = p.parentElement;
        }
        return true;
      };
      const isDisabled = (el: Element): boolean =>
        !!el.closest('[disabled], [aria-disabled="true"], fieldset:disabled');
      /** Fondo efectivo del elemento; null si tiene imagen o degradado (no se puede medir). */
      const backgroundOf = (el: Element): Rgba | null => {
        const layers: Rgba[] = [];
        let p: Element | null = el;
        while (p) {
          const cs = getComputedStyle(p);
          if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
          const bg = parse(cs.backgroundColor);
          if (bg && bg[3] > 0) {
            layers.push(bg);
            if (bg[3] >= 1) break;
          }
          p = p.parentElement;
        }
        let color: Rgba = [255, 255, 255, 1];
        for (let i = layers.length - 1; i >= 0; i--) color = blend(layers[i], color);
        return color;
      };
      const opacityOf = (el: Element): number => {
        let o = 1;
        let p: Element | null = el;
        while (p) {
          o *= parseFloat(getComputedStyle(p).opacity);
          p = p.parentElement;
        }
        return o;
      };
      const checkContrast = (el: Element, color: string, fontSize: number, weight: number, what: string) => {
        const fg = parse(color);
        const bg = backgroundOf(el);
        if (!fg || !bg) return;
        const shown: Rgba = blend([fg[0], fg[1], fg[2], fg[3] * opacityOf(el)], bg);
        const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        const need = large ? minContrastLarge : minContrast;
        const r = ratio(shown, bg);
        if (r < need - 0.005) {
          issues.push({ kind: 'contrast', element: describe(el), detail: `${what} ${r.toFixed(2)}:1 (mínimo ${need}:1)` });
        }
      };

      // Texto
      const seen = new Set<Element>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!el || seen.has(el) || !(node.textContent ?? '').trim()) continue;
        if (el.closest('script, style, noscript, svg')) continue;
        seen.add(el);
        if (!isVisible(el)) continue;
        const cs = getComputedStyle(el);
        const size = parseFloat(cs.fontSize);
        families.add(cs.fontFamily.split(',')[0].trim().replace(/["']/g, ''));
        if (size < minFont - 0.01) {
          issues.push({ kind: 'size', element: describe(el), detail: `${size}px (mínimo ${minFont}px)` });
        }
        if (!isDisabled(el)) checkContrast(el, cs.color, size, parseInt(cs.fontWeight, 10), 'texto');
      }

      // Campos de texto: lo que se escribe y el texto de ejemplo
      const fields = Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'hidden', 'submit', 'button', 'range', 'color', 'file'].includes(type);
      });
      for (const el of fields) {
        if (!isVisible(el) || isDisabled(el)) continue;
        const cs = getComputedStyle(el);
        const size = parseFloat(cs.fontSize);
        families.add(cs.fontFamily.split(',')[0].trim().replace(/["']/g, ''));
        checkContrast(el, cs.color, size, parseInt(cs.fontWeight, 10), 'campo');
        if ((el as HTMLInputElement).placeholder) {
          checkContrast(el, getComputedStyle(el, '::placeholder').color, size, 400, 'texto de ejemplo');
        }
        if (phone && size < minFieldFont - 0.01) {
          issues.push({ kind: 'field-zoom', element: describe(el), detail: `${size}px (mínimo ${minFieldFont}px en el teléfono)` });
        }
      }

      // Tamaño de botones y enlaces en el teléfono
      if (phone) {
        const targets = Array.from(
          document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="switch"]'),
        );
        for (const el of targets) {
          if (!isVisible(el) || isDisabled(el)) continue;
          const type = (el as HTMLInputElement).type;
          let rect = el.getBoundingClientRect();
          if ((type === 'checkbox' || type === 'radio') && el.closest('label')) {
            rect = (el.closest('label') as Element).getBoundingClientRect();
          }
          // Enlaces dentro de una frase quedan fuera (WCAG 2.5.8, excepción en línea)
          if (el.tagName === 'A' && el.parentElement && (el.parentElement.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 10) {
            continue;
          }
          if (Math.min(rect.width, rect.height) < minTarget - 0.5) {
            issues.push({
              kind: 'target',
              element: describe(el),
              detail: `${Math.round(rect.width)}x${Math.round(rect.height)}px (mínimo ${minTarget}px)`,
            });
          }
        }
      }

      // Botones de acción con fondo de color: mismo azul (principal) o rojo (peligro) y mismas esquinas
      const swatch = (cls: string): string => {
        const probe = document.createElement('div');
        probe.className = cls;
        document.body.appendChild(probe);
        const color = parse(getComputedStyle(probe).backgroundColor) as Rgba;
        probe.remove();
        return color.slice(0, 3).join(',');
      };
      const allowed = new Set([swatch('bg-blue-600'), swatch('bg-red-600')]);
      for (const el of Array.from(document.querySelectorAll('button, a[href]'))) {
        if (!isVisible(el) || isDisabled(el)) continue;
        if ((el.textContent ?? '').replace(/[^\p{L}]/gu, '').length < 3) continue;
        const cs = getComputedStyle(el);
        const fg = parse(cs.color);
        const bg = parse(cs.backgroundColor);
        if (!fg || !bg || bg[3] < 1 || Math.min(fg[0], fg[1], fg[2]) < 240) continue;
        const rgb = bg.slice(0, 3).join(',');
        if (!allowed.has(rgb) || cs.borderTopLeftRadius !== '8px') {
          issues.push({
            kind: 'button',
            element: describe(el),
            detail: `fondo ${cs.backgroundColor}, esquinas ${cs.borderTopLeftRadius} (azul o rojo de la app, esquinas de 8px)`,
          });
        }
      }

      return { issues, style: { families: Array.from(families) } };
    },
    {
      phone,
      minContrast: MIN_CONTRAST,
      minContrastLarge: MIN_CONTRAST_LARGE,
      minFont: MIN_FONT_PX,
      minFieldFont: MIN_FIELD_FONT_PX,
      minTarget: MIN_TARGET_PX,
    },
  );
}

test.describe('letras legibles y uso desde el celular', () => {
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
    test(`letras legibles en ${config.name}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const dir = join(OUT_DIR, config.name);
      mkdirSync(dir, { recursive: true });
      const issues: ReadabilityIssue[] = [];
      const families = new Set<string>();

      await tourScreens(
        browser,
        config.options,
        { admin: admin as TestAccount, client: client as TestAccount, target, freeSlot: FREE_SLOT },
        async (page, screen) => {
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.screenshot({ path: join(dir, `${screen}.png`), fullPage: true });
          const result = await measure(page, config.phone);
          issues.push(...result.issues.map((i) => ({ screen, ...i })));
          result.style.families.forEach((f) => families.add(f));
        },
      );

      writeFileSync(join(dir, 'legibilidad.json'), JSON.stringify({ issues, families: [...families] }, null, 2));
      const summary = issues.map((i) => `${i.screen} [${i.kind}] ${i.element} ${i.detail}`);
      console.log(`[${config.name}] familias: ${[...families].join(' | ')}`);
      console.log(`[${config.name}] ${issues.length} problemas de lectura\n${summary.slice(0, 400).join('\n')}`);
      expect([...families], `${config.name}: una sola familia de letra`).toHaveLength(1);
      expect(summary, `${config.name}: texto difícil de leer o de tocar`).toEqual([]);
    });
  }

  test('la app se puede instalar en el celular', async ({ browser, request }) => {
    const page = await newUxPage(browser, PHONE);
    await page.goto('/login');
    await expect(page.getByTestId('login-submit')).toBeVisible();

    // Lo que Chrome revisa para ofrecer "Instalar app" o "Agregar a la pantalla principal"
    const cdp = await page.context().newCDPSession(page);
    const manifest = (await cdp.send('Page.getAppManifest')) as { url: string; errors: { message: string }[] };
    expect(manifest.url, 'la página enlaza su manifest').not.toBe('');
    expect(manifest.errors.map((e) => e.message), 'manifest sin errores').toEqual([]);
    const installability = (await cdp.send('Page.getInstallabilityErrors')) as {
      installabilityErrors: { errorId: string }[];
    };
    console.log(`[pwa] errores de instalación: ${JSON.stringify(installability.installabilityErrors)}`);
    expect(installability.installabilityErrors.map((e) => e.errorId), 'Chrome puede instalar la app').toEqual([]);

    // Manifest: nombre, pantalla completa, inicio y colores
    const res = await request.get(manifest.url);
    expect(res.ok()).toBe(true);
    const data = (await res.json()) as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(data.name).toBeTruthy();
    expect(data.short_name.length, 'nombre corto para el ícono').toBeLessThanOrEqual(12);
    expect(data.display).toBe('standalone');
    expect(data.start_url).toBe('/');

    // Cada ícono existe y mide lo que dice
    for (const icon of data.icons) {
      const img = await request.get(icon.src);
      expect(img.ok(), `ícono ${icon.src}`).toBe(true);
      const buf = await img.body();
      const size = `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
      expect(size, `tamaño de ${icon.src}`).toBe(icon.sizes);
    }
    expect(data.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(data.icons.some((i) => i.sizes === '512x512' && (i.purpose ?? 'any').includes('any'))).toBe(true);
    expect(data.icons.some((i) => (i.purpose ?? '').includes('maskable'))).toBe(true);

    // iPhone: ícono de inicio, modo app y pantalla de celular
    const head = page.locator('head');
    const appleIcon = await head.locator('link[rel="apple-touch-icon"]').first().getAttribute('href');
    expect(appleIcon, 'ícono de inicio para iPhone').toBeTruthy();
    expect((await request.get(appleIcon as string)).ok()).toBe(true);
    await expect(
      head.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]'),
    ).not.toHaveCount(0);
    expect(await head.locator('meta[name="theme-color"]').first().getAttribute('content')).toBeTruthy();
    const viewport = await head.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport ?? '').toContain('width=device-width');
    expect(viewport ?? '', 'no impide acercar la pantalla').not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/);

    // La página entra en el ancho del teléfono
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.context().close();
  });
});
