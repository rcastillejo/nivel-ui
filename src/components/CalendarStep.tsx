'use client';

import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';

interface CalendarStepProps {
  selectedDate: Date | null;
  onDateSelect: (date: Date) => void;
  /** Días que atiende el gimnasio; los demás no se pueden elegir. Sin él, todos se pueden. */
  isDateOpen?: (date: Date) => boolean;
}

export default function CalendarStep({ selectedDate, onDateSelect, isDateOpen }: CalendarStepProps) {
  // Controlado por el formulario: al cerrar el aviso de reserva confirmada la fecha se limpia
  // y el mismo día se puede volver a elegir (react-datepicker no avisa si se pulsa el día ya elegido).
  const handleDateChange = (date: Date | null) => {
    if (date) {
      onDateSelect(date);
    }
  };

  const today = new Date();
  const minDate = new Date(); // Allow booking from today (same-day bookings)
  const maxDate = new Date();
  maxDate.setMonth(maxDate.getMonth() + 2); // Allow booking up to 2 months in advance

  return (
    <div className="text-center">
      <h2 className="text-2xl font-bold text-gray-900 mb-2">
        ¿Cuándo quieres entrenar?
      </h2>
      <p className="text-sm text-gray-500 mb-6">
        Puedes reservar hasta con 2 meses de anticipación
      </p>

      <div className="flex justify-center mb-8">
        <div className="calendar-container">
          <DatePicker
            selected={selectedDate}
            onChange={handleDateChange}
            locale={es}
            chooseDayAriaLabelPrefix="Elegir"
            disabledDayAriaLabelPrefix="No disponible"
            weekAriaLabelPrefix="Semana"
            monthAriaLabelPrefix="Mes"
            previousMonthAriaLabel="Mes anterior"
            previousMonthButtonLabel="Mes anterior"
            nextMonthAriaLabel="Mes siguiente"
            nextMonthButtonLabel="Mes siguiente"
            previousYearAriaLabel="Año anterior"
            previousYearButtonLabel="Año anterior"
            nextYearAriaLabel="Año siguiente"
            nextYearButtonLabel="Año siguiente"
            minDate={minDate}
            maxDate={maxDate}
            filterDate={isDateOpen}
            inline
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            calendarClassName="custom-calendar"
            dayClassName={(date) => {
              const isSelected = selectedDate && 
                date.toDateString() === selectedDate.toDateString();
              const isToday = date.toDateString() === today.toDateString();
              
              if (isSelected) {
                return 'selected-day';
              }
              if (isToday) {
                return 'today-day';
              }
              return 'normal-day';
            }}
          />
        </div>
      </div>

      {selectedDate && (
        <div className="text-center mt-4">
          <div className="inline-flex items-center px-4 py-2 bg-green-50 border border-green-200 rounded-lg">
            <svg className="w-5 h-5 text-green-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span className="inline-block text-green-800 font-medium first-letter:uppercase">
              {format(selectedDate, "EEEE, d 'de' MMMM", { locale: es })}
            </span>
          </div>
        </div>
      )}

      <style jsx global>{`
        .custom-calendar {
          border: 1px solid #e5e7eb;
          border-radius: 0.75rem;
          font-family: inherit;
        }
        
        .custom-calendar .react-datepicker__header {
          padding-top: 0.5rem;
          background-color: #f8fafc;
          border-bottom: 1px solid #e5e7eb;
          border-radius: 0.75rem 0.75rem 0 0;
        }
        
        /* Nombre del mes y flechas en la misma línea de 32px */
        .custom-calendar .react-datepicker__current-month {
          margin: 0;
          line-height: 2rem;
          font-weight: 600;
          font-size: 1.1rem;
          color: #374151;
        }
        
        .custom-calendar .react-datepicker__navigation {
          top: 0.5rem;
          height: 2rem;
        }

        .custom-calendar .react-datepicker__day-names {
          margin-bottom: 0.5rem;
        }
        
        .custom-calendar .react-datepicker__day-name {
          color: #6b7280;
          font-weight: 500;
          width: 2.5rem;
          height: 2.5rem;
          line-height: 2.5rem;
        }
        
        .custom-calendar .react-datepicker__day {
          width: 2.5rem;
          height: 2.5rem;
          line-height: 2.5rem;
          border-radius: 0.375rem;
          transition: all 0.2s;
        }
        
        .normal-day {
          color: #374151;
        }
        
        .normal-day:hover {
          background-color: #eff6ff;
          color: #2563eb;
        }
        
        .today-day {
          background-color: #fef3c7;
          color: #92400e;
          font-weight: 600;
        }
        
        .selected-day {
          background-color: #2563eb !important;
          color: white !important;
          font-weight: 600;
        }
        
        .react-datepicker__day--disabled {
          color: #d1d5db !important;
          cursor: not-allowed !important;
        }
        
        /* Días del mes siguiente que sí se pueden elegir: gris legible (4.8:1) */
        .react-datepicker__day--outside-month {
          color: #6b7280;
        }

        /* Mes y año: fáciles de tocar en el teléfono */
        .custom-calendar .react-datepicker__month-select,
        .custom-calendar .react-datepicker__year-select {
          min-height: 2rem;
          padding: 0 0.25rem;
          border: 1px solid #d1d5db;
          border-radius: 0.375rem;
          background-color: #ffffff;
          color: #374151;
        }

        /* En el teléfono, 16px evita que el navegador acerque la pantalla al tocar */
        @media (max-width: 639.98px) {
          .custom-calendar .react-datepicker__month-select,
          .custom-calendar .react-datepicker__year-select {
            font-size: 16px;
          }
        }
      `}</style>
    </div>
  );
}
