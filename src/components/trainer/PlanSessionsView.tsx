'use client';

import { observer } from 'mobx-react-lite';
import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import { PLAN_CATEGORIES } from '@/core/utils/planSummary';

const clientsLabel = (count: number) => `${count} ${count === 1 ? 'cliente' : 'clientes'}`;

/**
 * Vistas del entrenador Plan → Sesiones → Clientes: cuántos clientes en curso tiene por plan,
 * por total de sesiones y con sesiones tomadas sobre el total. Usa los programas ya cargados.
 */
const PlanSessionsView = observer(function PlanSessionsView() {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const { browsePlan, browseSessions } = programVM;
  const planLabel = PLAN_CATEGORIES.find(c => c.category === browsePlan)?.label;

  return (
    <div data-testid="plan-sessions-view" className="space-y-3">
      {browsePlan && (
        <nav data-testid="plan-browse-breadcrumb" className="text-sm text-gray-600">
          <button
            type="button"
            data-testid="breadcrumb-plans"
            onClick={() => programVM.backToPlans()}
            className="text-blue-600 hover:underline"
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
                className="text-blue-600 hover:underline"
              >
                {planLabel}
              </button>
              {' › '}
              <span className="font-medium text-gray-900">{browseSessions} sesiones</span>
            </>
          )}
        </nav>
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
          <p data-testid="plan-sessions-empty" className="text-center text-gray-400 py-6 border border-dashed border-gray-200 rounded-lg">
            No tienes clientes en curso con este plan.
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
        <ul data-testid="plan-clients-list" className="divide-y divide-gray-100 border border-gray-200 rounded-lg bg-white">
          {programVM.browseClientRows.map(row => (
            <li
              key={row.programId}
              data-testid={`plan-client-row-${row.programId}`}
              className="flex justify-between px-4 py-3 text-sm"
            >
              <span className="text-gray-900">
                {clientVM.getClientNames(row.clientIds)}
                {row.companionName && ` con ${row.companionName}`}
              </span>
              <span className="text-gray-600">
                {row.usedSessions} / {row.totalSessions}
              </span>
            </li>
          ))}
          {programVM.browseClientRows.length === 0 && (
            <li className="px-4 py-6 text-center text-gray-400">Sin clientes en este grupo.</li>
          )}
        </ul>
      )}
    </div>
  );
});

export default PlanSessionsView;
