// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const WORKFLOWS = path.resolve(__dirname, '../../../.github/workflows');

function read(name: string): string {
  return readFileSync(path.join(WORKFLOWS, name), 'utf8');
}

/** Quita los comentarios de YAML para que las aserciones miren solo configuración. */
function config(name: string): string {
  return read(name)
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

const PRODUCTION_TRIGGER_PATHS = [
  'supabase/migrations/**',
  'src/core/**',
  'src/server/**',
  'scripts/build-edge-functions.mjs',
  'supabase/config.toml',
  'package-lock.json',
];

describe('supabase-staging.yml', () => {
  const file = 'supabase-staging.yml';

  it('existe', () => {
    expect(existsSync(path.join(WORKFLOWS, file))).toBe(true);
  });

  it('dispara solo con push a la rama staging o a mano', () => {
    const source = config(file);
    expect(source).toMatch(/push:\s*\n\s+branches:\s*\[staging\]/);
    expect(source).toContain('workflow_dispatch:');
    expect(source).not.toMatch(/branches:\s*\[[^\]]*\b(main|master)\b/);
    expect(source).not.toContain('pull_request');
  });

  it('cubre los mismos archivos que disparan producción', () => {
    const source = config(file);
    for (const triggerPath of PRODUCTION_TRIGGER_PATHS) {
      expect(source).toContain(`'${triggerPath}'`);
    }
  });

  it('solo despliega con el interruptor STAGING_ENABLED encendido', () => {
    const source = config(file);
    for (const name of ['migrate', 'deploy-function']) {
      expect(job(source, name)).toContain("if: vars.STAGING_ENABLED == 'true'");
    }
    expect(job(source, 'validate')).toContain("if: vars.STAGING_ENABLED == 'true'");
  });

  it('usa el ambiente staging y nunca production', () => {
    const source = config(file);
    expect(job(source, 'migrate')).toContain('environment: staging');
    expect(job(source, 'deploy-function')).toContain('environment: staging');
    expect(source).not.toContain('environment: production');
  });

  it('entrega al CLI solo credenciales STAGING_*', () => {
    const source = config(file);
    expect(source).not.toMatch(/SUPABASE_ACCESS_TOKEN:\s*\$\{\{\s*secrets\.SUPABASE_ACCESS_TOKEN/);
    expect(source).not.toContain('secrets.SUPABASE_DB_PASSWORD');
    expect(source).not.toMatch(/--project-ref \$\{\{\s*secrets\.SUPABASE_PROJECT_ID/);
    expect(source).toContain('secrets.STAGING_SUPABASE_ACCESS_TOKEN');
    expect(source).toContain('secrets.STAGING_SUPABASE_PROJECT_ID');
    expect(source).toContain('secrets.STAGING_SUPABASE_DB_PASSWORD');
  });

  it('corre el guardia antes del CLI en cada despliegue', () => {
    const source = config(file);
    for (const name of ['migrate', 'deploy-function']) {
      const block = job(source, name);
      const guard = block.indexOf('scripts/staging-guard.sh');
      const cli = block.search(/supabase (link|functions deploy)/);
      expect(guard).toBeGreaterThan(-1);
      expect(cli).toBeGreaterThan(guard);
    }
    expect(job(source, 'migrate')).toContain('staging-guard.sh --need-db-password');
  });

  it('aplica la configuración de staging antes de las migraciones, con el bloque seleccionado', () => {
    const block = job(config(file), 'migrate');
    const guard = block.indexOf('staging-guard.sh --need-db-password --check-config');
    const push = block.indexOf('supabase config push --remote "$STAGING_SUPABASE_PROJECT_ID" --yes');
    const link = block.indexOf('supabase link');
    expect(guard).toBeGreaterThan(-1);
    expect(push).toBeGreaterThan(guard);
    expect(link).toBeGreaterThan(push);
    expect(block).toMatch(/SUPABASE_REMOTES_STAGING_PROJECT_ID:\s*\$\{\{\s*secrets\.STAGING_SUPABASE_PROJECT_ID\s*\}\}/);
    expect(block).toContain('secrets.STAGING_GOOGLE_CLIENT_ID');
    expect(block).toContain('secrets.STAGING_GOOGLE_CLIENT_SECRET');
  });

  it('nunca trae ajustes con config pull ni los imprime en el log', () => {
    const source = config(file);
    expect(source).not.toContain('config pull');
    expect(source).not.toContain('config diff');
  });

  it('despliega la función después de la migración', () => {
    const source = config(file);
    expect(job(source, 'deploy-function')).toMatch(/needs:\s*\[?[^\n]*\bmigrate\b/);
  });

  it('agrega el entrenador de prueba después de las migraciones, con su correo como secreto', () => {
    const block = job(config(file), 'migrate');
    const push = block.indexOf('supabase db push');
    const trainer = block.indexOf('bash scripts/staging-entrenador.sh');
    expect(push).toBeGreaterThan(-1);
    expect(trainer).toBeGreaterThan(push);
    const step = block.slice(trainer);
    expect(step).toMatch(/STAGING_TRAINER_EMAIL:\s*\$\{\{\s*secrets\.STAGING_TRAINER_EMAIL\s*\}\}/);
    expect(step).toMatch(/PRODUCTION_SUPABASE_PROJECT_ID:\s*\$\{\{\s*vars\.PRODUCTION_SUPABASE_PROJECT_ID\s*\}\}/);
    expect(step).toContain('secrets.STAGING_SUPABASE_ACCESS_TOKEN');
  });

  it('no pone secretos dentro de los comandos: van por env', () => {
    const source = read('supabase-staging.yml');
    for (const line of source.split('\n').filter((l) => /^\s*run:/.test(l))) {
      expect(line).not.toContain('secrets.');
    }
  });

  it('nunca carga datos de prueba ni reinicia la base', () => {
    const source = config(file);
    expect(source).not.toContain('--include-seed');
    expect(source).not.toContain('db reset');
    expect(source).not.toContain('seed.sql');
  });
});

describe('flujos de producción sin cambios de comportamiento', () => {
  for (const file of ['supabase-migrate.yml', 'supabase-functions.yml']) {
    it(`${file} sigue disparando solo en main/master con el ambiente production`, () => {
      const source = config(file);
      expect(source).toMatch(/push:\s*\n\s+branches:\s*\[main, master\]/);
      expect(source).toContain('environment: production');
      expect(source).not.toContain('STAGING');
      expect(source).not.toMatch(/branches:\s*\[[^\]]*\bstaging\b/);
    });
  }

  it('ningún flujo de producción ni de E2E lee o aplica configuración de Supabase', () => {
    for (const name of ['supabase-migrate.yml', 'supabase-functions.yml', 'e2e.yml', 'ci.yml']) {
      const source = config(name);
      expect(source, name).not.toMatch(/supabase config (push|pull|diff)/);
      expect(source, name).not.toContain('SUPABASE_REMOTES_');
    }
  });

  it('ningún flujo de producción usa los scripts de preparación o del entrenador de staging', () => {
    for (const name of ['supabase-migrate.yml', 'supabase-functions.yml', 'e2e.yml', 'ci.yml', 'deploy.yml']) {
      const source = config(name);
      expect(source, name).not.toMatch(/staging-(preparar|revisar|entrenador)\.sh/);
    }
  });

  it('ningún flujo elige el bloque de producción ni usa el script de configuración de producción', () => {
    const dir = path.resolve(__dirname, '../../../.github/workflows');
    for (const name of readdirSync(dir).filter((file) => /\.ya?ml$/.test(file))) {
      const source = readFileSync(path.join(dir, name), 'utf8');
      expect(source, name).not.toContain('SUPABASE_REMOTES_PRODUCTION');
      expect(source, name).not.toContain('produccion-config.sh');
      expect(source, name).not.toMatch(/PRODUCTION_AUTH_/);
    }
  });

  it('ci.yml valida también los PR hacia staging', () => {
    const source = config('ci.yml');
    expect(source).toMatch(/pull_request:\s*\n\s+branches:\s*\[\s*main, master, staging\s*\]/);
  });
});
