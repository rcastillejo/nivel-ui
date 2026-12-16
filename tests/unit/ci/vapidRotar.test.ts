// @vitest-environment node
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createECDH } from 'node:crypto';
import { runWithFakeCli, writes, type FakeCall, type FakeRule } from './helpers/fakeCli';

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(ROOT, 'scripts/vapid-rotar.sh');
const REF = 'bmnlxwgftqrbifycrrsz';
const SUPABASE_TOKEN = 'sbp_token_de_prueba';
const VERCEL_TOKEN = 'vercel-token-de-prueba';
const SUBJECT = 'mailto:avisos@nivel.gym';

const SUPABASE_SECRETS = `^GET https://api\\.supabase\\.com/v1/projects/${REF}/secrets$`;
const SUPABASE_SET = `^POST https://api\\.supabase\\.com/v1/projects/${REF}/secrets$`;
const VERCEL_ENVS = '^GET https://api\\.vercel\\.com/v10/projects/nivel-ui/env\\?';
const VERCEL_SET = '^POST https://api\\.vercel\\.com/v10/projects/nivel-ui/env\\?upsert=true';
const VERCEL_PROJECT = '^GET https://api\\.vercel\\.com/v9/projects/nivel-ui\\?';
const VERCEL_LAST = '^GET https://api\\.vercel\\.com/v6/deployments\\?';
const VERCEL_REDEPLOY = '^POST https://api\\.vercel\\.com/v13/deployments\\?';
const VERCEL_STATUS = '^GET https://api\\.vercel\\.com/v13/deployments/dpl_nuevo\\?';

interface Options {
  secrets?: string[];
  vercelEnvs?: unknown[];
  vercelSetStatus?: number;
  supabaseSetStatus?: number;
  finalState?: string;
}

function rules(options: Options = {}): FakeRule[] {
  const {
    secrets = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'],
    vercelEnvs = [],
    vercelSetStatus = 201,
    supabaseSetStatus = 201,
    finalState = 'READY',
  } = options;
  return [
    {
      cmd: 'curl',
      match: SUPABASE_SECRETS,
      status: 200,
      body: secrets.map((name) => ({ name, value: 'resumen-no-secreto' })),
    },
    { cmd: 'curl', match: SUPABASE_SET, status: supabaseSetStatus, body: {} },
    { cmd: 'curl', match: VERCEL_ENVS, status: 200, body: { envs: vercelEnvs } },
    { cmd: 'curl', match: VERCEL_SET, status: vercelSetStatus, body: {} },
    { cmd: 'curl', match: VERCEL_PROJECT, status: 200, body: { id: 'prj_nivel', name: 'nivel-ui' } },
    {
      cmd: 'curl',
      match: VERCEL_LAST,
      status: 200,
      body: { deployments: [{ uid: 'dpl_actual', target: 'production', readyState: 'READY' }] },
    },
    { cmd: 'curl', match: VERCEL_REDEPLOY, status: 200, body: { id: 'dpl_nuevo', readyState: 'QUEUED' } },
    { cmd: 'curl', match: VERCEL_STATUS, status: 200, body: { id: 'dpl_nuevo', readyState: finalState } },
  ];
}

const env: Record<string, string> = {
  SUPABASE_ACCESS_TOKEN: SUPABASE_TOKEN,
  SUPABASE_PROJECT_ID: REF,
  VERCEL_TOKEN,
  VAPID_SUBJECT: SUBJECT,
  VAPID_ESPERA_SEGUNDOS: '0',
  VAPID_INTENTOS: '3',
};

function run(options: Options = {}, extra: Record<string, string> = {}) {
  return runWithFakeCli(SCRIPT, [], { ...env, ...extra }, rules(options));
}

function call(calls: FakeCall[], match: string): FakeCall | undefined {
  return calls.find((c) => c.cmd === 'curl' && new RegExp(match).test(c.subject));
}

function supabaseBody(calls: FakeCall[]): Record<string, string> {
  const set = call(calls, SUPABASE_SET);
  if (!set) throw new Error('no se guardaron los secretos de Supabase');
  const list = JSON.parse(set.stdin) as { name: string; value: string }[];
  return Object.fromEntries(list.map((item) => [item.name, item.value]));
}

function vercelBody(calls: FakeCall[]): { key: string; value: string; target: string[]; type: string } {
  const set = call(calls, VERCEL_SET);
  if (!set) throw new Error('no se guardó la variable de Vercel');
  return JSON.parse(set.stdin);
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

describe('vapid-rotar.sh: generación del par', () => {
  it('genera un par P-256 válido en base64url y reparte la misma pública', () => {
    const result = run();
    expect(result.status).toBe(0);
    const secrets = supabaseBody(result.calls);
    const vercel = vercelBody(result.calls);

    expect(secrets.VAPID_PUBLIC_KEY).toMatch(BASE64URL);
    expect(secrets.VAPID_PRIVATE_KEY).toMatch(BASE64URL);
    const pub = Buffer.from(secrets.VAPID_PUBLIC_KEY, 'base64url');
    const priv = Buffer.from(secrets.VAPID_PRIVATE_KEY, 'base64url');
    expect(pub).toHaveLength(65);
    expect(pub[0]).toBe(0x04);
    expect(priv).toHaveLength(32);

    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    expect(ecdh.getPublicKey().equals(pub)).toBe(true);

    expect(vercel.value).toBe(secrets.VAPID_PUBLIC_KEY);
    expect(secrets.VAPID_SUBJECT).toBe(SUBJECT);
  });

  it('cada ejecución genera claves distintas', () => {
    const a = supabaseBody(run().calls);
    const b = supabaseBody(run().calls);
    expect(a.VAPID_PRIVATE_KEY).not.toBe(b.VAPID_PRIVATE_KEY);
    expect(a.VAPID_PUBLIC_KEY).not.toBe(b.VAPID_PUBLIC_KEY);
  });

  it('nunca imprime la clave privada', () => {
    const result = run();
    const priv = supabaseBody(result.calls).VAPID_PRIVATE_KEY;
    expect(result.output).not.toContain(priv);
  });

  it('en GitHub Actions la enmascara y solo aparece en la orden de máscara', () => {
    const result = run({}, { GITHUB_ACTIONS: 'true' });
    expect(result.status).toBe(0);
    const priv = supabaseBody(result.calls).VAPID_PRIVATE_KEY;
    const lines = result.output.split('\n').filter((line) => line.includes(priv));
    expect(lines).toEqual([`::add-mask::${priv}`]);
  });

  it('los tokens nunca van como argumentos de curl', () => {
    const result = run();
    for (const c of result.calls) {
      expect(c.args.join(' ')).not.toContain(SUPABASE_TOKEN);
      expect(c.args.join(' ')).not.toContain(VERCEL_TOKEN);
    }
  });
});

describe('vapid-rotar.sh: guardas', () => {
  it.each([
    ['falta el token de Vercel', { VERCEL_TOKEN: '' }],
    ['falta el token de Supabase', { SUPABASE_ACCESS_TOKEN: '' }],
    ['el ref no tiene forma de ref', { SUPABASE_PROJECT_ID: 'otro/../proyecto' }],
    ['el remitente no es mailto ni https', { VAPID_SUBJECT: 'avisos@nivel.gym' }],
    ['el remitente trae espacios', { VAPID_SUBJECT: 'mailto:a b@nivel.gym' }],
    ['falta el remitente', { VAPID_SUBJECT: '' }],
  ])('se detiene sin llamar a nada si %s', (_caso, extra) => {
    const result = run({}, extra);
    expect(result.status).toBe(1);
    expect(result.calls).toEqual([]);
  });

  it('acepta un remitente https', () => {
    const result = run({}, { VAPID_SUBJECT: 'https://nivel-ui.vercel.app' });
    expect(result.status).toBe(0);
  });

  it('se niega a cambiar claves que ya existen en Supabase sin la confirmación', () => {
    const result = run({ secrets: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] });
    expect(result.status).toBe(1);
    expect(writes(result.calls)).toEqual([]);
    expect(result.output).toContain('ROTAR');
  });

  it('se niega si la pública ya está en Vercel sin la confirmación', () => {
    const result = run({
      vercelEnvs: [{ key: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', target: ['production'], value: 'valor-actual' }],
    });
    expect(result.status).toBe(1);
    expect(writes(result.calls)).toEqual([]);
    expect(result.output).not.toContain('valor-actual');
  });

  it('cambia las claves existentes con ROTAR_CONFIRMACION=ROTAR', () => {
    const result = run(
      {
        secrets: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'],
        vercelEnvs: [{ key: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', target: ['production'] }],
      },
      { ROTAR_CONFIRMACION: 'ROTAR' },
    );
    expect(result.status).toBe(0);
    expect(call(result.calls, SUPABASE_SET)).toBeDefined();
  });

  it('se niega si la variable de Vercel la administra una integración', () => {
    const result = run(
      {
        vercelEnvs: [{ key: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', target: ['production'], configurationId: 'icfg_x' }],
      },
      { ROTAR_CONFIRMACION: 'ROTAR' },
    );
    expect(result.status).toBe(1);
    expect(writes(result.calls)).toEqual([]);
    expect(result.output).toMatch(/integraci/);
  });

  it('se niega si la variable de Vercel se comparte con previews', () => {
    const result = run(
      { vercelEnvs: [{ key: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', target: ['production', 'preview'] }] },
      { ROTAR_CONFIRMACION: 'ROTAR' },
    );
    expect(result.status).toBe(1);
    expect(writes(result.calls)).toEqual([]);
  });
});

describe('vapid-rotar.sh: orden y errores', () => {
  it('guarda en Vercel, luego en Supabase y redespliega al final', () => {
    const result = run();
    expect(result.status).toBe(0);
    const order = writes(result.calls).map((c) => c.subject);
    const vercel = order.findIndex((s) => new RegExp(VERCEL_SET).test(s));
    const supabase = order.findIndex((s) => new RegExp(SUPABASE_SET).test(s));
    const redeploy = order.findIndex((s) => new RegExp(VERCEL_REDEPLOY).test(s));
    expect(vercel).toBe(0);
    expect(supabase).toBe(1);
    expect(redeploy).toBe(2);
  });

  it('carga la pública solo para Production de Vercel, en el equipo del proyecto', () => {
    const result = run();
    const body = vercelBody(result.calls);
    expect(body.key).toBe('NEXT_PUBLIC_VAPID_PUBLIC_KEY');
    expect(body.target).toEqual(['production']);
    expect(call(result.calls, VERCEL_SET)?.subject).toContain('slug=ricardocastillejo-2326s-projects');
  });

  it('redespliega el último despliegue de producción y espera a que esté listo', () => {
    const result = run();
    const redeploy = call(result.calls, VERCEL_REDEPLOY);
    expect(redeploy).toBeDefined();
    expect(JSON.parse(redeploy!.stdin)).toMatchObject({
      name: 'nivel-ui',
      deploymentId: 'dpl_actual',
      target: 'production',
    });
    expect(call(result.calls, VERCEL_STATUS)).toBeDefined();
    expect(result.output).toMatch(/redesplegada y lista/);
  });

  it('falla si el despliegue nuevo termina con error', () => {
    const result = run({ finalState: 'ERROR' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('ERROR');
  });

  it('si Vercel rechaza la escritura, no toca Supabase ni redespliega', () => {
    const result = run({ vercelSetStatus: 403 });
    expect(result.status).toBe(1);
    expect(call(result.calls, SUPABASE_SET)).toBeUndefined();
    expect(call(result.calls, VERCEL_REDEPLOY)).toBeUndefined();
    expect(result.output).toContain('403');
  });

  it('si Supabase rechaza los secretos, no redespliega ni imprime la privada', () => {
    const result = run({ supabaseSetStatus: 500 });
    expect(result.status).toBe(1);
    expect(call(result.calls, VERCEL_REDEPLOY)).toBeUndefined();
    expect(result.output).toContain('500');
    expect(result.output).toContain('ROTAR');
    const set = call(result.calls, SUPABASE_SET);
    const priv = (JSON.parse(set!.stdin) as { name: string; value: string }[]).find(
      (s) => s.name === 'VAPID_PRIVATE_KEY',
    )!.value;
    expect(result.output).not.toContain(priv);
  });
});

describe('vapid-rotar.sh: fuente', () => {
  it('nunca activa el eco de comandos', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(SCRIPT, 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    expect(source).not.toMatch(/set\s+-[a-z]*x|xtrace/);
  });
});
