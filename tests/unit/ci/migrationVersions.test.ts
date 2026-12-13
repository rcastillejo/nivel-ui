// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import path from 'node:path';

// Supabase registra cada migración por su número de versión: dos archivos con el
// mismo número hacen fallar el despliegue a producción (schema_migrations_pkey).
const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');

function duplicatedVersions(files: string[]): string[] {
  const byVersion = new Map<string, string[]>();
  for (const file of files.filter(f => f.endsWith('.sql'))) {
    const version = file.split('_')[0];
    byVersion.set(version, [...(byVersion.get(version) ?? []), file]);
  }
  return [...byVersion.entries()].filter(([, names]) => names.length > 1).map(([v, names]) => `${v}: ${names.join(', ')}`);
}

describe('versiones de las migraciones', () => {
  it('detecta dos archivos con el mismo número', () => {
    expect(duplicatedVersions(['20261225000000_a.sql', '20261225000000_b.sql', '20261226000000_c.sql'])).toEqual([
      '20261225000000: 20261225000000_a.sql, 20261225000000_b.sql',
    ]);
  });

  it('cada migración del repositorio tiene un número propio', () => {
    expect(duplicatedVersions(readdirSync(MIGRATIONS_DIR))).toEqual([]);
  });

  it('cada número de versión tiene 14 dígitos', () => {
    const bad = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql') && !/^\d{14}_/.test(f));
    expect(bad).toEqual([]);
  });
});
