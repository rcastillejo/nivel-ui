import { PLAN_CATALOG, Program } from '../types';

/**
 * Vistas del entrenador Plan → Sesiones → Clientes (hito 6 de planes de entrenamiento).
 * Se arman con los programas del entrenador que la pantalla ya carga; solo cuentan los
 * planes en curso (pendiente, vigente o congelado), como la sección "En curso".
 */

export type PlanCategory = 'monthly' | 'bimonthly' | 'quarterly' | 'duo-monthly' | 'duo-quarterly' | 'custom';

/** Los seis planes que ve el entrenador, en el orden en que se muestran. */
export const PLAN_CATEGORIES: { category: PlanCategory; label: string }[] = [
  { category: 'monthly', label: PLAN_CATALOG.monthly.label },
  { category: 'bimonthly', label: PLAN_CATALOG.bimonthly.label },
  { category: 'quarterly', label: PLAN_CATALOG.quarterly.label },
  { category: 'duo-monthly', label: `Dúo ${PLAN_CATALOG.monthly.label.toLowerCase()}` },
  { category: 'duo-quarterly', label: `Dúo ${PLAN_CATALOG.quarterly.label.toLowerCase()}` },
  { category: 'custom', label: 'Otro' }
];

const ONGOING: Program['status'][] = ['pending', 'active', 'frozen'];

const isOngoing = (program: Program) => ONGOING.includes(program.status);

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

function ongoingIn(programs: Program[], category: PlanCategory): Program[] {
  return programs.filter(p => isOngoing(p) && planCategoryOf(p) === category);
}

export interface PlanSummaryItem {
  category: PlanCategory;
  label: string;
  clientCount: number;
}

/** Los seis planes con cuántos clientes en curso tiene cada uno (cero incluido). */
export function summarizePlans(programs: Program[]): PlanSummaryItem[] {
  return PLAN_CATEGORIES.map(({ category, label }) => ({
    category,
    label,
    clientCount: ongoingIn(programs, category).length
  }));
}

export interface SessionGroup {
  totalSessions: number;
  clientCount: number;
}

/** Dentro de un plan: cuántos clientes hay por total de sesiones, de menor a mayor. */
export function sessionGroups(programs: Program[], category: PlanCategory): SessionGroup[] {
  const counts = new Map<number, number>();
  for (const p of ongoingIn(programs, category)) {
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
}

/** Dentro de un grupo de sesiones: una fila por plan; un dúo es una fila con su acompañante. */
export function clientRows(programs: Program[], category: PlanCategory, totalSessions: number): PlanClientRow[] {
  return ongoingIn(programs, category)
    .filter(p => p.totalSessions === totalSessions)
    .map(p => ({
      programId: p.id,
      clientIds: p.clientIds,
      ...(p.isDuo && p.companionName && { companionName: p.companionName }),
      usedSessions: p.usedSessions,
      totalSessions: p.totalSessions
    }));
}
