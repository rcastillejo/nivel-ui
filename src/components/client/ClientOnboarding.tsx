'use client';

import React, { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useRouter } from 'next/navigation';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import {
  useBookingViewModel,
  useClientAppointmentsViewModel,
  useGymSettingsViewModel,
  useNotificationsViewModel,
  useOnboardingViewModel,
  useProgramViewModel,
} from '@/core/providers/ViewModelProvider';
import type { ClientPlanState, OnboardingStep } from '@/core/types';
import { OnboardingGuide } from '@/components/onboarding/OnboardingGuide';

/** Ids de las secciones de /client a las que llevan los pasos. */
export const CLIENT_SECTION_IDS = { plan: 'mi-plan', booking: 'reservar' } as const;

function goToSection(id: string): void {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  section.focus({ preventScroll: true });
}

/**
 * Guía de primeros pasos del cliente (PRD guia-primeros-pasos, hito 1). Junta sus datos
 * reales (plan, citas, exigir plan y avisos) y resuelve lo que hace cada paso.
 */
export const ClientOnboarding = observer(function ClientOnboarding() {
  const authVM = useAuthViewModel();
  const onboarding = useOnboardingViewModel();
  const programVM = useProgramViewModel();
  const appointmentsVM = useClientAppointmentsViewModel();
  const settingsVM = useGymSettingsViewModel();
  const notificationsVM = useNotificationsViewModel();
  const bookingVM = useBookingViewModel();
  const router = useRouter();

  const userId = authVM.currentUser?.id ?? null;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Los pasos se calculan solo cuando plan, citas y ajuste terminaron de cargar
  useEffect(() => {
    if (!userId) return;
    onboarding.start(userId, 'client');
    let alive = true;
    void Promise.allSettled([
      programVM.loadActiveProgram(userId),
      appointmentsVM.load(userId),
      settingsVM.load(),
      settingsVM.loadOnboardingGuide(),
    ]).then(() => {
      if (alive) setLoadedFor(userId);
    });
    return () => {
      alive = false;
    };
  }, [userId, onboarding, programVM, appointmentsVM, settingsVM]);

  // Tras una reserva nueva, el paso de la primera reserva se actualiza
  const justBooked = bookingVM.showSuccessModal;
  useEffect(() => {
    if (justBooked && userId) void appointmentsVM.load(userId);
  }, [justBooked, userId, appointmentsVM]);

  const plan: ClientPlanState = programVM.hasCurrentProgram
    ? programVM.activeProgram?.status === 'pending'
      ? 'pending'
      : 'current'
    : programVM.expiredProgram
      ? 'expired'
      : 'none';
  const bookingCount = appointmentsVM.upcoming.length + appointmentsVM.past.length;
  const requirePlan = settingsVM.requirePlan === true;
  const notifications = notificationsVM.status;
  const loaded = userId !== null && loadedFor === userId;

  useEffect(() => {
    if (loaded) onboarding.setClientFacts({ plan, bookingCount, requirePlan, notifications });
  }, [loaded, plan, bookingCount, requirePlan, notifications, onboarding]);

  // La guía viene apagada: solo se muestra si el administrador la encendió
  if (!userId || settingsVM.onboardingGuideEnabled !== true) return null;

  const handleAction = (step: OnboardingStep) => {
    switch (step.action) {
      case 'go-plan':
        goToSection(CLIENT_SECTION_IDS.plan);
        break;
      case 'go-booking':
        goToSection(CLIENT_SECTION_IDS.booking);
        break;
      case 'go-appointments':
        // El paso lo marca la propia vista de Mis citas al abrirse (único punto)
        router.push('/client/citas');
        break;
      case 'enable-notifications':
        void notificationsVM.enable();
        break;
      case 'none':
        break;
    }
  };

  return (
    <OnboardingGuide
      steps={onboarding.steps}
      pendingCount={onboarding.pendingCount}
      doneCount={onboarding.doneCount}
      total={onboarding.total}
      isReady={onboarding.isReady}
      isOpen={onboarding.isOpen}
      onOpen={() => onboarding.open()}
      onClose={() => onboarding.close()}
      onAction={handleAction}
    />
  );
});
