'use client';

import Link from 'next/link';
import BookingView from '@/components/BookingView';
import ClientProgramView from '@/components/ClientProgramView';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { NotificationsToggle } from '@/components/NotificationsToggle';
import { ClientOnboarding } from '@/components/client/ClientOnboarding';
import { PageHeader } from '@/components/PageHeader';
import { buttonSecondary } from '@/components/ui/buttonStyles';

export default function ClientPage() {
  const authVM = useAuthViewModel();

  return (
    <main className="min-h-screen bg-white py-8">
      <div className="max-w-4xl mx-auto px-4">
        <PageHeader
          title="Nivel Gym - Reservas"
          subtitle="Reserva tu sesión de entrenamiento"
          actions={
            <>
              {authVM.currentUser && (
                <span className="basis-full text-sm text-gray-500 truncate sm:text-right" title={authVM.currentUser.email}>
                  {authVM.currentUser.email}
                </span>
              )}
              <Link
                href="/client/citas"
                data-testid="link-my-appointments"
                className={`${buttonSecondary} w-full sm:w-auto`}
              >
                Mis citas
              </Link>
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

        <div className="space-y-6">
          <ClientOnboarding />
          <ClientProgramView />
          <BookingView />
        </div>
      </div>
    </main>
  );
}
