'use client';

import React, { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import {
  useBusinessHoursViewModel,
  useGymSettingsViewModel,
  useNotificationsViewModel,
  useOnboardingViewModel,
  useProgramViewModel,
  useTrainerViewModel,
} from '@/core/providers/ViewModelProvider';
import { TRAINER_NOT_LINKED_ERROR } from '@/core/view-models/TrainerViewModel';
import type { OnboardingAction, OnboardingStep, TrainerPanelView } from '@/core/types';
import { OnboardingGuide } from '@/components/onboarding/OnboardingGuide';

/** Pestaña del panel que abre cada acción de la guía. */
const ACTION_VIEW: Partial<Record<OnboardingAction, TrainerPanelView>> = {
  'go-availability': 'schedule',
  'go-programs': 'programs',
  'go-appointments': 'appointments',
  'go-gym-hours': 'hours',
  'go-booking-settings': 'settings',
};

interface TrainerOnboardingProps {
  /** Cambia la pestaña del panel; el panel marca como vistas las que se comprueban al abrirse. */
  onNavigate: (view: TrainerPanelView) => void;
}

/**
 * Guía de primeros pasos del entrenador y del administrador (PRD guia-primeros-pasos, hito 2).
 * Junta sus datos reales (vínculo, disponibilidad, planes, permiso de administrador y avisos)
 * y lleva cada paso a su pestaña del panel.
 */
export const TrainerOnboarding = observer(function TrainerOnboarding({ onNavigate }: TrainerOnboardingProps) {
  const authVM = useAuthViewModel();
  const onboarding = useOnboardingViewModel();
  const trainerVM = useTrainerViewModel();
  const programVM = useProgramViewModel();
  const businessHoursVM = useBusinessHoursViewModel();
  const notificationsVM = useNotificationsViewModel();
  const settingsVM = useGymSettingsViewModel();

  const userId = authVM.currentUser?.id ?? null;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Los pasos se calculan solo cuando el entrenador y sus planes terminaron de cargar
  useEffect(() => {
    if (!userId) return;
    onboarding.start(userId, 'trainer');
    let alive = true;
    void (async () => {
      try {
        void settingsVM.loadOnboardingGuide();
        await trainerVM.loadCurrentTrainer(userId);
        const trainerId = trainerVM.selectedTrainerId;
        if (trainerId) await programVM.loadPrograms(trainerId);
      } finally {
        if (alive) setLoadedFor(userId);
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, onboarding, trainerVM, programVM, settingsVM]);

  const trainerId = trainerVM.selectedTrainerId;
  const linked = trainerId !== null;
  // Un error de red no es lo mismo que una cuenta sin vínculo: sin certeza, la guía no muestra pasos
  const known = linked || trainerVM.error === TRAINER_NOT_LINKED_ERROR;
  const hasAvailability = onboarding.hasAvailability(trainerVM.currentSchedule);
  const programCount = linked ? programVM.programs.filter(p => p.trainerId === trainerId).length : 0;
  const isAdmin = businessHoursVM.isAdmin;
  const notifications = notificationsVM.status;
  const loaded = userId !== null && loadedFor === userId;

  useEffect(() => {
    if (loaded && known) {
      onboarding.setTrainerFacts({ linked, hasAvailability, programCount, isAdmin, notifications });
    }
  }, [loaded, known, linked, hasAvailability, programCount, isAdmin, notifications, onboarding]);

  // La guía viene apagada: solo se muestra si el administrador la encendió
  if (!userId || settingsVM.onboardingGuideEnabled !== true) return null;

  const handleAction = (step: OnboardingStep) => {
    if (step.action === 'enable-notifications') {
      void notificationsVM.enable();
      return;
    }
    const view = ACTION_VIEW[step.action];
    if (view) onNavigate(view);
  };

  return (
    <div className="mb-6">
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
    </div>
  );
});
