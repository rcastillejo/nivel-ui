import { describe, it, expect, vi } from 'vitest';
import { OnboardingViewModel } from '@/core/view-models/OnboardingViewModel';
import { OnboardingModel } from '@/core/models/OnboardingModel';
import type { IOnboardingStateStore } from '@/core/repositories';
import type { ClientOnboardingFacts, OnboardingState, TrainerOnboardingFacts } from '@/core/types';

// Guía de primeros pasos (PRD guia-primeros-pasos, hito 1)

const NEW_CLIENT: ClientOnboardingFacts = { plan: 'none', bookingCount: 0, requirePlan: false, notifications: 'off' };
const ALL_DONE: ClientOnboardingFacts = { plan: 'current', bookingCount: 1, requirePlan: false, notifications: 'on' };

function fakeStore(initial: OnboardingState = { dismissed: false, seen: [] }) {
  const saved = new Map<string, OnboardingState>();
  return {
    load: vi.fn((key: string) => saved.get(key) ?? initial),
    save: vi.fn((key: string, state: OnboardingState) => {
      saved.set(key, state);
    }),
  } satisfies IOnboardingStateStore;
}

function makeVm(store = fakeStore()) {
  return { vm: new OnboardingViewModel(new OnboardingModel(), store), store };
}

describe('OnboardingViewModel', () => {
  it('antes de tener los datos no muestra pasos ni se abre', () => {
    const { vm } = makeVm();
    vm.start('u1', 'client');

    expect(vm.isReady).toBe(false);
    expect(vm.steps).toEqual([]);
    expect(vm.isOpen).toBe(false);
  });

  it('lee el estado guardado de esa cuenta y perfil', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'client');
    expect(store.load).toHaveBeenCalledWith('client:u1');
  });

  it('con pasos pendientes se abre sola la primera vez', () => {
    const { vm } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);

    expect(vm.isReady).toBe(true);
    expect(vm.isOpen).toBe(true);
    expect(vm.pendingCount).toBe(4);
    expect(vm.doneCount).toBe(0);
    expect(vm.total).toBe(4);
  });

  it('no se vuelve a abrir sola cuando cambian los datos', () => {
    const { vm } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.close();
    vm.setClientFacts({ ...NEW_CLIENT, bookingCount: 1 });

    expect(vm.isOpen).toBe(false);
  });

  it('sin pasos pendientes no se abre sola', () => {
    const { vm } = makeVm(fakeStore({ dismissed: false, seen: ['appointments'] }));
    vm.start('u1', 'client');
    vm.setClientFacts(ALL_DONE);

    expect(vm.pendingCount).toBe(0);
    expect(vm.isOpen).toBe(false);
  });

  it('si la cerró en este dispositivo no se abre sola', () => {
    const { vm } = makeVm(fakeStore({ dismissed: true, seen: [] }));
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);

    expect(vm.isOpen).toBe(false);
    expect(vm.pendingCount).toBe(4);
  });

  it('cerrar la guía guarda que la cerró', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.close();

    expect(vm.isOpen).toBe(false);
    expect(store.save).toHaveBeenCalledWith('client:u1', { dismissed: true, seen: [] });
  });

  it('se puede volver a abrir después de cerrarla', () => {
    const { vm } = makeVm(fakeStore({ dismissed: true, seen: [] }));
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.open();

    expect(vm.isOpen).toBe(true);
  });

  it('marcar un paso como visto lo da por hecho y lo guarda', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.markSeen('appointments');

    expect(vm.steps.find(s => s.id === 'appointments')?.status).toBe('done');
    expect(store.save).toHaveBeenLastCalledWith('client:u1', { dismissed: false, seen: ['appointments'] });
  });

  it('marcar dos veces el mismo paso no lo repite', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'client');
    vm.markSeen('appointments');
    vm.markSeen('appointments');

    expect(store.save).toHaveBeenLastCalledWith('client:u1', { dismissed: false, seen: ['appointments'] });
  });

  it('volver a empezar con la misma cuenta no reinicia la guía abierta', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.start('u1', 'client');

    expect(vm.isOpen).toBe(true);
    expect(store.load).toHaveBeenCalledTimes(1);
  });

  it('al cambiar de cuenta empieza de nuevo con el estado de esa cuenta', () => {
    const { vm } = makeVm();
    vm.start('u1', 'client');
    vm.setClientFacts(NEW_CLIENT);
    vm.start('u2', 'client');

    expect(vm.isReady).toBe(false);
    expect(vm.isOpen).toBe(false);
  });
});

// Hito 2: guía del entrenador y del administrador
const NEW_TRAINER: TrainerOnboardingFacts = {
  linked: true,
  hasAvailability: false,
  programCount: 0,
  isAdmin: false,
  notifications: 'off',
};

describe('OnboardingViewModel con el perfil de entrenador', () => {
  it('lee el estado guardado con la clave del entrenador', () => {
    const { vm, store } = makeVm();
    vm.start('u1', 'trainer');
    expect(store.load).toHaveBeenCalledWith('trainer:u1');
  });

  it('con pasos pendientes se abre sola y muestra los pasos del entrenador', () => {
    const { vm } = makeVm();
    vm.start('u1', 'trainer');
    vm.setTrainerFacts(NEW_TRAINER);

    expect(vm.isReady).toBe(true);
    expect(vm.isOpen).toBe(true);
    expect(vm.steps.map(s => s.id)).toEqual(['availability', 'programs', 'appointments', 'notifications']);
    expect(vm.pendingCount).toBe(4);
  });

  it('los pasos cambian cuando cambian los datos, sin volver a abrirse', () => {
    const { vm } = makeVm();
    vm.start('u1', 'trainer');
    vm.setTrainerFacts(NEW_TRAINER);
    vm.close();

    vm.setTrainerFacts({ ...NEW_TRAINER, hasAvailability: true, isAdmin: true });

    expect(vm.isOpen).toBe(false);
    expect(vm.steps.find(s => s.id === 'availability')?.status).toBe('done');
    expect(vm.steps.map(s => s.id)).toContain('gym-hours');
  });

  it('al cambiar a otra cuenta descarta los datos del entrenador anterior', () => {
    const { vm } = makeVm();
    vm.start('u1', 'trainer');
    vm.setTrainerFacts(NEW_TRAINER);
    vm.start('u2', 'client');

    expect(vm.isReady).toBe(false);
    expect(vm.steps).toEqual([]);
  });
});
