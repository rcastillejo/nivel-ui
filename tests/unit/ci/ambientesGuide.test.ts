// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const GUIDE = path.join(ROOT, 'docs/ambientes.md');
const STAGING_WORKFLOW = path.join(ROOT, '.github/workflows/supabase-staging.yml');

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

/** Nombres de secrets.* y vars.* que usa el workflow de staging. */
function workflowSettings(): string[] {
  const names = new Set<string>();
  for (const match of read(STAGING_WORKFLOW).matchAll(/\b(?:secrets|vars)\.([A-Z0-9_]+)/g)) {
    names.add(match[1]);
  }
  return [...names];
}

describe('docs/ambientes.md', () => {
  it('existe', () => {
    expect(existsSync(GUIDE)).toBe(true);
  });

  it('documenta cada secreto y variable que usa el workflow de staging', () => {
    const guide = existsSync(GUIDE) ? read(GUIDE) : '';
    const settings = workflowSettings();
    expect(settings.length).toBeGreaterThan(0);
    for (const name of settings) {
      expect(guide, `falta ${name} en la guía`).toContain(name);
    }
  });

  it('tiene las fases en orden: antes de empezar, cuenta, staging, flujo, producción', () => {
    const guide = existsSync(GUIDE) ? read(GUIDE) : '';
    const phases = ['## 0.', '## 1.', '## 2.', '## 3.', '## 4.'].map((heading) => guide.indexOf(heading));
    expect(phases.every((index) => index > -1)).toBe(true);
    expect([...phases].sort((a, b) => a - b)).toEqual(phases);
  });

  it('pide comprobar que la app no cae al modo de datos locales', () => {
    const guide = existsSync(GUIDE) ? read(GUIDE) : '';
    expect(guide).toContain('Supabase no está configurado');
  });

  it('prohíbe cargar seed.sql en staging o producción', () => {
    const guide = existsSync(GUIDE) ? read(GUIDE) : '';
    expect(guide).toMatch(/seed\.sql/);
    expect(guide).not.toContain('--include-seed');
  });
});

describe('decisión registrada', () => {
  it('ADR-003 existe y está en el índice', () => {
    expect(existsSync(path.join(ROOT, 'docs/adr/ADR-003-ambientes-staging-produccion.md'))).toBe(true);
    expect(read(path.join(ROOT, 'docs/adr/README.md'))).toContain('ADR-003-ambientes-staging-produccion.md');
  });

  it('DEVELOPMENT.md remite a la guía de ambientes', () => {
    expect(read(path.join(ROOT, 'DEVELOPMENT.md'))).toContain('docs/ambientes.md');
  });
});
