// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const GUARD = path.resolve(__dirname, '../../../scripts/staging-guard.sh');

const STAGING_REF = 'stagingref000000000000';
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
