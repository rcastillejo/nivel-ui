// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const FILE = path.resolve(__dirname, '../../../.github/workflows/vapid-rotar.yml');

function read(): string {
  return readFileSync(FILE, 'utf8');
}

/** Sin comentarios: las aserciones miran solo configuración. */
function config(): string {
  return read()
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, ''))
    .join('\n');
}

describe('vapid-rotar.yml', () => {
  it('existe', () => {
    expect(existsSync(FILE)).toBe(true);
  });

  it('solo se ejecuta a mano', () => {
    const source = config();
    expect(source).toContain('workflow_dispatch:');
    for (const trigger of ['push:', 'pull_request', 'schedule:', 'workflow_run', 'workflow_call']) {
      expect(source).not.toContain(trigger);
    }
  });

  it('pide la confirmación y el correo de contacto como entradas de texto', () => {
    const source = config();
    expect(source).toMatch(/inputs:\s*\n\s+confirmacion:/);
    expect(source).toMatch(/\n\s+contacto:\s*\n/);
  });

  it('usa el ambiente production, permisos mínimos y una sola ejecución a la vez', () => {
    const source = config();
    expect(source).toContain('environment: production');
    expect(source).toMatch(/permissions:\s*\n\s+contents:\s*read/);
    expect(source).not.toMatch(/:\s*write/);
    expect(source).toMatch(/concurrency:\s*\n\s+group:\s*vapid-rotar/);
    expect(source).toMatch(/cancel-in-progress:\s*false/);
  });

  it('no guarda artefactos ni activa el eco de comandos', () => {
    const source = config();
    expect(source).not.toContain('upload-artifact');
    expect(source).not.toContain('set -x');
    expect(source).not.toContain('ACTIONS_STEP_DEBUG');
  });

  it('corre el script con los secretos de Supabase y las entradas por env', () => {
    const source = config();
    expect(source).toContain('bash scripts/vapid-rotar.sh');
    expect(source).toMatch(/SUPABASE_ACCESS_TOKEN:\s*\$\{\{\s*secrets\.SUPABASE_ACCESS_TOKEN\s*\}\}/);
    expect(source).toMatch(/SUPABASE_PROJECT_ID:\s*\$\{\{\s*secrets\.SUPABASE_PROJECT_ID\s*\}\}/);
    expect(source).toMatch(/VAPID_SUBJECT:\s*\$\{\{\s*inputs\.contacto \|\| vars\.VAPID_SUBJECT\s*\}\}/);
    expect(source).toMatch(/ROTAR_CONFIRMACION:\s*\$\{\{\s*inputs\.confirmacion\s*\}\}/);
  });

  it('ya no usa Vercel', () => {
    expect(config()).not.toMatch(/VERCEL/);
  });

  it('no mete secretos ni entradas dentro de los comandos', () => {
    const lines = read().split('\n');
    let inRun = false;
    for (const line of lines) {
      if (/^\s*run:/.test(line)) inRun = true;
      else if (/^\s*-?\s*\w[\w-]*:/.test(line) && !/^\s*run:/.test(line)) inRun = false;
      if (inRun) {
        expect(line).not.toMatch(/\$\{\{\s*(secrets|inputs|vars)\./);
      }
    }
  });
});
