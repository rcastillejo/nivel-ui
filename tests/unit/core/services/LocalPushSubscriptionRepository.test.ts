import { describe, it, expect, beforeEach } from 'vitest';
import { LocalPushSubscriptionRepository } from '@/core/services/LocalPushSubscriptionRepository';

const sub = (endpoint: string) => ({ endpoint, p256dh: 'clave', auth: 'secreto', userAgent: null });

describe('LocalPushSubscriptionRepository', () => {
  beforeEach(() => localStorage.clear());

  it('guarda un celular una sola vez y lo borra por su endpoint', async () => {
    const repo = new LocalPushSubscriptionRepository();

    await repo.save(sub('https://push.example/a'));
    await repo.save(sub('https://push.example/a'));
    await repo.save(sub('https://push.example/b'));
    expect(repo.list().map(s => s.endpoint)).toEqual(['https://push.example/a', 'https://push.example/b']);

    await repo.remove('https://push.example/a');
    expect(repo.list().map(s => s.endpoint)).toEqual(['https://push.example/b']);
  });
});
