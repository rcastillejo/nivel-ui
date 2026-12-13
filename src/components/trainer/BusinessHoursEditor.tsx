'use client';

import { useEffect, useId } from 'react';
import { observer } from 'mobx-react-lite';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useBusinessHoursViewModel } from '@/core/providers/ViewModelProvider';
import { WeeklyBusinessHours } from '@/core/types';
import { GYM_TIME_ZONE } from '@/core/utils/businessHours';

// Semana de lunes a domingo, como la ve el gimnasio (weekday: 0 = domingo)
const WEEK = [
  { weekday: 1, name: 'Lunes' },
  { weekday: 2, name: 'Martes' },
  { weekday: 3, name: 'Miércoles' },
  { weekday: 4, name: 'Jueves' },
  { weekday: 5, name: 'Viernes' },
  { weekday: 6, name: 'Sábado' },
  { weekday: 0, name: 'Domingo' },
];

// Horas en punto y media, de 05:00 a 23:00
const TIME_OPTIONS = Array.from({ length: 37 }, (_, i) => {
  const minutes = 5 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 === 0 ? '00' : '30'}`;
});

const longDate = (date: string) => format(parseISO(date), "EEEE d 'de' MMMM 'de' yyyy", { locale: es });

const changedAtFormat = new Intl.DateTimeFormat('es-PE', {
  timeZone: GYM_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function HoursSummary({ hours }: { hours: WeeklyBusinessHours }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {WEEK.map(({ weekday, name }) => {
        const day = hours.find(d => d.weekday === weekday);
        return (
          <div key={weekday} className="contents">
            <dt className="text-gray-600">{name}</dt>
            <dd className={day?.isOpen ? 'text-gray-900 tabular-nums' : 'text-gray-400'}>
              {day?.isOpen ? `${day.opensAt} a ${day.lastStartAt}` : 'Cerrado'}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function TimeSelect({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string) => void }) {
  const options = value && !TIME_OPTIONS.includes(value) ? [...TIME_OPTIONS, value].sort() : TIME_OPTIONS;
  return (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={e => onChange(e.target.value)}
      className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm tabular-nums text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
    >
      {options.map(time => (
        <option key={time} value={time}>
          {time}
        </option>
      ))}
    </select>
  );
}

const BusinessHoursEditor = observer(function BusinessHoursEditor() {
  const vm = useBusinessHoursViewModel();
  const ids = useId();

  useEffect(() => {
    vm.load();
  }, [vm]);

  if (vm.error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <p>{vm.error}</p>
        <button
          type="button"
          onClick={() => vm.load()}
          className="mt-3 rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (vm.isLoading || !vm.current) {
    return (
      <p role="status" className="py-8 text-center text-sm text-gray-500">
        Cargando el horario del gimnasio…
      </p>
    );
  }

  const outside = vm.outsideCount ?? 0;
  const problemId = `${ids}-problem`;

  return (
    <div className="space-y-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="space-y-6">
          <section aria-labelledby={`${ids}-current`} className="rounded-lg border border-gray-200 p-4">
            <h3 id={`${ids}-current`} className="mb-3 text-sm font-semibold text-gray-900">
              Horario que rige hoy
            </h3>
            <HoursSummary hours={vm.current.hours} />
          </section>

          {vm.upcoming.length > 0 && (
            <section aria-labelledby={`${ids}-upcoming`} className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <h3 id={`${ids}-upcoming`} className="mb-3 text-sm font-semibold text-gray-900">
                Cambios programados
              </h3>
              <div className="space-y-4">
                {vm.upcoming.map(version => (
                  <div key={version.effectiveFrom}>
                    <p className="mb-2 text-sm font-medium text-amber-900">Desde el {longDate(version.effectiveFrom)}</p>
                    <HoursSummary hours={version.hours} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <section aria-labelledby={`${ids}-new`} className="rounded-lg border border-gray-200 p-4 sm:p-6">
          <h3 id={`${ids}-new`} className="text-base font-semibold text-gray-900">
            Horario nuevo
          </h3>

          {vm.step === 'saved' && vm.savedFrom ? (
            <div className="mt-4 space-y-4">
              <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-800">
                Horario guardado. Rige desde el {longDate(vm.savedFrom)}.
              </p>
              <button
                type="button"
                onClick={() => vm.startNew()}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                Hacer otro cambio
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor={`${ids}-from`} className="text-sm font-medium text-gray-700">
                  Rige desde
                </label>
                <input
                  id={`${ids}-from`}
                  type="date"
                  min={vm.minDate}
                  value={vm.effectiveFrom}
                  onChange={e => vm.setEffectiveFrom(e.target.value)}
                  className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="divide-y divide-gray-100 rounded-md border border-gray-200">
                <div className="hidden grid-cols-[7rem_6rem_1fr] gap-3 bg-gray-50 px-3 py-2 text-xs font-medium uppercase tracking-wide text-gray-500 sm:grid">
                  <span>Día</span>
                  <span>Abierto</span>
                  <span>Apertura y último inicio</span>
                </div>
                {WEEK.map(({ weekday, name }) => {
                  const day = vm.dayOf(weekday);
                  const lower = name.toLowerCase();
                  return (
                    <div key={weekday} className="grid grid-cols-[1fr_auto] items-center gap-3 px-3 py-2.5 sm:grid-cols-[7rem_6rem_1fr]">
                      <span className="text-sm font-medium text-gray-900">{name}</span>
                      <label className="flex items-center gap-2 text-sm text-gray-700 sm:justify-start">
                        <input
                          type="checkbox"
                          aria-label={`${name} abierto`}
                          checked={day.isOpen}
                          onChange={e => vm.setOpen(weekday, e.target.checked)}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span aria-hidden="true">Abierto</span>
                      </label>
                      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                        {day.isOpen ? (
                          <>
                            <TimeSelect label={`Apertura del ${lower}`} value={day.opensAt} onChange={v => vm.setOpensAt(weekday, v)} />
                            <span className="text-sm text-gray-500">a</span>
                            <TimeSelect
                              label={`Último inicio del ${lower}`}
                              value={day.lastStartAt}
                              onChange={v => vm.setLastStartAt(weekday, v)}
                            />
                          </>
                        ) : (
                          <span className="text-sm text-gray-400">Cerrado</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="text-xs text-gray-500">El último inicio es la hora de la última sesión que se puede reservar.</p>

              {vm.problem && (
                <p id={problemId} aria-live="polite" className="text-sm text-amber-800">
                  {vm.problem}
                </p>
              )}

              {vm.saveError && (
                <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
                  {vm.saveError}
                </p>
              )}

              {vm.step === 'confirm' ? (
                <div className="space-y-3 rounded-md border border-blue-200 bg-blue-50 p-4">
                  <p className="text-sm text-blue-900">
                    {outside === 0
                      ? 'Ninguna reserva confirmada queda fuera del horario nuevo.'
                      : outside === 1
                        ? '1 reserva confirmada queda fuera del horario nuevo. No se cancela: avisa a ese cliente.'
                        : `${outside} reservas confirmadas quedan fuera del horario nuevo. No se cancelan: avisa a esos clientes.`}
                  </p>
                  <p className="text-sm text-blue-900">El horario nuevo rige desde el {longDate(vm.effectiveFrom)}.</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => vm.confirmSave()}
                      disabled={vm.isSaving}
                      aria-busy={vm.isSaving}
                      className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Guardar horario
                    </button>
                    <button
                      type="button"
                      onClick={() => vm.cancelReview()}
                      disabled={vm.isSaving}
                      className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      Volver a editar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => vm.review()}
                  disabled={!vm.canReview}
                  aria-busy={vm.isReviewing}
                  aria-describedby={vm.problem ? problemId : undefined}
                  className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Revisar cambios
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby={`${ids}-history`}>
        <h3 id={`${ids}-history`} className="mb-3 text-base font-semibold text-gray-900">
          Historial de cambios
        </h3>
        {vm.changesError && <p className="mb-2 text-sm text-amber-800">{vm.changesError}</p>}
        {vm.changes.length === 0 ? (
          !vm.changesError && <p className="text-sm text-gray-500">Todavía no hay cambios de horario.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-gray-200">
            <table aria-label="Historial de cambios" className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-2">Fecha del cambio</th>
                  <th scope="col" className="px-3 py-2">Quién</th>
                  <th scope="col" className="px-3 py-2">Rige desde</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {vm.changes.map(change => (
                  <tr key={change.id}>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">
                      {changedAtFormat.format(new Date(change.changedAt))}
                    </td>
                    <td className="px-3 py-2 text-gray-900">{change.changedByName ?? 'Cuenta eliminada'}</td>
                    <td className="px-3 py-2 text-gray-700">{longDate(change.effectiveFrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
});

export default BusinessHoursEditor;
