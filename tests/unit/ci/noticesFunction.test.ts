// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** Bloque [functions.<name>] de config.toml, hasta la siguiente sección. */
function functionBlock(name: string): string {
  const source = read('supabase/config.toml');
  const start = source.indexOf(`[functions.${name}]`);
  if (start === -1) return '';
  const rest = source.slice(start + 1);
  const end = rest.search(/\n\[/);
  return source.slice(start, end === -1 ? undefined : start + 1 + end);
}

describe('función notices (avisos hito 3)', () => {
  it('se empaqueta junto con bookings', () => {
    expect(read('scripts/build-edge-functions.mjs')).toContain(
      "{ name: 'notices', entry: 'src/server/edge/notices.ts' }",
    );
  });

  it('exige sesión (verify_jwt) y usa el archivo empaquetado', () => {
    const block = functionBlock('notices');
    expect(block).toMatch(/enabled\s*=\s*true/);
    expect(block).toMatch(/verify_jwt\s*=\s*true/);
    expect(block).toContain('entrypoint = "./functions/notices/index.js"');
  });

  it('se despliega en producción y en staging junto con bookings', () => {
    expect(read('.github/workflows/supabase-functions.yml')).toMatch(
      /supabase functions deploy notices --project-ref \$\{\{ secrets\.SUPABASE_PROJECT_ID \}\} --yes/,
    );
    expect(read('.github/workflows/supabase-staging.yml')).toMatch(
      /supabase functions deploy notices --project-ref "\$STAGING_SUPABASE_PROJECT_ID" --yes/,
    );
  });
});
