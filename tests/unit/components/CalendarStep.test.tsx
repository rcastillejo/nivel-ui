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

  it('muestra el mes y los días de la semana en español', () => {
    const { container } = render(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} />);

    const dayNames = Array.from(container.querySelectorAll('.react-datepicker__day-name')).map(
      (el) => el.textContent?.trim().toLowerCase(),
    );
    const months = Array.from(
      container.querySelectorAll<HTMLOptionElement>('select.react-datepicker__month-select option'),
    ).map((o) => o.textContent?.trim().toLowerCase());

    expect(months).toContain('diciembre');
    expect(months).not.toContain('december');
    expect(dayNames.some((name) => name?.startsWith('lunes'))).toBe(true);
    expect(dayNames.some((name) => name?.startsWith('mo'))).toBe(false);
  });

  describe('días que atiende el gimnasio (horario hito 2)', () => {
    // El próximo domingo, dentro de los 2 meses que se pueden reservar
    const nextSunday = (() => {
      const d = new Date();
      d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
      return d;
    })();
    const isWeekday = (date: Date) => date.getDay() !== 0;

    it('no deja elegir un día cerrado', () => {
      const onDateSelect = vi.fn();
      const { container } = render(
        <CalendarStep selectedDate={null} onDateSelect={onDateSelect} isDateOpen={isWeekday} />,
      );
      if (nextSunday.getMonth() !== new Date().getMonth()) {
        fireEvent.click(container.querySelector('.react-datepicker__navigation--next') as HTMLElement);
      }

      const cell = dayCell(container, nextSunday);
      expect(cell.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(cell);
      expect(onDateSelect).not.toHaveBeenCalled();
    });

    it('deja elegir un día que atiende', () => {
      const onDateSelect = vi.fn();
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + (tomorrow.getDay() === 6 ? 2 : 1));
      const { container } = render(
        <CalendarStep selectedDate={null} onDateSelect={onDateSelect} isDateOpen={isWeekday} />,
      );
      if (tomorrow.getMonth() !== new Date().getMonth()) {
        fireEvent.click(container.querySelector('.react-datepicker__navigation--next') as HTMLElement);
      }

      fireEvent.click(dayCell(container, tomorrow));
      expect(onDateSelect).toHaveBeenCalledTimes(1);
    });

    it('sin horario cargado no deshabilita días', () => {
      const { container } = render(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} />);
      if (nextSunday.getMonth() !== new Date().getMonth()) {
        fireEvent.click(container.querySelector('.react-datepicker__navigation--next') as HTMLElement);
      }

      expect(dayCell(container, nextSunday).getAttribute('aria-disabled')).toBe('false');
    });
  });

  describe('etiquetas de accesibilidad en español', () => {
    it('los días llevan etiqueta en español y no en inglés', () => {
      const { container } = render(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} />);

      const labels = Array.from(container.querySelectorAll('.react-datepicker__day'))
        .map((el) => el.getAttribute('aria-label') ?? '')
        .filter(Boolean);

      expect(labels.length).toBeGreaterThan(20);
      expect(labels.every((l) => /^(Elegir|No disponible) /.test(l))).toBe(true);
      expect(labels.some((l) => /Choose|Not available/.test(l))).toBe(false);
    });

    it('un día cerrado se anuncia como no disponible', () => {
      const openOnlySunday = (date: Date): boolean => date.getDay() === 0;
      const { container } = render(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} isDateOpen={openOnlySunday} />);

      const disabled = Array.from(container.querySelectorAll('.react-datepicker__day--disabled'));

      expect(disabled.length).toBeGreaterThan(0);
      expect(disabled[0].getAttribute('aria-label')).toMatch(/^No disponible /);
    });

    it('los botones de mes y año están en español', () => {
      const { container } = render(<CalendarStep selectedDate={null} onDateSelect={vi.fn()} />);

      const aria = Array.from(container.querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label') ?? '');

      expect(aria).toContain('Mes siguiente');
      expect(`${container.textContent}|${aria.join('|')}`).not.toMatch(/Previous|Next/);
    });
  });
});
