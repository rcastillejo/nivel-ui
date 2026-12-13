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

  it('solo declara los remotos de staging y, si existe, de producción', () => {
    const headers = [...source.matchAll(/^\[remotes\.([^\].]+)/gm)].map((match) => match[1]);
    for (const name of headers) expect(['staging', 'production']).toContain(name);
    expect(headers).toContain('staging');
  });

  it('ningún secreto del archivo tiene su valor escrito: solo referencias env()', () => {
    const secretName = /^(secret|secrets|password|pass|key|token|[a-z0-9_]+_(secret|secrets|password|key|token))$/;
    for (const entry of all.filter((item) => secretName.test(item.key))) {
      expect(entry.value, `${entry.section}.${entry.key}`).toMatch(/^"env\([A-Z0-9_]+\)"$/);
    }
  });

  it('los bloques remotos usan solo cabeceras simples y claves sin punto, comillas, tablas inline ni escapes', () => {
    let inRemote = false;
    let inArray = false;
    for (const raw of source.split('\n')) {
      const line = raw.trim();
      if (/^\[[^\]]*remotes/.test(line)) {
        expect(line).toMatch(/^\[remotes\.(staging|production)(\.[a-z0-9_]+)*\]$/);
        inRemote = true;
        continue;
      }
      if (line.startsWith('[') && !inArray) {
        inRemote = false;
        continue;
      }
      if (!inRemote || !line || line.startsWith('#')) continue;
      expect(line, line).not.toMatch(/\\[uU]/);
      if (inArray) {
        expect(line, line).toMatch(/^("[^"]*"\s*,?\s*)*\]?\s*$/);
        if (line.endsWith(']')) inArray = false;
        continue;
      }
      expect(line, line).toMatch(/^[A-Za-z0-9_]+\s*=\s*[^{\s]/);
      if (/=\s*\[[^\]]*$/.test(line)) inArray = true;
    }
  });

  it('el bloque de producción, si existe, usa un marcador y nunca el ref real', () => {
    const projectId = remote.find((entry) => entry.section === 'remotes.production' && entry.key === 'project_id');
    if (!projectId) return;
    const value = projectId.value.replace(/^"|"$/g, '');
    expect(value).toMatch(/^[a-z]{20}$/);
    expect(value).not.toBe(PRODUCTION_REF);
    expect(source).not.toContain(PRODUCTION_REF);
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
    for (const entry of remote.filter((item) => item.section.startsWith('remotes.staging'))) {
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
