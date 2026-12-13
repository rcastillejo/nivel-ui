import { IOnboardingStateStore } from '../repositories';
import { OnboardingState, OnboardingStepId } from '../types';

const PREFIX = 'nivel.onboarding.';
const STEP_IDS: readonly OnboardingStepId[] = [
  'plan',
  'first-booking',
  'appointments',
  'notifications',
  'availability',
  'programs',
  'gym-hours',
  'booking-settings',
  'trainer-link',
];

const empty = (): OnboardingState => ({ dismissed: false, seen: [] });

function isState(value: unknown): value is OnboardingState {
  if (typeof value !== 'object' || value === null) return false;
  const { dismissed, seen } = value as Record<string, unknown>;
  return (
    typeof dismissed === 'boolean' &&
    Array.isArray(seen) &&
    seen.every(id => STEP_IDS.includes(id as OnboardingStepId))
  );
}

/**
 * Guarda en este navegador si la guía se cerró y qué pasos ya se vieron (PRD guia-primeros-pasos).
 * Sin almacenamiento (modo privado) o con datos dañados se comporta como una guía nueva.
 */
export class LocalOnboardingStateStore implements IOnboardingStateStore {
  load(key: string): OnboardingState {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (!raw) return empty();
      const parsed: unknown = JSON.parse(raw);
      return isState(parsed) ? { dismissed: parsed.dismissed, seen: [...parsed.seen] } : empty();
    } catch {
      return empty();
    }
  }

  save(key: string, state: OnboardingState): void {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(state));
    } catch {
      // Recordar la guía no es esencial: si no se puede guardar, la pantalla sigue igual
    }
  }
}
