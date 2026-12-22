'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { format, startOfWeek, addDays, isSameDay, addWeeks, subWeeks } from 'date-fns';
import { es } from 'date-fns/locale';
import { useTrainerViewModel, useClientViewModel, useProgramViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { Booking, ZONE_CONFIG } from '@/core/types';
import { TimeSlotWithCapacity } from '@/core/types';
import { RegisterAttendanceForm } from './RegisterAttendanceForm';


const TrainerAppointments = observer(function TrainerAppointments() {
  const vm = useTrainerViewModel();
  const clientVM = useClientViewModel();
  const programVM = useProgramViewModel();
  const authVM = useAuthViewModel();
  // Solo las citas del entrenador conectado: el listado general trae las de todos.
  const bookings = vm.trainerAppointments;
  const { isLoading } = vm;
  const authUserId = authVM.currentUser?.id;

  useEffect(() => {
    // Resuelve la fila de `trainers` del usuario conectado (no depende de otras pestañas)
    if (authUserId) vm.loadCurrentTrainer(authUserId);
  }, [vm, authUserId]);

  useEffect(() => {
    vm.loadAllBookings();
  }, [vm]);

  // Planes del entrenador: dan el nombre del acompañante de las citas dúo
  const trainerId = vm.selectedTrainerId;
  useEffect(() => {
    if (trainerId) programVM.loadPrograms(trainerId);
  }, [programVM, trainerId]);

  const duoCaption = (booking: Booking) => {
    const companion = programVM.programs.find(p => p.id === booking.programId)?.companionName;
    return companion ? `Dúo · con ${companion}` : 'Dúo';
  };

  // Recarga clientes si la lista está vacía (p. ej. se cargó antes de la sesión)
  useEffect(() => {
    if (clientVM.clients.length === 0 && !clientVM.isLoading) {
      clientVM.loadClients();
    }
  }, [clientVM]);

  const [currentWeek, setCurrentWeek] = useState(new Date());

  const getClientName = (clientId: string) => clientVM.getClientName(clientId);

  const weekStart = startOfWeek(currentWeek, { weekStartsOn: 1 }); // Start on Monday
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const getAppointmentsForDay = (date: Date) => {
    return bookings.filter(apt => isSameDay(apt.date, date));
  };

  // Agrupar citas por hora y contar para el aforo
  const getBookingsByTime = (date: Date): TimeSlotWithCapacity[] => {
    const dayBookings = getAppointmentsForDay(date);
    const bookingsByTime = dayBookings.reduce((acc, booking) => {
      if (!acc[booking.time]) {
        acc[booking.time] = [];
      }
      acc[booking.time].push(booking);
      return acc;
    }, {} as Record<string, Booking[]>);

    return Object.entries(bookingsByTime).map(([time, timeBookings]) => {
      const confirmedBookings = timeBookings.filter(b => b.status === 'confirmed');
      
      // Calcular aforo por zona
      const gymBookings = confirmedBookings.filter(b => b.zone === 'gym');
      const gabineteBookings = confirmedBookings.filter(b => b.zone === 'gabinete');
      
      return {
        time,
        count: confirmedBookings.length,
        totalCapacity: 10,
        // Una cita dúo ocupa 2 cupos del gym (representante y acompañante)
        gymOccupancy: gymBookings.reduce((seats, b) => seats + (b.isDuo ? 2 : 1), 0),
        gabineteOccupancy: gabineteBookings.length,
        bookings: timeBookings
      };
    });
  };


  const getTotalAppointments = () => {
    return bookings.filter(apt => 
      apt.date >= weekStart && apt.date < addDays(weekStart, 7)
    ).length;
  };

  const getStatusColor = (status: Booking['status']) => {
    switch (status) {
      case 'confirmed':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'cancelled':
        return 'bg-red-100 text-red-800 border-red-200';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const getStatusIcon = (status: Booking['status']) => {
    switch (status) {
      case 'confirmed':
        return '✓';
      case 'pending':
        return '⏳';
      case 'cancelled':
        return '✗';
      default:
        return '';
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Cargando citas...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Registro rápido: la cita que el cliente pidió por el chat (adopción hito 2b) */}
      <RegisterAttendanceForm trainerId={trainerId} onRegistered={() => vm.loadAllBookings()} />

      {/* Header with navigation */}
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
        <div>
          <h3 className="text-lg font-semibold text-gray-900">
            Citas de la Semana
          </h3>
          <p className="text-sm text-gray-600">
            {format(weekStart, "d 'de' MMMM", { locale: es })} - {format(addDays(weekStart, 6), "d 'de' MMMM 'de' yyyy", { locale: es })}
          </p>
        </div>
        <div className="flex items-center justify-between gap-4 sm:justify-end">
          <div className="text-sm text-gray-600">
            <span className="font-medium">{getTotalAppointments()}</span> citas esta semana
          </div>
          <div className="flex space-x-2">
            <button
              onClick={() => setCurrentWeek(subWeeks(currentWeek, 1))}
              className="p-2 border border-gray-300 rounded-md hover:bg-gray-50"
              title="Semana anterior"
            >
              ←
            </button>
            <button
              onClick={() => setCurrentWeek(new Date())}
              className="px-3 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
            >
              Hoy
            </button>
            <button
              onClick={() => setCurrentWeek(addWeeks(currentWeek, 1))}
              className="p-2 border border-gray-300 rounded-md hover:bg-gray-50"
              title="Semana siguiente"
            >
              →
            </button>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
        <div className="min-w-[700px]">
        {/* Days header */}
        <div className="grid grid-cols-7 bg-white border-b">
          {weekDays.map((day, index) => (
            <div key={index} data-testid={`week-day-header-${format(day, 'yyyy-MM-dd')}`} className="p-4 text-center">
              <div className="text-sm font-medium text-gray-700">
                {format(day, 'EEEE', { locale: es })}
              </div>
              <div className={`text-lg font-semibold mt-1 ${
                isSameDay(day, new Date()) ? 'text-blue-600' : 'text-gray-900'
              }`}>
                {format(day, 'd')}
              </div>
            </div>
          ))}
        </div>

        {/* Appointments grid */}
        <div className="grid grid-cols-7 min-h-96">
          {weekDays.map((day, dayIndex) => {
            const timeSlots = getBookingsByTime(day);
            
            return (
              <div key={dayIndex} className={`p-2 border-r border-gray-100 ${
                isSameDay(day, new Date()) ? 'bg-blue-50' : ''
              }`}>
                <div className="space-y-2">
                  {timeSlots.map((timeSlot) => (
                    <div
                      key={timeSlot.time}
                      className={`p-2 rounded-md border text-xs ${getStatusColor(timeSlot.bookings[0]?.status || 'confirmed')}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium">{timeSlot.time}</span>
                        <span className="text-xs">{getStatusIcon(timeSlot.bookings[0]?.status || 'confirmed')}</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {/* Aforo dual - misma UX que cliente */}
                        <div className="text-center mt-1">
                          <div className="flex justify-center gap-1">
                            <span
                              data-testid={`slot-gym-occupancy-${format(day, 'yyyy-MM-dd')}-${timeSlot.time}`}
                              className="text-xs"
                            >
                              {timeSlot.gymOccupancy || 0}/{ZONE_CONFIG.gym.maxCapacity}
                            </span>
                            <span className="text-xs">/</span>
                            <span className="text-xs">{timeSlot.gabineteOccupancy || 0}/{ZONE_CONFIG.gabinete.maxCapacity}</span>
                          </div>
                          <div className="text-xs">
                            GYM / GABINETE
                          </div>
                        </div>
                        <div className="text-xs text-center">
                          {timeSlot.bookings[0]?.duration || 60} min
                        </div>
                      </div>
                    </div>
                  ))}
                  {timeSlots.length === 0 && (
                    <div className="text-gray-600 text-center py-8 text-xs">
                      Sin citas
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center justify-center space-x-6 text-sm">
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-green-100 border border-green-200 rounded"></div>
          <span>Confirmada</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-red-100 border border-red-200 rounded"></div>
          <span>Cancelada</span>
        </div>
      </div>

      {/* Detailed appointments list */}
      <div className="bg-white border border-gray-200 rounded-lg p-4">
        <h4 className="font-semibold text-gray-900 mb-3">Detalle de Citas</h4>
        {bookings
          .filter(apt => apt.date >= weekStart && apt.date < addDays(weekStart, 7))
          .sort((a, b) => a.date.getTime() - b.date.getTime() || a.time.localeCompare(b.time))
          .map((appointment) => (
            <div
              key={appointment.id}
              className="flex justify-between items-center py-2 border-b border-gray-200 last:border-b-0"
            >
              <div>
                <div className="font-medium text-gray-900">{getClientName(appointment.clientId)}</div>
                {appointment.isDuo && (
                  <div data-testid={`appointment-duo-${appointment.id}`} className="text-xs font-medium text-violet-700">
                    {duoCaption(appointment)}
                  </div>
                )}
                <div className="text-sm text-gray-600">
                  {format(appointment.date, "EEEE, d 'de' MMMM", { locale: es })} a las {appointment.time}
                </div>
              </div>
              <div className="text-right">
                <span className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${getStatusColor(appointment.status)}`}>
                  {appointment.status === 'confirmed' ? 'Confirmada' : 
                   appointment.status === 'pending' ? 'Pendiente' : 'Cancelada'}
                </span>
                <div className="text-xs text-gray-500 mt-1">{appointment.duration} minutos</div>
              </div>
            </div>
          ))
        }
        {bookings.filter(apt => apt.date >= weekStart && apt.date < addDays(weekStart, 7)).length === 0 && (
          <div className="text-center text-gray-500 py-8">
            No tienes citas programadas para esta semana
          </div>
        )}
      </div>
    </div>
  );
});

export default TrainerAppointments;