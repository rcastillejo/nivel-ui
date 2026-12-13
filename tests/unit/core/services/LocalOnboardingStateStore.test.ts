import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { LocalOnboardingStateStore } from '@/core/services/LocalOnboardingStateStore';

// Estado de la guía de primeros pasos guardado en el dispositivo (PRD guia-primeros-pasos, hito 1)

const EMPTY = { dismissed: false, seen: [] };

describe('LocalOnboardingStateStore', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('sin nada guardado devuelve el estado vacío', () => {
    expect(new LocalOnboardingStateStore().load('client:u1')).toEqual(EMPTY);
  });

  it('guarda y vuelve a leer el estado por clave', () => {
    const store = new LocalOnboardingStateStore();
    store.save('client:u1', { dismissed: true, seen: ['appointments'] });

    expect(store.load('client:u1')).toEqual({ dismissed: true, seen: ['appointments'] });
    expect(store.load('client:u2')).toEqual(EMPTY);
  });

  it('usa el prefijo de la guía en el almacenamiento del navegador', () => {
    new LocalOnboardingStateStore().save('client:u1', { dismissed: true, seen: [] });
    expect(localStorage.getItem('nivel.onboarding.client:u1')).not.toBeNull();
  });

  it('con datos dañados devuelve el estado vacío', () => {
    localStorage.setItem('nivel.onboarding.client:u1', '{no es json');
    expect(new LocalOnboardingStateStore().load('client:u1')).toEqual(EMPTY);
  });

  it('con datos de otra forma devuelve el estado vacío', () => {
    localStorage.setItem('nivel.onboarding.client:u1', JSON.stringify({ dismissed: 'si', seen: 3 }));
    expect(new LocalOnboardingStateStore().load('client:u1')).toEqual(EMPTY);
  });

  it('si el almacenamiento falla al leer, devuelve el estado vacío', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    expect(new LocalOnboardingStateStore().load('client:u1')).toEqual(EMPTY);
  });

  it('si el almacenamiento falla al guardar, no rompe la pantalla', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('lleno');
    });
    expect(() => new LocalOnboardingStateStore().save('client:u1', { dismissed: true, seen: [] })).not.toThrow();
  });

  // Hito 2: pasos del entrenador y del administrador
  it('conserva los pasos vistos del entrenador y del administrador', () => {
    const store = new LocalOnboardingStateStore();
    store.save('trainer:u1', { dismissed: false, seen: ['appointments', 'gym-hours', 'booking-settings'] });
    expect(store.load('trainer:u1')).toEqual({ dismissed: false, seen: ['appointments', 'gym-hours', 'booking-settings'] });
  });
});
