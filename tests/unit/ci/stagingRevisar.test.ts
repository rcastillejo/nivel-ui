// @vitest-environment node
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readdirSync } from 'node:fs';
import { runWithFakeCli, writes, type FakeRule } from './helpers/fakeCli';

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(ROOT, 'scripts/staging-revisar.sh');
const PROD_REF = 'bmnlxwgftqrbifycrrsz';
const REPO = 'rcastillejo/nivel-ui';
const PROD_TOKEN = 'sbp_token_actual_de_prueba';
const VERCEL_TOKEN = 'vercel-token-de-prueba';

const LOCAL_VERSIONS = readdirSync(path.join(ROOT, 'supabase/migrations'))
  .filter((file) => file.endsWith('.sql'))
  .map((file) => file.split('_')[0])
  .sort();

function rules(options: { prodVersions?: string[]; vercelEnvs?: unknown[] } = {}): FakeRule[] {
  const { prodVersions = LOCAL_VERSIONS, vercelEnvs = [] } = options;
  return [
    {
      cmd: 'gh',
      match: `^api repos/${REPO}/actions/secrets`,
      stdout: 'SUPABASE_ACCESS_TOKEN\nSUPABASE_PROJECT_ID\nSUPABASE_DB_PASSWORD',
    },
    { cmd: 'gh', match: `^api repos/${REPO}/actions/variables`, stdout: '' },
    { cmd: 'gh', match: `^api repos/${REPO}/environments --jq`, stdout: 'production' },
    { cmd: 'gh', match: `^api repos/${REPO}/environments/production/secrets`, stdout: '' },
    {
      cmd: 'curl',
      match: `^GET https://api\\.supabase\\.com/v1/projects/${PROD_REF}/database/migrations$`,
      status: 200,
      body: prodVersions.map((version) => ({ version, name: `m${version}` })),
    },
    {
      cmd: 'curl',
      match: '^GET https://api\\.vercel\\.com/v10/projects/nivel-ui/env',
      status: 200,
      body: { envs: vercelEnvs },
    },
  ];
}

const env = { PRODUCCION_SUPABASE_TOKEN: PROD_TOKEN, VERCEL_TOKEN };

describe('staging-revisar.sh', () => {
  it('rechaza un argumento desconocido con código 2', () => {
    const result = runWithFakeCli(SCRIPT, ['--aplicar'], env, rules());
    expect(result.status).toBe(2);
  });

  it('solo lee: no escribe nada ni usa la CLI de Supabase', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules());
    expect(result.status).toBe(0);
    expect(writes(result.calls)).toEqual([]);
    expect(result.calls.filter((c) => c.cmd === 'supabase' || c.cmd === 'git')).toEqual([]);
  });

  it('dice si los secretos de Supabase de producción están en el repositorio o en un ambiente', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules());
    expect(result.output).toMatch(/SUPABASE_PROJECT_ID.*repositorio/);
  });

  it('muestra nombres y ambientes de las variables de Vercel, nunca sus valores', () => {
    const envs = [
      { key: 'NEXT_PUBLIC_SUPABASE_URL', target: ['production', 'preview'], value: 'valor-secreto-1' },
      { key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', target: ['production'], value: 'valor-secreto-2' },
    ];
    const result = runWithFakeCli(SCRIPT, [], env, rules({ vercelEnvs: envs }));
    expect(result.output).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY');
    expect(result.output).toContain('production');
    expect(result.output).not.toContain('valor-secreto');
    // La variable compartida con previews se marca: el script de preparación se negaría a tocarla.
    expect(result.output).toMatch(/NEXT_PUBLIC_SUPABASE_URL.*compartida/);
  });

  it('dice que las migraciones coinciden cuando producción tiene las mismas', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules());
    expect(result.output).toContain('coinciden');
  });

  it('nombra las migraciones del repo que faltan en producción', () => {
    const missing = LOCAL_VERSIONS[LOCAL_VERSIONS.length - 1];
    const result = runWithFakeCli(SCRIPT, [], env, rules({ prodVersions: LOCAL_VERSIONS.slice(0, -1) }));
    expect(result.status).toBe(0);
    expect(result.output).toContain(missing);
    expect(result.output).not.toContain('coinciden');
  });

  it('sin tokens marca esas revisiones como pendientes y no llama a las APIs', () => {
    const result = runWithFakeCli(SCRIPT, [], {}, rules());
    expect(result.status).toBe(0);
    expect(result.output).toContain('PRODUCCION_SUPABASE_TOKEN');
    expect(result.output).toContain('VERCEL_TOKEN');
    expect(result.calls.filter((c) => c.cmd === 'curl')).toEqual([]);
  });

  it('no muestra los tokens ni los pasa como argumentos', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules());
    for (const value of [PROD_TOKEN, VERCEL_TOKEN]) {
      expect(result.output).not.toContain(value);
      for (const call of result.calls) expect(call.args.join(' ')).not.toContain(value);
    }
  });
});
