import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { OnboardingGuide } from '@/components/onboarding/OnboardingGuide';
import type { OnboardingStep } from '@/core/types';

// Guía de primeros pasos: acceso fijo y panel (PRD guia-primeros-pasos, hito 1)

const STEPS: OnboardingStep[] = [
  { id: 'plan', title: 'Tu plan', description: 'Ya tienes tu plan.', status: 'done', action: 'go-plan', actionLabel: 'Ver mi plan' },
  { id: 'first-booking', title: 'Reserva tu primera sesión', description: 'Elige día y hora.', status: 'pending', action: 'go-booking', actionLabel: 'Reservar' },
  { id: 'appointments', title: 'Revisa tus citas', description: 'Mira tus reservas.', status: 'pending', action: 'go-appointments', actionLabel: 'Ir a Mis citas' },
  { id: 'notifications', title: 'Activa los avisos', description: 'Bloqueados en este celular.', status: 'info', action: 'none' },
];

function renderGuide(overrides: Partial<ComponentProps<typeof OnboardingGuide>> = {}) {
  const props = {
    steps: STEPS,
    pendingCount: 2,
    doneCount: 1,
    total: 3,
    isReady: true,
    isOpen: false,
    onOpen: vi.fn(),
    onClose: vi.fn(),
    onAction: vi.fn(),
    ...overrides,
  };
  render(<OnboardingGuide {...props} />);
  return props;
}

describe('OnboardingGuide', () => {
  it('el acceso muestra cuántos pasos faltan', () => {
    renderGuide();
    const button = screen.getByRole('button', { name: 'Primeros pasos · 2 pendientes' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('con un solo paso pendiente lo dice en singular', () => {
    renderGuide({ pendingCount: 1 });
    expect(screen.getByRole('button', { name: 'Primeros pasos · 1 pendiente' })).toBeInTheDocument();
  });

  it('sin pendientes dice que está todo listo', () => {
    renderGuide({ pendingCount: 0 });
    expect(screen.getByRole('button', { name: 'Primeros pasos · todo listo' })).toBeInTheDocument();
  });

  it('mientras cargan los datos no muestra un número', () => {
    renderGuide({ isReady: false });
    expect(screen.getByRole('button', { name: 'Primeros pasos' })).toBeInTheDocument();
  });

  it('cerrada no muestra los pasos', () => {
    renderGuide();
    expect(screen.queryByText('Reserva tu primera sesión')).not.toBeInTheDocument();
  });

  it('tocar el acceso abre la guía', async () => {
    const props = renderGuide();
    await userEvent.click(screen.getByRole('button', { name: /Primeros pasos/ }));
    expect(props.onOpen).toHaveBeenCalled();
  });

  it('abierta, tocar el acceso la cierra', async () => {
    const props = renderGuide({ isOpen: true });
    const toggle = screen.getByRole('button', { name: /Primeros pasos ·/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(toggle);
    expect(props.onClose).toHaveBeenCalled();
  });

  it('abierta muestra el avance y cada paso con su estado', () => {
    renderGuide({ isOpen: true });

    const region = screen.getByRole('region', { name: 'Primeros pasos' });
    expect(region).toHaveTextContent('1 de 3 listos');
    expect(screen.getByText('Tu plan')).toBeInTheDocument();
    expect(screen.getByText('Hecho')).toBeInTheDocument();
    expect(screen.getAllByText('Pendiente')).toHaveLength(2);
    expect(screen.getByText('Bloqueados en este celular.')).toBeInTheDocument();
  });

  it('al abrirse lleva el foco al título de la guía', () => {
    renderGuide({ isOpen: true });
    expect(screen.getByRole('heading', { name: 'Primeros pasos' })).toHaveFocus();
  });

  it('el botón de un paso hace su acción', async () => {
    const props = renderGuide({ isOpen: true });
    await userEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    expect(props.onAction).toHaveBeenCalledWith(STEPS[1]);
  });

  it('un paso sin acción no muestra botón', () => {
    renderGuide({ isOpen: true });
    expect(screen.queryByRole('button', { name: 'Activa los avisos' })).not.toBeInTheDocument();
  });

  it('"Cerrar guía" la cierra', async () => {
    const props = renderGuide({ isOpen: true });
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar guía' }));
    expect(props.onClose).toHaveBeenCalled();
  });
});
