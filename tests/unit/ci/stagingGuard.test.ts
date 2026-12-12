// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const GUARD = path.resolve(__dirname, '../../../scripts/staging-guard.sh');

const STAGING_REF = 'stagingrefaaaaaaaaaa';
const PROD_REF = 'prodref00000000000000000';
const TOKEN = 'sbp_token_de_prueba_no_real';
const DB_PASSWORD = 'clave-de-prueba-no-real';

interface GuardResult {
  status: number | null;
  output: string;
}

function runGuard(env: Record<string, string>, args: string[] = []): GuardResult {
  const result = spawnSync('bash', [GUARD, ...args], {
    env: { NODE_ENV: 'test', PATH: process.env.PATH ?? '', ...env },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const validEnv: Record<string, string> = {
  STAGING_SUPABASE_PROJECT_ID: STAGING_REF,
  STAGING_SUPABASE_ACCESS_TOKEN: TOKEN,
  STAGING_SUPABASE_DB_PASSWORD: DB_PASSWORD,
  PRODUCTION_SUPABASE_PROJECT_ID: PROD_REF,
};

function validEnvWithout(key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(validEnv).filter(([name]) => name !== key));
}

describe('staging-guard.sh', () => {
  it('pasa cuando las credenciales de staging existen y el proyecto no es producción', () => {
    const result = runGuard(validEnv, ['--need-db-password']);
    expect(result.status).toBe(0);
  });

  it('falla si falta el ref del proyecto de staging', () => {
    const env = validEnvWithout('STAGING_SUPABASE_PROJECT_ID');
    const result = runGuard(env);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_SUPABASE_PROJECT_ID');
  });

  it('falla si falta el token de staging', () => {
    const env = validEnvWithout('STAGING_SUPABASE_ACCESS_TOKEN');
    const result = runGuard(env);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_SUPABASE_ACCESS_TOKEN');
  });

  it('trata un valor vacío igual que uno ausente', () => {
    const result = runGuard({ ...validEnv, STAGING_SUPABASE_ACCESS_TOKEN: '' });
    expect(result.status).not.toBe(0);
  });

  it('exige la clave de la base solo con --need-db-password', () => {
    const env = validEnvWithout('STAGING_SUPABASE_DB_PASSWORD');
    expect(runGuard(env).status).toBe(0);
    const result = runGuard(env, ['--need-db-password']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_SUPABASE_DB_PASSWORD');
  });

  it('falla si el ref de staging es el de producción (variable de repo)', () => {
    const result = runGuard({ ...validEnv, STAGING_SUPABASE_PROJECT_ID: PROD_REF });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('producción');
  });

  it('falla si el ref de staging es el del secreto de producción', () => {
    const result = runGuard({
      ...validEnv,
      PRODUCTION_SUPABASE_PROJECT_ID: '',
      SUPABASE_PROJECT_ID: STAGING_REF,
    });
    expect(result.status).not.toBe(0);
  });

  it('falla si el ref de staging no tiene la forma de un ref de Supabase', () => {
    for (const ref of ['x/../bmnlxwgftqrbifycrrsz', 'STAGINGREFAAAAAAAAAA', 'corto']) {
      const result = runGuard({ ...validEnv, STAGING_SUPABASE_PROJECT_ID: ref });
      expect(result.status, ref).not.toBe(0);
      expect(result.output, ref).toContain('STAGING_SUPABASE_PROJECT_ID');
    }
  });

  it('falla si no conoce el ref de producción, para no desplegar a ciegas', () => {
    const result = runGuard({ ...validEnv, PRODUCTION_SUPABASE_PROJECT_ID: '' });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('PRODUCTION_SUPABASE_PROJECT_ID');
  });

  it('nunca imprime valores de credenciales', () => {
    const outputs = [
      runGuard(validEnv, ['--need-db-password']).output,
      runGuard({ ...validEnv, STAGING_SUPABASE_PROJECT_ID: PROD_REF }).output,
    ].join('\n');
    expect(outputs).not.toContain(TOKEN);
    expect(outputs).not.toContain(DB_PASSWORD);
  });
});

describe('staging-guard.sh --check-config', () => {
  const GOOGLE_ID = 'id-de-prueba-no-real';
  const GOOGLE_SECRET = 'secreto-de-prueba-no-real';

  const STAGING_BLOCK = [
    '[remotes.staging]',
    'project_id = "zzzzzzzzzzzzzzzzzzzz"',
    '',
    '[remotes.staging.auth]',
    'site_url = "https://staging.example"',
    '',
    '[remotes.staging.auth.external.google]',
    'enabled = true',
    'client_id = "env(STAGING_GOOGLE_CLIENT_ID)"',
    'secret = "env(STAGING_GOOGLE_CLIENT_SECRET)"',
  ].join('\n');

  function configFile(content: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'staging-config-'));
    const file = path.join(dir, 'config.toml');
    writeFileSync(file, `project_id = "nivel-ui"\n[auth]\nsite_url = "http://127.0.0.1:3000"\n\n${content}\n`);
    return file;
  }

  function configEnv(file: string, extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...validEnv,
      STAGING_CONFIG_FILE: file,
      SUPABASE_REMOTES_STAGING_PROJECT_ID: STAGING_REF,
      STAGING_GOOGLE_CLIENT_ID: GOOGLE_ID,
      STAGING_GOOGLE_CLIENT_SECRET: GOOGLE_SECRET,
      ...extra,
    };
  }

  it('pasa con el bloque de staging seleccionado y sus secretos definidos', () => {
    const result = runGuard(configEnv(configFile(STAGING_BLOCK)), ['--check-config']);
    expect(result.status).toBe(0);
  });

  it('falla si el archivo no declara el bloque de staging', () => {
    const result = runGuard(configEnv(configFile('')), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('[remotes.staging]');
  });

  it('falla si el archivo declara otro remoto', () => {
    const file = configFile(`${STAGING_BLOCK}\n\n[remotes.production]\nproject_id = "${PROD_REF}"`);
    const result = runGuard(configEnv(file), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('remotes.production');
  });

  it('falla si el bloque no queda seleccionado para el ref de staging', () => {
    const file = configFile(STAGING_BLOCK);
    expect(runGuard(configEnv(file, { SUPABASE_REMOTES_STAGING_PROJECT_ID: '' }), ['--check-config']).status).not.toBe(0);
    const result = runGuard(configEnv(file, { SUPABASE_REMOTES_STAGING_PROJECT_ID: 'otroref0000000000000' }), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('SUPABASE_REMOTES_STAGING_PROJECT_ID');
  });

  it('falla si el marcador del bloque es el ref de producción', () => {
    const file = configFile(STAGING_BLOCK.replace('zzzzzzzzzzzzzzzzzzzz', PROD_REF));
    const result = runGuard(configEnv(file), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('producción');
  });

  it('falla si falta un secreto que el bloque referencia, y lo nombra', () => {
    const file = configFile(STAGING_BLOCK);
    const result = runGuard(configEnv(file, { STAGING_GOOGLE_CLIENT_SECRET: '' }), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_GOOGLE_CLIENT_SECRET');
  });

  it('no exige los secretos referenciados fuera del bloque de staging', () => {
    const file = configFile(`[auth.sms.twilio]\nauth_token = "env(OTRO_SECRETO)"\n\n${STAGING_BLOCK}`);
    expect(runGuard(configEnv(file), ['--check-config']).status).toBe(0);
  });

  it('sigue comprobando credenciales y producción con --check-config', () => {
    const file = configFile(STAGING_BLOCK);
    const result = runGuard(configEnv(file, { STAGING_SUPABASE_PROJECT_ID: PROD_REF, SUPABASE_REMOTES_STAGING_PROJECT_ID: PROD_REF }), [
      '--check-config',
    ]);
    expect(result.status).not.toBe(0);
  });

  it('nunca imprime los secretos de Google', () => {
    const file = configFile(STAGING_BLOCK);
    const outputs = [
      runGuard(configEnv(file), ['--check-config']).output,
      runGuard(configEnv(file, { STAGING_GOOGLE_CLIENT_SECRET: '' }), ['--check-config']).output,
    ].join('\n');
    expect(outputs).not.toContain(GOOGLE_ID);
    expect(outputs).not.toContain(GOOGLE_SECRET);
    expect(outputs).not.toContain(TOKEN);
  });

  it('usa supabase/config.toml del repo cuando no se indica archivo', () => {
    const env = configEnv('');
    delete env.STAGING_CONFIG_FILE;
    expect(runGuard(env, ['--check-config']).status).toBe(0);
  });
});
