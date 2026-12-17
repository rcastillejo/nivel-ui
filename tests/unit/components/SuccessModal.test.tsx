import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SuccessModal from '@/components/SuccessModal';

// QA #297, hito 2: la app todavía no envía correos de reserva, así que el aviso no los promete

function renderModal(isOpen = true) {
  return render(
    <SuccessModal
      isOpen={isOpen}
      selectedDate={new Date(2026, 11, 20)}
      selectedTrainer="Diego"
      selectedTime="09:00"
      selectedZone="gym"
      onClose={vi.fn()}
    />
  );
}

describe('SuccessModal', () => {
  it('no promete un correo de confirmación que la app no envía', () => {
    renderModal();

    expect(document.body.textContent).not.toMatch(/email|correo/i);
  });

  it('indica dónde ver y gestionar la cita: Mis citas', () => {
    renderModal();

    expect(screen.getByText(/Mis citas/)).toBeInTheDocument();
  });

  it('mantiene los datos de la reserva y la recomendación de llegada', () => {
    renderModal();

    expect(screen.getByText('¡Reserva Confirmada!')).toBeInTheDocument();
    expect(screen.getByText('09:00')).toBeInTheDocument();
    expect(screen.getByText(/Llega 10 min antes/)).toBeInTheDocument();
  });

  it('cerrado no muestra nada', () => {
    const { container } = renderModal(false);

    expect(container).toBeEmptyDOMElement();
  });
});
