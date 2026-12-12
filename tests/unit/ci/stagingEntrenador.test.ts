// @vitest-environment node
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { runWithFakeCli, type FakeRule } from './helpers/fakeCli';

const SCRIPT = path.resolve(__dirname, '../../../scripts/staging-entrenador.sh');
const PROD_REF = 'bmnlxwgftqrbifycrrsz';
const STG_REF = 'stagingrefaaaaaaaaaa';
const TOKEN = 'sbp_token_nivel_de_prueba';
const EMAIL = 'entrenador.prueba@ejemplo.com';

function rules(response: { status?: number; body?: unknown } = {}): FakeRule[] {
  return [
    {
      cmd: 'curl',
      match: `^POST https://api\\.supabase\\.com/v1/projects/${STG_REF}/database/query$`,
      status: response.status ?? 201,
      body: response.body ?? [{ usuarios: 1, entrenadores_nuevos: 1, roles_cambiados: 1 }],
    },
  ];
}

const env = {
  STAGING_SUPABASE_PROJECT_ID: STG_REF,
  STAGING_SUPABASE_ACCESS_TOKEN: TOKEN,
  STAGING_TRAINER_EMAIL: EMAIL,
  PRODUCTION_SUPABASE_PROJECT_ID: PROD_REF,
};

describe('staging-entrenador.sh', () => {
  it('sin correo no hace nada y termina bien', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_TRAINER_EMAIL: '' }, rules());
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([]);
  });

  it('rechaza un correo inválido sin mostrarlo', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_TRAINER_EMAIL: "a'@b.com" }, rules());
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_TRAINER_EMAIL');
    expect(result.output).not.toContain("a'@b.com");
    expect(result.calls).toEqual([]);
  });

  it('se niega con el ref de producción', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_SUPABASE_PROJECT_ID: PROD_REF }, rules());
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
  });

  it('se niega si no conoce el ref de producción', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, PRODUCTION_SUPABASE_PROJECT_ID: '' }, rules());
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
  });

  it('falla sin token', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_SUPABASE_ACCESS_TOKEN: '' }, rules());
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_SUPABASE_ACCESS_TOKEN');
    expect(result.calls).toEqual([]);
  });

  it('envía a staging un SQL idempotente que crea el entrenador y sube su rol', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules());
    expect(result.status).toBe(0);
    expect(result.calls).toHaveLength(1);
    const { query } = JSON.parse(result.calls[0].stdin) as { query: string };
    expect(query).toContain(`lower('${EMAIL}')`);
    expect(query).toMatch(/from auth\.users/i);
    expect(query).toMatch(/insert into public\.trainers/i);
    expect(query).toMatch(/not exists/i);
    expect(query).toMatch(/update public\.user_profiles/i);
    expect(query).toContain("role = 'trainer'");
    expect(query).toMatch(/email_confirmed_at is not null/i);
    expect(result.output).not.toContain(EMAIL);
    expect(result.calls[0].args.join(' ')).not.toContain(TOKEN);
  });

  it('si el usuario aún no existe, avisa cómo seguir y no falla', () => {
    const result = runWithFakeCli(
      SCRIPT,
      [],
      env,
      rules({ body: [{ usuarios: 0, entrenadores_nuevos: 0, roles_cambiados: 0 }] }),
    );
    expect(result.status).toBe(0);
    expect(result.output).toMatch(/preview/i);
  });

  it('falla con el código HTTP si la API responde con error', () => {
    const result = runWithFakeCli(SCRIPT, [], env, rules({ status: 401, body: { message: 'no' } }));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('401');
  });

  it('rechaza un ref de staging con forma inválida, aunque lleve el de producción escondido', () => {
    for (const ref of [`x/../${PROD_REF}`, `${STG_REF}?a=b`, 'corto']) {
      const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_SUPABASE_PROJECT_ID: ref }, rules());
      expect(result.status, ref).not.toBe(0);
      expect(result.calls, ref).toEqual([]);
    }
  });

  it('rechaza un token con caracteres que no son de un token', () => {
    const result = runWithFakeCli(SCRIPT, [], { ...env, STAGING_SUPABASE_ACCESS_TOKEN: 'a"b' }, rules());
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
  });
});
