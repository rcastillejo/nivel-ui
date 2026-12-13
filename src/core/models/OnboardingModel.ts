import {
  ClientOnboardingFacts,
  OnboardingState,
  OnboardingStep,
  OnboardingStepId,
  PushStatus,
  TrainerOnboardingFacts,
  TrainerSchedule,
} from '../types';

/**
 * Reglas de la guía de primeros pasos (PRD guia-primeros-pasos).
 * Los pasos salen de los datos reales de la cuenta; lo que no se puede comprobar
 * (como haber visto Mis citas) cuenta como hecho cuando el usuario ya lo vio.
 */
export class OnboardingModel {
  clientSteps(facts: ClientOnboardingFacts, seen: readonly OnboardingStepId[]): OnboardingStep[] {
    const steps: OnboardingStep[] = [this.planStep(facts), this.bookingStep(facts), this.appointmentsStep(seen)];
    const notifications = this.notificationsStep(facts.notifications, 'tus citas');
    if (notifications) steps.push(notifications);
    return steps;
  }

  /** Pasos del entrenador; un administrador suma el horario del gimnasio y el ajuste de reservas (hito 2). */
  trainerSteps(facts: TrainerOnboardingFacts, seen: readonly OnboardingStepId[]): OnboardingStep[] {
    if (!facts.linked) {
      return [
        {
          id: 'trainer-link',
          title: 'Habilita tu cuenta de entrenador',
          description:
            'Tu cuenta aún no está vinculada a la lista de entrenadores. Pide al administrador del gimnasio que la habilite.',
          status: 'pending',
          action: 'none',
        },
      ];
    }
    const steps: OnboardingStep[] = [
      this.availabilityStep(facts),
      this.programsStep(facts),
      {
        id: 'appointments',
        title: 'Revisa tus citas',
        description: 'En Mis Citas Reservadas ves quién reservó contigo y a qué hora.',
        status: seen.includes('appointments') ? 'done' : 'pending',
        action: 'go-appointments',
        actionLabel: 'Ver mis citas',
      },
    ];
    const notifications = this.notificationsStep(facts.notifications, 'las citas que te reservan');
    if (notifications) steps.push(notifications);
    if (facts.isAdmin) {
      steps.push(
        {
          id: 'gym-hours',
          title: 'Revisa el horario del gimnasio',
          description: 'Define los días y horas en que abre el gimnasio. Nadie puede reservar fuera de ese horario.',
          status: seen.includes('gym-hours') ? 'done' : 'pending',
          action: 'go-gym-hours',
          actionLabel: 'Revisar horario',
        },
        {
          id: 'booking-settings',
          title: 'Decide si se exige plan para reservar',
          description: 'En Ajustes de reservas eliges si un cliente sin plan vigente puede reservar.',
          status: seen.includes('booking-settings') ? 'done' : 'pending',
          action: 'go-booking-settings',
          actionLabel: 'Revisar ajustes',
        }
      );
    }
    return steps;
  }

  /** Hay disponibilidad si queda al menos una hora abierta en el horario guardado. */
  scheduleHasAvailability(schedule: TrainerSchedule | null): boolean {
    return schedule?.weeklySchedule.some(day => day.slots.some(slot => slot.available)) ?? false;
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

  private availabilityStep(facts: TrainerOnboardingFacts): OnboardingStep {
    const title = 'Marca tu disponibilidad';
    if (facts.hasAvailability) {
      return {
        id: 'availability',
        title,
        description: 'Tus clientes ya pueden reservar en las horas que marcaste. Revísala cada semana.',
        status: 'done',
        action: 'go-availability',
        actionLabel: 'Ver disponibilidad',
      };
    }
    return {
      id: 'availability',
      title,
      description: 'Marca las horas en que atiendes. Sin disponibilidad guardada, ningún cliente te puede reservar.',
      status: 'pending',
      action: 'go-availability',
      actionLabel: 'Marcar disponibilidad',
    };
  }

  private programsStep(facts: TrainerOnboardingFacts): OnboardingStep {
    const title = 'Registra el plan de tus clientes';
    if (facts.programCount > 0) {
      return {
        id: 'programs',
        title,
        description: 'Ya registraste planes. En Planes ves sus sesiones y fechas.',
        status: 'done',
        action: 'go-programs',
        actionLabel: 'Ver planes',
      };
    }
    return {
      id: 'programs',
      title,
      description:
        'Registra el plan de cada cliente. El cliente aparece en la lista después de entrar una vez a la app con su correo.',
      status: 'pending',
      action: 'go-programs',
      actionLabel: 'Ir a Planes',
    };
  }

  private notificationsStep(status: PushStatus, about: string): OnboardingStep | null {
    const title = 'Activa los avisos';
    switch (status) {
      case 'hidden':
      case 'unsupported':
        return null;
      case 'on':
        return {
          id: 'notifications',
          title,
          description: `Los avisos de ${about} están activos en este celular.`,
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
          description: `Recibe en este celular los avisos de ${about}.`,
          status: 'pending',
          action: 'enable-notifications',
          actionLabel: 'Activar avisos',
        };
    }
  }
}
