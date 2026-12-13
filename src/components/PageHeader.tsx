import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Enlaces y botones de la cuenta: a la derecha en computadora, debajo del título en el teléfono. */
  actions?: ReactNode;
}

/**
 * Encabezado común de las páginas: el título empieza en el mismo borde que las
 * tarjetas de abajo, para que todo quede alineado dentro de los márgenes.
 */
export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <header
      data-testid="page-header"
      className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6 mb-6 sm:mb-8"
    >
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 text-balance">{title}</h1>
        {subtitle && <p className="mt-1 text-base text-gray-600">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0 sm:justify-end sm:max-w-[50%]">
          {actions}
        </div>
      )}
    </header>
  );
}
