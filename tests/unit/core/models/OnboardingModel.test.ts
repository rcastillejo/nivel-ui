import { describe, it, expect } from 'vitest';
import { OnboardingModel } from '@/core/models/OnboardingModel';
import type { ClientOnboardingFacts, OnboardingStep } from '@/core/types';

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
