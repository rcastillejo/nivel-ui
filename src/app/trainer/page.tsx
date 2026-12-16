'use client';

import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import TrainerSchedule from '@/components/trainer/TrainerSchedule';
import TrainerAppointments from '@/components/trainer/TrainerAppointments';
import ProgramListView from '@/components/trainer/ProgramListView';
import CreateProgramForm from '@/components/trainer/CreateProgramForm';
import BusinessHoursEditor from '@/components/trainer/BusinessHoursEditor';
import GymSettingsPanel from '@/components/trainer/GymSettingsPanel';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { useBusinessHoursViewModel, useOnboardingViewModel } from '@/core/providers/ViewModelProvider';
import { TrainerOnboarding } from '@/components/trainer/TrainerOnboarding';
import type { OnboardingStepId, TrainerPanelView } from '@/core/types';
import { NotificationsToggle } from '@/components/NotificationsToggle';
import { PageHeader } from '@/components/PageHeader';
import { buttonSecondary } from '@/components/ui/buttonStyles';

/** Espacio sin corte antes del guion: en el teléfono el título parte en «Panel del Entrenador - / Nivel Gym». */
const TRAINER_TITLE = 'Panel del Entrenador\u00a0- Nivel Gym';

export type TrainerView = TrainerPanelView;

/** Pestañas que cuentan como vistas en la guía de primeros pasos al abrirse. */
const SEEN_ON_OPEN: Partial<Record<TrainerView, OnboardingStepId>> = {
  appointments: 'appointments',
  hours: 'gym-hours',
  settings: 'booking-settings',
};

const TrainerDashboard = observer(function TrainerDashboard() {
  const [currentView, setCurrentView] = useState<TrainerView>('schedule');
  const authVM = useAuthViewModel();
  const businessHoursVM = useBusinessHoursViewModel();
  const onboardingVM = useOnboardingViewModel();
  const panelRef = useRef<HTMLDivElement>(null);
  const userId = authVM.currentUser?.id;

  const showView = (view: TrainerView) => {
    setCurrentView(view);
    const seen = SEEN_ON_OPEN[view];
    if (seen) onboardingVM.markSeen(seen);
  };

  // Desde la guía: además de cambiar de pestaña, lleva el foco y la vista a su contenido
  const navigateFromGuide = (view: TrainerView) => {
    showView(view);
    const panel = panelRef.current;
    panel?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    panel?.focus({ preventScroll: true });
  };

  // La pestaña del horario del gimnasio solo se muestra a sus administradores (la base lo exige igual)
  useEffect(() => {
    if (userId) businessHoursVM.checkAdmin();
  }, [userId, businessHoursVM]);

  return (
    <main className="min-h-screen bg-white py-8">
      <div className="max-w-6xl mx-auto px-4">
        <PageHeader
          title={TRAINER_TITLE}
          subtitle="Gestiona tu horario y visualiza tus citas"
          actions={
            <>
              {authVM.currentUser && (
                <span className="basis-full text-sm text-gray-500 truncate sm:text-right" title={authVM.currentUser.email}>
                  {authVM.currentUser.email}
                </span>
              )}
              <NotificationsToggle />
              <button
                onClick={() => authVM.signOut()}
                className={`${buttonSecondary} flex-1 sm:flex-none`}
              >
                Cerrar sesión
              </button>
            </>
          }
        />

        <div className="mb-6">
          <TrainerOnboarding onNavigate={navigateFromGuide} />
        </div>

        {/* Navigation tabs */}
        <div className="bg-white rounded-xl shadow-lg mb-6">
          <div className="border-b border-gray-200">
            <nav className="flex overflow-x-auto" aria-label="Secciones del panel">
              <button
                data-testid="tab-schedule"
                onClick={() => showView('schedule')}
                className={`shrink-0 whitespace-nowrap px-4 sm:px-6 py-4 text-sm font-medium border-b-2 transition-colors ${
                  currentView === 'schedule'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                Registra tu disponibilidad
              </button>
              <button
                data-testid="tab-appointments"
                onClick={() => showView('appointments')}
                className={`shrink-0 whitespace-nowrap px-4 sm:px-6 py-4 text-sm font-medium border-b-2 transition-colors ${
                  currentView === 'appointments'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                Mis Citas Reservadas
              </button>
              <button
                data-testid="tab-programs"
                onClick={() => showView('programs')}
                className={`shrink-0 whitespace-nowrap px-4 sm:px-6 py-4 text-sm font-medium border-b-2 transition-colors ${
                  currentView === 'programs'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                Planes
              </button>
              {businessHoursVM.isAdmin && (
                <button
                  data-testid="tab-hours"
                  onClick={() => showView('hours')}
                  className={`shrink-0 whitespace-nowrap px-4 sm:px-6 py-4 text-sm font-medium border-b-2 transition-colors ${
                    currentView === 'hours'
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }`}
                >
                  Horario del gimnasio
                </button>
              )}
              {businessHoursVM.isAdmin && (
                <button
                  data-testid="tab-settings"
                  onClick={() => showView('settings')}
                  className={`shrink-0 whitespace-nowrap px-4 sm:px-6 py-4 text-sm font-medium border-b-2 transition-colors ${
                    currentView === 'settings'
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }`}
                >
                  Ajustes de reservas
                </button>
              )}
            </nav>
          </div>

          <div id="trainer-panel" ref={panelRef} tabIndex={-1} className="p-4 sm:p-6 focus:outline-none">
            {currentView === 'schedule' && <TrainerSchedule />}
            {currentView === 'appointments' && <TrainerAppointments />}
            {currentView === 'hours' && businessHoursVM.isAdmin && <BusinessHoursEditor />}
            {currentView === 'settings' && businessHoursVM.isAdmin && <GymSettingsPanel />}
            {currentView === 'programs' && (
              <div className="space-y-8">
                <div data-testid="section-program-list">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">
                    Planes de clientes
                  </h3>
                  <ProgramListView />
                </div>
                <div data-testid="section-create-program" className="border-t border-gray-200 pt-8">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">
                    Registrar nuevo plan
                  </h3>
                  <CreateProgramForm />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
});

export default TrainerDashboard;
