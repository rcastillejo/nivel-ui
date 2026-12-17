// @vitest-environment node
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createECDH } from 'node:crypto';
import { runWithFakeCli, writes, type FakeCall, type FakeRule } from './helpers/fakeCli';

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(ROOT, 'scripts/vapid-rotar.sh');
const REF = 'bmnlxwgftqrbifycrrsz';
const SUPABASE_TOKEN = 'sbp_token_de_prueba';
const SUBJECT = 'mailto:avisos@nivel.gym';

const SUPABASE_SECRETS = `^GET https://api\\.supabase\\.com/v1/projects/${REF}/secrets$`;
const SUPABASE_SET = `^POST https://api\\.supabase\\.com/v1/projects/${REF}/secrets$`;

interface Options {
  secrets?: string[];
  supabaseSetStatus?: number;
}

function rules(options: Options = {}): FakeRule[] {
  const { secrets = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'], supabaseSetStatus = 201 } = options;
  return [
    {
      cmd: 'curl',
      match: SUPABASE_SECRETS,
      status: 200,
      body: secrets.map((name) => ({ name, value: 'resumen-no-secreto' })),
    },
    { cmd: 'curl', match: SUPABASE_SET, status: supabaseSetStatus, body: {} },
  ];
}

const env: Record<string, string> = {
  SUPABASE_ACCESS_TOKEN: SUPABASE_TOKEN,
  SUPABASE_PROJECT_ID: REF,
  VAPID_SUBJECT: SUBJECT,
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

const BASE64URL = /^[A-Za-z0-9_-]+$/;

describe('vapid-rotar.sh: generación del par', () => {
  it('genera un par P-256 válido en base64url y lo guarda en Supabase', () => {
    const result = run();
    expect(result.status).toBe(0);
    const secrets = supabaseBody(result.calls);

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

  it('el token nunca va como argumento de curl', () => {
    const result = run();
    for (const c of result.calls) {
      expect(c.args.join(' ')).not.toContain(SUPABASE_TOKEN);
    }
  });
});

describe('vapid-rotar.sh: solo Supabase', () => {
  it('no necesita token de Vercel ni llama a Vercel', () => {
    const result = run();
    expect(result.status).toBe(0);
    for (const c of result.calls) {
      expect(c.subject).not.toContain('vercel.com');
    }
  });

  it('la única escritura es guardar los tres secretos en Supabase', () => {
    const result = run();
    expect(writes(result.calls).map((c) => c.subject)).toEqual([
      `POST https://api.supabase.com/v1/projects/${REF}/secrets`,
    ]);
    expect(Object.keys(supabaseBody(result.calls)).sort()).toEqual([
      'VAPID_PRIVATE_KEY',
      'VAPID_PUBLIC_KEY',
      'VAPID_SUBJECT',
    ]);
  });

  it('dice que no hace falta redesplegar y qué hacer en el celular', () => {
    const result = run();
    expect(result.output).toMatch(/Activar avisos/);
    expect(result.output).not.toMatch(/redespleg/i);
  });
});

describe('vapid-rotar.sh: contacto', () => {
  it('agrega mailto: a un correo escrito solo', () => {
    const result = run({}, { VAPID_SUBJECT: 'ricardo@nivel.gym' });
    expect(result.status).toBe(0);
    expect(supabaseBody(result.calls).VAPID_SUBJECT).toBe('mailto:ricardo@nivel.gym');
  });

  it('quita espacios al inicio y al final', () => {
    const result = run({}, { VAPID_SUBJECT: '  ricardo@nivel.gym ' });
    expect(result.status).toBe(0);
    expect(supabaseBody(result.calls).VAPID_SUBJECT).toBe('mailto:ricardo@nivel.gym');
  });

  it('acepta un remitente https', () => {
    const result = run({}, { VAPID_SUBJECT: 'https://nivel-ui.vercel.app' });
    expect(result.status).toBe(0);
    expect(supabaseBody(result.calls).VAPID_SUBJECT).toBe('https://nivel-ui.vercel.app');
  });
});

describe('vapid-rotar.sh: guardas', () => {
  it.each([
    ['falta el token de Supabase', { SUPABASE_ACCESS_TOKEN: '' }],
    ['el ref no tiene forma de ref', { SUPABASE_PROJECT_ID: 'otro/../proyecto' }],
    ['el contacto no es correo ni https', { VAPID_SUBJECT: 'avisos' }],
    ['el contacto trae espacios dentro', { VAPID_SUBJECT: 'mailto:a b@nivel.gym' }],
    ['el contacto es http sin s', { VAPID_SUBJECT: 'http://nivel.gym' }],
    ['falta el contacto', { VAPID_SUBJECT: '' }],
  ])('se detiene sin llamar a nada si %s', (_caso, extra) => {
    const result = run({}, extra);
    expect(result.status).toBe(1);
    expect(result.calls).toEqual([]);
  });

  it('se niega a cambiar claves que ya existen sin la confirmación', () => {
    const result = run({ secrets: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] });
    expect(result.status).toBe(1);
    expect(writes(result.calls)).toEqual([]);
    expect(result.output).toContain('ROTAR');
  });

  it('cambia las claves existentes con ROTAR_CONFIRMACION=ROTAR', () => {
    const result = run(
      { secrets: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] },
      { ROTAR_CONFIRMACION: 'ROTAR' },
    );
    expect(result.status).toBe(0);
    expect(call(result.calls, SUPABASE_SET)).toBeDefined();
  });

  it('si Supabase rechaza los secretos, falla sin imprimir la privada', () => {
    const result = run({ supabaseSetStatus: 500 });
    expect(result.status).toBe(1);
    expect(result.output).toContain('500');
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
