'use client';

import { Fragment, ReactNode, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { format } from 'date-fns';
import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import { PLAN_CATEGORIES, PlanScope } from '@/core/utils/planSummary';
import { textAction } from '@/components/ui/buttonStyles';

const clientsLabel = (count: number) => `${count} ${count === 1 ? 'cliente' : 'clientes'}`;

// Un plan pendiente aún no tiene fechas: empieza con la primera sesión reservada
const planDate = (date: Date | null) => (date ? format(date, 'd/M/yyyy') : 'Pendiente');

const SCOPES: { scope: PlanScope; label: string }[] = [
  { scope: 'ongoing', label: 'En curso' },
  { scope: 'history', label: 'Historial' }
];

interface PlanSessionsViewProps {
  /** Detalle y acciones de un plan, que se despliegan al tocar su fila en la tabla de clientes. */
  renderDetails?: (programId: string) => ReactNode;
}

/**
 * Sección Planes del entrenador: Plan → Sesiones → Clientes. Primero los seis planes con sus
 * clientes, luego las sesiones del plan elegido y luego los clientes de ese grupo con sus fechas
 * y sesiones tomadas sobre el total. "En curso" e "Historial" filtran las tres vistas.
 */
const PlanSessionsView = observer(function PlanSessionsView({ renderDetails }: PlanSessionsViewProps) {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const { browsePlan, browseSessions, browseScope } = programVM;
  const planLabel = PLAN_CATEGORIES.find(c => c.category === browsePlan)?.label;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggleRow = (programId: string) =>
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(programId)) next.delete(programId);
      else next.add(programId);
      return next;
    });

  return (
    <div data-testid="plan-sessions-view" className="space-y-4">
      <div role="group" aria-label="Planes en curso o historial" className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
        {SCOPES.map(({ scope, label }) => (
          <button
            key={scope}
            type="button"
            data-testid={`plan-scope-${scope}`}
            aria-pressed={browseScope === scope}
            onClick={() => programVM.setBrowseScope(scope)}
            className={`px-3 py-1 text-sm rounded-md transition-colors ${
              browseScope === scope ? 'bg-white shadow-sm font-medium text-gray-900' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {browsePlan && (
        <div className="space-y-1">
          <nav data-testid="plan-browse-breadcrumb" className="text-sm text-gray-600">
            <button
              type="button"
              data-testid="breadcrumb-plans"
              onClick={() => programVM.backToPlans()}
              className={`${textAction} font-normal text-blue-600 hover:underline`}
            >
              Planes
            </button>
            {' › '}
            {browseSessions === null ? (
              <span className="font-medium text-gray-900">{planLabel}</span>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="breadcrumb-plan"
                  onClick={() => programVM.backToSessions()}
                  className={`${textAction} font-normal text-blue-600 hover:underline`}
                >
                  {planLabel}
                </button>
                {' › '}
                <span className="font-medium text-gray-900">{browseSessions} sesiones</span>
              </>
            )}
          </nav>
          <h4 data-testid="plan-browse-title" className="text-base font-semibold text-gray-900">
            Plan {planLabel}
            {browseSessions !== null && ` · ${browseSessions} sesiones`}
          </h4>
        </div>
      )}

      {!browsePlan && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {programVM.planSummary.map(({ category, label, clientCount }) => (
            <button
              key={category}
              type="button"
              data-testid={`plan-summary-${category}`}
              onClick={() => programVM.openPlan(category)}
              className="text-left bg-white border border-gray-200 rounded-xl p-4 shadow-sm hover:border-blue-300 transition-colors"
            >
              <p className="font-semibold text-gray-900">{label}</p>
              <p className="text-sm text-gray-500 mt-1">{clientsLabel(clientCount)}</p>
            </button>
          ))}
        </div>
      )}

      {browsePlan && browseSessions === null && (
        programVM.browseSessionGroups.length === 0 ? (
          <p data-testid="plan-sessions-empty" className="text-center text-gray-500 py-6 border border-dashed border-gray-200 rounded-lg">
            {browseScope === 'ongoing'
              ? 'No tienes clientes en curso con este plan.'
              : 'No hay planes terminados o vencidos de este tipo.'}
          </p>
        ) : (
          <table data-testid="plan-sessions-table" className="min-w-full divide-y divide-gray-200 text-sm border border-gray-200 rounded-lg">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-600">Sesiones</th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">Clientes</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {programVM.browseSessionGroups.map(({ totalSessions, clientCount }) => (
                <tr
                  key={totalSessions}
                  data-testid={`sessions-row-${totalSessions}`}
                  onClick={() => programVM.openSessions(totalSessions)}
                  className="cursor-pointer hover:bg-gray-50"
                >
                  <td className="px-4 py-3 font-medium text-gray-900">{totalSessions} sesiones</td>
                  <td className="px-4 py-3 text-gray-600">{clientsLabel(clientCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {browsePlan && browseSessions !== null && (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table data-testid="plan-clients-table" className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 sm:px-4 py-3 text-left font-medium text-gray-600">Cliente</th>
                <th className="hidden sm:table-cell px-3 sm:px-4 py-3 text-left font-medium text-gray-600">Fecha inicio</th>
                <th className="px-3 sm:px-4 py-3 text-left font-medium text-gray-600">Fecha fin</th>
                <th className="px-3 sm:px-4 py-3 text-right font-medium text-gray-600">Sesiones</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {programVM.browseClientRows.map(row => {
                const isOpen = expanded.has(row.programId);
                return (
                  <Fragment key={row.programId}>
                    <tr
                      data-testid={`plan-client-row-${row.programId}`}
                      aria-expanded={isOpen}
                      onClick={() => toggleRow(row.programId)}
                      className="cursor-pointer hover:bg-gray-50"
                    >
                      <td className="px-3 sm:px-4 py-3 text-gray-900">
                        {clientVM.getClientNames(row.clientIds)}
                        {row.companionName && ` con ${row.companionName}`}
                        <span className="block text-xs text-gray-500 mt-0.5 sm:hidden">Inicio: {planDate(row.startDate)}</span>
                      </td>
                      <td data-testid={`plan-client-start-${row.programId}`} className="hidden sm:table-cell px-3 sm:px-4 py-3 text-gray-600">
                        {planDate(row.startDate)}
                      </td>
                      <td data-testid={`plan-client-end-${row.programId}`} className="px-3 sm:px-4 py-3 text-gray-600">
                        {planDate(row.endDate)}
                      </td>
                      <td className="px-3 sm:px-4 py-3 text-right text-gray-900 font-medium">
                        {row.usedSessions}/{row.totalSessions}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr data-testid={`plan-client-details-${row.programId}`} className="bg-gray-50">
                        <td colSpan={4} className="px-3 sm:px-4 py-3">
                          {renderDetails?.(row.programId)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {programVM.browseClientRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-gray-500">Sin clientes en este grupo.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});

export default PlanSessionsView;
