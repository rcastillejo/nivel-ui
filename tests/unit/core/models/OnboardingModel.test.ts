import { describe, it, expect } from 'vitest';
import { OnboardingModel } from '@/core/models/OnboardingModel';
import type { ClientOnboardingFacts, OnboardingStep, TrainerOnboardingFacts, TrainerSchedule } from '@/core/types';

// Guía de primeros pasos del cliente (PRD guia-primeros-pasos, hito 1)

const facts = (overrides: Partial<ClientOnboardingFacts> = {}): ClientOnboardingFacts => ({
  plan: 'none',
  bookingCount: 0,
  requirePlan: false,
  notifications: 'off',
  ...overrides,
});

const byId = (steps: OnboardingStep[], id: string) => steps.find(s => s.id === id);

describe('OnboardingModel.clientSteps', () => {
  const model = new OnboardingModel();

  it('devuelve los cuatro pasos del cliente en orden', () => {
    const steps = model.clientSteps(facts(), []);
    expect(steps.map(s => s.id)).toEqual(['plan', 'first-booking', 'appointments', 'notifications']);
  });

  describe('paso del plan', () => {
    it('está hecho con un plan en curso', () => {
      expect(byId(model.clientSteps(facts({ plan: 'current' }), []), 'plan')?.status).toBe('done');
    });

    it('está hecho con un plan que aún no empieza', () => {
      expect(byId(model.clientSteps(facts({ plan: 'pending' }), []), 'plan')?.status).toBe('done');
    });

    it('sin plan, queda pendiente y pide hablar con el entrenador', () => {
      const step = byId(model.clientSteps(facts({ plan: 'none' }), []), 'plan');
      expect(step?.status).toBe('pending');
      expect(step?.description).toMatch(/entrenador/);
      expect(step?.description).toMatch(/correo/);
      expect(step?.action).toBe('none');
    });

    it('con el plan vencido, queda pendiente y pide renovarlo', () => {
      const step = byId(model.clientSteps(facts({ plan: 'expired' }), []), 'plan');
      expect(step?.status).toBe('pending');
      expect(step?.description).toMatch(/renueve/);
      expect(step?.action).toBe('go-plan');
    });
  });

  describe('paso de la primera reserva', () => {
    it('está hecho con al menos una cita', () => {
      const step = byId(model.clientSteps(facts({ bookingCount: 1 }), []), 'first-booking');
      expect(step?.status).toBe('done');
    });

    it('sin citas, queda pendiente y lleva a reservar', () => {
      const step = byId(model.clientSteps(facts(), []), 'first-booking');
      expect(step?.status).toBe('pending');
      expect(step?.action).toBe('go-booking');
    });

    it('si el gimnasio exige plan y no lo tiene, queda bloqueado hasta tener plan', () => {
      const step = byId(model.clientSteps(facts({ requirePlan: true, plan: 'expired' }), []), 'first-booking');
      expect(step?.status).toBe('blocked');
      expect(step?.description).toMatch(/primero tu plan/i);
      expect(step?.action).toBe('none');
    });

    it('si el gimnasio exige plan y lo tiene, puede reservar', () => {
      const step = byId(model.clientSteps(facts({ requirePlan: true, plan: 'current' }), []), 'first-booking');
      expect(step?.status).toBe('pending');
    });
  });

  describe('paso de Mis citas', () => {
    it('queda pendiente hasta que lo vea', () => {
      const step = byId(model.clientSteps(facts(), []), 'appointments');
      expect(step?.status).toBe('pending');
      expect(step?.action).toBe('go-appointments');
    });

    it('está hecho cuando ya lo vio', () => {
      expect(byId(model.clientSteps(facts(), ['appointments']), 'appointments')?.status).toBe('done');
    });
  });

  describe('paso de avisos', () => {
    it('no aparece si la app no tiene avisos', () => {
      expect(byId(model.clientSteps(facts({ notifications: 'hidden' }), []), 'notifications')).toBeUndefined();
    });

    it('no aparece si el celular no tiene avisos', () => {
      expect(byId(model.clientSteps(facts({ notifications: 'unsupported' }), []), 'notifications')).toBeUndefined();
    });

    it('está hecho con los avisos activados', () => {
      expect(byId(model.clientSteps(facts({ notifications: 'on' }), []), 'notifications')?.status).toBe('done');
    });

    it('apagados, queda pendiente y ofrece activarlos', () => {
      const step = byId(model.clientSteps(facts({ notifications: 'off' }), []), 'notifications');
      expect(step?.status).toBe('pending');
      expect(step?.action).toBe('enable-notifications');
    });

    it('bloqueados, es informativo y no cuenta como pendiente', () => {
      const step = byId(model.clientSteps(facts({ notifications: 'blocked' }), []), 'notifications');
      expect(step?.status).toBe('info');
      expect(step?.action).toBe('none');
    });

    it('en iPhone sin instalar, explica cómo agregar la app a la pantalla de inicio', () => {
      const step = byId(model.clientSteps(facts({ notifications: 'needs-install' }), []), 'notifications');
      expect(step?.status).toBe('pending');
      expect(step?.description).toMatch(/pantalla de inicio/);
      expect(step?.action).toBe('none');
    });
  });
});

describe('OnboardingModel conteos y apertura', () => {
  const model = new OnboardingModel();

  it('cuenta solo los pasos pendientes', () => {
    const steps = model.clientSteps(facts({ requirePlan: true, notifications: 'blocked' }), []);
    // plan pendiente, reserva bloqueada, citas pendiente, avisos informativo
    expect(model.pendingCount(steps)).toBe(2);
  });

  it('cuenta los hechos y el total sin los informativos', () => {
    const steps = model.clientSteps(facts({ plan: 'current', bookingCount: 2, notifications: 'blocked' }), []);
    expect(model.doneCount(steps)).toBe(2);
    expect(model.totalCount(steps)).toBe(3);
  });

  it('se abre sola si hay pendientes y no la cerró', () => {
    expect(model.shouldAutoOpen({ dismissed: false, seen: [] }, 2)).toBe(true);
  });

  it('no se abre sola si la cerró', () => {
    expect(model.shouldAutoOpen({ dismissed: true, seen: [] }, 2)).toBe(false);
  });

  it('no se abre sola si no hay pendientes', () => {
    expect(model.shouldAutoOpen({ dismissed: false, seen: [] }, 0)).toBe(false);
  });
});

// Guía del entrenador y del administrador (PRD guia-primeros-pasos, hito 2)

const trainerFacts = (overrides: Partial<TrainerOnboardingFacts> = {}): TrainerOnboardingFacts => ({
  linked: true,
  hasAvailability: false,
  programCount: 0,
  isAdmin: false,
  notifications: 'off',
  ...overrides,
});

describe('OnboardingModel.trainerSteps', () => {
  const model = new OnboardingModel();

  it('devuelve los cuatro pasos del entrenador en orden', () => {
    const steps = model.trainerSteps(trainerFacts(), []);
    expect(steps.map(s => s.id)).toEqual(['availability', 'programs', 'appointments', 'notifications']);
  });

  it('un administrador ve además el horario del gimnasio y el ajuste de reservas', () => {
    const steps = model.trainerSteps(trainerFacts({ isAdmin: true }), []);
    expect(steps.map(s => s.id)).toEqual([
      'availability',
      'programs',
      'appointments',
      'notifications',
      'gym-hours',
      'booking-settings',
    ]);
  });

  it('una cuenta sin vínculo con la lista de entrenadores solo ve el paso de pedir que la habiliten', () => {
    const steps = model.trainerSteps(trainerFacts({ linked: false, isAdmin: true }), []);
    expect(steps).toHaveLength(1);
    expect(steps[0].id).toBe('trainer-link');
    expect(steps[0].status).toBe('pending');
    expect(steps[0].action).toBe('none');
    expect(steps[0].description).toMatch(/administrador/);
  });

  describe('paso de la disponibilidad', () => {
    it('sin horas disponibles queda pendiente y explica que sin ella nadie lo puede reservar', () => {
      const step = byId(model.trainerSteps(trainerFacts({ hasAvailability: false }), []), 'availability');
      expect(step?.status).toBe('pending');
      expect(step?.action).toBe('go-availability');
      expect(step?.description).toMatch(/reservar/);
    });

    it('con al menos una hora disponible está hecho', () => {
      const step = byId(model.trainerSteps(trainerFacts({ hasAvailability: true }), []), 'availability');
      expect(step?.status).toBe('done');
      expect(step?.action).toBe('go-availability');
    });
  });

  describe('paso de los planes', () => {
    it('sin planes queda pendiente y avisa que el cliente debe entrar una vez', () => {
      const step = byId(model.trainerSteps(trainerFacts({ programCount: 0 }), []), 'programs');
      expect(step?.status).toBe('pending');
      expect(step?.action).toBe('go-programs');
      expect(step?.description).toMatch(/entrar/);
    });

    it('con un plan registrado está hecho', () => {
      expect(byId(model.trainerSteps(trainerFacts({ programCount: 1 }), []), 'programs')?.status).toBe('done');
    });
  });

  it('las citas cuentan como hechas cuando ya las vio', () => {
    const pending = byId(model.trainerSteps(trainerFacts(), []), 'appointments');
    const done = byId(model.trainerSteps(trainerFacts(), ['appointments']), 'appointments');
    expect(pending?.status).toBe('pending');
    expect(pending?.action).toBe('go-appointments');
    expect(done?.status).toBe('done');
  });

  it('el aviso del entrenador habla de sus citas y se omite si el celular no lo admite', () => {
    const on = byId(model.trainerSteps(trainerFacts({ notifications: 'off' }), []), 'notifications');
    expect(on?.action).toBe('enable-notifications');
    expect(byId(model.trainerSteps(trainerFacts({ notifications: 'unsupported' }), []), 'notifications')).toBeUndefined();
  });

  it('los pasos del administrador cuentan como hechos al abrirlos', () => {
    const facts = trainerFacts({ isAdmin: true });
    expect(byId(model.trainerSteps(facts, []), 'gym-hours')?.status).toBe('pending');
    expect(byId(model.trainerSteps(facts, []), 'gym-hours')?.action).toBe('go-gym-hours');
    expect(byId(model.trainerSteps(facts, []), 'booking-settings')?.action).toBe('go-booking-settings');
    const seen = model.trainerSteps(facts, ['gym-hours', 'booking-settings']);
    expect(byId(seen, 'gym-hours')?.status).toBe('done');
    expect(byId(seen, 'booking-settings')?.status).toBe('done');
  });
});

describe('OnboardingModel.scheduleHasAvailability', () => {
  const model = new OnboardingModel();
  const schedule = (available: boolean): TrainerSchedule => ({
    trainerId: 't1',
    trainerName: 'Diego',
    weeklySchedule: [
      { day: 'Lunes', slots: [{ time: '07:00', available: false }] },
      { day: 'Martes', slots: [{ time: '08:00', available }] },
    ],
  });

  it('sin horario guardado no hay disponibilidad', () => {
    expect(model.scheduleHasAvailability(null)).toBe(false);
  });

  it('con todas las horas cerradas no hay disponibilidad', () => {
    expect(model.scheduleHasAvailability(schedule(false))).toBe(false);
  });

  it('con al menos una hora abierta hay disponibilidad', () => {
    expect(model.scheduleHasAvailability(schedule(true))).toBe(true);
  });
});
