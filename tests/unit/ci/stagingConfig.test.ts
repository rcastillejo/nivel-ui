// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const CONFIG = path.resolve(__dirname, '../../../supabase/config.toml');
const PRODUCTION_REF = 'bmnlxwgftqrbifycrrsz';

/** Claves que un bloque [remotes.*] puede declarar. Todo lo demás viene de la base. */
const ALLOWED_REMOTE_KEYS = new Set([
  'remotes.staging.project_id',
  'remotes.staging.auth.site_url',
  'remotes.staging.auth.additional_redirect_urls',
  'remotes.staging.auth.external.google.enabled',
  'remotes.staging.auth.external.google.client_id',
  'remotes.staging.auth.external.google.secret',
]);

/** Claves que solo pueden tener una referencia env(NOMBRE), nunca un valor. */
const SECRET_KEYS = new Set(['remotes.staging.auth.external.google.secret', 'remotes.staging.auth.external.google.client_id']);

interface Entry {
  section: string;
  key: string;
  value: string;
}

/** Lector mínimo: cabeceras [a.b] y líneas `clave = valor` (sin tablas inline ni multilínea). */
function entries(source: string): Entry[] {
  const result: Entry[] = [];
  let section = '';
  for (const raw of source.split('\n')) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      section = header[1].trim();
      continue;
    }
    const pair = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
    if (pair) result.push({ section, key: pair[1], value: pair[2].trim() });
  }
  return result;
}

const source = readFileSync(CONFIG, 'utf8');
const all = entries(source);
const remote = all.filter((entry) => entry.section.startsWith('remotes.'));
const base = all.filter((entry) => !entry.section.startsWith('remotes.'));

describe('supabase/config.toml por ambiente', () => {
  it('declara el bloque de staging', () => {
    expect(source).toMatch(/^\[remotes\.staging\]$/m);
  });

  it('no declara otro remoto (producción no se configura desde el repo)', () => {
    const headers = [...source.matchAll(/^\[remotes\.([^\].]+)/gm)].map((match) => match[1]);
    expect(new Set(headers)).toEqual(new Set(['staging']));
  });

  it('usa un marcador con formato de ref válido, distinto de producción', () => {
    const projectId = remote.find((entry) => entry.section === 'remotes.staging' && entry.key === 'project_id');
    expect(projectId).toBeDefined();
    const value = projectId!.value.replace(/^"|"$/g, '');
    expect(value).toMatch(/^[a-z]{20}$/);
    expect(value).not.toBe(PRODUCTION_REF);
    expect(projectId!.value).not.toContain('env(');
  });

  it('el bloque de staging solo declara claves permitidas', () => {
    for (const entry of remote) {
      expect(ALLOWED_REMOTE_KEYS, `${entry.section}.${entry.key}`).toContain(`${entry.section}.${entry.key}`);
    }
  });

  it('los secretos del bloque son referencias env() y nunca valores', () => {
    const secrets = remote.filter((entry) => SECRET_KEYS.has(`${entry.section}.${entry.key}`));
    expect(secrets.length).toBe(SECRET_KEYS.size);
    for (const entry of secrets) {
      expect(entry.value).toMatch(/^"env\(STAGING_[A-Z0-9_]+\)"$/);
    }
  });

  it('las URLs del bloque son de la app en Vercel o de localhost, nunca de producción', () => {
    const urls = remote
      .filter((entry) => ['site_url', 'additional_redirect_urls'].includes(entry.key))
      .flatMap((entry) => [...entry.value.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^(https:\/\/nivel-ui-[^/]*-ricardocastillejo-2326s-projects\.vercel\.app|http:\/\/localhost:3000)/);
      expect(url).not.toContain('nivel-ui.vercel.app');
    }
  });

  it('la base no usa env(), para que local, E2E y producción no pidan variables nuevas', () => {
    for (const entry of base) {
      expect(entry.value, `${entry.section}.${entry.key}`).not.toContain('env(');
    }
  });
});
