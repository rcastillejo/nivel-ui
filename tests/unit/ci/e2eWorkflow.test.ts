// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const WORKFLOWS = path.join(ROOT, '.github/workflows');

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

/** Quita los comentarios de YAML para que las aserciones miren solo configuración. */
function config(name: string): string {
  return read(path.join(WORKFLOWS, name))
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, ''))
    .join('\n');
}

/** Devuelve el bloque de un job (desde `  <job>:` hasta el siguiente job de 2 espacios). */
function job(source: string, name: string): string {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line) || /^\S/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}

describe('e2e.yml (E2E con Supabase local)', () => {
  const file = 'e2e.yml';

  it('existe', () => {
    expect(existsSync(path.join(WORKFLOWS, file))).toBe(true);
  });

  it('corre en cada PR hacia main y staging', () => {
    const source = config(file);
    expect(source).toMatch(/pull_request:\s*\n\s+branches:\s*\[[^\]]*\bmain\b[^\]]*\]/);
    expect(source).toMatch(/pull_request:\s*\n\s+branches:\s*\[[^\]]*\bstaging\b[^\]]*\]/);
  });

  it('no usa ningún secreto: solo el Supabase local', () => {
    expect(config(file)).not.toContain('secrets.');
  });

  it('fija una imagen de Ubuntu que Playwright soporta, no ubuntu-latest', () => {
    // ubuntu-latest pasó a 26.04 y Playwright 1.59 no instala Chromium ahí.
    expect(job(config(file), 'e2e')).toMatch(/runs-on:\s*ubuntu-24\.04\b/);
  });

  it('usa Node 22, que trae WebSocket nativo para supabase-js', () => {
    // Con Node 20, createClient falla: "Node.js 20 detected without native WebSocket support".
    expect(job(config(file), 'e2e')).toMatch(/node-version:\s*['"]?22['"]?/);
  });

  it('fija la versión del CLI de Supabase', () => {
    const e2e = job(config(file), 'e2e');
    expect(e2e).toContain('supabase/setup-cli@');
    expect(e2e).toMatch(/version:\s*['"]?\d+\.\d+\.\d+/);
  });

  it('compila la función de reservas del commit antes de levantar Supabase', () => {
    const e2e = job(config(file), 'e2e');
    const build = e2e.indexOf('npm run build:functions');
    const start = e2e.indexOf('supabase start');
    expect(build).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(build);
  });

  it('comprueba que la función de reservas responde antes de correr la suite', () => {
    const e2e = job(config(file), 'e2e');
    const check = e2e.indexOf('/functions/v1/bookings');
    const suite = e2e.indexOf('npm run test:e2e:supabase');
    expect(check).toBeGreaterThan(-1);
    expect(suite).toBeGreaterThan(check);
  });

  it('prueba la app compilada', () => {
    const e2e = job(config(file), 'e2e');
    expect(e2e.indexOf('npm run build')).toBeGreaterThan(-1);
    expect(e2e.indexOf('npm run build')).toBeLessThan(e2e.indexOf('npm run test:e2e:supabase'));
  });

  it('deja reporte, rastros y logs de Supabase cuando falla', () => {
    const e2e = job(config(file), 'e2e');
    expect(e2e).toContain('actions/upload-artifact@');
    expect(e2e).toMatch(/if:\s*(\$\{\{\s*)?failure\(\)/);
    expect(e2e).toContain('playwright-report');
    expect(e2e).toContain('test-results');
    expect(e2e).toMatch(/docker logs/);
  });

  it('apaga el Supabase local siempre', () => {
    const e2e = job(config(file), 'e2e');
    expect(e2e).toMatch(/if:\s*(\$\{\{\s*)?always\(\)[\s\S]*supabase stop/);
  });
});

describe('playwright.supabase.config.ts', () => {
  const file = path.join(ROOT, 'playwright.supabase.config.ts');

  it('existe y usa su propia carpeta de pruebas', () => {
    expect(existsSync(file)).toBe(true);
    expect(read(file)).toMatch(/testDir:\s*['"]\.\/e2e-supabase['"]/);
  });

  it('no reintenta: un fallo intermitente cuenta como fallo', () => {
    expect(read(file)).toMatch(/retries:\s*0\b/);
  });

  it('usa la zona horaria de Lima, como las funciones SQL', () => {
    expect(read(file)).toMatch(/timezoneId:\s*['"]America\/Lima['"]/);
  });

  it('guarda rastro, captura y video al fallar', () => {
    const source = read(file);
    expect(source).toMatch(/trace:\s*['"]retain-on-failure['"]/);
    expect(source).toMatch(/screenshot:\s*['"]only-on-failure['"]/);
    expect(source).toMatch(/video:\s*['"]retain-on-failure['"]/);
  });

  it('las E2E sin Supabase no recogen la suite nueva', () => {
    expect(read(path.join(ROOT, 'playwright.config.ts'))).toMatch(/testDir:\s*['"]\.\/e2e['"]/);
  });

  it('tiene script npm', () => {
    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.scripts['test:e2e:supabase']).toContain('-c playwright.supabase.config.ts');
  });
});
