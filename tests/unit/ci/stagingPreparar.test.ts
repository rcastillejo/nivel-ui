// @vitest-environment node
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { runWithFakeCli, writes, type FakeCall, type FakeRule } from './helpers/fakeCli';

const SCRIPT = path.resolve(__dirname, '../../../scripts/staging-preparar.sh');

const PROD_REF = 'bmnlxwgftqrbifycrrsz';
const STG_REF = 'stagingrefaaaaaaaaaa';
const TOKEN = 'sbp_token_nivel_de_prueba';
const ANON = 'anon-key-de-prueba';
const SERVICE = 'service-role-key-secreta';
const GOOGLE_ID = 'google-client-id-de-prueba';
const GOOGLE_SECRET = 'google-secret-de-prueba';
const VERCEL_TOKEN = 'vercel-token-de-prueba';
const REPO = 'rcastillejo/nivel-ui';

const ALL_SECRETS = [
  'STAGING_SUPABASE_ACCESS_TOKEN',
  'STAGING_SUPABASE_PROJECT_ID',
  'STAGING_SUPABASE_DB_PASSWORD',
  'STAGING_GOOGLE_CLIENT_ID',
  'STAGING_GOOGLE_CLIENT_SECRET',
];

interface World {
  projectExists?: boolean;
  projectStatus?: string;
  envExists?: boolean;
  ghSecrets?: string[];
  branchPolicy?: boolean;
  /** Políticas de rama del ambiente staging, como "tipo:nombre"; reemplaza a branchPolicy. */
  policies?: string[];
  /** Falla la lectura de secretos con un error distinto de 404. */
  secretsReadError?: boolean;
  /** Valor actual de la variable de repositorio PRODUCTION_SUPABASE_PROJECT_ID. */
  prodVariable?: string;
  branchExists?: boolean;
  vercelEnvs?: unknown[];
  stagingNamedAsProduction?: boolean;
}

function rules(world: World = {}): FakeRule[] {
  const {
    projectExists = true,
    projectStatus = 'ACTIVE_HEALTHY',
    envExists = true,
    ghSecrets = [],
    branchPolicy = true,
    branchExists = false,
    vercelEnvs = [],
    stagingNamedAsProduction = false,
    secretsReadError = false,
    prodVariable,
  } = world;
  const policies = world.policies ?? (branchPolicy ? ['branch:staging'] : []);
  const projects: unknown[] = [
    {
      id: PROD_REF,
      name: stagingNamedAsProduction ? 'nivel-staging' : 'nivel-gym2026',
      organization_id: 'org-prod',
      status: 'ACTIVE_HEALTHY',
    },
  ];
  if (projectExists) {
    projects.push({ id: STG_REF, name: 'nivel-staging', organization_id: 'org-nivel', status: projectStatus });
  }
  return [
    { cmd: 'curl', match: '^GET https://api\\.supabase\\.com/v1/projects$', status: 200, body: projects },
    { cmd: 'curl', match: '^POST https://api\\.supabase\\.com/v1/projects$', status: 201, body: { id: STG_REF, status: 'COMING_UP' } },
    { cmd: 'curl', match: `^GET https://api\\.supabase\\.com/v1/projects/${STG_REF}$`, status: 200, body: { id: STG_REF, status: projectStatus } },
    {
      cmd: 'curl',
      match: `^GET https://api\\.supabase\\.com/v1/projects/${STG_REF}/api-keys`,
      status: 200,
      body: [
        { name: 'anon', api_key: ANON },
        { name: 'service_role', api_key: SERVICE },
      ],
    },
    { cmd: 'curl', match: `^POST https://api\\.supabase\\.com/v1/projects/${STG_REF}/secrets$`, status: 201, body: '' },
    { cmd: 'curl', match: '^GET https://api\\.vercel\\.com/v10/projects/nivel-ui/env', status: 200, body: { envs: vercelEnvs } },
    { cmd: 'curl', match: '^POST https://api\\.vercel\\.com/v10/projects/nivel-ui/env', status: 201, body: {} },
    {
      cmd: 'gh',
      match: `^api repos/${REPO}/environments/staging$`,
      code: envExists ? 0 : 1,
      stdout: envExists
        ? JSON.stringify({ deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } })
        : '',
      stderr: envExists ? '' : 'Not Found (HTTP 404)',
    },
    {
      cmd: 'gh',
      match: `^api repos/${REPO}/environments/staging/secrets`,
      stdout: secretsReadError ? '' : ghSecrets.join('\n'),
      stderr: secretsReadError ? 'Server Error (HTTP 502)' : '',
      code: secretsReadError ? 1 : 0,
    },
    { cmd: 'gh', match: `^api repos/${REPO}/environments/staging/deployment-branch-policies`, stdout: policies.join(',') },
    {
      cmd: 'gh',
      match: `^api repos/${REPO}/actions/variables/PRODUCTION_SUPABASE_PROJECT_ID`,
      code: prodVariable === undefined ? 1 : 0,
      stdout: prodVariable ?? '',
      stderr: prodVariable === undefined ? 'Not Found (HTTP 404)' : '',
    },
    { cmd: 'git', match: '^ls-remote', code: branchExists ? 0 : 2 },
  ];
}

const baseEnv: Record<string, string> = {
  NIVEL_SUPABASE_TOKEN: TOKEN,
  NIVEL_SUPABASE_ORG_ID: 'org-nivel',
  STAGING_BOOKINGS_REQUIRE_PLAN: 'true',
  STAGING_GOOGLE_CLIENT_ID: GOOGLE_ID,
  STAGING_GOOGLE_CLIENT_SECRET: GOOGLE_SECRET,
  VERCEL_TOKEN,
  STAGING_ESPERA_SEGUNDOS: '0',
  STAGING_ESPERA_INTENTOS: '2',
};

function without(env: Record<string, string>, ...keys: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !keys.includes(key)));
}

function run(args: string[], env: Record<string, string> = baseEnv, world: World = {}) {
  return runWithFakeCli(SCRIPT, args, env, rules(world));
}

function secretSets(calls: FakeCall[]): FakeCall[] {
  return calls.filter((call) => call.cmd === 'gh' && call.args[0] === 'secret' && call.args[1] === 'set');
}

function secretSet(calls: FakeCall[], name: string): FakeCall | undefined {
  return secretSets(calls).find((call) => call.args[2] === name);
}

function variableSet(calls: FakeCall[], name: string): FakeCall | undefined {
  return calls.find(
    (call) => call.cmd === 'gh' && call.args[0] === 'variable' && call.args[1] === 'set' && call.args[2] === name,
  );
}

function ghApi(calls: FakeCall[], prefix: string): FakeCall | undefined {
  return calls.find((call) => call.cmd === 'gh' && call.args.join(' ').startsWith(prefix));
}

const SECRET_VALUES = [TOKEN, ANON, SERVICE, GOOGLE_ID, GOOGLE_SECRET, VERCEL_TOKEN];

describe('staging-preparar.sh: entradas', () => {
  it('rechaza un argumento desconocido con código 2', () => {
    const result = run(['--otra-cosa']);
    expect(result.status).toBe(2);
    expect(writes(result.calls)).toEqual([]);
  });

  it('falla sin el token de la cuenta de Nivel y no llama a nada', () => {
    const result = run(['--aplicar'], without(baseEnv, 'NIVEL_SUPABASE_TOKEN'));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('NIVEL_SUPABASE_TOKEN');
    expect(result.calls).toEqual([]);
  });

  it('exige el valor del flag de planes obligatorios como true o false', () => {
    const missing = run(['--aplicar'], without(baseEnv, 'STAGING_BOOKINGS_REQUIRE_PLAN'));
    expect(missing.status).not.toBe(0);
    expect(missing.output).toContain('STAGING_BOOKINGS_REQUIRE_PLAN');

    const invalid = run(['--aplicar'], { ...baseEnv, STAGING_BOOKINGS_REQUIRE_PLAN: 'si' });
    expect(invalid.status).not.toBe(0);
    expect(invalid.output).toContain('STAGING_BOOKINGS_REQUIRE_PLAN');
    expect(invalid.calls).toEqual([]);
  });

  it('pide los dos datos de Google juntos', () => {
    const result = run(['--aplicar'], without(baseEnv, 'STAGING_GOOGLE_CLIENT_SECRET'));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_GOOGLE_CLIENT_SECRET');
    expect(result.calls).toEqual([]);
  });

  it('rechaza un correo de entrenador inválido sin mostrarlo', () => {
    const email = "x'or1=1@a.com";
    const result = run(['--aplicar'], { ...baseEnv, STAGING_TRAINER_EMAIL: email });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_TRAINER_EMAIL');
    expect(result.output).not.toContain(email);
    expect(result.calls).toEqual([]);
  });
});

describe('staging-preparar.sh: producción', () => {
  it('se niega si el ref de staging indicado es el de producción, sin llamar a nada', () => {
    const result = run(['--aplicar'], { ...baseEnv, STAGING_SUPABASE_PROJECT_ID: PROD_REF });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('producción');
    expect(result.calls).toEqual([]);
  });

  it('se niega si el proyecto llamado nivel-staging es el de producción', () => {
    const result = run(['--aplicar'], baseEnv, { projectExists: false, stagingNamedAsProduction: true });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('producción');
    expect(writes(result.calls)).toEqual([]);
  });

  it('nunca llama a la API con el ref de producción', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(result.status).toBe(0);
    expect(result.calls.filter((call) => call.cmd === 'curl' && call.subject.includes(PROD_REF))).toEqual([]);
  });

  it('no usa la CLI de Supabase (ni enlaza el repo a un proyecto)', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(result.calls.filter((call) => call.cmd === 'supabase')).toEqual([]);
  });
});

describe('staging-preparar.sh: modo de solo mostrar', () => {
  it('sin --aplicar no cambia nada y dice lo que haría', () => {
    const result = run([], baseEnv, { projectExists: false, envExists: false, branchPolicy: false });
    expect(result.status).toBe(0);
    expect(writes(result.calls)).toEqual([]);
    expect(result.output).toContain('solo mostrar');
    expect(result.output).toContain('nivel-staging');
    expect(result.output).toContain('--aplicar');
  });
});

describe('staging-preparar.sh: proyecto y clave de la base', () => {
  it('crea el proyecto en us-east-1 y guarda la clave en GitHub antes de cualquier otro cambio', () => {
    const result = run(['--aplicar'], baseEnv, { projectExists: false });
    expect(result.status).toBe(0);
    const all = writes(result.calls);
    const create = all.findIndex((call) => call.subject === 'POST https://api.supabase.com/v1/projects');
    expect(create).toBeGreaterThan(-1);
    const body = JSON.parse(all[create].stdin);
    expect(body).toMatchObject({ name: 'nivel-staging', organization_id: 'org-nivel', region: 'us-east-1' });
    expect(typeof body.db_pass).toBe('string');
    expect(body.db_pass.length).toBeGreaterThanOrEqual(32);

    const next = all[create + 1];
    expect(next.cmd).toBe('gh');
    expect(next.args.slice(0, 3)).toEqual(['secret', 'set', 'STAGING_SUPABASE_DB_PASSWORD']);
    expect(next.stdin).toBe(body.db_pass);

    expect(result.output).not.toContain(body.db_pass);
    for (const call of result.calls) expect(call.args.join(' ')).not.toContain(body.db_pass);
  });

  it('sin la organización no crea el proyecto', () => {
    const result = run(['--aplicar'], without(baseEnv, 'NIVEL_SUPABASE_ORG_ID'), { projectExists: false });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('NIVEL_SUPABASE_ORG_ID');
    expect(result.calls.some((call) => call.subject === 'POST https://api.supabase.com/v1/projects')).toBe(false);
  });

  it('se detiene si el proyecto existe pero GitHub no tiene su clave', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ['STAGING_SUPABASE_ACCESS_TOKEN'] });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('STAGING_SUPABASE_DB_PASSWORD');
    expect(result.calls.some((call) => call.subject === 'POST https://api.supabase.com/v1/projects')).toBe(false);
    expect(secretSets(result.calls)).toEqual([]);
  });

  it('acepta una clave nueva dada por Ricardo cuando GitHub no la tiene', () => {
    const result = run(
      ['--aplicar'],
      { ...baseEnv, STAGING_SUPABASE_DB_PASSWORD: 'clave-nueva-del-panel-123' },
      { ghSecrets: [] },
    );
    expect(result.status).toBe(0);
    expect(secretSet(result.calls, 'STAGING_SUPABASE_DB_PASSWORD')?.stdin).toBe('clave-nueva-del-panel-123');
    expect(result.output).not.toContain('clave-nueva-del-panel-123');
  });

  it('espera a que el proyecto responda antes de leer sus llaves, y falla si no responde', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS, projectStatus: 'COMING_UP' });
    expect(result.status).not.toBe(0);
    expect(result.calls.some((call) => call.subject.includes('/api-keys'))).toBe(false);
    expect(variableSet(result.calls, 'STAGING_ENABLED')).toBeUndefined();
  });

  it('carga el flag de planes obligatorios como secreto de la función', () => {
    const result = run(['--aplicar'], { ...baseEnv, STAGING_BOOKINGS_REQUIRE_PLAN: 'false' }, { ghSecrets: ALL_SECRETS });
    const call = result.calls.find(
      (c) => c.subject === `POST https://api.supabase.com/v1/projects/${STG_REF}/secrets`,
    );
    expect(call).toBeDefined();
    expect(JSON.parse(call!.stdin)).toEqual([{ name: 'BOOKINGS_REQUIRE_PLAN', value: 'false' }]);
  });
});

describe('staging-preparar.sh: GitHub', () => {
  it('crea el ambiente staging limitado a la rama staging', () => {
    const result = run(['--aplicar'], baseEnv, { envExists: false, branchPolicy: false, ghSecrets: ALL_SECRETS });
    expect(result.status).toBe(0);
    const put = ghApi(result.calls, `api -X PUT repos/${REPO}/environments/staging`);
    expect(put).toBeDefined();
    expect(JSON.parse(put!.stdin)).toEqual({
      deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
    });
    const policy = ghApi(result.calls, `api -X POST repos/${REPO}/environments/staging/deployment-branch-policies`);
    expect(policy?.args.join(' ')).toContain('name=staging');
  });

  it('guarda los secretos solo en el ambiente staging, por entrada estándar', () => {
    const result = run(
      ['--aplicar'],
      { ...baseEnv, STAGING_SUPABASE_DB_PASSWORD: 'clave-de-prueba-xyz' },
      { ghSecrets: [] },
    );
    expect(result.status).toBe(0);
    const sets = secretSets(result.calls);
    expect(sets.map((c) => c.args[2]).sort()).toEqual([...ALL_SECRETS].sort());
    for (const call of sets) {
      expect(call.args[call.args.indexOf('--env') + 1]).toBe('staging');
      expect(call.args[call.args.indexOf('--repo') + 1]).toBe(REPO);
      expect(call.args).not.toContain('--body');
      expect(call.stdin.length).toBeGreaterThan(0);
    }
    expect(secretSet(result.calls, 'STAGING_SUPABASE_ACCESS_TOKEN')?.stdin).toBe(TOKEN);
    expect(secretSet(result.calls, 'STAGING_SUPABASE_PROJECT_ID')?.stdin).toBe(STG_REF);
    expect(secretSet(result.calls, 'STAGING_GOOGLE_CLIENT_SECRET')?.stdin).toBe(GOOGLE_SECRET);
  });

  it('conserva los secretos que ya existen, salvo con --reemplazar-secretos', () => {
    const kept = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(kept.status).toBe(0);
    for (const name of [
      'STAGING_SUPABASE_ACCESS_TOKEN',
      'STAGING_SUPABASE_DB_PASSWORD',
      'STAGING_GOOGLE_CLIENT_ID',
      'STAGING_GOOGLE_CLIENT_SECRET',
    ]) {
      expect(secretSet(kept.calls, name), name).toBeUndefined();
    }

    const replaced = run(['--aplicar', '--reemplazar-secretos'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(replaced.status).toBe(0);
    expect(secretSet(replaced.calls, 'STAGING_SUPABASE_ACCESS_TOKEN')).toBeDefined();
    expect(secretSet(replaced.calls, 'STAGING_GOOGLE_CLIENT_SECRET')).toBeDefined();
    // La clave de la base solo cambia si Ricardo da una nueva (tras cambiarla en Supabase).
    expect(secretSet(replaced.calls, 'STAGING_SUPABASE_DB_PASSWORD')).toBeUndefined();
  });

  it('guarda el correo del entrenador de prueba como secreto, sin mostrarlo', () => {
    const result = run(
      ['--aplicar'],
      { ...baseEnv, STAGING_TRAINER_EMAIL: 'entrenador@ejemplo.com' },
      { ghSecrets: ALL_SECRETS },
    );
    expect(secretSet(result.calls, 'STAGING_TRAINER_EMAIL')?.stdin).toBe('entrenador@ejemplo.com');
    expect(result.output).not.toContain('entrenador@ejemplo.com');
  });

  it('fija la variable con el ref de producción para el guardia', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(variableSet(result.calls, 'PRODUCTION_SUPABASE_PROJECT_ID')?.args).toContain(PROD_REF);
  });
});

describe('staging-preparar.sh: Vercel', () => {
  it('escribe solo en previews la URL y la llave anon de staging', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(result.status).toBe(0);
    const posts = result.calls.filter((c) => c.subject.startsWith('POST https://api.vercel.com/v10/projects/nivel-ui/env'));
    expect(posts).toHaveLength(2);
    const bodies = posts.map((c) => JSON.parse(c.stdin));
    expect(bodies).toContainEqual(
      expect.objectContaining({
        key: 'NEXT_PUBLIC_SUPABASE_URL',
        value: `https://${STG_REF}.supabase.co`,
        target: ['preview'],
      }),
    );
    expect(bodies).toContainEqual(
      expect.objectContaining({ key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', value: ANON, target: ['preview'] }),
    );
    for (const post of posts) expect(post.subject).toContain('upsert=true');
  });

  it('se niega si una variable existente también alcanza producción', () => {
    const envs = [{ id: 'env1', key: 'NEXT_PUBLIC_SUPABASE_URL', target: ['production', 'preview'], type: 'encrypted' }];
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS, vercelEnvs: envs });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(result.calls.some((c) => c.subject.startsWith('POST https://api.vercel.com'))).toBe(false);
    expect(result.calls.some((c) => c.cmd === 'git' && c.args[0] === 'push')).toBe(false);
    expect(variableSet(result.calls, 'STAGING_ENABLED')).toBeUndefined();
  });

  it('sin token de Vercel no crea la rama ni enciende staging', () => {
    const result = run(['--aplicar'], without(baseEnv, 'VERCEL_TOKEN'), { ghSecrets: ALL_SECRETS });
    expect(result.status).toBe(0);
    expect(result.output).toContain('VERCEL_TOKEN');
    expect(result.calls.some((c) => c.cmd === 'git' && c.args[0] === 'push')).toBe(false);
    expect(variableSet(result.calls, 'STAGING_ENABLED')).toBeUndefined();
  });

  it('nunca guarda ni muestra la llave de servicio', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: [], projectExists: false });
    for (const call of result.calls) {
      expect(call.stdin).not.toContain(SERVICE);
      expect(call.args.join(' ')).not.toContain(SERVICE);
    }
    expect(result.output).not.toContain(SERVICE);
  });
});

describe('staging-preparar.sh: orden y encendido', () => {
  it('carga Vercel antes de crear la rama y enciende staging al final', () => {
    const result = run(
      ['--aplicar'],
      { ...baseEnv, STAGING_SUPABASE_DB_PASSWORD: 'clave-de-prueba-xyz' },
      { ghSecrets: [] },
    );
    expect(result.status).toBe(0);
    const all = writes(result.calls);
    const vercel = all.findIndex((c) => c.subject.startsWith('POST https://api.vercel.com'));
    const push = all.findIndex((c) => c.cmd === 'git' && c.args[0] === 'push');
    expect(vercel).toBeGreaterThan(-1);
    expect(push).toBeGreaterThan(vercel);
    expect(all[push].args.join(' ')).toContain('refs/heads/staging');
    const enabled = all[all.length - 1];
    expect(enabled.args.slice(0, 3)).toEqual(['variable', 'set', 'STAGING_ENABLED']);
    expect(enabled.args).toContain('true');
  });

  it('sin datos de Google muestra la dirección de retorno y no enciende staging', () => {
    const result = run(['--aplicar'], without(baseEnv, 'STAGING_GOOGLE_CLIENT_ID', 'STAGING_GOOGLE_CLIENT_SECRET'), {
      ghSecrets: ['STAGING_SUPABASE_ACCESS_TOKEN', 'STAGING_SUPABASE_PROJECT_ID', 'STAGING_SUPABASE_DB_PASSWORD'],
    });
    expect(result.status).toBe(0);
    expect(result.output).toContain(`https://${STG_REF}.supabase.co/auth/v1/callback`);
    expect(variableSet(result.calls, 'STAGING_ENABLED')).toBeUndefined();
  });

  it('una segunda corrida no crea nada de nuevo', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS, branchExists: true });
    expect(result.status).toBe(0);
    expect(result.calls.some((c) => c.subject === 'POST https://api.supabase.com/v1/projects')).toBe(false);
    expect(result.calls.some((c) => c.cmd === 'git' && c.args[0] === 'push')).toBe(false);
    expect(ghApi(result.calls, 'api -X POST')).toBeUndefined();
    expect(ghApi(result.calls, 'api -X PUT')).toBeUndefined();
  });
});

describe('staging-preparar.sh: secretos fuera de pantalla y argumentos', () => {
  it('ningún secreto aparece en la salida ni en los argumentos de ningún comando', () => {
    const result = run(
      ['--aplicar'],
      { ...baseEnv, STAGING_SUPABASE_DB_PASSWORD: 'clave-de-prueba-xyz' },
      { ghSecrets: [] },
    );
    expect(result.status).toBe(0);
    for (const value of [...SECRET_VALUES, 'clave-de-prueba-xyz']) {
      expect(result.output, value).not.toContain(value);
      for (const call of result.calls) expect(call.args.join(' '), `${value} en ${call.cmd}`).not.toContain(value);
    }
  });
});

describe('staging-preparar.sh: endurecimiento', () => {
  it('ignora un ref de producción cambiado en el entorno local', () => {
    const result = run(['--aplicar'], { ...baseEnv, PRODUCTION_SUPABASE_PROJECT_ID: 'otrorefaaaaaaaaaaaaa' }, {
      stagingNamedAsProduction: true,
      projectExists: false,
    });
    expect(result.status).not.toBe(0);
    expect(writes(result.calls)).toEqual([]);
  });

  it('se detiene si la variable del repo apunta a otro ref de producción', () => {
    const result = run(['--aplicar'], baseEnv, { prodVariable: 'otrorefaaaaaaaaaaaaa' });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('PRODUCTION_SUPABASE_PROJECT_ID');
    expect(writes(result.calls)).toEqual([]);
  });

  it('rechaza un ref de staging con forma inválida', () => {
    for (const ref of [`x/../${PROD_REF}`, 'STAGINGREFAAAAAAAAAA', 'corto']) {
      const result = run(['--aplicar'], { ...baseEnv, STAGING_SUPABASE_PROJECT_ID: ref });
      expect(result.status, ref).not.toBe(0);
      expect(result.calls, ref).toEqual([]);
    }
  });

  it('rechaza un token con caracteres que no son de un token', () => {
    const result = run(['--aplicar'], { ...baseEnv, NIVEL_SUPABASE_TOKEN: 'abc"\nheader = "X: y' });
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
  });

  it('si no puede leer los secretos de GitHub, se detiene en vez de sobrescribirlos', () => {
    const result = run(['--aplicar'], baseEnv, { secretsReadError: true });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('502');
    expect(secretSets(result.calls)).toEqual([]);
    expect(writes(result.calls)).toEqual([]);
  });

  it('se detiene si el ambiente staging admite otras ramas', () => {
    const result = run(['--aplicar'], baseEnv, { policies: ['branch:staging', 'branch:*'], ghSecrets: ALL_SECRETS });
    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/otras ramas/);
    expect(writes(result.calls)).toEqual([]);
  });

  it('nunca escribe en disco las respuestas de las APIs', () => {
    const result = run(['--aplicar'], baseEnv, { ghSecrets: ALL_SECRETS });
    expect(result.status).toBe(0);
    for (const call of result.calls.filter((c) => c.cmd === 'curl')) {
      const index = call.args.indexOf('-o');
      if (index >= 0) expect(call.args[index + 1], call.subject).toBe('-');
    }
  });
});

