'use client';

import Link from 'next/link';
import ClientAppointmentsView from '@/components/client/ClientAppointmentsView';
import { PageHeader } from '@/components/PageHeader';
import { textAction } from '@/components/ui/buttonStyles';

export default function ClientAppointmentsPage() {
  return (
    <main className="min-h-screen bg-white py-8">
      <div className="max-w-4xl mx-auto px-4">
        <PageHeader
          title="Mis citas"
          actions={
            <Link
              href="/client"
              className={`${textAction} text-sm text-blue-600 hover:text-blue-800`}
            >
              ← Volver a reservar
            </Link>
          }
        />

        <ClientAppointmentsView />
      </div>
    </main>
  );
}
