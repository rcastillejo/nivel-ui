import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Primer acceso sin fricción (PRD adopcion-app-vs-chat, hito 3): un cliente nuevo solo puede crear
// su cuenta con Google, así que ese camino va primero y dice que sirve para la primera vez.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/core/providers/AuthProvider', () => ({ useAuthViewModel: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ getSupabaseBrowserClient: vi.fn() }));

import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import LoginPage from '@/app/login/page';

function setup(options: { supabase: boolean; error?: string | null } = { supabase: true }): void {
  vi.mocked(getSupabaseBrowserClient).mockReturnValue(
    (options.supabase ? {} : null) as unknown as ReturnType<typeof getSupabaseBrowserClient>,
  );
  vi.mocked(useAuthViewModel).mockReturnValue({
    isLoading: false,
    isAuthenticated: false,
    isTrainer: false,
    error: options.error ?? null,
    signIn: vi.fn(),
    signInWithGoogle: vi.fn(),
  } as unknown as ReturnType<typeof useAuthViewModel>);
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pone «Continuar con Google» antes que el formulario de correo', () => {
    setup({ supabase: true });
    render(<LoginPage />);

    const google = screen.getByTestId('login-google');
    const email = screen.getByTestId('login-email');
    expect(google.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('explica que la primera vez se entra con Google, sin crear contraseña', () => {
    setup({ supabase: true });
    render(<LoginPage />);

    expect(screen.getByTestId('login-first-time')).toHaveTextContent(
      '¿Primera vez? Entra con tu cuenta de Google. No necesitas crear una contraseña.',
    );
  });

  it('deja el correo y la contraseña como segunda opción', () => {
    setup({ supabase: true });
    render(<LoginPage />);

    expect(screen.getByText('o con tu correo y contraseña')).toBeInTheDocument();
    expect(screen.getByTestId('login-submit')).toHaveTextContent('Iniciar sesión');
  });

  it('sin Supabase configurado muestra solo el formulario, sin la indicación de Google', () => {
    setup({ supabase: false });
    render(<LoginPage />);

    expect(screen.queryByTestId('login-google')).not.toBeInTheDocument();
    expect(screen.queryByTestId('login-first-time')).not.toBeInTheDocument();
    expect(screen.getByTestId('login-email')).toBeInTheDocument();
  });

  it('muestra el error que entrega el ViewModel', () => {
    setup({ supabase: true, error: 'El correo o la contraseña no son correctos.' });
    render(<LoginPage />);

    expect(screen.getByTestId('login-error')).toHaveTextContent('El correo o la contraseña no son correctos.');
  });
});
