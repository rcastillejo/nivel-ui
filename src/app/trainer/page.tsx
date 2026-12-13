'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import TrainerSchedule from '@/components/trainer/TrainerSchedule';
import TrainerAppointments from '@/components/trainer/TrainerAppointments';
import ProgramListView from '@/components/trainer/ProgramListView';
import CreateProgramForm from '@/components/trainer/CreateProgramForm';
import BusinessHoursEditor from '@/components/trainer/BusinessHoursEditor';
import GymSettingsPanel from '@/components/trainer/GymSettingsPanel';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { useBusinessHoursViewModel } from '@/core/providers/ViewModelProvider';
import { NotificationsToggle } from '@/components/NotificationsToggle';

export type TrainerView = 'schedule' | 'appointments' | 'programs' | 'hours' | 'settings';

const TrainerDashboard = observer(function TrainerDashboard() {
  const [currentView, setCurrentView] = useState<TrainerView>('schedule');
  const authVM = useAuthViewModel();
  const businessHoursVM = useBusinessHoursViewModel();
  const userId = authVM.currentUser?.id;

  // La pestaña del horario del gimnasio solo se muestra a sus administradores (la base lo exige igual)
  useEffect(() => {
    if (userId) businessHoursVM.checkAdmin();
  }, [userId, businessHoursVM]);

  return (
    <main className="min-h-screen bg-white py-8">
      <div className="max-w-6xl mx-auto px-4">
        <div className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between sm:items-center mb-8">
          <div className="text-center flex-1 min-w-0">
            <h1 className="text-2xl sm:text-4xl font-bold text-gray-900 mb-2">
              Panel del Entrenador - Nivel Gym
            </h1>
            <p className="text-base sm:text-lg text-gray-600">
              Gestiona tu horario y visualiza tus citas
            </p>
          </div>
          <div className="flex flex-row flex-wrap items-center justify-end gap-2 sm:flex-col sm:items-end sm:gap-1 min-w-0">
            {authVM.currentUser && (
              <span className="text-sm text-gray-500 max-w-full truncate" title={authVM.currentUser.email}>
                {authVM.currentUser.email}
              </span>
            )}
            <NotificationsToggle />
            <button
              onClick={() => authVM.signOut()}
              className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors text-sm font-medium"
            >
              Cerrar sesión
            </button>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="bg-white rounded-xl shadow-lg mb-6">
          <div className="border-b border-gray-200">
            <nav className="flex overflow-x-auto" aria-label="Secciones del panel">
              <button
                data-testid="tab-schedule"
                onClick={() => setCurrentView('schedule')}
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
                onClick={() => setCurrentView('appointments')}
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
                onClick={() => setCurrentView('programs')}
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
                  onClick={() => setCurrentView('hours')}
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
                  onClick={() => setCurrentView('settings')}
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

          <div className="p-6">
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
