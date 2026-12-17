import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SaveScheduleModal from '@/components/trainer/SaveScheduleModal';
import ScheduleSavedModal from '@/components/trainer/ScheduleSavedModal';

// QA #297, hito 6: las franjas que marca el entrenador son de 30 minutos; "Horas disponibles"
// debe mostrar horas reales, no la cantidad de franjas.
describe('Resumen del horario del entrenador', () => {
  describe('SaveScheduleModal', () => {
    const renderModal = (totalSlots: number) =>
      render(
        <SaveScheduleModal
          isOpen
          trainerName="Diego"
          totalSlots={totalSlots}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

    it('4 franjas de 30 minutos son 2 horas', () => {
      renderModal(4);

      expect(screen.getByText('Horas disponibles:').nextElementSibling?.textContent).toBe('2 horas');
    });

    it('3 franjas son 1,5 horas', () => {
      renderModal(3);

      expect(screen.getByText('Horas disponibles:').nextElementSibling?.textContent).toBe('1,5 horas');
    });

    it('2 franjas son 1 hora, en singular', () => {
      renderModal(2);

      expect(screen.getByText('Horas disponibles:').nextElementSibling?.textContent).toBe('1 hora');
    });
  });

  describe('ScheduleSavedModal', () => {
    it('muestra las horas reales del horario guardado', () => {
      render(<ScheduleSavedModal isOpen trainerName="Diego" totalSlots={5} onClose={vi.fn()} />);

      expect(screen.getByText('2,5 horas')).toBeTruthy();
      expect(screen.queryByText('5 horas')).toBeNull();
    });
  });
});
