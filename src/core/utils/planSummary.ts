import { PLAN_CATALOG, Program } from '../types';

/**
 * Sección Planes del entrenador: Plan → Sesiones → Clientes (hitos 6 y 8 de planes de entrenamiento).
 * Se arma con los programas del entrenador que la pantalla ya carga. El alcance elige qué planes
 * cuentan: en curso (pendiente, vigente o congelado) o historial (terminado o vencido).
 */

export type PlanCategory = 'monthly' | 'bimonthly' | 'quarterly' | 'duo-monthly' | 'duo-quarterly' | 'custom';

/** Los seis planes que ve el entrenador, en el orden en que se muestran. */
export const PLAN_CATEGORIES: { category: PlanCategory; label: string }[] = [
  { category: 'monthly', label: PLAN_CATALOG.monthly.label },
  // El catálogo lo llama "Bimestral" en los nombres guardados; la sección usa la palabra del gimnasio
  { category: 'bimonthly', label: 'Bimensual' },
  { category: 'quarterly', label: PLAN_CATALOG.quarterly.label },
  { category: 'duo-monthly', label: `Dúo ${PLAN_CATALOG.monthly.label}` },
  { category: 'duo-quarterly', label: `Dúo ${PLAN_CATALOG.quarterly.label}` },
  { category: 'custom', label: 'Especial' }
];

/** Qué planes cuentan en la sección: los que siguen en curso o los ya terminados o vencidos. */
export type PlanScope = 'ongoing' | 'history';

const ONGOING: Program['status'][] = ['pending', 'active', 'frozen'];

const inScope = (program: Program, scope: PlanScope) =>
  ONGOING.includes(program.status) === (scope === 'ongoing');

/** Plan del catálogo al que pertenece un programa; sin `planType` (anterior al catálogo) es "Otro". */
export function planCategoryOf(program: Program): PlanCategory {
  switch (program.planType) {
    case 'monthly':
      return program.isDuo ? 'duo-monthly' : 'monthly';
    case 'quarterly':
      return program.isDuo ? 'duo-quarterly' : 'quarterly';
    case 'bimonthly':
      return 'bimonthly';
    default:
      return 'custom';
  }
}

function plansIn(programs: Program[], category: PlanCategory, scope: PlanScope): Program[] {
  return programs.filter(p => inScope(p, scope) && planCategoryOf(p) === category);
}

export interface PlanSummaryItem {
  category: PlanCategory;
  label: string;
  clientCount: number;
}

/** Los seis planes con cuántos clientes tiene cada uno en el alcance (cero incluido). */
export function summarizePlans(programs: Program[], scope: PlanScope = 'ongoing'): PlanSummaryItem[] {
  return PLAN_CATEGORIES.map(({ category, label }) => ({
    category,
    label,
    clientCount: plansIn(programs, category, scope).length
  }));
}

export interface SessionGroup {
  totalSessions: number;
  clientCount: number;
}

/** Dentro de un plan: cuántos clientes hay por total de sesiones, de menor a mayor. */
export function sessionGroups(
  programs: Program[],
  category: PlanCategory,
  scope: PlanScope = 'ongoing'
): SessionGroup[] {
  const counts = new Map<number, number>();
  for (const p of plansIn(programs, category, scope)) {
    counts.set(p.totalSessions, (counts.get(p.totalSessions) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a - b)
    .map(([totalSessions, clientCount]) => ({ totalSessions, clientCount }));
}

export interface PlanClientRow {
  programId: string;
  clientIds: string[];
  /** Solo en un dúo con acompañante registrado. */
  companionName?: string;
  usedSessions: number;
  totalSessions: number;
  /** Null mientras el plan espera su primera reserva. */
  startDate: Date | null;
  endDate: Date | null;
  status: Program['status'];
}

/** Dentro de un grupo de sesiones: una fila por plan; un dúo es una fila con su acompañante. */
export function clientRows(
  programs: Program[],
  category: PlanCategory,
  totalSessions: number,
  scope: PlanScope = 'ongoing'
): PlanClientRow[] {
  return plansIn(programs, category, scope)
    .filter(p => p.totalSessions === totalSessions)
    .map(p => ({
      programId: p.id,
      clientIds: p.clientIds,
      ...(p.isDuo && p.companionName && { companionName: p.companionName }),
      usedSessions: p.usedSessions,
      totalSessions: p.totalSessions,
      startDate: p.startDate,
      endDate: p.endDate,
      status: p.status
    }));
}
