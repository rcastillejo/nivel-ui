import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationsViewModel } from '@/core/view-models/NotificationsViewModel';
import { IPushDevice, IPushSubscriptionRepository, IVapidKeySource, PushPermission } from '@/core/repositories';
import { DevicePushSubscription } from '@/core/types';

const KEY = 'BPublicKey';
const SUB: DevicePushSubscription = {
  endpoint: 'https://push.example/abc',
  p256dh: 'clave',
  auth: 'secreto',
  userAgent: 'iPhone',
};

interface FakeDeviceOptions {
  supported?: boolean;
  needsInstall?: boolean;
  permission?: PushPermission;
  answer?: PushPermission;
  current?: DevicePushSubscription | null;
  /** La suscripción guardada en el celular se creó con la clave actual. */
  keyMatches?: boolean;
}

function fakeDevice(options: FakeDeviceOptions = {}) {
  let permission: PushPermission = options.permission ?? 'default';
  let current: DevicePushSubscription | null = options.current ?? null;
  const device = {
    isSupported: vi.fn(() => options.supported ?? true),
    needsInstall: vi.fn(() => options.needsInstall ?? false),
    permission: vi.fn(() => permission),
    requestPermission: vi.fn(async () => {
      permission = options.answer ?? 'granted';
      return permission;
    }),
    currentSubscription: vi.fn(async () => current),
    subscriptionKeyMatches: vi.fn(async () => options.keyMatches ?? true),
    subscribe: vi.fn(async () => {
      current = SUB;
      return SUB;
    }),
    unsubscribe: vi.fn(async () => {
      current = null;
    }),
  };
  return device satisfies IPushDevice;
}

function keySource(key: string | null) {
  return { getPublicKey: vi.fn(async () => key) } satisfies IVapidKeySource;
}

function fakeRepo() {
  return {
    save: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  } satisfies IPushSubscriptionRepository;
}

describe('NotificationsViewModel', () => {
  let repo: ReturnType<typeof fakeRepo>;

  beforeEach(() => {
    repo = fakeRepo();
  });

  describe('load()', () => {
    it('queda oculto si la app no tiene la clave de avisos', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice(), keySource(null));
      await vm.load();
      expect(vm.status).toBe('hidden');
    });

    it('pide instalar la app en un iPhone abierto en Safari', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ needsInstall: true, supported: false }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('needs-install');
    });

    it('avisa cuando el navegador no tiene avisos', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ supported: false }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('unsupported');
    });

    it('muestra bloqueado si el permiso fue negado', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ permission: 'denied' }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('blocked');
    });

    it('queda apagado sin suscripción en este celular', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ permission: 'granted' }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('off');
    });

    it('queda activado y vuelve a guardar el celular a nombre de quien entró', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ permission: 'granted', current: SUB }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('on');
      expect(repo.save).toHaveBeenCalledWith(SUB);
    });

    it('sigue activado aunque falle volver a guardar', async () => {
      repo.save.mockRejectedValueOnce(new Error('sin red'));
      const vm = new NotificationsViewModel(repo, fakeDevice({ permission: 'granted', current: SUB }), keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('on');
      expect(vm.error).toBeNull();
    });
  });

  describe('enable()', () => {
    it('pide permiso, suscribe el celular con la clave y lo guarda', async () => {
      const device = fakeDevice();
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(device.requestPermission).toHaveBeenCalled();
      expect(device.subscribe).toHaveBeenCalledWith(KEY);
      expect(repo.save).toHaveBeenCalledWith(SUB);
      expect(vm.status).toBe('on');
      expect(vm.isBusy).toBe(false);
    });

    it('no vuelve a pedir permiso si ya estaba dado', async () => {
      const device = fakeDevice({ permission: 'granted' });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(device.requestPermission).not.toHaveBeenCalled();
      expect(vm.status).toBe('on');
    });

    it('queda bloqueado si la persona niega el permiso', async () => {
      const device = fakeDevice({ answer: 'denied' });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(device.subscribe).not.toHaveBeenCalled();
      expect(vm.status).toBe('blocked');
    });

    it('queda apagado con un mensaje si la persona cierra el pedido sin responder', async () => {
      const vm = new NotificationsViewModel(repo, fakeDevice({ answer: 'default' }), keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(vm.status).toBe('off');
      expect(vm.error).toBe('Para recibir avisos, permite las notificaciones cuando el celular lo pregunte');
    });

    it('deshace la suscripción si no se pudo guardar', async () => {
      repo.save.mockRejectedValueOnce(new Error('sin red'));
      const device = fakeDevice({ permission: 'granted' });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(device.unsubscribe).toHaveBeenCalled();
      expect(vm.status).toBe('off');
      expect(vm.error).toBe('No se pudieron activar los avisos. Inténtalo de nuevo.');
    });

    it('muestra el error si el celular no se pudo suscribir', async () => {
      const device = fakeDevice({ permission: 'granted' });
      device.subscribe.mockRejectedValueOnce(new Error('AbortError'));
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.enable();

      expect(repo.save).not.toHaveBeenCalled();
      expect(vm.status).toBe('off');
      expect(vm.error).toBe('No se pudieron activar los avisos. Inténtalo de nuevo.');
    });
  });

  describe('disable()', () => {
    it('borra el celular y luego lo desuscribe', async () => {
      const device = fakeDevice({ permission: 'granted', current: SUB });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.disable();

      expect(repo.remove).toHaveBeenCalledWith(SUB.endpoint);
      expect(device.unsubscribe).toHaveBeenCalled();
      expect(vm.status).toBe('off');
    });

    it('sigue activado si no se pudo borrar el celular', async () => {
      repo.remove.mockRejectedValueOnce(new Error('sin red'));
      const device = fakeDevice({ permission: 'granted', current: SUB });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();

      await vm.disable();

      expect(device.unsubscribe).not.toHaveBeenCalled();
      expect(vm.status).toBe('on');
      expect(vm.error).toBe('No se pudieron apagar los avisos. Inténtalo de nuevo.');
    });
  });

  describe('forgetDevice()', () => {
    it('quita este celular al cerrar sesión', async () => {
      const device = fakeDevice({ permission: 'granted', current: SUB });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));

      await vm.forgetDevice();

      expect(repo.remove).toHaveBeenCalledWith(SUB.endpoint);
      expect(device.unsubscribe).toHaveBeenCalled();
      expect(vm.status).toBe('hidden');
    });

    it('no falla si el celular no tenía avisos o si algo falla', async () => {
      const device = fakeDevice({ permission: 'granted', current: SUB });
      repo.remove.mockRejectedValueOnce(new Error('sin red'));
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await expect(vm.forgetDevice()).resolves.toBeUndefined();
      expect(device.unsubscribe).toHaveBeenCalled();

      const empty = new NotificationsViewModel(repo, fakeDevice(), keySource(KEY));
      await expect(empty.forgetDevice()).resolves.toBeUndefined();
    });

    it('no toca el celular si la app no tiene avisos', async () => {
      const device = fakeDevice({ supported: false });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.forgetDevice();
      expect(device.currentSubscription).not.toHaveBeenCalled();
    });
  });

  describe('cambio de clave de avisos', () => {
    const OLD: DevicePushSubscription = { ...SUB, endpoint: 'https://push.example/vieja' };

    it('al cargar, una suscripción de otra clave no cuenta como avisos activados', async () => {
      const device = fakeDevice({ permission: 'granted', current: OLD, keyMatches: false });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.load();
      expect(vm.status).toBe('off');
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('al activar, borra la suscripción vieja y guarda la nueva', async () => {
      const device = fakeDevice({ permission: 'granted', current: OLD, keyMatches: false });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.enable();
      expect(repo.remove).toHaveBeenCalledWith(OLD.endpoint);
      expect(device.subscribe).toHaveBeenCalledWith(KEY);
      expect(repo.save).toHaveBeenCalledWith(SUB);
      expect(vm.status).toBe('on');
    });

    it('al activar con la misma clave no borra nada', async () => {
      const device = fakeDevice({ permission: 'granted', current: SUB, keyMatches: true });
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.enable();
      expect(repo.remove).not.toHaveBeenCalled();
      expect(vm.status).toBe('on');
    });

    it('si borrar la vieja falla, igual activa la nueva', async () => {
      const device = fakeDevice({ permission: 'granted', current: OLD, keyMatches: false });
      repo.remove.mockRejectedValueOnce(new Error('red'));
      const vm = new NotificationsViewModel(repo, device, keySource(KEY));
      await vm.enable();
      expect(repo.save).toHaveBeenCalledWith(SUB);
      expect(vm.status).toBe('on');
    });
  });

  describe('clave pedida al servidor', () => {
    it('pide la clave una vez y la reutiliza en los siguientes load()', async () => {
      const source = keySource(KEY);
      const vm = new NotificationsViewModel(repo, fakeDevice(), source);
      await vm.load();
      await vm.load();
      expect(vm.status).toBe('off');
      expect(source.getPublicKey).toHaveBeenCalledTimes(1);
    });

    it('si la clave no llegó, la vuelve a pedir en el siguiente load()', async () => {
      const source = { getPublicKey: vi.fn<IVapidKeySource['getPublicKey']>() };
      source.getPublicKey.mockResolvedValueOnce(null).mockResolvedValueOnce(KEY);
      const vm = new NotificationsViewModel(repo, fakeDevice(), source);
      await vm.load();
      expect(vm.status).toBe('hidden');
      await vm.load();
      expect(vm.status).toBe('off');
      expect(source.getPublicKey).toHaveBeenCalledTimes(2);
    });

    it('queda oculto si pedir la clave falla', async () => {
      const source = { getPublicKey: vi.fn(async (): Promise<string | null> => Promise.reject(new Error('sin red'))) };
      const vm = new NotificationsViewModel(repo, fakeDevice(), source);
      await vm.load();
      expect(vm.status).toBe('hidden');
    });

    it('activar sin load() previo pide la clave y suscribe con ella', async () => {
      const device = fakeDevice({ permission: 'granted' });
      const vm = new NotificationsViewModel(repo, device, keySource('BOtraClave'));
      await vm.enable();
      expect(device.subscribe).toHaveBeenCalledWith('BOtraClave');
      expect(vm.status).toBe('on');
    });

    it('al cerrar sesión borra la suscripción aunque la clave no haya llegado', async () => {
      const device = fakeDevice({ permission: 'granted', current: SUB });
      const vm = new NotificationsViewModel(repo, device, keySource(null));
      await vm.forgetDevice();
      expect(repo.remove).toHaveBeenCalledWith(SUB.endpoint);
      expect(device.unsubscribe).toHaveBeenCalled();
      expect(vm.status).toBe('hidden');
    });
  });
});
