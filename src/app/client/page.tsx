'use client';

import Link from 'next/link';
import BookingView from '@/components/BookingView';
import ClientProgramView from '@/components/ClientProgramView';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { NotificationsToggle } from '@/components/NotificationsToggle';
import { ClientOnboarding } from '@/components/client/ClientOnboarding';

export default function ClientPage() {
  const authVM = useAuthViewModel();

  return (
    <main className="min-h-screen bg-white py-8">
      <div className="max-w-4xl mx-auto px-4">
        <div className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between sm:items-center mb-8">
          <div className="text-center flex-1 min-w-0">
            <h1 className="text-2xl sm:text-4xl font-bold text-gray-900 mb-2">
              Nivel Gym - Reservas
            </h1>
            <p className="text-base sm:text-lg text-gray-600">
              Reserva tu sesión de entrenamiento
            </p>
          </div>
          <div className="flex flex-row flex-wrap items-center justify-end gap-2 sm:flex-col sm:items-end sm:gap-1 min-w-0">
            {authVM.currentUser && (
              <span className="text-sm text-gray-500 max-w-full truncate" title={authVM.currentUser.email}>
                {authVM.currentUser.email}
              </span>
            )}
            <Link
              href="/client/citas"
              data-testid="link-my-appointments"
              className="text-sm font-medium text-blue-600 hover:text-blue-800"
            >
              Mis citas
            </Link>
            <NotificationsToggle />
            <button
              onClick={() => authVM.signOut()}
              className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors text-sm font-medium"
            >
              Cerrar sesión
            </button>
          </div>
        </div>

        <ClientOnboarding />
        <ClientProgramView />
        <BookingView />
      </div>
    </main>
  );
}
