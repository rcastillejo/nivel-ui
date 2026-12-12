import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import CalendarStep from '@/components/CalendarStep';

function dayCell(container: HTMLElement, date: Date): HTMLElement {
  const dd = String(date.getDate()).padStart(3, '0');
  const cell = container.querySelector<HTMLElement>(
    `.react-datepicker__day--${dd}:not(.react-datepicker__day--outside-month)`,
  );
  if (!cell) throw new Error(`no se encontró el día ${date.toDateString()}`);
  return cell;
}

describe('CalendarStep', () => {
  it('avisa la fecha elegida', () => {
    const onDateSelect = vi.fn();
    const today = new Date();
    const { container } = render(<CalendarStep selectedDate={null} onDateSelect={onDateSelect} />);

    fireEvent.click(dayCell(container, today));

    expect(onDateSelect).toHaveBeenCalledTimes(1);
    expect((onDateSelect.mock.calls[0][0] as Date).toDateString()).toBe(today.toDateString());
  });

  it('tras reservar y limpiar la selección, se puede volver a elegir el mismo día', () => {
    const onDateSelect = vi.fn();
    const today = new Date();
    const { container, rerender } = render(<CalendarStep selectedDate={null} onDateSelect={onDateSelect} />);
    fireEvent.click(dayCell(container, today));
    // El formulario elige el día y, al cerrar el aviso de reserva confirmada, lo limpia
    rerender(<CalendarStep selectedDate={today} onDateSelect={onDateSelect} />);
    rerender(<CalendarStep selectedDate={null} onDateSelect={onDateSelect} />);

    fireEvent.click(dayCell(container, today));

    expect(onDateSelect).toHaveBeenCalledTimes(2);
  });

  it('no muestra un día elegido cuando el formulario no tiene fecha', () => {
    const today = new Date();
    const { container, rerender } = render(<CalendarStep selectedDate={today} onDateSelect={vi.fn()} />);
    rerender(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} />);

    expect(container.querySelector('.selected-day')).toBeNull();
  });
});
