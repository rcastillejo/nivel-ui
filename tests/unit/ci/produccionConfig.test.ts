// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync, mkdirSync, symlinkSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runWithFakeCli, type FakeCall, type FakeRule } from './helpers/fakeCli';

const SCRIPT = path.resolve(__dirname, '../../../scripts/produccion-config.sh');

const PROD_REF = 'bmnlxwgftqrbifycrrsz';
const MARKER = 'yyyyyyyyyyyyyyyyyyyy';
const GOOGLE_ID = 'google-id-de-produccion-de-prueba';
const GOOGLE_SECRET = 'secreto-de-google-de-produccion-de-prueba';

const BASE = [
  'project_id = "nivel-ui"',
  '',
  '[auth]',
  'site_url = "http://127.0.0.1:3000"',
  'minimum_password_length = 6',
  '',
  '[remotes.staging]',
  'project_id = "zzzzzzzzzzzzzzzzzzzz"',
  '',
].join('\n');

/** Lo que `supabase config pull --remote-label production` escribiría (simulado). */
const PULLED = [
  '',
  '[remotes.production]',
  `project_id = "${PROD_REF}"`,
  '',
  '[remotes.production.auth]',
  'site_url = "https://nivel-ui.vercel.app"',
  'minimum_password_length = 8',
  '',
  '[remotes.production.auth.external.google]',
  'enabled = true',
  `client_id = "${GOOGLE_ID}"`,
  `secret = "${GOOGLE_SECRET}"`,
  '',
  '[remotes.production.db.pooler]',
  'enabled = true',
  '',
].join('\n');

interface Repo {
  dir: string;
  config: string;
  secrets: string;
}

function repo(content = BASE): Repo {
  const dir = mkdtempSync(path.join(tmpdir(), 'produccion-config-'));
  mkdirSync(path.join(dir, 'supabase'));
  const config = path.join(dir, 'supabase', 'config.toml');
  writeFileSync(config, content);
  return { dir, config, secrets: path.join(dir, 'supabase', '.env.produccion') };
}

interface Options {
  version?: string;
  pullFails?: boolean;
  pulled?: string;
  ignored?: boolean;
  diffCode?: number;
  env?: Record<string, string>;
}

function rules(options: Options = {}): FakeRule[] {
  return [
    { cmd: 'supabase', match: '^--version$', stdout: `${options.version ?? '3.6.0'}\n` },
    { cmd: 'supabase', match: '^config pull --help', code: 0 },
    {
      cmd: 'supabase',
      match: '^config pull ',
      appendWorkdirConfig: options.pullFails ? undefined : (options.pulled ?? PULLED),
      stdout: options.pullFails ? '' : `Escribiendo client_id = "${GOOGLE_ID}" secret = "${GOOGLE_SECRET}"\n`,
      stderr: options.pullFails ? 'Error: Unauthorized\n' : '',
      code: options.pullFails ? 1 : 0,
    },
    { cmd: 'supabase', match: '^config diff ', stdout: 'diferencias de prueba\n', code: options.diffCode ?? 0 },
    { cmd: 'git', match: 'check-ignore', code: options.ignored === false ? 1 : 0 },
  ];
}

function run(r: Repo, args: string[], options: Options = {}) {
  return runWithFakeCli(
    SCRIPT,
    args,
    { NIVEL_CONFIG_FILE: r.config, PRODUCCION_SECRETOS_FILE: r.secrets, ...(options.env ?? {}) },
    rules(options),
    { cwd: r.dir },
  );
}

const supabaseCalls = (calls: FakeCall[]) => calls.filter((call) => call.cmd === 'supabase');

describe('produccion-config.sh', () => {
  it('sin modo o con un argumento desconocido termina con código 2', () => {
    const r = repo();
    expect(run(r, []).status).toBe(2);
    expect(run(r, ['traer', '--otro']).status).toBe(2);
    expect(run(r, ['borrar']).status).toBe(2);
  });

  it('se niega a correr en CI', () => {
    const r = repo();
    const result = run(r, ['traer'], { env: { CI: 'true' } });
    expect(result.status).not.toBe(0);
    expect(supabaseCalls(result.calls).filter((call) => call.args[0] === 'config')).toHaveLength(0);
  });

  it('pide una versión de la herramienta con config pull', () => {
    const r = repo();
    const result = run(r, ['traer'], { version: '3.1.0' });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('3.6.0');
  });

  describe('traer', () => {
    it('trae producción en una copia temporal, nunca en el archivo del repo', () => {
      const r = repo();
      const result = run(r, ['traer']);
      expect(result.status).toBe(0);
      const pull = supabaseCalls(result.calls).find((call) => call.args[0] === 'config' && call.args[1] === 'pull')!;
      expect(pull.args).toContain(`--remote=${PROD_REF}`);
      expect(pull.args).toContain('--remote-label=production');
      const workdir = pull.args[pull.args.indexOf('--workdir') + 1];
      expect(path.resolve(workdir)).not.toBe(path.resolve(r.dir));
    });

    it('sin --aplicar muestra los cambios y no escribe nada', () => {
      const r = repo();
      const result = run(r, ['traer']);
      expect(result.status).toBe(0);
      expect(readFileSync(r.config, 'utf8')).toBe(BASE);
      expect(existsSync(r.secrets)).toBe(false);
      expect(result.output).toContain('[remotes.production.auth]');
      expect(result.output).toContain('--aplicar');
    });

    it('con --aplicar escribe el bloque con el marcador, nunca con el ref real', () => {
      const r = repo();
      expect(run(r, ['traer', '--aplicar']).status).toBe(0);
      const config = readFileSync(r.config, 'utf8');
      expect(config).toContain('[remotes.production]');
      expect(config).toContain(`project_id = "${MARKER}"`);
      expect(config).not.toContain(PROD_REF);
      expect(config).toContain('minimum_password_length = 8');
      expect(config.startsWith(BASE)).toBe(true);
    });

    it('deja los secretos como env(PRODUCTION_*) y guarda sus valores en el archivo local con permisos 600', () => {
      const r = repo();
      expect(run(r, ['traer', '--aplicar']).status).toBe(0);
      const config = readFileSync(r.config, 'utf8');
      expect(config).toContain('secret = "env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET)"');
      expect(config).toContain('client_id = "env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"');
      expect(config).not.toContain(GOOGLE_SECRET);
      expect(config).not.toContain(GOOGLE_ID);
      const secrets = readFileSync(r.secrets, 'utf8');
      expect(secrets).toContain(`PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET=${GOOGLE_SECRET}`);
      expect(secrets).toContain(`PRODUCTION_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=${GOOGLE_ID}`);
      expect(statSync(r.secrets).mode & 0o777).toBe(0o600);
    });

    it('nunca muestra los valores de los secretos ni la salida de la herramienta', () => {
      const r = repo();
      const outputs = [run(r, ['traer']).output, run(repo(), ['traer', '--aplicar']).output].join('\n');
      expect(outputs).not.toContain(GOOGLE_SECRET);
      expect(outputs).not.toContain(GOOGLE_ID);
    });

    it('deja fuera las secciones de funciones y base de datos, y las nombra', () => {
      const r = repo();
      const result = run(r, ['traer', '--aplicar']);
      expect(result.status).toBe(0);
      expect(readFileSync(r.config, 'utf8')).not.toContain('remotes.production.db');
      expect(result.output).toContain('remotes.production.db.pooler');
    });

    it('reemplaza un bloque de producción anterior sin tocar el resto', () => {
      const previous = `${BASE}\n[remotes.production]\nproject_id = "${MARKER}"\n\n[remotes.production.auth]\nsite_url = "https://vieja.example"\n`;
      const r = repo(previous);
      expect(run(r, ['traer', '--aplicar']).status).toBe(0);
      const config = readFileSync(r.config, 'utf8');
      expect(config).not.toContain('vieja.example');
      expect(config.match(/^\[remotes\.production\]$/gm)).toHaveLength(1);
      expect(config).toContain('[remotes.staging]');
    });

    it('no copia al repo un bloque viejo de producción antes de traer', () => {
      const previous = `${BASE}\n[remotes.production]\nproject_id = "${MARKER}"\n`;
      const r = repo(previous);
      const result = run(r, ['traer']);
      const pull = supabaseCalls(result.calls).find((call) => call.args[1] === 'pull')!;
      expect(pull).toBeDefined();
    });

    it('se detiene sin escribir si el archivo de secretos no lo ignora git', () => {
      const r = repo();
      const result = run(r, ['traer', '--aplicar'], { ignored: false });
      expect(result.status).not.toBe(0);
      expect(readFileSync(r.config, 'utf8')).toBe(BASE);
      expect(existsSync(r.secrets)).toBe(false);
    });

    it('se detiene sin escribir si la herramienta falla, y dice cómo iniciar sesión', () => {
      const r = repo();
      const result = run(r, ['traer', '--aplicar'], { pullFails: true });
      expect(result.status).not.toBe(0);
      expect(readFileSync(r.config, 'utf8')).toBe(BASE);
      expect(result.output).toContain('supabase login');
    });

    it('se detiene si la herramienta no escribió el bloque de producción', () => {
      const r = repo();
      const result = run(r, ['traer', '--aplicar'], { pulled: '\n' });
      expect(result.status).not.toBe(0);
      expect(readFileSync(r.config, 'utf8')).toBe(BASE);
    });

    it('se detiene ante un texto multilínea, que no sabe limpiar', () => {
      const r = repo();
      const pulled = `\n[remotes.production]\nproject_id = "${PROD_REF}"\n\n[remotes.production.auth]\nnota = """\nuno\n"""\n`;
      const result = run(r, ['traer', '--aplicar'], { pulled });
      expect(result.status).not.toBe(0);
      expect(readFileSync(r.config, 'utf8')).toBe(BASE);
    });

    it('convierte en env() los secretos de hooks y SMS, sin mostrar su valor', () => {
      const r = repo();
      const pulled = `\n[remotes.production]\nproject_id = "${PROD_REF}"\n\n[remotes.production.auth.hook.send_email]\nenabled = true\nuri = "https://example.com/hook"\nsecrets = "v1,whsec_valorhook"\n\n[remotes.production.auth.sms.messagebird]\nenabled = false\naccess_key = "valor-access-key"\n`;
      const result = run(r, ['traer', '--aplicar'], { pulled });
      expect(result.status).toBe(0);
      const config = readFileSync(r.config, 'utf8');
      expect(config).toContain('secrets = "env(PRODUCTION_AUTH_HOOK_SEND_EMAIL_SECRETS)"');
      expect(config).toContain('access_key = "env(PRODUCTION_AUTH_SMS_MESSAGEBIRD_ACCESS_KEY)"');
      expect(config).not.toContain('whsec_valorhook');
      expect(result.output).not.toContain('whsec_valorhook');
      expect(result.output).not.toContain('valor-access-key');
    });

    it('se detiene ante tablas inline o claves con punto o comillas, que podrían esconder un secreto', () => {
      for (const line of ['google = { secret = "x-oculto" }', 'google.secret = "x-oculto"', '"secret" = "x-oculto"']) {
        const r = repo();
        const pulled = `\n[remotes.production]\nproject_id = "${PROD_REF}"\n\n[remotes.production.auth.external]\n${line}\n`;
        const result = run(r, ['traer'], { pulled });
        expect(result.status, line).not.toBe(0);
        expect(result.output, line).not.toContain('x-oculto');
        expect(readFileSync(r.config, 'utf8')).toBe(BASE);
      }
    });

    it('acepta listas en varias líneas', () => {
      const r = repo();
      const pulled = `\n[remotes.production]\nproject_id = "${PROD_REF}"\n\n[remotes.production.auth]\nadditional_redirect_urls = [\n  "https://nivel-ui.vercel.app/a",\n  "https://nivel-ui.vercel.app/b",\n]\n`;
      expect(run(r, ['traer', '--aplicar'], { pulled }).status).toBe(0);
      expect(readFileSync(r.config, 'utf8')).toContain('"https://nivel-ui.vercel.app/b",\n]');
    });

    it('no sigue un enlace en la ruta del archivo de secretos', () => {
      const r = repo();
      const target = path.join(r.dir, 'otro-archivo');
      writeFileSync(target, 'contenido original\n');
      symlinkSync(target, r.secrets);
      expect(run(r, ['traer', '--aplicar']).status).toBe(0);
      expect(readFileSync(target, 'utf8')).toBe('contenido original\n');
      expect(lstatSync(r.secrets).isSymbolicLink()).toBe(false);
      expect(statSync(r.secrets).mode & 0o777).toBe(0o600);
    });

    it('conserva otros secretos que ya estaban en el archivo local', () => {
      const r = repo();
      writeFileSync(r.secrets, 'PRODUCTION_OTRO=valor-anterior\n', { mode: 0o600 });
      expect(run(r, ['traer', '--aplicar']).status).toBe(0);
      const secrets = readFileSync(r.secrets, 'utf8');
      expect(secrets).toContain('PRODUCTION_OTRO=valor-anterior');
      expect(secrets).toContain('PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET=');
    });
  });

  describe('comparar', () => {
    const withBlock = `${BASE}\n[remotes.production]\nproject_id = "${MARKER}"\n\n[remotes.production.auth.external.google]\nenabled = true\nsecret = "env(PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET)"\n`;

    it('pide traer primero si no hay bloque de producción', () => {
      const result = run(repo(), ['comparar']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('traer');
    });

    it('elige el bloque de producción solo con la variable, carga los secretos locales y compara sin escribir', () => {
      const r = repo(withBlock);
      writeFileSync(r.secrets, `PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET=${GOOGLE_SECRET}\n`, { mode: 0o600 });
      const result = run(r, ['comparar']);
      expect(result.status).toBe(0);
      const diff = supabaseCalls(result.calls).find((call) => call.args[1] === 'diff')!;
      expect(diff.args).toContain(`--remote=${PROD_REF}`);
      expect(diff.args).toContain('--exit-code');
      expect(diff.env.SUPABASE_REMOTES_PRODUCTION_PROJECT_ID).toBe(PROD_REF);
      expect(diff.env.PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET).toBe(GOOGLE_SECRET);
      expect(diff.args.join(' ')).not.toContain(GOOGLE_SECRET);
      expect(result.output).toContain('coinciden');
      expect(readFileSync(r.config, 'utf8')).toBe(withBlock);
    });

    it('termina con código 2 si hay diferencias', () => {
      const r = repo(withBlock);
      writeFileSync(r.secrets, `PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET=${GOOGLE_SECRET}\n`, { mode: 0o600 });
      const result = run(r, ['comparar'], { diffCode: 2 });
      expect(result.status).toBe(2);
      expect(result.output).toContain('diferencias');
    });

    it('avisa qué secretos faltan en el archivo local, sin mostrar valores', () => {
      const r = repo(withBlock);
      const result = run(r, ['comparar']);
      expect(result.output).toContain('PRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET');
    });

    it('ignora líneas del archivo local que no son PRODUCTION_*', () => {
      const r = repo(withBlock);
      writeFileSync(r.secrets, `PATH=/malo\nPRODUCTION_AUTH_EXTERNAL_GOOGLE_SECRET=${GOOGLE_SECRET}\n`, { mode: 0o600 });
      const result = run(r, ['comparar']);
      expect(result.status).toBe(0);
      expect(result.output).not.toContain(GOOGLE_SECRET);
    });
  });

  it('nunca aplica ajustes, enlaza el repo ni toca la base de datos', () => {
    const r = repo();
    const calls = [
      ...run(r, ['traer', '--aplicar']).calls,
      ...run(r, ['comparar'], { env: {} }).calls,
    ];
    for (const call of supabaseCalls(calls)) {
      expect(call.args[0] === 'config' && call.args[1] === 'push').toBe(false);
      expect(['link', 'db', 'functions', 'secrets']).not.toContain(call.args[0]);
    }
  });
});
