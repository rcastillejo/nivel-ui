// @vitest-environment node
import { describe, it, expect } from 'vitest';
import manifest from '@/app/manifest';
import { existsSync } from 'node:fs';
import path from 'node:path';

describe('manifest de la app instalable', () => {
  const m = manifest();

  it('abre como app, en la página de inicio y con el nombre del gimnasio', () => {
    expect(m.name).toBe('Nivel Gym');
    expect(m.short_name).toBe('Nivel');
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.lang).toBe('es');
  });

  it('trae íconos de 192 y 512 y uno adaptable, y cada archivo existe', () => {
    const icons = m.icons ?? [];
    expect(icons.map(i => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(icons.some(i => i.purpose === 'maskable')).toBe(true);
    for (const icon of icons) {
      expect(existsSync(path.join(process.cwd(), 'public', icon.src))).toBe(true);
    }
  });
});
