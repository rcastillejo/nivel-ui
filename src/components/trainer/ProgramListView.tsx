'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useProgramViewModel, useClientViewModel, useTrainerViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { Program } from '@/core/types';
import RenewProgramModal from './RenewProgramModal';
import FreezeProgramModal from './FreezeProgramModal';
import PlanSessionsView from './PlanSessionsView';

function SessionsBar({ used, total }: { used: number; total: number }) {
  const pct = total > 0 ? Math.min((used / total) * 100, 100) : 0;
  return (
    <div className="w-full">
      <div className="flex justify-between text-xs text-gray-500 mb-1">
        <span>{used} usadas</span>
        <span>{total - used} restantes</span>
      </div>
      <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            pct >= 90 ? 'bg-red-500' : pct >= 60 ? 'bg-yellow-500' : 'bg-green-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="text-xs text-gray-400 mt-1 text-right">{total} total</div>
    </div>
  );
}

const ONGOING_STATUSES: Program['status'][] = ['pending', 'active', 'frozen'];
// Planes que ya empezaron: a su lado puede haber un plan siguiente pendiente
const STARTED_STATUSES: Program['status'][] = ['active', 'frozen'];

const sharesClient = (a: Program, b: Program) => a.clientIds.some(id => b.clientIds.includes(id));

// Un plan pendiente aún no tiene fechas: empieza con la primera sesión reservada
function formatPlanDate(date: Date | null, pattern: string): string {
  return date ? format(date, pattern, { locale: es }) : 'Pendiente de inicio';
}

function StatusBadge({ status }: { status: Program['status'] }) {
  const map: Record<Program['status'], { label: string; cls: string }> = {
    pending: { label: 'Pendiente de inicio', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    active: { label: 'Activo', cls: 'bg-green-100 text-green-800 border-green-200' },
    frozen: { label: 'Congelado', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    inactive: { label: 'Inactivo', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
    expired: { label: 'Vencido', cls: 'bg-red-100 text-red-700 border-red-200' }
  };
  const { label, cls } = map[status];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      {label}
    </span>
  );
}

const ProgramListView = observer(function ProgramListView() {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const trainerVM = useTrainerViewModel();
  const authVM = useAuthViewModel();
  // AuthGuard (src/app/trainer/layout.tsx) guarantees an authenticated trainer here.
  const authUserId = authVM.currentUser!.id;
  // programs.trainer_id is a FK to public.trainers(id), not the auth user id —
  // resolve the trainer row via TrainerViewModel (same pattern as TrainerSchedule).
  // AuthGuard + the mount-time loadCurrentTrainer call guarantee it's populated.
  const trainerId = trainerVM.selectedTrainerId!;
  const [renewTarget, setRenewTarget] = useState<Program | null>(null);
  const [endTarget, setEndTarget] = useState<{ program: Program; futureBookings: number } | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<Program | null>(null);
  const [freezeNotice, setFreezeNotice] = useState<string | null>(null);

  useEffect(() => {
    trainerVM.loadCurrentTrainer(authUserId);
  }, [trainerVM, authUserId]);

  useEffect(() => {
    programVM.loadPrograms(trainerId);
  }, [programVM, trainerId]);

  const getClientNames = (clientIds: string[]) => clientVM.getClientNames(clientIds);

  // Clientes sin plan en curso: con el bloqueo activo no podrán reservar. Se recalcula al
  // cambiar los clientes o los planes (p. ej. tras registrar o renovar uno).
  const clientIds = clientVM.clients.map(c => c.id);
  const clientIdsKey = clientIds.join(',');
  const programsKey = programVM.programs.map(p => `${p.id}:${p.status}`).join(',');

  useEffect(() => {
    if (clientIdsKey === '') {
      clientVM.loadClients();
    }
  }, [clientVM, clientIdsKey]);

  useEffect(() => {
    if (clientIdsKey !== '') {
      programVM.loadClientsWithoutPlan(clientIdsKey.split(','));
    }
  }, [programVM, clientIdsKey, programsKey]);

  const handleRenewSuccess = async () => {
    setRenewTarget(null);
    await programVM.loadPrograms(trainerId);
  };

  const handleFreezeSuccess = async (cancelled: number) => {
    setFreezeTarget(null);
    setFreezeNotice(
      cancelled === 0
        ? 'Plan congelado.'
        : cancelled === 1
          ? 'Plan congelado. Se canceló 1 cita y su sesión volvió al plan.'
          : `Plan congelado. Se cancelaron ${cancelled} citas y sus sesiones volvieron al plan.`
    );
    await programVM.loadPrograms(trainerId);
  };

  const handleEndClick = async (program: Program) => {
    const futureBookings = await programVM.countFutureBookings(program.id);
    setEndTarget({ program, futureBookings });
  };

  const handleEndConfirm = async () => {
    if (!endTarget) return;
    const ended = await programVM.endProgramEarly(endTarget.program.id);
    setEndTarget(null);
    if (ended) {
      await programVM.loadPrograms(trainerId);
    }
  };

  if (programVM.isLoading) {
    return (
      <div data-testid="program-list-loading" className="flex items-center justify-center h-64">
        <div className="text-gray-500">Cargando programas...</div>
      </div>
    );
  }

  // En curso: pendiente de inicio, vigente o congelado. El resto va al historial.
  const isOngoing = (p: Program) => ONGOING_STATUSES.includes(p.status);
  const activePrograms = programVM.programs.filter(isOngoing);
  const otherPrograms = programVM.programs.filter(p => !isOngoing(p));
  // Siguiente plan: pendiente de un cliente que ya tiene un plan vigente o congelado
  const isNextPlan = (p: Program) =>
    p.status === 'pending' &&
    programVM.programs.some(q => q.id !== p.id && STARTED_STATUSES.includes(q.status) && sharesClient(p, q));
  const hasNextPlan = (p: Program) =>
    programVM.programs.some(q => q.id !== p.id && q.status === 'pending' && sharesClient(p, q));

  return (
    <div data-testid="program-list-view" className="space-y-6">
      {programVM.error && (
        <div data-testid="program-list-error" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {programVM.error}
        </div>
      )}

      {freezeNotice && (
        <div data-testid="freeze-program-notice" className="p-3 bg-sky-50 border border-sky-200 rounded-lg text-sm text-sky-800">
          {freezeNotice}
        </div>
      )}

      {programVM.clientsWithoutPlan.length > 0 && (
        <div data-testid="clients-without-plan" className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <h4 className="text-sm font-semibold text-amber-900 mb-1">
            Clientes sin plan en curso ({programVM.clientsWithoutPlan.length})
          </h4>
          <p className="text-xs text-amber-800 mb-2">
            Registra su plan para que puedan seguir reservando cuando se exija plan vigente.
          </p>
          <ul className="text-sm text-amber-900 list-disc list-inside">
            {programVM.clientsWithoutPlan.map(id => (
              <li key={id}>{clientVM.getClientName(id)}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Active programs */}
      <div data-testid="plan-browse-section">
        <h4 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Clientes por plan</h4>
        <PlanSessionsView />
      </div>

      <div data-testid="active-programs-section">
        <h4 data-testid="active-programs-count" className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">
          Planes en curso ({activePrograms.length})
        </h4>
        {activePrograms.length === 0 ? (
          <div data-testid="active-programs-empty" className="text-center text-gray-400 py-8 border border-dashed border-gray-200 rounded-lg">
            No hay planes en curso. Registra uno desde el formulario.
          </div>
        ) : (
          <div data-testid="active-programs-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activePrograms.map(program => (
              <div
                key={program.id}
                data-testid={`program-card-${program.id}`}
                className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm"
              >
                <div className="flex justify-between items-start mb-2">
                  <div className="flex-1 min-w-0">
                    <p data-testid={`program-card-name-${program.id}`} className="font-semibold text-gray-900 truncate">{program.name}</p>
                    <p data-testid={`program-card-clients-${program.id}`} className="text-xs text-gray-500 mt-0.5 truncate">
                      {getClientNames(program.clientIds)}
                    </p>
                    {program.isDuo && program.companionName && (
                      <p data-testid={`program-card-companion-${program.id}`} className="text-xs text-gray-500 truncate">
                        con {program.companionName}
                      </p>
                    )}
                  </div>
                  <span className="flex flex-col items-end gap-1">
                    <span data-testid={`status-badge-${program.id}`}>
                      <StatusBadge status={program.status} />
                    </span>
                    {program.isDuo && (
                      <span
                        data-testid={`duo-label-${program.id}`}
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-violet-50 text-violet-800 border-violet-200"
                      >
                        Dúo
                      </span>
                    )}
                    {isNextPlan(program) && (
                      <span
                        data-testid={`next-plan-label-${program.id}`}
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-indigo-50 text-indigo-800 border-indigo-200"
                      >
                        Siguiente
                      </span>
                    )}
                  </span>
                </div>

                <div data-testid={`sessions-bar-${program.id}`} className="my-3">
                  <SessionsBar used={program.usedSessions} total={program.totalSessions} />
                </div>

                <div className="text-xs text-gray-500 mb-3 space-y-1">
                  <div className="flex justify-between">
                    <span>Inicio:</span>
                    <span>{formatPlanDate(program.startDate, "d MMM yyyy")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Fin:</span>
                    <span>{formatPlanDate(program.endDate, "d MMM yyyy")}</span>
                  </div>
                </div>

                {(() => {
                  const period = programVM.currentOrNextFreeze(program);
                  return period ? (
                    <p data-testid={`freeze-period-${program.id}`} className="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-2 py-1 mb-2">
                      Congelado del {formatPlanDate(parseISO(period.start), "d MMM yyyy")} al {formatPlanDate(parseISO(period.end), "d MMM yyyy")}
                    </p>
                  ) : null;
                })()}

                {(program.freezeDaysAllowed ?? 0) > 0 && program.status !== 'pending' && (
                  <p data-testid={`freeze-days-left-${program.id}`} className="text-xs text-gray-500 mb-3">
                    {(() => {
                      const left = programVM.freezeDaysLeft(program);
                      if (left === 0) return 'Congelamiento: sin días disponibles';
                      return `Congelamiento: ${left} ${left === 1 ? 'día disponible' : 'días disponibles'}`;
                    })()}
                  </p>
                )}

                {STARTED_STATUSES.includes(program.status) && (
                  <div className="space-y-2">
                    {!hasNextPlan(program) && (
                      <button
                        data-testid={`renew-program-btn-${program.id}`}
                        onClick={() => setRenewTarget(program)}
                        className="w-full px-3 py-1.5 text-xs font-medium text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                      >
                        Registrar siguiente plan
                      </button>
                    )}
                    {programVM.freezeDaysLeft(program) > 0 && (
                      <button
                        data-testid={`freeze-program-btn-${program.id}`}
                        onClick={() => {
                          setFreezeNotice(null);
                          setFreezeTarget(program);
                        }}
                        className="w-full px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 rounded-lg hover:bg-sky-50 transition-colors"
                      >
                        Congelar plan
                      </button>
                    )}
                    <button
                      data-testid={`end-program-btn-${program.id}`}
                      onClick={() => handleEndClick(program)}
                      className="w-full px-3 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
                    >
                      Terminar plan
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical programs */}
      {otherPrograms.length > 0 && (
        <div data-testid="historical-programs-section">
          <h4 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">
            Historial ({otherPrograms.length})
          </h4>
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table data-testid="historical-programs-table" className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Programa</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Cliente(s)</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Sesiones</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Estado</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Fechas</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {otherPrograms.map(program => (
                  <tr data-testid={`historical-program-row-${program.id}`} key={program.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {program.name}
                      {program.isDuo && (
                        <span className="block text-xs font-normal text-violet-700">
                          {program.companionName ? `Dúo · con ${program.companionName}` : 'Dúo'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{getClientNames(program.clientIds)}</td>
                    <td className="px-4 py-3 text-gray-600">
                      {program.usedSessions}/{program.totalSessions}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={program.status} />
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">
                      {formatPlanDate(program.startDate, "d MMM yy")} —{' '}
                      {formatPlanDate(program.endDate, "d MMM yy")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {endTarget && (
        <div data-testid="end-program-confirm" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Terminar plan</h3>
            <p className="text-sm text-gray-700 mb-2">
              {endTarget.program.name} ({getClientNames(endTarget.program.clientIds)}) vence hoy. Si tiene un siguiente plan, empieza con la próxima sesión que se reserve.
            </p>
            {endTarget.futureBookings > 0 && (
              <p data-testid="end-program-future-bookings" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-2">
                {endTarget.futureBookings === 1
                  ? 'Este plan tiene 1 cita futura; se mantiene confirmada.'
                  : `Este plan tiene ${endTarget.futureBookings} citas futuras; se mantienen confirmadas.`}
              </p>
            )}
            <div className="flex space-x-3 mt-4">
              <button
                data-testid="end-program-confirm-cancel"
                onClick={() => setEndTarget(null)}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                data-testid="end-program-confirm-submit"
                onClick={handleEndConfirm}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
              >
                Terminar plan
              </button>
            </div>
          </div>
        </div>
      )}

      {freezeTarget && (
        <FreezeProgramModal
          program={freezeTarget}
          onClose={() => setFreezeTarget(null)}
          onSuccess={handleFreezeSuccess}
        />
      )}

      {renewTarget && (
        <RenewProgramModal
          program={renewTarget}
          onClose={() => setRenewTarget(null)}
          onSuccess={handleRenewSuccess}
        />
      )}
    </div>
  );
});

export default ProgramListView;
