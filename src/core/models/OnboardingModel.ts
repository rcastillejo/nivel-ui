import { ClientOnboardingFacts, OnboardingState, OnboardingStep, OnboardingStepId } from '../types';

/**
 * Reglas de la guía de primeros pasos (PRD guia-primeros-pasos).
 * Los pasos salen de los datos reales de la cuenta; lo que no se puede comprobar
 * (como haber visto Mis citas) cuenta como hecho cuando el usuario ya lo vio.
 */
export class OnboardingModel {
  clientSteps(facts: ClientOnboardingFacts, seen: readonly OnboardingStepId[]): OnboardingStep[] {
    const steps: OnboardingStep[] = [this.planStep(facts), this.bookingStep(facts), this.appointmentsStep(seen)];
    const notifications = this.notificationsStep(facts);
    if (notifications) steps.push(notifications);
    return steps;
  }

  pendingCount(steps: readonly OnboardingStep[]): number {
    return steps.filter(s => s.status === 'pending').length;
  }

  doneCount(steps: readonly OnboardingStep[]): number {
    return steps.filter(s => s.status === 'done').length;
  }

  /** Pasos que cuentan para el avance: todos menos los informativos. */
  totalCount(steps: readonly OnboardingStep[]): number {
    return steps.filter(s => s.status !== 'info').length;
  }

  shouldAutoOpen(state: OnboardingState, pendingCount: number): boolean {
    return pendingCount > 0 && !state.dismissed;
  }

  private hasPlan(facts: ClientOnboardingFacts): boolean {
    return facts.plan === 'current' || facts.plan === 'pending';
  }

  private planStep(facts: ClientOnboardingFacts): OnboardingStep {
    const title = 'Tu plan de entrenamiento';
    if (this.hasPlan(facts)) {
      return {
        id: 'plan',
        title,
        description:
          facts.plan === 'pending'
            ? 'Ya tienes tu plan. Empieza a contar con tu primera reserva.'
            : 'Ya tienes tu plan. En Mi Plan ves cuántas sesiones te quedan.',
        status: 'done',
        action: 'go-plan',
        actionLabel: 'Ver mi plan',
      };
    }
    if (facts.plan === 'expired') {
      return {
        id: 'plan',
        title,
        description: 'Tu plan venció. Pide a tu entrenador que lo renueve.',
        status: 'pending',
        action: 'go-plan',
        actionLabel: 'Ver mi plan',
      };
    }
    return {
      id: 'plan',
      title,
      description:
        'Pide a tu entrenador que registre tu plan. Ya estás registrado con tu correo, así que solo tiene que elegirte.',
      status: 'pending',
      action: 'none',
    };
  }

  private bookingStep(facts: ClientOnboardingFacts): OnboardingStep {
    const title = 'Reserva tu primera sesión';
    if (facts.bookingCount > 0) {
      return {
        id: 'first-booking',
        title,
        description: 'Ya reservaste. Puedes reservar otra cuando quieras.',
        status: 'done',
        action: 'go-booking',
        actionLabel: 'Reservar otra',
      };
    }
    if (facts.requirePlan && !this.hasPlan(facts)) {
      return {
        id: 'first-booking',
        title,
        description: 'Primero tu plan: el gimnasio pide un plan vigente para reservar.',
        status: 'blocked',
        action: 'none',
      };
    }
    return {
      id: 'first-booking',
      title,
      description: 'Elige el día, la hora y tu entrenador.',
      status: 'pending',
      action: 'go-booking',
      actionLabel: 'Reservar',
    };
  }

  private appointmentsStep(seen: readonly OnboardingStepId[]): OnboardingStep {
    return {
      id: 'appointments',
      title: 'Revisa tus citas',
      description: 'En Mis citas ves tus reservas y puedes moverlas o cancelarlas.',
      status: seen.includes('appointments') ? 'done' : 'pending',
      action: 'go-appointments',
      actionLabel: 'Ir a Mis citas',
    };
  }

  private notificationsStep(facts: ClientOnboardingFacts): OnboardingStep | null {
    const title = 'Activa los avisos';
    switch (facts.notifications) {
      case 'hidden':
      case 'unsupported':
        return null;
      case 'on':
        return {
          id: 'notifications',
          title,
          description: 'Los avisos de tus citas están activos en este celular.',
          status: 'done',
          action: 'none',
        };
      case 'blocked':
        return {
          id: 'notifications',
          title,
          description: 'Los avisos están bloqueados en este celular. Puedes permitirlos en los ajustes del navegador.',
          status: 'info',
          action: 'none',
        };
      case 'needs-install':
        return {
          id: 'notifications',
          title,
          description:
            'En iPhone, primero agrega la app a la pantalla de inicio: toca Compartir y luego "Agregar a inicio". Después ábrela desde ese ícono.',
          status: 'pending',
          action: 'none',
        };
      case 'off':
        return {
          id: 'notifications',
          title,
          description: 'Recibe en este celular los avisos de tus citas.',
          status: 'pending',
          action: 'enable-notifications',
          actionLabel: 'Activar avisos',
        };
    }
  }
}
