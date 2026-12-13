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

  it('falla si el archivo declara un remoto que no es staging ni producción', () => {
    const file = configFile(`${STAGING_BLOCK}\n\n[remotes.otro]\nproject_id = "otrootrootrootrootro"`);
    const result = runGuard(configEnv(file), ['--check-config']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('remotes.otro');
  });

  describe('bloque de producción', () => {
    const PROD_MARKER = 'yyyyyyyyyyyyyyyyyyyy';
    const productionBlock = (projectId = PROD_MARKER, extra = '') =>
      [
        '[remotes.production]',
        `project_id = "${projectId}"`,
        '',
        '[remotes.production.auth]',
        'site_url = "https://nivel-ui.vercel.app"',
        '',
        '[remotes.production.auth.external.google]',
        'enabled = true',
        'client_id = "env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"',
        'secret = "env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET)"',
        extra,
      ].join('\n');
    const withProduction = (block: string) => configFile(`${STAGING_BLOCK}\n\n${block}`);

    it('pasa con un marcador propio y sin pedir los secretos de producción', () => {
      const result = runGuard(configEnv(withProduction(productionBlock())), ['--check-config']);
      expect(result.status).toBe(0);
    });

    it('falla si usa el ref real de producción', () => {
      for (const ref of [PROD_REF, 'secretprodref0000000']) {
        const result = runGuard(configEnv(withProduction(productionBlock(ref)), { SUPABASE_PROJECT_ID: 'secretprodref0000000' }), [
          '--check-config',
        ]);
        expect(result.status, ref).not.toBe(0);
        expect(result.output).toContain('[remotes.production]');
      }
    });

    it('falla si su marcador es el de staging o el ref de staging', () => {
      for (const ref of ['zzzzzzzzzzzzzzzzzzzz', STAGING_REF]) {
        const result = runGuard(configEnv(withProduction(productionBlock(ref))), ['--check-config']);
        expect(result.status, ref).not.toBe(0);
      }
    });

    it('falla si su marcador no tiene la forma de un ref', () => {
      for (const ref of ['corto', 'env(PRODUCTION_REF)', 'YYYYYYYYYYYYYYYYYYYY']) {
        expect(runGuard(configEnv(withProduction(productionBlock(ref))), ['--check-config']).status, ref).not.toBe(0);
      }
    });

    it('falla si declara funciones o base de datos', () => {
      for (const section of ['[remotes.production.functions.bookings]\nverify_jwt = false', '[remotes.production.db]\nmajor_version = 15']) {
        const result = runGuard(configEnv(withProduction(productionBlock(PROD_MARKER, `\n${section}`))), ['--check-config']);
        expect(result.status, section).not.toBe(0);
        expect(result.output).toContain('remotes.production.');
      }
    });

    it('falla si un secreto tiene su valor escrito, sin mostrarlo', () => {
      const block = productionBlock().replace('"env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET)"', '"valor-secreto-escrito"');
      const result = runGuard(configEnv(withProduction(block)), ['--check-config']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('secret');
      expect(result.output).not.toContain('valor-secreto-escrito');
    });

    it('falla si un secreto de hooks o SMS tiene su valor escrito', () => {
      for (const extra of ['[remotes.production.auth.hook.send_email]\nsecrets = "v1,whsec_x"', '[remotes.production.auth.sms.messagebird]\naccess_key = "clave-x"']) {
        const result = runGuard(configEnv(withProduction(productionBlock(PROD_MARKER, `\n${extra}`))), ['--check-config']);
        expect(result.status, extra).not.toBe(0);
        expect(result.output).not.toContain('whsec_x');
        expect(result.output).not.toContain('clave-x');
      }
    });

    it('falla con tablas inline, claves con punto o comillas, o escapes unicode en producción', () => {
      for (const line of ['google = { secret = "x" }', 'google.secret = "x"', '"secret" = "x"', 'site_url = "\\u0068ttps://x"']) {
        const result = runGuard(configEnv(withProduction(productionBlock(PROD_MARKER, `\n[remotes.production.auth.external]\n${line}`))), [
          '--check-config',
        ]);
        expect(result.status, line).not.toBe(0);
      }
    });

    it('falla si escribe la cabecera del remoto con espacios, comillas o como tabla [remotes]', () => {
      for (const block of [
        `[remotes . production]\nproject_id = "${PROD_REF}"`,
        `[remotes."production"]\nproject_id = "${PROD_REF}"`,
        `[remotes]\nproduction = { project_id = "${PROD_REF}" }`,
      ]) {
        const result = runGuard(configEnv(withProduction(block)), ['--check-config']);
        expect(result.status, block).not.toBe(0);
      }
    });

    it('falla si CI define la variable que elige el bloque de producción', () => {
      const result = runGuard(configEnv(withProduction(productionBlock()), { SUPABASE_REMOTES_PRODUCTION_PROJECT_ID: PROD_REF }), [
        '--check-config',
      ]);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('SUPABASE_REMOTES_PRODUCTION_PROJECT_ID');
    });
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
